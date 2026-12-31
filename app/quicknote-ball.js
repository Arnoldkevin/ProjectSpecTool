'use strict';

/* 悬浮速记球 + 面板 两窗口控制器（RC46）：
 *  - 球窗口：独立透明置顶无边框 108×108（60px 球 + 四边 24px 阴影留边），只承载悬浮球（focusable:false 不抢焦点，
 *    不占任务栏、不进 Alt+Tab / 窗口预览：type:'toolbar' → WS_EX_TOOLWINDOW，并在 show / 改 bounds 后重新 setSkipTaskbar 兜底）；
 *    关闭 / 展开 / 切页签 / 进详情 / 改面板尺寸都不移动球窗口（只有用户拖拽、显示器/DPI/工作区变化、越界夹取才改球窗口位置）；
 *  - 面板窗口：独立透明置顶无边框窗口（focusable:true），承载面板可视区 + 阴影留边；相对球可视边定位（左/右展开、空间不足自动换边、
 *    工作区夹取），打开时获得键盘焦点，失焦 / Esc / 点面板外 / 点球收起；面板窗口在打开时显示并置于球窗口之下（球始终在面板之上）；
 *  - 点击 / 全局快捷键 toggle 同一面板实例；Alt+F4 / 窗口关闭只收起面板（不销毁窗口，可真正退出）；
 *  - 拖拽与点击区分（由球渲染层指针阈值判定后通知主进程移动球窗口），打开面板时拖动球：球跟手、面板窗口实时跟随（拖拽中直接按
 *    夹取后的布局移动面板窗口，不改球窗口大小/不触发切换隐藏），松手落位并记住位置（config.quicknoteBallPos）；
 *  - 「显示悬浮球」开关（config.ui.showBall，默认开）：关闭时收起态隐藏球窗口，快捷键仍可唤起面板窗口，重新开启恢复原位置；
 *  - 三端插件上报状态由 open-engineering-status 监听，变化后重建快照推给球/面板两个渲染层。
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
  var powerMonitor = o.powerMonitor || null;
  var logger = o.logger || console;
  var logWarn = function (msg) { try { if (logger && typeof logger.warn === 'function') logger.warn(msg); } catch (e) {} };

  var ballWindow = null;
  var ballLoaded = false;
  var ballReady = false;
  /* RC46：独立面板窗口（预创建、默认隐藏；渲染层常驻，状态与球同步） */
  var panelWindow = null;
  var panelLoaded = false;
  var panelReady = false;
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
    panelShownOpen: false,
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
    transitionCount: 0,
    powerResumeCount: 0,
    screenChangeCount: 0,
    /* RC46 复核 P1-1：最近一次「请求应用」的目标矩形（不读 getBounds 与目标严格比较，避免高 DPI 取整失配导致每次 commit 重设 bounds/重放切换） */
    appliedBallRect: null,
    appliedPanelRect: null
  };
  var drag = null;
  /* RC46 复核 N-1 / N-2：球窗口动态点击穿透 + 置顶守卫（面板打开且与球窗口矩形重叠时生效）。
   * 本机 Electron 31 实测 setIgnoreMouseEvents(true,{forward:true}) 不向渲染层转发 mousemove，故改为主进程轮询光标：
   * 仅当光标位于球可视 60×60 内时关闭 ignore（球可点/可拖/悬停），在透明留边内时 ignore=true 让点击穿透到面板窗口/桌面。 */
  var ballGuard = {
    timer: null,
    active: false,
    overlap: false,
    applied: false,
    ignoring: false,
    inside: null,
    ticks: 0,
    toggles: 0,
    lastReason: '',
    lastToggleAt: 0,
    lastCursor: null,
    topCalls: 0,
    lastTopReason: '',
    lastTopAt: 0
  };
  var BALL_IGNORE_POLL_MS = 16;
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
  /* ---------------- 任务栏隐藏 / 「显示悬浮球」 / 窗口显隐与定位 ---------------- */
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
  function panelWindowTarget(layout) {
    return (layout && layout.mode === 'open' && layout.panelWindow) ? layout.panelWindow : null;
  }
  function sameBounds(a, b) {
    return !!(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
  }
  function copyRect(r) {
    return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }
  function rectsIntersect(a, b) {
    return !!(a && b && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y);
  }
  function pointInRect(pt, r) {
    return !!(pt && r && pt.x >= r.x && pt.x < r.x + r.width && pt.y >= r.y && pt.y < r.y + r.height);
  }
  /* RC46 复核 N-1 / N-2：球窗口点击穿透与 z-order 守卫。
   *  - 仅当面板窗口已显示（panelOpen + panelShownOpen + visible）且与球窗口矩形相交时启用；否则球窗口保持正常交互（ignore=false）。
   *  - 启用期间主进程按 BALL_IGNORE_POLL_MS 轮询 screen.getCursorScreenPoint()：光标在球可视 60×60 内 → ignore=false（球可点 / 可拖 / 悬停），
   *    在透明留边内 → ignore=true（透明区不吞点击，点击穿透到面板窗口或桌面）；拖拽中恒 ignore=false。
   *  - 每次切换 ignore 后向球窗口发一次 mouseLeave，清掉可能残留的 :hover 视觉。 */
  function setBallIgnoreMouse(next, reason) {
    if (!ballWindow || ballWindow.isDestroyed()) return false;
    next = !!next;
    if (ballGuard.applied && ballGuard.ignoring === next) return false;
    try { ballWindow.setIgnoreMouseEvents(next); } catch (e) { return false; }
    ballGuard.applied = true;
    ballGuard.ignoring = next;
    ballGuard.toggles += 1;
    ballGuard.lastToggleAt = Date.now();
    ballGuard.lastReason = reason || '';
    if (next) {
      try { if (typeof ballWindow.webContents.sendInputEvent === 'function') ballWindow.webContents.sendInputEvent({ type: 'mouseLeave', x: -1, y: -1 }); } catch (e) {}
    }
    return true;
  }
  function ballVisualScreenRect() {
    if (!ballWindow || ballWindow.isDestroyed()) return null;
    var b = ballWindow.getBounds();
    return { x: b.x + core.BALL_PAD, y: b.y + core.BALL_PAD, width: core.BALL_VISUAL_SIZE, height: core.BALL_VISUAL_SIZE };
  }
  function updateBallClickThrough(reason) {
    if (destroyed || !ballWindow || ballWindow.isDestroyed()) return;
    var active = false, overlap = false;
    if (panelWindow && !panelWindow.isDestroyed() && state.panelOpen && state.panelShownOpen) {
      try { active = panelWindow.isVisible(); } catch (e) { active = false; }
    }
    if (active) {
      try { overlap = rectsIntersect(ballWindow.getBounds(), panelWindow.getBounds()); } catch (e) { overlap = false; }
    }
    ballGuard.active = active;
    ballGuard.overlap = overlap;
    if (!active || !overlap || drag) {
      ballGuard.inside = null;
      setBallIgnoreMouse(false, reason || 'inactive');
      return;
    }
    var pt = null;
    try { pt = screen && typeof screen.getCursorScreenPoint === 'function' ? screen.getCursorScreenPoint() : null; } catch (e) { pt = null; }
    if (!pt || !isFinite(Number(pt.x)) || !isFinite(Number(pt.y))) { setBallIgnoreMouse(false, 'no-cursor'); return; }
    var inside = pointInRect(pt, ballVisualScreenRect());
    ballGuard.ticks += 1;
    ballGuard.inside = inside;
    ballGuard.lastCursor = { x: Math.round(pt.x), y: Math.round(pt.y) };
    setBallIgnoreMouse(!inside, inside ? 'ball-visual' : 'transparent-margin');
  }
  function startBallClickThrough() {
    if (ballGuard.timer) return;
    ballGuard.timer = setInterval(function () {
      try {
        ballGuard.pollCount = (ballGuard.pollCount || 0) + 1;
        updateBallClickThrough('poll');
        /* RC46 复核 N-2：无法拦截的 z-order 反转（panelWindow.focus()/show()/系统激活对已聚焦面板的重排）由低频看守兜底：
         * 面板显示期间每 4 次轮询（约 64ms）把球窗口重新 moveTop；面板收起 / 球不可见时为 no-op。 */
        if ((ballGuard.pollCount % 4) === 0) raiseBallAbovePanel('poll');
      } catch (e) {}
    }, BALL_IGNORE_POLL_MS);
  }
  function stopBallClickThrough() {
    if (ballGuard.timer) { try { clearInterval(ballGuard.timer); } catch (e) {} ballGuard.timer = null; }
  }
  /* RC46 复核 N-2：面板窗口获得焦点 / 显示 / 改 bounds 后 Windows 会把面板窗口抬到球窗口之上；
   * 面板窗口整块矩形（含透明阴影留边）会拦截落在球可视区上的点击（拖球变成点面板空白 → 收起面板）。
   * 在这些时机重新 ballWindow.moveTop()（不抢焦点、不激活），保证球窗口恒在面板窗口之上。 */
  function raiseBallAbovePanel(reason) {
    if (destroyed || !ballWindow || ballWindow.isDestroyed() || !ballWindow.isVisible()) return false;
    if (!panelWindow || panelWindow.isDestroyed() || !state.panelOpen || !panelWindow.isVisible()) return false;
    try {
      ballWindow.moveTop();
      ballGuard.topCalls += 1;
      ballGuard.lastTopReason = reason || '';
      ballGuard.lastTopAt = Date.now();
      return true;
    } catch (e) { return false; }
  }
  /* RC46 复核 N-2：Electron/Windows 的 panelWindow.focus() 会把面板窗口提到球窗口之上（即使面板已聚焦、不触发 focus 事件，
   * 实测 panelWin.focus() 后 z-order 变为 panel-above-ball）；统一经此封装：focus 后立即把球窗口抬回。 */
  function focusPanelWindow(reason) {
    if (!panelWindow || panelWindow.isDestroyed()) return false;
    try {
      panelWindow.focus();
      if (state.panelOpen && !drag) raiseBallAbovePanel(reason || 'panel-focus-call');
      updateBallClickThrough(reason || 'panel-focus-call');
      return true;
    } catch (e) { return false; }
  }
  /* 球窗口 bounds 只在 ballPos 真正变化时（越界夹取 / 显示器·DPI·工作区变化 / 拖拽结束 / 初始化）才同步；
   * 面板打开 / 收起 / 切页签 / 进详情 / 改面板尺寸都不会调用 setBounds/setPosition 移动球窗口。
   * RC46 复核 P1-1：高 DPI（125%/150%/175%）下 Windows/Electron 把 getBounds() 取整成与目标差 ±1 DIP
   * （目标 108 → 实测 109、目标 436 → 实测 437），用 getBounds() 与目标严格相等判断「是否已应用」永不收敛：
   * 每次 commit 都会 setBounds 球窗口，面板打开时每次 refresh 都判 panelDiffer → 重放 .is-switching 隐藏 + .is-enter 淡入。
   * 改为记录最近一次请求应用的目标矩形（appliedBallRect / appliedPanelRect）：目标矩形与记录一致 → 视为已应用
   * （接受 OS 取整）；目标矩形变化（真实拖动 1 DIP 也会变 / 夹取 / 换边 / DPI 变化 / 显示器变化）→ 重新 setBounds 并更新记录。
   * 显示器/DPI 变化事件（screenChangeHandler）清空记录以强制重新落位；拖动中 handleDragMove 直接 setPosition 球窗口时同步记录。 */
  function syncBallWindowBounds(layout, force) {
    if (!ballWindow || ballWindow.isDestroyed() || !layout || !layout.ballWindow) return false;
    var rect = layout.ballWindow;
    if (!force && sameBounds(state.appliedBallRect, rect)) return false;
    try {
      ballWindow.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, false);
      state.appliedBallRect = copyRect(rect);
      applySkipTaskbar(ballWindow);
      updateBallClickThrough('ball-bounds');
      return true;
    } catch (e) { logWarn('[quicknote] 设置球窗口位置失败：' + (e && e.message || e)); return false; }
  }
  function applyPanelWindowBounds(rect, force) {
    if (!panelWindow || panelWindow.isDestroyed() || !rect) return false;
    if (!force && sameBounds(state.appliedPanelRect, rect)) return false;
    try {
      panelWindow.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, false);
      state.appliedPanelRect = copyRect(rect);
      applySkipTaskbar(panelWindow);
      /* RC46 复核 N-2：面板窗口改 bounds 后重新把球窗口压回其上方（拖拽中除外，拖拽移动球窗口本身不会改变相对 z-order；
       * 拖拽结束 commit / syncWindowVisibility 会再抬一次）。N-1：重叠判定随面板窗口 bounds 变化刷新。 */
      if (!drag && state.panelOpen && panelWindow.isVisible()) raiseBallAbovePanel('panel-bounds');
      updateBallClickThrough('panel-bounds');
      return true;
    } catch (e) { logWarn('[quicknote] 设置面板窗口位置失败：' + (e && e.message || e)); return false; }
  }
  /* 窗口显隐 / 焦点 / z-order 策略（RC46）：
   *  - 球窗口：始终 showInactive（focusable:false + 非激活显示，永不抢焦点）；面板打开时保持可见（由球渲染层按 showBall 隐藏球本身）；
   *    showBall=false 且面板收起时隐藏球窗口；
   *  - 面板窗口：panelOpen 时显示并聚焦（键盘焦点在面板窗口 → 输入框 / Esc / IME），收起时隐藏；
   *  - 面板打开期间球窗口 moveTop 保持在面板窗口之上（两层窗口的阴影留边有重叠，球在上避免面板阴影拦截球边缘点击/盖住球）。 */
  function syncWindowVisibility() {
    if (destroyed) return;
    if (ballWindow && !ballWindow.isDestroyed() && ballReady) {
      if (state.panelOpen || isBallVisibleWanted()) {
        if (!ballWindow.isVisible()) {
          try { ballWindow.showInactive(); } catch (e) {}
          applySkipTaskbar(ballWindow);
        }
      } else if (ballWindow.isVisible()) {
        try { ballWindow.hide(); } catch (e) {}
      }
    }
    if (panelWindow && !panelWindow.isDestroyed() && panelReady) {
      if (state.panelOpen) {
        if (!panelWindow.isVisible()) {
          try { panelWindow.show(); } catch (e) {}
          applySkipTaskbar(panelWindow);
          focusPanelWindow('visibility');
        }
        /* RC46 复核 N-2：面板显示 / 聚焦后再把球窗口抬到面板窗口之上（focus 事件里另有兜底 raise；此处同步执行避免窗口切换瞬间顺序反转）。 */
        try { if (ballWindow && !ballWindow.isDestroyed() && ballWindow.isVisible()) { ballWindow.moveTop(); ballGuard.topCalls += 1; ballGuard.lastTopReason = 'visibility'; ballGuard.lastTopAt = Date.now(); } } catch (e) {}
        state.panelShownOpen = true;
      } else {
        if (panelWindow.isVisible()) {
          try { panelWindow.hide(); } catch (e) {}
        }
        state.panelShownOpen = false;
      }
    }
    updateBallClickThrough('visibility');
  }
  function sendState(client) {
    if (ballWindow && !ballWindow.isDestroyed() && ballLoaded) {
      try { ballWindow.webContents.send('quicknote:state', client); } catch (e) {}
    }
    if (panelWindow && !panelWindow.isDestroyed() && panelLoaded) {
      try { panelWindow.webContents.send('quicknote:state', client); } catch (e) {}
    }
  }
  function stampRev(built) {
    state.rev += 1;
    built.client.rev = state.rev;
    return built;
  }
  function syncApplyClient(client) {
    if (!panelWindow || panelWindow.isDestroyed() || !panelLoaded) return Promise.resolve(false);
    try {
      var code = 'window.__qnSyncApply ? window.__qnSyncApply(' + JSON.stringify(client) + ') : false;';
      return Promise.resolve(panelWindow.webContents.executeJavaScript(code, true))
        .then(function (v) { return !!v; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function endPanelTransition() {
    if (!panelWindow || panelWindow.isDestroyed() || !panelLoaded) return Promise.resolve(false);
    try {
      return Promise.resolve(panelWindow.webContents.executeJavaScript('window.__qnEndTransition ? window.__qnEndTransition() : true;', true))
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
  /* RC46 面板窗口切换：改面板窗口 bounds / 显隐前先在面板渲染层同步应用新状态（.is-switching 隐藏面板内容并禁用过渡），
   * 待面板窗口位置/尺寸到位后再结束切换、淡入新面板；关闭时不会残留旧面板内容。球窗口不参与、不移动。
   * 多个提交按队列串行；被更新提交取代的旧过渡跳过修改。 */
  function performPanelTransition(client, panelRect, rev, shouldSend, sig) {
    return new Promise(function (resolve) {
      var pw = panelWindow;
      if (destroyed || !pw || pw.isDestroyed() || !panelLoaded) {
        if (state.clientState === client && panelRect) applyPanelWindowBounds(panelRect);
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
        if (destroyed || !panelWindow || panelWindow.isDestroyed()) { state.switching = false; resolve(false); return; }
        if (state.clientState !== client) { resolve(false); return; }
        if (!ok) {
          state.syncFallbackCount += 1;
          sendState(client);
        } else {
          /* 通知两窗口 onState 监听者（面板渲染层内部 applyState 按同 rev+JSON 去重不重复应用/重绘） */
          sendState(client);
        }
        state.sentSig = sig;
        if (panelRect) applyPanelWindowBounds(panelRect);
        syncWindowVisibility();
        endPanelTransition().then(function () {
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
    var targetPanel = panelWindowTarget(built.layout);
    var canTransition = !!(panelWindow && !panelWindow.isDestroyed() && panelLoaded);
    var panelToggle = !!(canTransition && (!!built.client.panelOpen !== !!state.panelShownOpen));
    var panelDiffer = false;
    if (wantBounds && canTransition && targetPanel) {
      /* RC46 复核 P1-1：与最近一次请求应用的目标矩形比较（不读 getBounds 严格相等）；目标未变 → 不重设面板窗口 bounds、不重放切换淡入 */
      panelDiffer = !sameBounds(state.appliedPanelRect, targetPanel);
    }
    if (wantBounds) syncBallWindowBounds(built.layout);
    var useTransition = !!(wantBounds && canTransition && !destroyed && (panelToggle || panelDiffer || state.switching || state.pendingBounds));
    if (useTransition) {
      state.transitionCount += 1;
      var client = built.client, rev = client.rev, sig = built.sig, rect = targetPanel;
      var run = function () { return performPanelTransition(client, rect, rev, needSend, sig); };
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
    if (wantBounds && canTransition && targetPanel) applyPanelWindowBounds(targetPanel);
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
    if (destroyed) return Promise.resolve(state.clientState);
    ensurePanelWindow();
    if (state.panelOpen) {
      try {
        if (panelWindow && !panelWindow.isDestroyed() && panelReady) {
          if (!panelWindow.isVisible()) panelWindow.show();
          focusPanelWindow('open-existing');
          applySkipTaskbar(panelWindow);
        }
      } catch (e) {}
      refresh(true);
      return flushPendingBounds().then(function () {
        if (!destroyed) syncWindowVisibility();
        return state.clientState;
      });
    }
    state.panelOpen = true;
    try {
      /* 面板窗口在关闭态内容全隐藏（透明）：先显示并聚焦，保证 syncApply 阶段聚焦 textarea 生效；
       * 随后切换流程先隐藏面板内容（.is-switching）再改 bounds，最后淡入，不会闪出旧内容。
       * 球窗口不显示/聚焦（focusable:false），不会被这里抢焦点。 */
      if (panelWindow && !panelWindow.isDestroyed() && panelReady) {
        if (!panelWindow.isVisible()) panelWindow.show();
        focusPanelWindow('open');
        applySkipTaskbar(panelWindow);
      }
    } catch (e) {}
    var base = safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    commit(built, true, true);
    return flushPendingBounds().then(function () {
      if (destroyed) return state.clientState;
      if (state.panelOpen) {
        try {
          if (panelWindow && !panelWindow.isDestroyed() && panelReady) {
            if (!panelWindow.isVisible()) panelWindow.show();
            focusPanelWindow('open-flush');
            applySkipTaskbar(panelWindow);
          }
        } catch (e) {}
        syncWindowVisibility();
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
      lastDy: 0,
      lastPanelSig: ''
    };
    /* RC46 复核 N-1：拖拽期间球窗口必须保持可接收指针事件（不能处于点击穿透态）。 */
    setBallIgnoreMouse(false, 'drag-start');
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
    /* RC46：拖拽中按「夹取后的球位置」布局实时移动球窗口；面板打开时面板窗口同步跟随（直接 setBounds，无切换隐藏，
     * 不改变球窗口尺寸/可见性）。松手后再按最终位置落位并持久化。 */
    var candidate = { x: drag.ballPos.x + dx, y: drag.ballPos.y + dy };
    var layout = core.computeLayout({
      ballPos: candidate,
      mode: currentMode(),
      workAreas: getWorkAreas(),
      primaryWorkArea: getPrimaryWorkArea()
    });
    drag.liveBallPos = layout.ballPos;
    /* RC46 复核补充：拖拽中改用带显式 108×108 尺寸的 setBounds（而不是只给坐标的 setPosition）。
     * 高 DPI（实测 175%）下 Electron/Windows 的 setPosition 会按当前 getBounds() 做 DIP↔物理像素往返取整，
     * 每次调用窗口尺寸 +1~2 DIP 漂移（109→111→113…，拖动越久球越大）；setBounds 显式指定 108×108 则稳定在 109（+1 取整）。 */
    try {
      ballWindow.setBounds({ x: layout.ballWindow.x, y: layout.ballWindow.y, width: layout.ballWindow.width, height: layout.ballWindow.height }, false);
      /* RC46 复核 N-4：仅在 setBounds 成功后同步「已应用目标」记录（失败时保持旧记录，松手 commit 会重新落位）。 */
      state.appliedBallRect = copyRect(layout.ballWindow);
    } catch (e) {}
    if (state.panelOpen && layout.panelWindow) applyPanelWindowBounds(layout.panelWindow);
    /* RC46 复核 N-4：垂直布局拖拽中 panelH / side 变化时，面板窗口已实时改 bounds，但面板渲染层 DOM 仍停在旧 layout → 内容按旧高度裁切。
     * 这里用轻量 IPC（quicknote:panelDraftLayout）把新 layout.panel / side 推给面板渲染层（只 applyLayout + 重算短高度适配，不重放整包状态 / 不触发切换）。 */
    if (state.panelOpen && layout.panel && panelWindow && !panelWindow.isDestroyed() && panelLoaded) {
      var draftSig = (layout.side || '') + '|' + layout.panel.left + ',' + layout.panel.top + ',' + layout.panel.width + ',' + layout.panel.height;
      if (draftSig !== drag.lastPanelSig) {
        drag.lastPanelSig = draftSig;
        try { panelWindow.webContents.send('quicknote:panelDraftLayout', { layout: { side: layout.side, panel: layout.panel, panelVisual: layout.panelVisual, panelWindow: layout.panelWindow } }); } catch (e) {}
      }
    }
    updateBallClickThrough('drag-move');
    if (stripWindow && !stripWindow.isDestroyed() && strip.current && strip.visible) positionStripWindow(false);
  }
  function handleDragEnd(event, payload) {
    if (event && event.sender && ballWindow && !ballWindow.isDestroyed() && event.sender !== ballWindow.webContents) return state.clientState;
    var d = drag;
    drag = null;
    if (!d || destroyed || !ballWindow || ballWindow.isDestroyed()) return state.clientState;
    var pt = clampScreenPoint(payload);
    /* RC46 复核 P2-2：pointercancel / 捕获丢失等取消事件可能带 (0,0) 占位坐标；起始点非 (0,0) 时视为无效，
     * 回退到最后一次 move 的位移（lastDx/lastDy），球停在最后拖动位置而不是跳到工作区原点并持久化。
     * 真实用户把球拖到 (0,0) 时最后一次 pointermove 已记录 dx/dy，回退结果仍是 (0,0)。 */
    if (pt && pt.screenX === 0 && pt.screenY === 0 && (d.screenX !== 0 || d.screenY !== 0)) pt = null;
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
    /* 松手先把球窗口与面板窗口（打开时）按夹取后的最终布局直接落位（拖拽中已实时跟随，这里兜底收尾 + 越界夹取回弹）；
     * 球窗口强制 setBounds 一次以消除高 DPI 拖拽过程中的取整漂移（把尺寸归一化回 108 对应的系统取整值）。
     * 随后 commit 见 bounds 已一致，只同步状态，不再走面板切换隐藏，避免拖拽松手闪一下。 */
    syncBallWindowBounds(layout, true);
    if (state.panelOpen && layout.panelWindow) applyPanelWindowBounds(layout.panelWindow);
    var base = state.base || safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    state.baseDirty = false;
    commit(built, true, true);
    updateBallClickThrough('drag-end');
    return flushPendingBounds().then(function () {
      if (!destroyed) { updateBallClickThrough('drag-end'); if (state.panelOpen) raiseBallAbovePanel('drag-end'); }
      return state.clientState;
    });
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
      if (drag.liveBallPos) return { x: drag.liveBallPos.x, y: drag.liveBallPos.y };
      return { x: Math.round(drag.ballPos.x + drag.lastDx), y: Math.round(drag.ballPos.y + drag.lastDy) };
    }
    if (state.ballPos) return { x: state.ballPos.x, y: state.ballPos.y };
    if (state.clientState && state.clientState.layout) return state.clientState.layout.ballPos;
    return undefined;
  }
  function currentPanelRectForStrip() {
    if (!state.panelOpen) return null;
    if (drag && drag.liveBallPos) {
      var live = core.computeLayout({
        ballPos: drag.liveBallPos,
        mode: 'open',
        workAreas: getWorkAreas(),
        primaryWorkArea: getPrimaryWorkArea()
      });
      return live.panelVisual || null;
    }
    if (!state.clientState || !state.clientState.layout) return null;
    var lay = state.clientState.layout;
    if (lay.panelVisual) return { x: lay.panelVisual.x, y: lay.panelVisual.y, w: lay.panelVisual.w, h: lay.panelVisual.h };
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
    win.webContents.on('console-message', function ({ level, message, lineNumber: line, sourceId }) {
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
      hostWatch: o.hostWatch || null,
      now: o.now,
      ttlMs: o.statusTtlMs,
      pollMs: o.statusPollMs,
      logger: function (msg) { logWarn(msg); },
      onChange: function () {
        if (destroyed || !initialized) return;
        if (typeof o.onStatusChange === 'function') { try { o.onStatusChange(); } catch (e) {} }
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
    /* RC46 复核 N-2：面板内任意指针按下（点输入框/切页签/点保存等，包括落在球窗口透明重叠区的点击穿透到面板的点击）
     * 立即把球窗口抬到面板窗口之上，弥补 panelWindow.focus() 不触发 focus 事件时 z-order 反转（面板盖住球）造成的点击/拖动被面板吞掉。 */
    ipcMain.on('quicknote:panelPointerDown', function (e) {
      try {
        if (!panelWindow || panelWindow.isDestroyed() || e.sender !== panelWindow.webContents) return;
        if (state.panelOpen && !drag) raiseBallAbovePanel('panel-pointerdown');
      } catch (err) {}
    });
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
  var screenChangeHandler = null;
  var screenListeners = [];
  function registerScreenListeners() {
    if (!screen || typeof screen.on !== 'function' || screenListeners.length) return;
    screenChangeHandler = function () {
      if (destroyed || !initialized) return;
      /* 显示器 / DPI / 工作区变化：按新工作区夹取球位置并同步两窗口 bounds（球窗口此时允许移动），面板若打开则跟随新布局。
       * 清空「已应用目标」记录，强制按新布局重新落位（DPI 变化后旧记录已不可信）。 */
      state.screenChangeCount += 1;
      state.appliedBallRect = null;
      state.appliedPanelRect = null;
      try { refresh(true); } catch (e) {}
      try { syncWindowVisibility(); } catch (e) {}
      try { updateBallClickThrough('screen-change'); } catch (e) {}
    };
    var events = ['display-metrics-changed', 'display-added', 'display-removed', 'display-changed'];
    for (var i = 0; i < events.length; i++) {
      try { screen.on(events[i], screenChangeHandler); screenListeners.push(events[i]); } catch (e) {}
    }
  }
  function unregisterScreenListeners() {
    if (!screen || typeof screen.removeListener !== 'function' || !screenChangeHandler) { screenListeners = []; return; }
    for (var i = 0; i < screenListeners.length; i++) {
      try { screen.removeListener(screenListeners[i], screenChangeHandler); } catch (e) {}
    }
    screenListeners = [];
    screenChangeHandler = null;
  }
  /* RC46：休眠恢复 / 解锁后系统可能丢失置顶或工作区已变化：重新夹取并按布局同步两窗口 bounds / 显隐，再重新置顶（球窗口仅在布局位置变化时才移动）。 */
  var powerListeners = [];
  function powerResumeHandler() {
    if (destroyed || !initialized) return;
    state.powerResumeCount += 1;
    /* 休眠恢复 / 解锁：不清空「已应用目标」记录——布局未变（目标矩形与记录一致）时 refresh 不会重设球/面板窗口 bounds；
     * 若休眠期间工作区变化（computeLayout 夹取结果变化），目标矩形与记录不同，仍会重新落位。 */
    try { refresh(true); } catch (e) {}
    try { syncWindowVisibility(); } catch (e) {}
    try { if (panelWindow && !panelWindow.isDestroyed()) panelWindow.setAlwaysOnTop(true, 'floating'); } catch (e) {}
    try {
      if (ballWindow && !ballWindow.isDestroyed()) {
        ballWindow.setAlwaysOnTop(true, 'floating');
        if (ballWindow.isVisible()) { ballWindow.moveTop(); ballGuard.topCalls += 1; ballGuard.lastTopReason = 'power-resume'; ballGuard.lastTopAt = Date.now(); }
      }
    } catch (e) {}
    try { updateBallClickThrough('power-resume'); } catch (e) {}
  }
  function registerPowerListeners() {
    if (!powerMonitor || typeof powerMonitor.on !== 'function' || powerListeners.length) return;
    var events = ['resume', 'unlock-screen'];
    for (var i = 0; i < events.length; i++) {
      try { powerMonitor.on(events[i], powerResumeHandler); powerListeners.push(events[i]); } catch (e) {}
    }
  }
  function unregisterPowerListeners() {
    if (!powerMonitor || typeof powerMonitor.removeListener !== 'function' || powerListeners.length === 0) { powerListeners = []; return; }
    for (var j = 0; j < powerListeners.length; j++) {
      try { powerMonitor.removeListener(powerListeners[j], powerResumeHandler); } catch (e) {}
    }
    powerListeners = [];
  }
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
    var htmlPath = o.ballHtmlPath || path.join(__dirname, 'renderer', 'quicknote-ball.html');
    var preloadPath = o.preloadPath || path.join(__dirname, 'quicknote-preload.js');
    var win = new BrowserWindow({
      x: initLayout.ballWindow.x,
      y: initLayout.ballWindow.y,
      width: initLayout.ballWindow.width,
      height: initLayout.ballWindow.height,
      // RC36：任务栏 / Alt+Tab 根因修复 —— Windows 用 WS_EX_TOOLWINDOW（tool window）从窗口样式层面保证
      // 永不进入任务栏与窗口预览；Electron 的 skipTaskbar 仅靠 ITaskbarList::DeleteTab，在 show/focus 后
      // 可能被 Explorer 重新加回（尤其 Win11）。下方 show/bounds 后仍会重新 setSkipTaskbar(true) 兜底。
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
      // RC46：球窗口不可聚焦（WS_EX_NOACTIVATE），点击/拖动球永不抢焦点、不会让打开中的面板失焦收起
      focusable: false,
      acceptFirstMouse: true,
      title: '项目规范助手 · 速记球',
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
    try { if (typeof win.setFocusable === 'function') win.setFocusable(false); } catch (e) {}
    applySkipTaskbar(win);
    try { if (typeof win.setMenu === 'function') win.setMenu(null); } catch (e) {}
    try { if (typeof win.setVisibleOnAllWorkspaces === 'function') win.setVisibleOnAllWorkspaces(false); } catch (e) {}
    try { win.setBounds(initLayout.ballWindow, false); } catch (e) {}
    state.appliedBallRect = copyRect(initLayout.ballWindow);
    win.webContents.on('console-message', function ({ level, message, lineNumber: line, sourceId }) {
      if (process.env.PST_CAPTURE_DIR) console.log('[quicknote-ball:' + level + '] ' + message + ' (' + sourceId + ':' + line + ')');
    });
    win.webContents.on('did-finish-load', function () {
      if (win.isDestroyed() || destroyed) return;
      ballLoaded = true;
      if (state.clientState) sendState(state.clientState);
    });
    win.once('ready-to-show', function () {
      if (win.isDestroyed() || destroyed) return;
      ballReady = true;
      if (state.panelOpen || isBallVisibleWanted()) {
        try { win.showInactive(); } catch (e) {}
        applySkipTaskbar(win);
      } else {
        // 「显示悬浮球」关闭：启动时不显示球窗口（快捷键唤起面板时再显示）
        try { win.hide(); } catch (e) {}
      }
      try { updateBallClickThrough('ball-ready'); } catch (e) {}
    });
    /* show 事件里再应用一次 setSkipTaskbar(true)（同步 + 下一轮事件循环），防止任务栏按钮被重新加回。 */
    win.on('show', function () {
      applySkipTaskbar(win);
      setTimeout(function () { if (!destroyed && !win.isDestroyed()) applySkipTaskbar(win); }, 0);
      try { updateBallClickThrough('ball-show'); } catch (e) {}
    });
    win.on('hide', function () { try { setBallIgnoreMouse(false, 'ball-hide'); } catch (e) {} });
    win.on('focus', function () { applySkipTaskbar(win); });
    /* Alt+F4 / 关闭兜底：不销毁球窗口（避免 ballWindow 永久为 null 导致悬浮球消失），只收起面板并保留悬浮球；
     * 真正退出（before-quit / destroy / 系统注销）才放行。 */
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
      destroy();
    });
    win.on('closed', function () {
      if (ballWindow === win) ballWindow = null;
      ballLoaded = false;
      ballReady = false;
      state.appliedBallRect = null;
      ballGuard.active = false;
      ballGuard.overlap = false;
      ballGuard.applied = false;
      ballGuard.ignoring = false;
      ballGuard.inside = null;
    });
    win.loadFile(htmlPath);
    return win;
  }
  function createPanelWindow() {
    if (panelWindow && !panelWindow.isDestroyed()) return panelWindow;
    if (destroyed || !BrowserWindow) return null;
    var lay = core.computeLayout({
      ballPos: state.ballPos || undefined,
      mode: 'open',
      workAreas: getWorkAreas(),
      primaryWorkArea: getPrimaryWorkArea()
    });
    var rect = lay.panelWindow;
    var htmlPath = o.panelHtmlPath || o.htmlPath || path.join(__dirname, 'renderer', 'quicknote-panel.html');
    var preloadPath = o.preloadPath || path.join(__dirname, 'quicknote-preload.js');
    var win = new BrowserWindow({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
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
      // RC46：面板窗口可聚焦（打开时接收键盘焦点 / 输入法 / Esc），始终置顶无边框，不占任务栏不进 Alt+Tab
      focusable: true,
      acceptFirstMouse: true,
      title: '项目规范助手 · 速记面板',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false
      }
    });
    panelWindow = win;
    panelLoaded = false;
    panelReady = false;
    /* RC46 复核 P1-1：与球窗口（createBallWindow 里显式 setBounds）一致，构造后强制 setBounds 一次归一化并记录 appliedPanelRect。
     * 高 DPI（175%）下 BrowserWindow 构造参数 436×696 经系统取整后 getBounds() 可能变成 440×699（偏差 >2 DIP），
     * 若只记录「构造目标」就认为已应用，之后打开面板时目标相同会跳过 setBounds，窗口永远停在取整偏差较大的构造尺寸。 */
    applyPanelWindowBounds(rect, true);
    try { win.setAlwaysOnTop(true, 'floating'); } catch (e) {}
    applySkipTaskbar(win);
    try { if (typeof win.setMenu === 'function') win.setMenu(null); } catch (e) {}
    try { if (typeof win.setVisibleOnAllWorkspaces === 'function') win.setVisibleOnAllWorkspaces(false); } catch (e) {}
    win.webContents.on('console-message', function ({ level, message, lineNumber: line, sourceId }) {
      if (process.env.PST_CAPTURE_DIR) console.log('[quicknote-panel:' + level + '] ' + message + ' (' + sourceId + ':' + line + ')');
    });
    win.webContents.on('did-finish-load', function () {
      if (win.isDestroyed() || destroyed) return;
      panelLoaded = true;
      if (state.clientState) sendState(state.clientState);
      if (state.panelOpen) {
        try { refresh(true); } catch (e) {}
        syncWindowVisibility();
      }
    });
    win.once('ready-to-show', function () {
      if (win.isDestroyed() || destroyed) return;
      panelReady = true;
      if (state.panelOpen) syncWindowVisibility();
    });
    win.on('show', function () {
      applySkipTaskbar(win);
      setTimeout(function () { if (!destroyed && !win.isDestroyed()) applySkipTaskbar(win); }, 0);
      /* RC46 复核 N-2：面板窗口显示 / 聚焦会触发 Windows 重排 z-order（面板盖到球窗口之上），立即把球窗口抬回。 */
      if (state.panelOpen && !drag) raiseBallAbovePanel('panel-show');
      updateBallClickThrough('panel-show');
    });
    win.on('focus', function () {
      applySkipTaskbar(win);
      if (state.panelOpen && !drag) raiseBallAbovePanel('panel-focus');
      updateBallClickThrough('panel-focus');
    });
    win.on('hide', function () { updateBallClickThrough('panel-hide'); });
    /* Alt+F4 / 关闭兜底：只收起面板、隐藏面板窗口（窗口对象保留，下次打开复用），真正退出才销毁。 */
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
      destroy();
    });
    /* 失焦收起：焦点在面板窗口时点击桌面上其他应用 / 主窗口 → 收起面板（球窗口不可聚焦，点球不会让面板失焦）。 */
    win.on('blur', function () {
      if (destroyed || drag) return;
      if (state.panelOpen) {
        // 自动化回归在共享桌面上运行，其他窗口/测试进程抢焦点不应打断面板交互断言；
        // 仅当回归运行器显式设置该环境变量时跳过 blur 自动收起，正常运行逻辑不变。
        if (process.env.PST_QUICKNOTE_REG && process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR === '1') return;
        closePanel();
      }
    });
    win.on('closed', function () {
      if (panelWindow === win) {
        panelWindow = null;
        panelLoaded = false;
        panelReady = false;
        state.panelShownOpen = false;
        state.appliedPanelRect = null;
        ballGuard.active = false;
        ballGuard.overlap = false;
        ballGuard.inside = null;
        setBallIgnoreMouse(false, 'panel-closed');
      }
    });
    win.loadFile(htmlPath);
    return win;
  }
  function ensurePanelWindow() {
    if (destroyed || !BrowserWindow) return null;
    if (panelWindow && !panelWindow.isDestroyed()) return panelWindow;
    return createPanelWindow();
  }

  function init() {
    if (initialized || destroyed) return getDebugState();
    if (!app || !BrowserWindow) return getDebugState();
    registerIpc();
    initialized = true;
    createBallWindow();
    createPanelWindow();
    registerScreenListeners();
    registerPowerListeners();
    createWatcher();
    refresh(true);
    startBallClickThrough();
    try { updateBallClickThrough('init'); } catch (e) {}
    return getDebugState();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try { stopBallClickThrough(); } catch (e) {}
    try { setBallIgnoreMouse(false, 'destroy'); } catch (e) {}
    try { unregisterScreenListeners(); } catch (e) {}
    try { unregisterPowerListeners(); } catch (e) {}
    try { if (statusWatcher) statusWatcher.close(); } catch (e) {}
    statusWatcher = null;
    try { destroyStripWindow(); } catch (e) {}
    try { if (panelWindow && !panelWindow.isDestroyed()) panelWindow.destroy(); } catch (e) {}
    panelWindow = null;
    panelLoaded = false;
    panelReady = false;
    state.panelShownOpen = false;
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
    var focusable = null;
    if (ballWindow && !ballWindow.isDestroyed()) {
      try { bounds = ballWindow.getBounds(); } catch (e) {}
      try { visible = ballWindow.isVisible(); } catch (e) {}
      try { focused = ballWindow.isFocused(); } catch (e) {}
      try { focusable = typeof ballWindow.isFocusable === 'function' ? ballWindow.isFocusable() : false; } catch (e) { focusable = null; }
    }
    var pBounds = null;
    var pVisible = null;
    var pFocused = null;
    var pFocusable = null;
    if (panelWindow && !panelWindow.isDestroyed()) {
      try { pBounds = panelWindow.getBounds(); } catch (e) {}
      try { pVisible = panelWindow.isVisible(); } catch (e) {}
      try { pFocused = panelWindow.isFocused(); } catch (e) {}
      try { pFocusable = typeof panelWindow.isFocusable === 'function' ? panelWindow.isFocusable() : null; } catch (e) { pFocusable = null; }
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
      // windowBounds / windowVisible / windowFocused 保持指向球窗口（兼容既有回归断言）；面板窗口字段单独给出
      windowBounds: bounds,
      windowVisible: visible,
      windowFocused: focused,
      windowFocusable: focusable,
      panelWindowBounds: pBounds,
      panelWindowVisible: pVisible,
      panelWindowFocused: pFocused,
      panelWindowFocusable: pFocusable,
      panelWindowReady: panelReady,
      panelWindowLoaded: panelLoaded,
      panelShownOpen: !!state.panelShownOpen,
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
      powerResumeCount: state.powerResumeCount,
      screenChangeCount: state.screenChangeCount,
      appliedBallRect: copyRect(state.appliedBallRect),
      appliedPanelRect: copyRect(state.appliedPanelRect),
      pendingBounds: !!state.pendingBounds,
      switching: !!state.switching,
      /* RC46 复核 N-1 / N-2：球窗口动态点击穿透 + 置顶守卫观测 */
      ballClickThrough: {
        active: !!ballGuard.active,
        overlap: !!ballGuard.overlap,
        ignoring: !!ballGuard.ignoring,
        inside: ballGuard.inside,
        ticks: ballGuard.ticks,
        toggles: ballGuard.toggles,
        lastReason: ballGuard.lastReason || '',
        lastToggleAt: ballGuard.lastToggleAt || 0,
        lastCursor: ballGuard.lastCursor ? { x: ballGuard.lastCursor.x, y: ballGuard.lastCursor.y } : null,
        topCalls: ballGuard.topCalls || 0,
        lastTopReason: ballGuard.lastTopReason || '',
        lastTopAt: ballGuard.lastTopAt || 0
      }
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
    getPanelWindow: function () { return panelWindow && !panelWindow.isDestroyed() ? panelWindow : null; },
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
