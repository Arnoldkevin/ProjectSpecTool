'use strict';

/* 悬浮速记球 + 面板窗口控制器：
 *  - 独立透明置顶无边框小球窗口（约 60px 球 + 8px 阴影留边），不占任务栏；
 *  - 点击 / 全局快捷键 toggle 同一面板实例；Esc / 点面板外 / 失焦收起；
 *  - 悬停球展开 peek（项目名 + 记一笔 / 打开工程）；
 *  - 拖拽与点击区分（由渲染层指针阈值判定后通知主进程移动窗口），松手夹进多显示器可见区并记住位置；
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
    hovered: false,
    ballPos: null,
    hadStoredPos: false,
    rev: 0
  };
  var drag = null;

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
    if (state.panelOpen) return 'open';
    if (state.hovered) return 'hover';
    return 'closed';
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
  function safeBuildBase() {
    try {
      if (typeof o.buildSnapshot === 'function') {
        var base = o.buildSnapshot(statusWatcher ? statusWatcher.getEffective() : null);
        if (base && typeof base === 'object') return base;
      }
    } catch (e) {
      logWarn('[quicknote] 组装快照失败：' + (e && e.message || e));
    }
    if (state.base) return state.base;
    return {
      active: null, projects: [], totalProjects: 0, engineering: [], quickOpen: [],
      recentNotes: [], currentOpen: { status: 'none' }, defaultTargetRelPath: '',
      appearance: { theme: 'light', accent: 'jade', fontSize: 'standard', density: 'standard', fontFamily: 'default', motion: 'standard' },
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
      hovered: !!state.hovered && !state.panelOpen,
      windowMode: layout.mode,
      layout: layout,
      platform: process.platform
    });
    return { base: base, layout: layout, client: client, sig: JSON.stringify([base, state.panelOpen, client.hovered, layout]) };
  }
  function applyWindowBounds(rect) {
    if (!ballWindow || ballWindow.isDestroyed()) return false;
    try {
      var cur = ballWindow.getBounds();
      if (cur.x === rect.x && cur.y === rect.y && cur.width === rect.width && cur.height === rect.height) return false;
      ballWindow.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, false);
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
      return state.clientState || refresh(true);
    }
    state.panelOpen = true;
    state.hovered = false;
    var base = safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    applyWindowBounds(built.layout.window);
    try { ballWindow.show(); ballWindow.focus(); } catch (e) {}
    return commit(built, true, false);
  }
  function closePanel() {
    if (destroyed) return state.clientState;
    if (!state.panelOpen) return state.clientState || refresh(false);
    state.panelOpen = false;
    state.hovered = false;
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
  function setHover(hovered) {
    if (destroyed) return state.clientState;
    var next = !!hovered;
    if (state.panelOpen || drag) next = false;
    if (state.hovered === next) return state.clientState;
    state.hovered = next;
    var base = state.base || safeBuildBase();
    state.base = base;
    var built = makeClient(base);
    return commit(built, true, true);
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
    if (state.hovered) {
      state.hovered = false;
      var closedBuilt = stampRev(makeClient(state.base || safeBuildBase()));
      commit(closedBuilt, true, true);
    }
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
    ipcMain.handle('quicknote:hover', function (_e, hovered) { return setHover(!!hovered); });
    ipcMain.handle('quicknote:dragEnd', function (e, payload) { return handleDragEnd(e, payload); });
    ipcMain.on('quicknote:dragStart', function (e, payload) { handleDragStart(e, payload); });
    ipcMain.on('quicknote:dragMove', function (e, payload) { handleDragMove(e, payload); });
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
    try { win.setAlwaysOnTop(true, 'floating'); } catch (e) {}
    try { win.setSkipTaskbar(true); } catch (e) {}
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
      if (!win.isDestroyed()) {
        try { win.showInactive(); } catch (e) {}
      }
    });
    win.on('blur', function () {
      if (drag) return;
      if (state.panelOpen) {
        // 自动化回归在共享桌面上运行，其他窗口/测试进程抢焦点不应打断面板交互断言；
        // 仅当回归运行器显式设置该环境变量时跳过 blur 自动收起，正常运行逻辑不变。
        if (process.env.PST_QUICKNOTE_REG && process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR === '1') return;
        closePanel();
      } else if (state.hovered) setHover(false);
    });
    win.on('closed', function () {
      if (ballWindow === win) ballWindow = null;
      ballLoaded = false;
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
    return {
      initialized: initialized,
      destroyed: destroyed,
      panelOpen: !!state.panelOpen,
      hovered: !!state.hovered,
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
      statusEntries: statusWatcher ? statusWatcher.getEntries() : [],
      watchingStatusDir: statusWatcher ? statusWatcher.isWatchingDir() : false,
      baseBuilt: !!state.base
    };
  }

  return {
    init: init,
    destroy: destroy,
    refresh: refresh,
    getClientState: getClientState,
    getDebugState: getDebugState,
    getBallWindow: function () { return ballWindow && !ballWindow.isDestroyed() ? ballWindow : null; },
    getStatusWatcher: function () { return statusWatcher; },
    openPanel: openPanel,
    closePanel: closePanel,
    togglePanel: togglePanel,
    setHover: setHover,
    openEngineeringStatus: statusDir
  };
}

module.exports = { createQuickNoteController: createQuickNoteController };
