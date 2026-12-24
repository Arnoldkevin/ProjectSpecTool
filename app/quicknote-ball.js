'use strict';

/* 悬浮速记球 + 面板窗口控制器：
 *  - 独立透明置顶无边框小球窗口（60px 球 + 四边 24px 阴影留边 = 108×108，关闭态），不占任务栏、
 *    不出现在 Alt+Tab / 任务栏窗口预览（type:'toolbar' → WS_EX_TOOLWINDOW，并在每次 show/focus/改 bounds 后
 *    重新应用 setSkipTaskbar(true) 兜底）；
 *  - 点击 / 全局快捷键 toggle 同一面板实例；Esc / 点面板外 / 失焦收起；Alt+F4 / 关闭只收起面板并保留球窗口（可真正退出）；
 *  - 悬停仅球自身轻微视觉反馈（无悬停卡片、不扩展窗口、不改状态）；
 *  - 拖拽与点击区分（由渲染层指针阈值判定后通知主进程移动窗口），松手夹进多显示器可见区并记住位置；
 *  - 「显示悬浮球」开关（config.ui.showBall，默认开）：关闭时面板收起态隐藏整个球窗口，快捷键仍可唤起面板，重新开启恢复原位置；
 *  - 三端插件上报状态由 open-engineering-status 监听，变化后重建快照推给球渲染层。
 *
 * 纯 Electron 封装；领域读写（备注/激活项目/导航主窗口）由 main.js 通过 IPC 回调处理。
 */

var fs = require('fs');
var path = require('path');
var core = require('./quicknote-core');
var openEng = require('./open-engineering-status');

