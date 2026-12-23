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
    lastSkipTaskbarAt: 0
  };
  var drag = null;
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
  function commit(built, force, applyBounds) {
    stampRev(built);
    state.clientState = built.client;
    if (applyBounds !== false) applyWindowBounds(built.layout.window);
    if (force || built.sig !== state.sentSig) {
      state.sentSig = built.sig;
      sendState(built.client);
    }
    syncWindowVisibility();
    return built.client;
  }
  function refresh(force) {
    if (destroyed) return state.clientState;
    var base = safeBuildBase();
    state.base = base;
    if (drag) {
      state.baseDirty = true;
      return state.clientState;
    }
    var built = makeClient(base);
    return commit(built, !!force, true);
  }
  function openPanel() {
    if (destroyed || !ballWindow || ballWindow.isDestroyed()) return state.clientState;
    if (state.panelOpen) {
      try { ballWindow.show(); ballWindow.focus(); } catch (e) {}
      applySkipTaskbar(ballWindow);
      return state.clientState || refresh(true);
    }
    state.panelOpen = true;
    var base = safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    applyWindowBounds(built.layout.window);
    try { ballWindow.show(); ballWindow.focus(); } catch (e) {}
    applySkipTaskbar(ballWindow);
    return commit(built, true, false);
  }
  function closePanel() {
    if (destroyed) return state.clientState;
    if (!state.panelOpen) return state.clientState || refresh(false);
    state.panelOpen = false;
    var base = state.base || safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    return commit(built, true, true);
  }
  function togglePanel() {
    if (destroyed) return state.clientState;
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
    return commit(built, true, true);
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
      closePrevented: state.closePrevented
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
    openEngineeringStatus: statusDir
  };
}

module.exports = { createQuickNoteController: createQuickNoteController };