function createQuickNoteController(opts) {
  var o = opts || {};
  var app = o.app;
  var BrowserWindow = o.BrowserWindow;
  var ipcMain = o.ipcMain;
  var screen = o.screen;
  var logger = o.logger || console;
  var logWarn = function (msg) { try { if (logger && typeof logger.warn === 'function') logger.warn(msg); } catch (e) {} };

  var ballWindow = null;
  var ballLoaded = false;
  var ballReady = false;
  var initialized = false;
  var destroyed = false;
  var ipcRegistered = false;
  var statusWatcher = null;
  var state = {
    base: null,
    baseDirty: false,
    clientState: null,
    sentSig: '',
    panelOpen: false,
    ballPos: null,
    hadStoredPos: false,
    rev: 0,
    // 聚焦模型：默认跟随当前活动/最近上报工程；点击工程胶囊后固定该工程，直到点「跟随」或工程关闭
    focusMode: 'follow',
    pinnedDocKey: '',
    // RC36：可观测计数（探针 / 回归断言用）
    skipTaskbarApplied: 0,
    closePrevented: 0,
    lastSkipTaskbarAt: 0,
    // RC44：窗口切换同步渲染计数 / 进行中的 bounds 过渡
    pendingBounds: null,
    switching: false,
    syncRev: 0,
    boundsSyncCount: 0,
    syncFallbackCount: 0,
    transitionCount: 0
  };
  var drag = null;
  /* RC44 产出条状态（独立 focusable:false 透明窗口；队列/计时/悬停/位置由主进程维护） */
  var stripDurationMs = (o.stripDurationMs != null && isFinite(Number(o.stripDurationMs)) && Number(o.stripDurationMs) > 0)
    ? Number(o.stripDurationMs) : core.STRIP_AUTO_HIDE_MS;
  var stripWindow = null;
  var stripLoaded = false;
  var stripReady = false;
  var strip = {
    current: null,
    queue: [],
    visible: false,
    hoverPaused: false,
    timer: null,
    timerDueAt: 0,
    remainingMs: stripDurationMs,
    presented: false,
    presentedId: '',
    placement: '',
    layout: null,
    lastLayoutSig: '',
    focusableOption: false,
    shownCount: 0,
    autoHideCount: 0,
    closeCount: 0,
    openCount: 0,
    openFolderCount: 0,
    hoverPauseCount: 0,
    lastAction: '',
    lastActionAt: 0,
    lastDismissReason: '',
    lastOpenResult: null,
    stateRev: 0
  };
  /* 真正退出（app.quit() / 托盘退出 / 更新重启）时放行 close；Alt+F4 / 任务栏关闭只收起面板保留悬浮球。 */
  var quitting = false;
  if (app && typeof app.on === 'function') {
    app.on('before-quit', function () { quitting = true; });
  }

  function getWorkAreas() {
    try {
      if (typeof o.getWorkAreas === 'function') return o.getWorkAreas();
      if (!screen || typeof screen.getAllDisplays !== 'function') return [];
      return screen.getAllDisplays().map(function (d) {
        var wa = d.workArea || d.bounds || {};
        return { x: wa.x, y: wa.y, width: wa.width, height: wa.height };
      });
    } catch (e) { return []; }
  }
  function getPrimaryWorkArea() {
    try {
      if (typeof o.getPrimaryWorkArea === 'function') return o.getPrimaryWorkArea();
      if (!screen || typeof screen.getPrimaryDisplay !== 'function') return null;
      var d = screen.getPrimaryDisplay();
      var wa = d && (d.workArea || d.bounds);
      return wa ? { x: wa.x, y: wa.y, width: wa.width, height: wa.height } : null;
    } catch (e) { return null; }
  }
  function currentMode() {
    return state.panelOpen ? 'open' : 'closed';
  }
  function persistBallPos(pos) {
    if (!pos || typeof o.saveBallPos !== 'function') return;
    try { o.saveBallPos({ x: Math.round(pos.x), y: Math.round(pos.y) }); } catch (e) { logWarn('[quicknote] 保存球位置失败：' + (e && e.message || e)); }
  }
  function readBallPos() {
    try {
      var p = typeof o.readBallPos === 'function' ? o.readBallPos() : null;
      if (p && isFinite(Number(p.x)) && isFinite(Number(p.y))) return { x: Math.round(Number(p.x)), y: Math.round(Number(p.y)) };
    } catch (e) {}
    return null;
  }
  function currentOpenDocs() {
    try { return statusWatcher ? statusWatcher.getOpenDocs() : []; } catch (e) { return []; }
  }
  function normalizeFocusForDocs(docs) {
    if (state.focusMode !== 'pinned' || !state.pinnedDocKey) return;
    for (var i = 0; i < (docs || []).length; i++) {
      var d = docs[i];
      if (d && (d.docKey === state.pinnedDocKey || core.openDocKey(d) === state.pinnedDocKey)) return;
    }
    // 固定的工程已关闭/心跳过期：自动回到跟随活动工程
    state.focusMode = 'follow';
    state.pinnedDocKey = '';
  }
  function safeBuildBase() {
    try {
      if (typeof o.buildSnapshot === 'function') {
        var docs = currentOpenDocs();
        normalizeFocusForDocs(docs);
        var base = o.buildSnapshot(statusWatcher ? statusWatcher.getEffective() : null, {
          openDocs: docs,
          focusMode: state.focusMode,
          pinnedDocKey: state.pinnedDocKey
        });
        if (base && typeof base === 'object') return base;
      }
    } catch (e) {
      logWarn('[quicknote] 组装快照失败：' + (e && e.message || e));
    }
    if (state.base) return state.base;
    return {
      active: null, projects: [], totalProjects: 0, engineering: [], quickOpen: [],
      recentNotes: [], recentOutputs: [], openDocs: [], focusedDoc: null, focusedOpen: { status: 'none' },
      focusMode: 'follow', pinnedDocKey: '', focusProject: null, contentProject: null, outsideSave: null,
      currentOpen: { status: 'none' }, defaultTargetRelPath: '',
      appearance: { theme: 'light', accent: 'jade', fontSize: 'standard', density: 'standard', fontFamily: 'default', motion: 'standard', ballStyle: 'helper', showBall: true },
      path: '', root: ''
    };
  }
  function computeLayoutFor(basePos) {
    var rawPos = basePos || state.ballPos;
    var layout = core.computeLayout({
      ballPos: rawPos || undefined,
      mode: currentMode(),
      workAreas: getWorkAreas(),
      primaryWorkArea: getPrimaryWorkArea()
    });
    if (!state.ballPos) {
      state.ballPos = layout.ballPos;
    } else if (state.ballPos.x !== layout.ballPos.x || state.ballPos.y !== layout.ballPos.y) {
      // 显示器变化 / 越界时夹回可见区域并记住
      state.ballPos = layout.ballPos;
      if (state.hadStoredPos) persistBallPos(layout.ballPos);
    }
    return layout;
  }
  function makeClient(base) {
    var layout = computeLayoutFor();
    var client = Object.assign({}, base, {
      panelOpen: !!state.panelOpen,
      windowMode: layout.mode,
      layout: layout,
      platform: process.platform
    });
    return { base: base, layout: layout, client: client, sig: JSON.stringify([base, state.panelOpen, layout]) };
  }
  /* ---------------- 任务栏隐藏 / 「显示悬浮球」 ---------------- */
  /* 兜底：Windows 上 Explorer 可能在窗口 show / focus / 改 bounds 后把任务栏按钮加回来
   * （skipTaskbar 走 ITaskbarList::DeleteTab，且受系统版本影响）。窗口用 type:'toolbar' 获得 WS_EX_TOOLWINDOW
   * 本身就不会进任务栏 / Alt+Tab / 窗口预览；这里在每个显示/激活/改尺寸节点再调用一次 setSkipTaskbar(true)。 */
  function applySkipTaskbar(win) {
    if (!win || win.isDestroyed()) return false;
    try {
      win.setSkipTaskbar(true);
      state.skipTaskbarApplied += 1;
      state.lastSkipTaskbarAt = Date.now();
      return true;
    } catch (e) { return false; }
  }
  function isBallVisibleWanted() {
    var base = state.base;
    if (!base) {
      try { base = safeBuildBase(); } catch (e) { base = null; }
    }
    var a = base && base.appearance;
    return !(a && a.showBall === false);
  }
  /* 「显示悬浮球」开关（config.ui.showBall）：
   *  - 关闭：面板收起态隐藏整个球窗口（不显示球、不响应点击）；面板展开态窗口保持显示（快捷键仍可唤起 / 收起面板），
   *    渲染层按 appearance.showBall=false 用 CSS 隐藏球本身，面板收起后窗口隐藏、不显示球；
   *  - 开启：恢复显示球窗口，位置沿用记忆位置（state.ballPos 不重置）。 */
  function syncWindowVisibility() {
    if (!ballWindow || ballWindow.isDestroyed() || !ballReady || destroyed) return;
    var win = ballWindow;
    if (state.panelOpen) {
      if (!win.isVisible()) {
        try { win.show(); win.focus(); } catch (e) {}
        applySkipTaskbar(win);
      }
      return;
    }
    if (isBallVisibleWanted()) {
      if (!win.isVisible()) {
        try { win.showInactive(); } catch (e) {}
        applySkipTaskbar(win);
      }
    } else if (win.isVisible()) {
      try { win.hide(); } catch (e) {}
    }
  }
  function applyWindowBounds(rect) {
    if (!ballWindow || ballWindow.isDestroyed()) return false;
    try {
      var cur = ballWindow.getBounds();
      if (cur.x === rect.x && cur.y === rect.y && cur.width === rect.width && cur.height === rect.height) return false;
      ballWindow.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, false);
      applySkipTaskbar(ballWindow);
      return true;
    } catch (e) { logWarn('[quicknote] 设置球窗口位置失败：' + (e && e.message || e)); return false; }
  }
  function sendState(client) {
    if (!ballWindow || ballWindow.isDestroyed() || !ballLoaded) return;
    try { ballWindow.webContents.send('quicknote:state', client); } catch (e) {}
  }
  function stampRev(built) {
    state.rev += 1;
    built.client.rev = state.rev;
    return built;
  }
  function sameBounds(a, b) {
    return !!(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
  }
  function syncApplyClient(client) {
    if (!ballWindow || ballWindow.isDestroyed() || !ballLoaded) return Promise.resolve(false);
    try {
      var code = 'window.__qnSyncApply ? window.__qnSyncApply(' + JSON.stringify(client) + ') : false;';
      return Promise.resolve(ballWindow.webContents.executeJavaScript(code, true))
        .then(function (v) { return !!v; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function endBallTransition() {
    if (!ballWindow || ballWindow.isDestroyed() || !ballLoaded) return Promise.resolve(false);
    try {
      return Promise.resolve(ballWindow.webContents.executeJavaScript('window.__qnEndTransition ? window.__qnEndTransition() : true;', true))
        .then(function () { return true; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function flushPendingBounds() {
    if (!state.pendingBounds) return Promise.resolve(state.clientState);
    return state.pendingBounds.then(function () {
      return state.pendingBounds ? flushPendingBounds() : state.clientState;
    }, function () {
      return state.pendingBounds ? flushPendingBounds() : state.clientState;
    });
  }
  /* RC44 防闪跳：改 bounds 前先在渲染层同步应用新状态（is-switching 隐藏内容并禁用过渡），
   * 待原生窗口尺寸/位置到位后再结束切换、淡入新界面；关闭时不会先缩回小窗而残留旧面板内容。
   * 多个提交按队列串行；被更新提交取代的旧过渡跳过 bounds 修改。 */
  function performBoundsTransition(client, rect, rev, shouldSend, sig) {
    return new Promise(function (resolve) {
      if (destroyed || !ballWindow || ballWindow.isDestroyed() || !ballLoaded) {
        if (state.clientState === client && rect && ballWindow && !ballWindow.isDestroyed()) applyWindowBounds(rect);
        if (shouldSend || sig !== state.sentSig) { state.sentSig = sig; sendState(client); }
        syncWindowVisibility();
        positionStripWindow(true);
        resolve(false);
        return;
      }
      if (state.clientState !== client) { resolve(false); return; }
      state.switching = true;
      state.syncRev = rev;
      state.boundsSyncCount += 1;
      syncApplyClient(client).then(function (ok) {
        if (destroyed || !ballWindow || ballWindow.isDestroyed()) { state.switching = false; resolve(false); return; }
        if (state.clientState !== client) { resolve(false); return; }
        if (!ok) {
          state.syncFallbackCount += 1;
          sendState(client);
        } else {
          /* 通知 onState 监听者（渲染层内部 applyState 按同 rev+JSON 去重不重复应用/重绘） */
          sendState(client);
        }
        state.sentSig = sig;
        if (rect) applyWindowBounds(rect);
        syncWindowVisibility();
        endBallTransition().then(function () {
          state.switching = false;
          positionStripWindow(true);
          resolve(true);
        }, function () {
          state.switching = false;
          positionStripWindow(true);
          resolve(true);
        });
      });
    });
  }
  function commit(built, force, applyBounds) {
    stampRev(built);
    state.clientState = built.client;
    adoptNewOutputs(built.base);
    var needSend = !!(force || built.sig !== state.sentSig);
    var wantBounds = applyBounds !== false;
    var targetRect = built.layout.window;
    var current = null;
    try { current = ballWindow && !ballWindow.isDestroyed() ? ballWindow.getBounds() : null; } catch (e) { current = null; }
    var boundsDiffer = !!(wantBounds && current && !sameBounds(current, targetRect));
    var useTransition = !!(wantBounds && ballLoaded && !destroyed && ballWindow && !ballWindow.isDestroyed() && (boundsDiffer || state.switching || state.pendingBounds));
    if (useTransition) {
      state.transitionCount += 1;
      var client = built.client, rev = client.rev, sig = built.sig;
      var run = function () { return performBoundsTransition(client, targetRect, rev, needSend, sig); };
      var prev = state.pendingBounds || Promise.resolve();
      var p = prev.then(run, run);
      state.pendingBounds = p;
      p.then(function () {
        if (state.pendingBounds === p) state.pendingBounds = null;
        if (!destroyed) positionStripWindow(true);
      }, function () {
        if (state.pendingBounds === p) state.pendingBounds = null;
      });
      return client;
    }
    if (wantBounds) applyWindowBounds(targetRect);
    if (needSend) {
      state.sentSig = built.sig;
      sendState(built.client);
    }
    syncWindowVisibility();
    positionStripWindow(true);
    return built.client;
  }
  function refresh(force) {
    if (destroyed) return state.clientState;
    var base = safeBuildBase();
    state.base = base;
    if (drag) {
      /* RC44：拖拽中刷新仍立即消费新产出（只入队一次并从 base 剥离），松手 commit 不再重放 */
      adoptNewOutputs(base);
      state.baseDirty = true;
      return state.clientState;
    }
    var built = makeClient(base);
    return commit(built, !!force, true);
  }
  function openPanel() {
    if (destroyed || !ballWindow || ballWindow.isDestroyed()) return Promise.resolve(state.clientState);
    if (state.panelOpen) {
      try { ballWindow.show(); ballWindow.focus(); } catch (e) {}
      applySkipTaskbar(ballWindow);
      refresh(true);
      return flushPendingBounds().then(function () { return state.clientState; });
    }
    state.panelOpen = true;
    try {
      /* 同步 apply 阶段就会聚焦 textarea；先确保窗口可聚焦（隐藏窗口透明无内容，不会闪出旧面板） */
      if (!ballWindow.isVisible()) ballWindow.show();
      ballWindow.focus();
    } catch (e) {}
    var base = safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    commit(built, true, true);
    return flushPendingBounds().then(function () {
      if (destroyed || !ballWindow || ballWindow.isDestroyed()) return state.clientState;
      if (state.panelOpen) {
        try { ballWindow.show(); ballWindow.focus(); } catch (e) {}
        applySkipTaskbar(ballWindow);
      }
      return state.clientState;
    });
  }
  function closePanel() {
    if (destroyed) return Promise.resolve(state.clientState);
    if (!state.panelOpen) {
      refresh(false);
      return flushPendingBounds().then(function () { return state.clientState; });
    }
    state.panelOpen = false;
    var base = state.base || safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    commit(built, true, true);
    return flushPendingBounds().then(function () { return state.clientState; });
  }
  function togglePanel() {
    if (destroyed) return Promise.resolve(state.clientState);
    if (state.panelOpen) return closePanel();
    return openPanel();
  }

  /* ---------------- 拖拽 ---------------- */
  function clampScreenPoint(payload) {
    var sx = Number(payload && payload.screenX);
    var sy = Number(payload && payload.screenY);
    if (!isFinite(sx) || !isFinite(sy)) return null;
    return { screenX: sx, screenY: sy };
  }
  function handleDragStart(event, payload) {
    if (destroyed || !ballWindow || ballWindow.isDestroyed()) return;
    if (event && event.sender && ballWindow && event.sender !== ballWindow.webContents) return;
    var pt = clampScreenPoint(payload);
    if (!pt) return;
    var b = ballWindow.getBounds();
    drag = {
      win: { x: b.x, y: b.y, width: b.width, height: b.height },
      ballPos: { x: state.ballPos.x, y: state.ballPos.y },
      screenX: pt.screenX,
      screenY: pt.screenY,
      lastDx: 0,
      lastDy: 0
    };
  }
  function handleDragMove(event, payload) {
    if (!drag || destroyed || !ballWindow || ballWindow.isDestroyed()) return;
    if (event && event.sender && event.sender !== ballWindow.webContents) return;
    var pt = clampScreenPoint(payload);
    if (!pt) return;
    var dx = pt.screenX - drag.screenX;
    var dy = pt.screenY - drag.screenY;
    drag.lastDx = dx;
    drag.lastDy = dy;
    try { ballWindow.setPosition(Math.round(drag.win.x + dx), Math.round(drag.win.y + dy), false); } catch (e) {}
    if (stripWindow && !stripWindow.isDestroyed() && strip.current && strip.visible) positionStripWindow(false);
  }
  function handleDragEnd(event, payload) {
    if (event && event.sender && ballWindow && !ballWindow.isDestroyed() && event.sender !== ballWindow.webContents) return state.clientState;
    var d = drag;
    drag = null;
    if (!d || destroyed || !ballWindow || ballWindow.isDestroyed()) return state.clientState;
    var pt = clampScreenPoint(payload);
    var dx = pt ? pt.screenX - d.screenX : d.lastDx;
    var dy = pt ? pt.screenY - d.screenY : d.lastDy;
    var candidate = { x: d.ballPos.x + dx, y: d.ballPos.y + dy };
    var layout = core.computeLayout({
      ballPos: candidate,
      mode: currentMode(),
      workAreas: getWorkAreas(),
      primaryWorkArea: getPrimaryWorkArea()
    });
    state.ballPos = layout.ballPos;
    state.hadStoredPos = true;
    persistBallPos(layout.ballPos);
    var base = state.base || safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    state.baseDirty = false;
    commit(built, true, true);
    return flushPendingBounds().then(function () { return state.clientState; });
  }

  /* ---------------- RC44 产出条（独立窗口 + 队列 + 悬停计时） ---------------- */
  function unreadOutputsFromState() {
    var cs = state.clientState;
    if (cs && Array.isArray(cs.unreadOutputs)) return cs.unreadOutputs;
    var b = state.base;
    if (b && Array.isArray(b.unreadOutputs)) return b.unreadOutputs;
    return [];
  }
  function unreadCountFromState() {
    return unreadOutputsFromState().length;
  }
  function stripItemId(row) {
    if (!row) return '';
    if (row.unreadId) return String(row.unreadId);
    if (row.outputId) return String(row.outputId);
    var proj = row.projectPath || row.projPath || '';
    var pkey = proj ? core.normPathKey(proj) : '';
    var ident = row.identity || row.key || row.outputKey || row.fullPath || row.relPath || row.fileName || '';
    return (pkey ? pkey + '|' : '') + String(ident || '');
  }
  function normalizeStripItem(row) {
    if (!row || typeof row !== 'object') return null;
    var id = stripItemId(row);
    if (!id) return null;
    var copy = Object.assign({}, row);
    copy.stripId = id;
    copy.unreadId = String(row.unreadId || id);
    copy.projectPath = row.projectPath || row.projPath || '';
    copy.missing = !!(row.missing || row.exists === false);
    return copy;
  }
  function currentBallPosForStrip() {
    if (drag) {
      return { x: Math.round(drag.ballPos.x + drag.lastDx), y: Math.round(drag.ballPos.y + drag.lastDy) };
    }
    if (state.ballPos) return { x: state.ballPos.x, y: state.ballPos.y };
    if (state.clientState && state.clientState.layout) return state.clientState.layout.ballPos;
    return undefined;
  }
  function currentPanelRectForStrip() {
    if (!state.panelOpen || !state.clientState || !state.clientState.layout) return null;
    var lay = state.clientState.layout;
    if (!lay.panel || !lay.window) return null;
    return {
      x: lay.window.x + lay.panel.left,
      y: lay.window.y + lay.panel.top,
      w: lay.panel.width,
      h: lay.panel.height
    };
  }
  function computeStripGeometry() {
    var layout = core.computeStripLayout({
      ballPos: currentBallPosForStrip(),
      workAreas: getWorkAreas(),
      primaryWorkArea: getPrimaryWorkArea(),
      panelOpen: !!state.panelOpen,
      panelRect: currentPanelRectForStrip()
    });
    strip.layout = layout;
    strip.placement = layout.placement;
    return layout;
  }
  function applyStripLayout(layout) {
    if (!stripWindow || stripWindow.isDestroyed() || !layout) return false;
    var rect = layout.window;
    try {
      var cur = stripWindow.getBounds();
      if (cur.x !== rect.x || cur.y !== rect.y || cur.width !== rect.width || cur.height !== rect.height) {
        stripWindow.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, false);
        applySkipTaskbar(stripWindow);
      }
    } catch (e) {}
    return true;
  }
  function stripAppearance() {
    if (state.clientState && state.clientState.appearance) return state.clientState.appearance;
    if (state.base && state.base.appearance) return state.base.appearance;
    return null;
  }
  function buildStripStatePayload() {
    var cur = strip.current;
    var layout = strip.layout;
    return {
      visible: !!(strip.visible && cur),
      item: cur ? Object.assign({}, cur) : null,
      queueCount: strip.queue.length,
      unreadCount: unreadCountFromState(),
      paused: !!strip.hoverPaused,
      durationMs: stripDurationMs,
      remainingMs: (strip.visible && cur) ? stripRemainingMs() : 0,
      placement: layout ? layout.placement : '',
      local: layout ? layout.local : null,
      appearance: stripAppearance(),
      rev: strip.stateRev
    };
  }
  function sendStripState() {
    if (!stripWindow || stripWindow.isDestroyed() || !stripLoaded) return;
    strip.stateRev += 1;
    var payload = buildStripStatePayload();
    try { stripWindow.webContents.send('quicknote:stripState', payload); } catch (e) {}
  }
  function clearStripTimer() {
    if (strip.timer) { try { clearTimeout(strip.timer); } catch (e) {} strip.timer = null; }
  }
  function stripRemainingMs() {
    if (!strip.current || !strip.visible) return 0;
    if (strip.hoverPaused) return Math.max(0, Math.round(strip.remainingMs));
    if (strip.timer) return Math.max(0, Math.round(strip.timerDueAt - Date.now()));
    return Math.max(0, Math.round(strip.remainingMs));
  }
  function scheduleStripTimer(ms) {
    clearStripTimer();
    if (!strip.current || !strip.visible || strip.hoverPaused || destroyed) return;
    var wait = Math.max(0, Math.round(Number(ms) || 0));
    strip.remainingMs = wait;
    strip.timerDueAt = Date.now() + wait;
    strip.timer = setTimeout(function () {
      strip.timer = null;
      if (destroyed || !strip.current || !strip.visible || strip.hoverPaused) return;
      strip.autoHideCount += 1;
      strip.lastAction = 'auto-hide';
      strip.lastActionAt = Date.now();
      dismissStripCurrent('auto');
    }, wait);
  }
  function layoutSigOf(layout) {
    if (!layout) return '';
    return layout.placement + '|' + layout.window.x + ',' + layout.window.y + ',' + layout.window.width + ',' + layout.window.height + '|' + layout.card.w + ',' + layout.card.h;
  }
  function positionStripWindow(forceSend) {
    if (!stripWindow || stripWindow.isDestroyed()) return null;
    var layout = computeStripGeometry();
    applyStripLayout(layout);
    if (strip.current && strip.visible) {
      var sig = layoutSigOf(layout);
      if (forceSend || sig !== strip.lastLayoutSig) {
        strip.lastLayoutSig = sig;
        sendStripState();
      }
    }
    return layout;
  }
  function createStripWindow() {
    if (stripWindow && !stripWindow.isDestroyed()) return stripWindow;
    if (destroyed || !BrowserWindow) return null;
    var htmlPath = o.stripHtmlPath || path.join(__dirname, 'renderer', 'quicknote-strip.html');
    var preloadPath = o.stripPreloadPath || path.join(__dirname, 'quicknote-strip-preload.js');
    var geom = computeStripGeometry();
    var win = new BrowserWindow({
      x: geom.window.x,
      y: geom.window.y,
      width: geom.window.width,
      height: geom.window.height,
      type: process.platform === 'darwin' ? undefined : 'toolbar',
      frame: false,
      thickFrame: false,
      transparent: true,
      backgroundColor: '#00000000',
      show: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: false,
      acceptFirstMouse: true,
      title: '项目规范助手 · 新产出',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false
      }
    });
    stripWindow = win;
    stripLoaded = false;
    stripReady = false;
    strip.focusableOption = false;
    try { win.setAlwaysOnTop(true, 'floating'); } catch (e) {}
    try { if (typeof win.setFocusable === 'function') win.setFocusable(false); } catch (e) {}
    applySkipTaskbar(win);
    try { if (typeof win.setMenu === 'function') win.setMenu(null); } catch (e) {}
    try { if (typeof win.setVisibleOnAllWorkspaces === 'function') win.setVisibleOnAllWorkspaces(false); } catch (e) {}
    win.webContents.on('console-message', function (_e, level, message, line, sourceId) {
      if (process.env.PST_CAPTURE_DIR) console.log('[quicknote-strip:' + level + '] ' + message + ' (' + sourceId + ':' + line + ')');
    });
    win.webContents.on('did-finish-load', function () {
      if (win.isDestroyed() || destroyed) return;
      stripLoaded = true;
      stripReady = true;
      if (strip.current && strip.visible) presentStripCurrent();
      else sendStripState();
    });
    win.once('ready-to-show', function () {
      if (win.isDestroyed() || destroyed) return;
      stripReady = true;
      if (strip.current && strip.visible && stripLoaded) presentStripCurrent();
    });
    win.on('show', function () { applySkipTaskbar(win); });
    win.on('close', function (e) {
      if (destroyed || quitting) return;
      e.preventDefault();
      if (strip.current) {
        strip.closeCount += 1;
        strip.lastAction = 'window-close';
        strip.lastActionAt = Date.now();
        dismissStripCurrent('window-close');
      }
    });
    win.on('closed', function () {
      if (stripWindow === win) {
        stripWindow = null;
        stripLoaded = false;
        stripReady = false;
        clearStripTimer();
        strip.current = null;
        strip.queue = [];
        strip.visible = false;
        strip.presented = false;
        strip.presentedId = '';
      }
    });
    try { win.loadFile(htmlPath); } catch (e) {}
    return win;
  }
  function presentStripCurrent() {
    if (destroyed || !stripWindow || stripWindow.isDestroyed() || !stripLoaded || !strip.current || !strip.visible) return;
    if (strip.presented && strip.presentedId === strip.current.stripId) return;
    strip.presented = true;
    strip.presentedId = strip.current.stripId;
    var layout = computeStripGeometry();
    applyStripLayout(layout);
    try { if (!stripWindow.isVisible()) stripWindow.showInactive(); } catch (e) {}
    applySkipTaskbar(stripWindow);
    strip.shownCount += 1;
    strip.hoverPaused = false;
    strip.remainingMs = stripDurationMs;
    strip.lastLayoutSig = layoutSigOf(layout);
    sendStripState();
    scheduleStripTimer(stripDurationMs);
  }
  function activateStripItem(item, source) {
    strip.current = item;
    strip.visible = true;
    strip.hoverPaused = false;
    strip.presented = false;
    strip.presentedId = '';
    strip.remainingMs = stripDurationMs;
    strip.lastAction = source || 'show';
    strip.lastActionAt = Date.now();
    var win = createStripWindow();
    if (!win) {
      strip.current = null;
      strip.visible = false;
      return;
    }
    var layout = computeStripGeometry();
    applyStripLayout(layout);
    if (stripLoaded) presentStripCurrent();
    else clearStripTimer();
  }
  function hideStripWindow(keepQueue) {
    clearStripTimer();
    strip.current = null;
    strip.visible = false;
    strip.hoverPaused = false;
    strip.remainingMs = stripDurationMs;
    strip.presented = false;
    strip.presentedId = '';
    strip.lastLayoutSig = '';
    if (!keepQueue) strip.queue = [];
    if (stripWindow && !stripWindow.isDestroyed() && stripWindow.isVisible()) {
      try { stripWindow.hide(); } catch (e) {}
    }
    sendStripState();
  }
  function dismissStripCurrent(reason) {
    if (!strip.current) {
      if (strip.visible) hideStripWindow(false);
      return;
    }
    clearStripTimer();
    strip.lastDismissReason = String(reason || '');
    strip.current = null;
    strip.visible = false;
    strip.hoverPaused = false;
    strip.presented = false;
    strip.presentedId = '';
    strip.lastLayoutSig = '';
    if (strip.queue.length) {
      var next = strip.queue.shift();
      activateStripItem(next, 'show-next');
      return;
    }
    hideStripWindow(true);
  }
  function enqueueNewOutputs(rows) {
    if (!Array.isArray(rows) || !rows.length || destroyed) return 0;
    var added = 0;
    for (var i = 0; i < rows.length; i++) {
      var item = normalizeStripItem(rows[i]);
      if (!item) continue;
      if (strip.current && strip.current.stripId === item.stripId) continue;
      var dup = false;
      for (var j = 0; j < strip.queue.length; j++) {
        if (strip.queue[j].stripId === item.stripId) { dup = true; break; }
      }
      if (dup) continue;
      if (strip.current && strip.visible) {
        strip.queue.push(item);
      } else {
        activateStripItem(item, 'show');
      }
      added += 1;
    }
    return added;
  }
  /* RC44：newOutputs 是一次性增量——消费时立即从 base 剥离（client 快照仍保留本次观测的 newOutputs），
   * 这样 closePanel / handleDragEnd 用 state.base 重建客户端提交时不会再次弹出已收起/已关闭的产出条。 */
  function adoptNewOutputs(base) {
    if (!base || !Array.isArray(base.newOutputs) || !base.newOutputs.length) return 0;
    var rows = base.newOutputs;
    base.newOutputs = [];
    return enqueueNewOutputs(rows);
  }
  function pruneStripByIds(ids) {
    var idSet = {};
    for (var i = 0; i < (ids || []).length; i++) if (ids[i]) idSet[String(ids[i])] = true;
    if (!Object.keys(idSet).length) return false;
    var removedCurrent = !!(strip.current && (idSet[strip.current.unreadId] || idSet[strip.current.stripId]));
    strip.queue = strip.queue.filter(function (q) { return !(idSet[q.unreadId] || idSet[q.stripId]); });
    if (removedCurrent) {
      clearStripTimer();
      strip.current = null;
      strip.visible = false;
      strip.hoverPaused = false;
      strip.presented = false;
      strip.presentedId = '';
      strip.lastLayoutSig = '';
      if (strip.queue.length) {
        var next = strip.queue.shift();
        activateStripItem(next, 'show-next');
      } else {
        hideStripWindow(true);
      }
      return true;
    }
    if (strip.visible) sendStripState();
    return false;
  }
  function markOutputsReadFromUi(payload) {
    if (destroyed) return { ok: false, error: '控制器已销毁' };
    var removed = [];
    try {
      if (typeof o.markOutputsRead === 'function') removed = o.markOutputsRead(payload || {}) || [];
    } catch (e) { removed = []; }
    var ids = [];
    for (var i = 0; i < removed.length; i++) {
      var r = removed[i];
      ids.push(String((r && (r.id || r.unreadId || (r.row && r.row.unreadId))) || ''));
    }
    if (ids.length) {
      pruneStripByIds(ids);
      refresh(true);
    }
    return {
      ok: true,
      cleared: removed.length,
      clearedIds: ids,
      unreadCount: unreadCountFromState(),
      state: state.clientState
    };
  }
  function handleStripHover(payload) {
    var h = payload === true || !!(payload && payload.hovering === true);
    if (!strip.current || !strip.visible) {
      strip.hoverPaused = false;
      return { ok: true, paused: false, remainingMs: 0 };
    }
    if (h === strip.hoverPaused) return { ok: true, paused: strip.hoverPaused, remainingMs: stripRemainingMs() };
    if (h) {
      strip.remainingMs = stripRemainingMs();
      clearStripTimer();
      strip.hoverPaused = true;
      strip.hoverPauseCount += 1;
      strip.lastAction = 'hover-pause';
      strip.lastActionAt = Date.now();
    } else {
      strip.hoverPaused = false;
      strip.lastAction = 'hover-resume';
      strip.lastActionAt = Date.now();
      scheduleStripTimer(strip.remainingMs);
    }
    sendStripState();
    return { ok: true, paused: strip.hoverPaused, remainingMs: stripRemainingMs() };
  }
  function handleStripDismiss() {
    if (!strip.current) {
      hideStripWindow(true);
      return { ok: true, dismissed: false, state: state.clientState };
    }
    strip.closeCount += 1;
    strip.lastAction = 'dismiss';
    strip.lastActionAt = Date.now();
    dismissStripCurrent('close');
    return { ok: true, dismissed: true, state: state.clientState };
  }
  function stripOpenCurrent(action) {
    var act = action === 'folder' ? 'folder' : 'file';
    var item = strip.current;
    if (!item) return Promise.resolve({ ok: false, error: '没有待打开的产出' });
    if (item.missing) return Promise.resolve({ ok: false, error: '产出文件不存在' });
    var payload = {
      projectPath: item.projectPath || item.projPath || '',
      fullPath: item.fullPath || '',
      relPath: item.relPath || '',
      kind: item.kind || (item.typeKey === 'sequence' ? 'sequence' : 'file'),
      first: item.first || '',
      prefix: item.prefix || ''
    };
    var fn = act === 'folder' ? o.openOutputFolder : o.openOutput;
    var p;
    if (typeof fn !== 'function') p = Promise.resolve({ ok: false, error: '打开功能不可用' });
    else {
      try { p = Promise.resolve(fn(payload)); }
      catch (e) { p = Promise.resolve({ ok: false, error: String(e && e.message || e) }); }
    }
    return p.then(function (res) {
      var ok = !!(res && res.ok !== false && !res.error);
      strip.lastOpenResult = { ok: ok, action: act, error: (res && res.error) || '', at: Date.now(), fullPath: payload.fullPath || '' };
      if (!ok) {
        strip.lastAction = 'open-failed';
        strip.lastActionAt = Date.now();
        sendStripState();
        return { ok: false, error: (res && res.error) || '打开产出失败', state: state.clientState };
      }
      strip.openCount += 1;
      if (act === 'folder') strip.openFolderCount += 1;
      strip.lastAction = act === 'folder' ? 'open-folder' : 'open-file';
      strip.lastActionAt = Date.now();
      var id = item.unreadId || item.stripId;
      var removed = [];
      try {
        if (typeof o.markOutputsRead === 'function') removed = o.markOutputsRead({ ids: [id], reason: 'open-' + act }) || [];
      } catch (e) { removed = []; }
      if (removed && removed.length) {
        pruneStripByIds([id]);
        refresh(true);
      } else if (strip.current === item) {
        dismissStripCurrent('open');
      }
      return { ok: true, action: act, state: state.clientState };
    });
  }
  function destroyStripWindow() {
    clearStripTimer();
    if (stripWindow && !stripWindow.isDestroyed()) { try { stripWindow.destroy(); } catch (e) {} }
    stripWindow = null;
    stripLoaded = false;
    stripReady = false;
    strip.current = null;
    strip.queue = [];
    strip.visible = false;
    strip.hoverPaused = false;
    strip.layout = null;
  }
  function getStripDebug() {
    var wb = null, vis = null, foc = null, focusable = null;
    if (stripWindow && !stripWindow.isDestroyed()) {
      try { wb = stripWindow.getBounds(); } catch (e) {}
      try { vis = stripWindow.isVisible(); } catch (e) {}
      try { foc = stripWindow.isFocused(); } catch (e) {}
      try { focusable = typeof stripWindow.isFocusable === 'function' ? stripWindow.isFocusable() : false; } catch (e) { focusable = false; }
    }
    var layout = strip.layout;
    return {
      exists: !!(stripWindow && !stripWindow.isDestroyed()),
      loaded: stripLoaded,
      ready: stripReady,
      focusable: focusable,
      visible: !!(strip.visible && strip.current),
      windowVisible: vis === true,
      windowFocused: foc === true,
      windowBounds: wb,
      item: strip.current ? {
        stripId: strip.current.stripId,
        unreadId: strip.current.unreadId,
        fileName: strip.current.fileName || strip.current.name || '',
        fullPath: strip.current.fullPath || '',
        kind: strip.current.kind || 'file',
        typeKey: strip.current.typeKey || '',
        missing: !!strip.current.missing
      } : null,
      queue: strip.queue.map(function (q) { return { stripId: q.stripId, unreadId: q.unreadId, fileName: q.fileName || q.name || '' }; }),
      queueCount: strip.queue.length,
      hoverPaused: !!strip.hoverPaused,
      timerActive: !!strip.timer,
      timerDueAt: strip.timerDueAt,
      remainingMs: stripRemainingMs(),
      durationMs: stripDurationMs,
      placement: layout ? layout.placement : '',
      layout: layout,
      shownCount: strip.shownCount,
      autoHideCount: strip.autoHideCount,
      closeCount: strip.closeCount,
      openCount: strip.openCount,
      openFolderCount: strip.openFolderCount,
      hoverPauseCount: strip.hoverPauseCount,
      lastAction: strip.lastAction,
      lastActionAt: strip.lastActionAt,
      lastDismissReason: strip.lastDismissReason,
      lastOpenResult: strip.lastOpenResult,
      stateRev: strip.stateRev
    };
  }
  function getUnreadDebug() {
    var list = unreadOutputsFromState();
    return {
      count: list.length,
      ids: list.map(function (r) { return String(r.unreadId || r.outputId || ''); }).filter(Boolean),
      items: list.map(function (r) {
        return {
          unreadId: String(r.unreadId || r.outputId || ''),
          fileName: r.fileName || r.name || '',
          fullPath: r.fullPath || '',
          kind: r.kind || 'file',
          projectPath: r.projectPath || ''
        };
      })
    };
  }

  /* ---------------- 插件上报状态监听 ---------------- */
  function statusDir() {
    if (o.statusDir) return o.statusDir;
    return openEng.statusDirFor(app, process.env);
  }
  function createWatcher() {
    statusWatcher = openEng.createEngineeringStatusWatcher({
      dir: statusDir(),
      now: o.now,
      ttlMs: o.statusTtlMs,
      pollMs: o.statusPollMs,
      logger: function (msg) { logWarn(msg); },
      onChange: function () {
        if (destroyed || !initialized) return;
        refresh(true);
      }
    });
    statusWatcher.start();
  }

  /* ---------------- IPC ---------------- */
  function isBallSender(event) {
    try { return !!(event && ballWindow && !ballWindow.isDestroyed() && event.sender === ballWindow.webContents); } catch (e) { return false; }
  }
  function registerIpc() {
    if (ipcRegistered) return;
    ipcRegistered = true;
    ipcMain.handle('quicknote:getState', function () {
      if (!state.clientState) refresh(false);
      return state.clientState;
    });
    ipcMain.handle('quicknote:togglePanel', function () { return togglePanel(); });
    ipcMain.handle('quicknote:openPanel', function () { return openPanel(); });
    ipcMain.handle('quicknote:closePanel', function () { return closePanel(); });
    ipcMain.handle('quicknote:dragEnd', function (e, payload) { return handleDragEnd(e, payload); });
    ipcMain.on('quicknote:dragStart', function (e, payload) { handleDragStart(e, payload); });
    ipcMain.on('quicknote:dragMove', function (e, payload) { handleDragMove(e, payload); });
    ipcMain.handle('quicknote:focusDoc', function (_e, payload) {
      try {
        var key = typeof payload === 'string' ? payload : (payload && payload.docKey ? String(payload.docKey) : '');
        if (!key) return { ok: false, error: '缺少工程标识' };
        var docs = currentOpenDocs();
        var found = false;
        for (var i = 0; i < docs.length; i++) {
          var d = docs[i];
          if (d && ((d.docKey && d.docKey === key) || core.openDocKey(d) === key)) { found = true; break; }
        }
        if (!found) return { ok: false, error: '该工程已关闭或未打开' };
        state.focusMode = 'pinned';
        state.pinnedDocKey = key;
        return { ok: true, state: refresh(true) };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    });
    ipcMain.handle('quicknote:followFocus', function () {
      try {
        state.focusMode = 'follow';
        state.pinnedDocKey = '';
        return { ok: true, state: refresh(true) };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    });
    /* RC44：未读清除（打开产出 / 查看最近产出页签 / 测试）与产出条窗口 IPC */
    ipcMain.handle('quicknote:markOutputsRead', function (_e, payload) {
      try { return markOutputsReadFromUi(payload || {}); }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    });
    ipcMain.handle('quicknote:stripGetState', function () {
      return buildStripStatePayload();
    });
    ipcMain.handle('quicknote:stripOpen', function (_e, payload) {
      try {
        var action = typeof payload === 'string' ? payload : (payload && payload.action);
        return stripOpenCurrent(action || 'file');
      } catch (e) {
        return Promise.resolve({ ok: false, error: String(e && e.message || e) });
      }
    });
    ipcMain.handle('quicknote:stripDismiss', function () {
      try { return handleStripDismiss(); }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    });
    ipcMain.handle('quicknote:stripHover', function (_e, payload) {
      try { return handleStripHover(payload); }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    });
  }

  /* ---------------- 窗口 ---------------- */
  function createBallWindow() {
    var saved = readBallPos();
    state.hadStoredPos = !!saved;
    var initLayout = core.computeLayout({
      ballPos: saved || undefined,
      mode: 'closed',
      workAreas: getWorkAreas(),
      primaryWorkArea: getPrimaryWorkArea()
    });
    state.ballPos = initLayout.ballPos;
    if (saved && (saved.x !== initLayout.ballPos.x || saved.y !== initLayout.ballPos.y)) persistBallPos(initLayout.ballPos);
    var htmlPath = o.htmlPath || path.join(__dirname, 'renderer', 'quicknote.html');
    var preloadPath = o.preloadPath || path.join(__dirname, 'quicknote-preload.js');
    var win = new BrowserWindow({
      x: initLayout.window.x,
      y: initLayout.window.y,
      width: initLayout.window.width,
      height: initLayout.window.height,
      // RC36：任务栏 / Alt+Tab 根因修复 —— Windows 用 WS_EX_TOOLWINDOW（tool window）从窗口样式层面保证
      // 永不进入任务栏与窗口预览；Electron 的 skipTaskbar 仅靠 ITaskbarList::DeleteTab，在 show/focus 后
      // 可能被 Explorer 重新加回（尤其 Win11）。下方 show/focus/bounds 后仍会重新 setSkipTaskbar(true) 兜底。
      type: process.platform === 'darwin' ? undefined : 'toolbar',
      frame: false,
      thickFrame: false,
      transparent: true,
      backgroundColor: '#00000000',
      show: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: true,
      acceptFirstMouse: true,
      title: '项目规范助手 · 速记',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false
      }
    });
    ballWindow = win;
    ballLoaded = false;
    ballReady = false;
    try { win.setAlwaysOnTop(true, 'floating'); } catch (e) {}
    applySkipTaskbar(win);
    try { if (typeof win.setMenu === 'function') win.setMenu(null); } catch (e) {}
    try { if (typeof win.setVisibleOnAllWorkspaces === 'function') win.setVisibleOnAllWorkspaces(false); } catch (e) {}
    try { win.setBounds(initLayout.window, false); } catch (e) {}
    win.webContents.on('console-message', function (_e, level, message, line, sourceId) {
      if (process.env.PST_CAPTURE_DIR) console.log('[quicknote-renderer:' + level + '] ' + message + ' (' + sourceId + ':' + line + ')');
    });
    win.webContents.on('did-finish-load', function () {
      ballLoaded = true;
      if (state.clientState) sendState(state.clientState);
    });
    win.once('ready-to-show', function () {
      if (win.isDestroyed() || destroyed) return;
      ballReady = true;
      if (isBallVisibleWanted()) {
        try { win.showInactive(); } catch (e) {}
        applySkipTaskbar(win);
      } else {
        // 「显示悬浮球」关闭：启动时不显示球窗口（快捷键唤起面板时再显示）
        try { win.hide(); } catch (e) {}
      }
    });
    /* show / focus 事件里再应用一次 setSkipTaskbar(true)（同步 + 下一轮事件循环），防止任务栏按钮被重新加回。 */
    win.on('show', function () {
      applySkipTaskbar(win);
      setTimeout(function () { if (!destroyed && !win.isDestroyed()) applySkipTaskbar(win); }, 0);
    });
    win.on('focus', function () {
      applySkipTaskbar(win);
    });
    /* Alt+F4 / 任务栏关闭兜底：不销毁球窗口（避免 ballWindow 永久为 null 导致悬浮球消失），
     * 只收起面板并保留悬浮球；真正退出（before-quit / destroy / 系统注销）才放行。 */
    win.on('close', function (e) {
      if (destroyed || quitting) return;
      e.preventDefault();
      state.closePrevented += 1;
      if (state.panelOpen) {
        try { closePanel(); } catch (err) {}
      }
    });
    win.on('session-end', function () {
      quitting = true;
      if (ballWindow && !ballWindow.isDestroyed()) {
        try { ballWindow.destroy(); } catch (e) {}
      }
    });
    win.on('blur', function () {
      if (drag) return;
      if (state.panelOpen) {
        // 自动化回归在共享桌面上运行，其他窗口/测试进程抢焦点不应打断面板交互断言；
        // 仅当回归运行器显式设置该环境变量时跳过 blur 自动收起，正常运行逻辑不变。
        if (process.env.PST_QUICKNOTE_REG && process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR === '1') return;
        closePanel();
      }
    });
    win.on('closed', function () {
      if (ballWindow === win) ballWindow = null;
      ballLoaded = false;
      ballReady = false;
    });
    win.loadFile(htmlPath);
    return win;
  }

  function init() {
    if (initialized || destroyed) return getDebugState();
    if (!app || !BrowserWindow) return getDebugState();
    registerIpc();
    initialized = true;
    createBallWindow();
    createWatcher();
    refresh(true);
    return getDebugState();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try { if (statusWatcher) statusWatcher.close(); } catch (e) {}
    statusWatcher = null;
    try { destroyStripWindow(); } catch (e) {}
    try { if (ballWindow && !ballWindow.isDestroyed()) ballWindow.destroy(); } catch (e) {}
    ballWindow = null;
    ballLoaded = false;
    ballReady = false;
  }

  function getClientState() {
    if (!state.clientState) return refresh(false);
    return state.clientState;
  }

  function getDebugState() {
    var bounds = null;
    var visible = null;
    var focused = null;
    if (ballWindow && !ballWindow.isDestroyed()) {
      try { bounds = ballWindow.getBounds(); } catch (e) {}
      try { visible = ballWindow.isVisible(); } catch (e) {}
      try { focused = ballWindow.isFocused(); } catch (e) {}
    }
    var all = [];
    try { all = BrowserWindow.getAllWindows().map(function (w) { return w && !w.isDestroyed() ? { id: w.id, title: w.getTitle(), bounds: w.getBounds() } : null; }).filter(Boolean); } catch (e) {}
    var wantBall = isBallVisibleWanted();
    return {
      initialized: initialized,
      destroyed: destroyed,
      panelOpen: !!state.panelOpen,
      mode: currentMode(),
      ballPos: state.ballPos ? { x: state.ballPos.x, y: state.ballPos.y } : null,
      layout: state.clientState ? state.clientState.layout : null,
      windowBounds: bounds,
      windowVisible: visible,
      windowFocused: focused,
      windowCount: all.length,
      windows: all,
      statusDir: statusWatcher ? statusWatcher.getDir() : '',
      statusTtlMs: statusWatcher ? statusWatcher.getTtlMs() : 0,
      effectiveStatus: statusWatcher ? statusWatcher.getEffective() : null,
      openDocs: currentOpenDocs(),
      focusMode: state.focusMode,
      pinnedDocKey: state.pinnedDocKey,
      statusEntries: statusWatcher ? statusWatcher.getEntries() : [],
      watchingStatusDir: statusWatcher ? statusWatcher.isWatchingDir() : false,
      baseBuilt: !!state.base,
      // RC36：显示悬浮球 / 任务栏兜底 / 关闭兜底的可观测状态
      showBall: wantBall,
      ballShown: wantBall && visible === true,
      windowReady: ballReady,
      skipTaskbarApplied: state.skipTaskbarApplied,
      lastSkipTaskbarAt: state.lastSkipTaskbarAt,
      closePrevented: state.closePrevented,
      // RC44：未读 / 产出条 / 切换同步观测
      unread: getUnreadDebug(),
      strip: getStripDebug(),
      boundsSyncCount: state.boundsSyncCount,
      syncFallbackCount: state.syncFallbackCount,
      transitionCount: state.transitionCount,
      pendingBounds: !!state.pendingBounds,
      switching: !!state.switching
    };
  }

  return {
    init: init,
    destroy: destroy,
    refresh: refresh,
    getClientState: getClientState,
    /* RC39 反馈 G：主窗口读取悬浮球最近一次快照里的聚焦项目（不触发 refresh，避免与 buildState 递归） */
    getBaseSnapshot: function () { return state.base || null; },
    getDebugState: getDebugState,
    getBallWindow: function () { return ballWindow && !ballWindow.isDestroyed() ? ballWindow : null; },
    getStatusWatcher: function () { return statusWatcher; },
    openPanel: openPanel,
    closePanel: closePanel,
    togglePanel: togglePanel,
    openEngineeringStatus: statusDir,
    flushPendingBounds: flushPendingBounds,
    markOutputsRead: markOutputsReadFromUi,
    getStripDebug: getStripDebug,
    getStripWindow: function () { return stripWindow && !stripWindow.isDestroyed() ? stripWindow : null; },
    getUnreadOutputs: function () { return unreadOutputsFromState(); }
  };
}

module.exports = { createQuickNoteController: createQuickNoteController };
