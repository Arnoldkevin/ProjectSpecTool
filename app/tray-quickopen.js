'use strict';

/* 后台驻留与快速打开：
 *  - 关闭窗口（X）默认隐藏到系统托盘并在后台继续运行，只有托盘菜单「退出」才真正退出；
 *  - 托盘图标单击显示 / 隐藏主窗口，双击始终显示并聚焦；
 *  - 全局快捷键（默认 Ctrl+Alt+P）显示 / 聚焦主窗口，窗口已在前台时再按一次隐藏；
 *  - 首次关闭到托盘时弹一次托盘气泡（或系统通知），说明仍在后台与从哪里退出；
 *  - 单实例由 main.js 的 app.requestSingleInstanceLock + second-instance 负责，收到第二实例时调用这里 showWindow()。
 *
 * 本模块不直接 require('electron')，所有能力通过依赖注入传入，便于在纯 Node 下做单元测试。
 */

const ACCELERATOR = 'CommandOrControl+Alt+P';
// 默认组合被其他程序占用时，自动尝试的备用组合（设置页会显示实际生效的组合）。
const SHORTCUT_CANDIDATES = [ACCELERATOR, 'CommandOrControl+Alt+Shift+P'];
const TRAY_TOOLTIP = '项目规范助手 · 点击显示 / 隐藏窗口，右键退出';
const TRAY_HINT = {
  title: '项目规范助手仍在后台运行',
  content: '程序仍在后台运行：点击托盘图标可重新打开窗口；右键托盘图标选择「退出」可完全关闭。'
};
const TRAY_MENU_LABELS = {
  toggle: '显示 / 隐藏主窗口',
  quit: '退出'
};

function parseBool(v, fallback) {
  if (v === true || v === 1 || v === '1' || v === 'true') return true;
  if (v === false || v === 0 || v === '0' || v === 'false') return false;
  return !!fallback;
}

/* 写入 config.json 的桌面端设置（顶层字段，与 config.ui 外观设置分开）：
 *   closeToTray     关闭按钮最小化到托盘，默认开启
 *   globalShortcut  全局快捷键开关，默认开启
 *   trayHintShown   首次关闭到托盘提示是否已展示，默认否
 */
function normalizeSettings(raw) {
  const c = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return {
    closeToTray: parseBool(c.closeToTray, true),
    globalShortcut: parseBool(c.globalShortcut, true),
    trayHintShown: parseBool(c.trayHintShown, false)
  };
}

function acceleratorLabel(accel, platform) {
  const parts = String(accel || ACCELERATOR).split('+').map(s => s.trim()).filter(Boolean);
  const map = {
    CommandOrControl: platform === 'darwin' ? 'Command' : 'Ctrl',
    CmdOrCtrl: platform === 'darwin' ? 'Command' : 'Ctrl',
    Control: 'Ctrl'
  };
  return parts.map(p => map[p] || p).join('+');
}

/* 托盘图标候选路径：开发模式在 app 目录，打包后在 app.asar 内或 asar.unpacked / resources。
 * Windows 优先 app.ico（多尺寸），找不到时退回 renderer/app-icon.png。 */
function trayIconCandidates(appDir, resourcesPath, pathMod, platform) {
  const path = pathMod || require('path');
  const list = [];
  const add = p => { if (p && list.indexOf(p) < 0) list.push(p); };
  const ico = 'app.ico';
  const png = path.join('renderer', 'app-icon.png');
  if (platform === 'win32') {
    add(path.join(appDir, ico));
    add(path.join(appDir, png));
  } else {
    add(path.join(appDir, png));
    add(path.join(appDir, ico));
  }
  if (resourcesPath) {
    add(path.join(resourcesPath, 'app.asar.unpacked', ico));
    add(path.join(resourcesPath, 'app.asar.unpacked', png));
    add(path.join(resourcesPath, ico));
    add(path.join(resourcesPath, 'app', ico));
  }
  return list;
}

function isWindowGone(win) {
  if (!win) return true;
  try { return typeof win.isDestroyed === 'function' ? !!win.isDestroyed() : false; } catch (e) { return true; }
}

function isTrayGone(t) {
  if (!t) return true;
  try { return typeof t.isDestroyed === 'function' ? !!t.isDestroyed() : false; } catch (e) { return false; }
}

function createTrayController(opts) {
  const o = opts || {};
  const app = o.app || null;
  const Tray = o.Tray || null;
  const Menu = o.Menu || null;
  const globalShortcut = o.globalShortcut || null;
  const nativeImage = o.nativeImage || null;
  const Notification = o.Notification || null;
  const platform = o.platform || process.platform;
  const fs = o.fs || require('fs');
  const pathMod = o.path || require('path');
  const appDir = o.appDir || __dirname;
  const resourcesPath = o.resourcesPath != null ? String(o.resourcesPath || '') : String(process.resourcesPath || '');
  const readSettings = typeof o.readSettings === 'function' ? o.readSettings : () => normalizeSettings({});
  const markHintShown = typeof o.markHintShown === 'function' ? o.markHintShown : () => {};
  const getWindow = typeof o.getWindow === 'function' ? o.getWindow : () => null;
  const createWindow = typeof o.createWindow === 'function' ? o.createWindow : () => null;
  const logger = o.logger || console;
  const warn = (msg) => { try { if (logger && typeof logger.warn === 'function') logger.warn(msg); } catch (e) {} };

  let tray = null;
  let shortcutRegistered = false;
  let shortcutError = '';
  let shortcutNotice = '';
  let currentAccelerator = SHORTCUT_CANDIDATES[0];
  let quitting = false;
  let initialized = false;
  let pendingShow = false;
  let hintAttempts = 0;
  let lastHint = '';
  let lastHintMethod = 'none';
  let createdTrayCount = 0;
  let secondInstanceCount = 0;
  let quitRequests = 0;
  let lastTooltip = '';
  let lastMenuTemplate = [];
  const attachedWindows = typeof WeakSet === 'function' ? new WeakSet() : null;

  function settingsNow() {
    return normalizeSettings(readSettings());
  }

  function loadTrayIcon() {
    if (!nativeImage) return null;
    const candidates = trayIconCandidates(appDir, resourcesPath, pathMod, platform);
    for (const candidate of candidates) {
      try {
        if (!fs.existsSync(candidate)) continue;
        let img = null;
        if (/\.ico$/i.test(candidate)) {
          try { img = typeof nativeImage.createFromPath === 'function' ? nativeImage.createFromPath(candidate) : null; } catch (e) { img = null; }
        } else {
          try {
            const buf = fs.readFileSync(candidate);
            img = typeof nativeImage.createFromBuffer === 'function' ? nativeImage.createFromBuffer(buf) : null;
          } catch (e) { img = null; }
        }
        if (!img) continue;
        if (typeof img.isEmpty === 'function' && img.isEmpty()) continue;
        try {
          const size = typeof img.getSize === 'function' ? img.getSize() : null;
          if (size && size.width > 64 && typeof img.resize === 'function') {
            img = img.resize({ width: 32, height: 32, quality: 'best' });
          }
        } catch (e) {}
        return img;
      } catch (e) {}
    }
    return null;
  }

  function buildMenuTemplate() {
    return [
      { label: TRAY_MENU_LABELS.toggle, click: () => { toggleWindow(); } },
      { type: 'separator' },
      { label: TRAY_MENU_LABELS.quit, click: () => { quitApp(); } }
    ];
  }

  function wireTrayEvents(t) {
    if (!t || typeof t.on !== 'function') return;
    try {
      // 单击：隐藏时显示并聚焦；可见但不在前台时聚焦；已在前台时隐藏。
      t.on('click', () => { handleTrayClick(); });
      t.on('double-click', () => { showWindow(); });
      t.on('balloon-click', () => { showWindow(); });
    } catch (e) {}
  }

  function ensureTray() {
    if (tray && !isTrayGone(tray)) return tray;
    tray = null;
    try {
      if (typeof Tray !== 'function') return null;
      const icon = loadTrayIcon();
      if (!icon) {
        warn('[tray] 未找到可用的应用图标（app.ico / renderer/app-icon.png），跳过托盘创建');
        return null;
      }
      const t = new Tray(icon);
      tray = t;
      createdTrayCount++;
      try {
        lastTooltip = TRAY_TOOLTIP;
        if (typeof t.setTooltip === 'function') t.setTooltip(TRAY_TOOLTIP);
      } catch (e) {}
      try {
        lastMenuTemplate = buildMenuTemplate();
        const menu = (Menu && typeof Menu.buildFromTemplate === 'function') ? Menu.buildFromTemplate(lastMenuTemplate) : null;
        if (menu && typeof t.setContextMenu === 'function') t.setContextMenu(menu);
      } catch (e) {}
      wireTrayEvents(t);
      return t;
    } catch (e) {
      warn('[tray] 创建托盘失败：' + (e && e.message || e));
      tray = null;
      return null;
    }
  }

  function destroyTray() {
    const t = tray;
    tray = null;
    if (!t) return;
    try {
      if (!isTrayGone(t) && typeof t.destroy === 'function') t.destroy();
    } catch (e) {}
  }

  function showWindow() {
    if (!initialized && app && typeof app.isReady === 'function' && !app.isReady()) {
      pendingShow = true;
      return false;
    }
    let win = getWindow();
    if (isWindowGone(win)) {
      let created = null;
      try { created = createWindow(); } catch (e) { created = null; }
      win = created || getWindow();
      if (isWindowGone(win)) return false;
    }
    try {
      if (typeof win.isMinimized === 'function' && win.isMinimized() && typeof win.restore === 'function') win.restore();
      if (typeof win.show === 'function') win.show();
      if (typeof win.focus === 'function') win.focus();
    } catch (e) {}
    return true;
  }

  function hideWindow(options) {
    const win = getWindow();
    if (isWindowGone(win)) return false;
    try {
      if (typeof win.hide === 'function') win.hide();
    } catch (e) { return false; }
    if (options && options.fromClose) showFirstHintOnce();
    return true;
  }

  function windowIsFrontmost(win) {
    if (isWindowGone(win)) return false;
    try {
      const minimized = typeof win.isMinimized === 'function' ? !!win.isMinimized() : false;
      const visible = typeof win.isVisible === 'function' ? !!win.isVisible() : false;
      const focused = typeof win.isFocused === 'function' ? !!win.isFocused() : false;
      return visible && focused && !minimized;
    } catch (e) { return false; }
  }

  // 托盘左键单击：已在前台则隐藏，否则显示并聚焦。
  function handleTrayClick() {
    const win = getWindow();
    if (windowIsFrontmost(win)) {
      hideWindow();
      return false;
    }
    showWindow();
    return true;
  }

  // 托盘菜单「显示 / 隐藏主窗口」与全局快捷键：已在前台则隐藏，否则显示并聚焦。
  function toggleWindow() {
    const win = getWindow();
    if (windowIsFrontmost(win)) {
      hideWindow();
      return false;
    }
    showWindow();
    return true;
  }

  function showFirstHintOnce() {
    const settings = settingsNow();
    if (settings.trayHintShown) return false;
    hintAttempts++;
    lastHint = TRAY_HINT.title;
    let method = 'none';
    try {
      if (tray && !isTrayGone(tray) && typeof tray.displayBalloon === 'function') {
        tray.displayBalloon({
          iconType: 'info',
          title: TRAY_HINT.title,
          content: TRAY_HINT.content
        });
        method = 'balloon';
      }
    } catch (e) {
      warn('[tray] 托盘气泡提示失败：' + (e && e.message || e));
    }
    if (method === 'none') {
      try {
        if (typeof Notification === 'function') {
          const supported = typeof Notification.isSupported === 'function' ? !!Notification.isSupported() : true;
          if (supported) {
            const n = new Notification({ title: TRAY_HINT.title, body: TRAY_HINT.content, silent: true });
            if (n && typeof n.show === 'function') {
              n.show();
              method = 'notification';
            }
          }
        }
      } catch (e) {}
    }
    lastHintMethod = method;
    // 首次提示只打扰一次：无论气泡是否被系统静音拦截，都记录已展示，避免反复弹出。
    try { markHintShown(); } catch (e) {}
    return method !== 'none';
  }

  function attachWindow(win) {
    if (!win || typeof win.on !== 'function') return false;
    if (attachedWindows) {
      if (attachedWindows.has(win)) return false;
      attachedWindows.add(win);
    } else {
      try { if (win.__pstTrayAttached) return false; win.__pstTrayAttached = true; } catch (e) {}
    }
    win.on('close', (event) => {
      if (quitting) return;
      const settings = settingsNow();
      if (!settings.closeToTray) return;
      if (!tray || isTrayGone(tray)) ensureTray();
      // 托盘不可用时绝不拦截关闭，否则窗口藏起来后用户再也打不开。
      if (!tray || isTrayGone(tray)) return;
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      hideWindow({ fromClose: true });
    });
    // Windows 关机 / 注销时不要拦住系统会话结束：把随后的关闭当真正退出放行。
    try {
      win.on('query-session-end', () => { quitting = true; });
    } catch (e) {}
    return true;
  }

  function registerShortcut() {
    if (shortcutRegistered) return true;
    if (!globalShortcut || typeof globalShortcut.register !== 'function') {
      shortcutRegistered = false;
      shortcutError = '当前环境不支持全局快捷键';
      return false;
    }
    const reasons = [];
    for (const cand of SHORTCUT_CANDIDATES) {
      try {
        const ok = globalShortcut.register(cand, () => { toggleWindow(); });
        if (ok) {
          shortcutRegistered = true;
          currentAccelerator = cand;
          shortcutError = '';
          if (cand !== SHORTCUT_CANDIDATES[0]) {
            shortcutNotice = '默认快捷键 ' + acceleratorLabel(SHORTCUT_CANDIDATES[0], platform) + ' 已被其他程序占用，已自动改用 ' + acceleratorLabel(cand, platform);
          } else {
            shortcutNotice = '';
          }
          return true;
        }
        reasons.push(acceleratorLabel(cand, platform) + ' 可能已被其他程序占用');
      } catch (e) {
        reasons.push(acceleratorLabel(cand, platform) + ' 注册失败：' + (e && e.message || e));
      }
    }
    shortcutRegistered = false;
    shortcutNotice = '';
    shortcutError = '快捷键注册失败：' + reasons.join('；');
    return false;
  }

  function unregisterShortcut() {
    try {
      if (globalShortcut && typeof globalShortcut.unregister === 'function') {
        let isReg = false;
        try {
          if (typeof globalShortcut.isRegistered === 'function') isReg = !!globalShortcut.isRegistered(currentAccelerator);
        } catch (e) {}
        if (shortcutRegistered || isReg) globalShortcut.unregister(currentAccelerator);
      }
    } catch (e) {}
    shortcutRegistered = false;
  }

  function init() {
    if (initialized) return getState();
    initialized = true;
    ensureTray();
    const settings = settingsNow();
    if (settings.globalShortcut) registerShortcut();
    else unregisterShortcut();
    if (pendingShow) {
      pendingShow = false;
      showWindow();
    }
    return getState();
  }

  function applySettings() {
    const settings = settingsNow();
    if (settings.globalShortcut) registerShortcut();
    else unregisterShortcut();
    if (!tray || isTrayGone(tray)) ensureTray();
    return getState();
  }

  function handleBeforeQuit() {
    quitting = true;
    unregisterShortcut();
  }

  function handleWillQuit() {
    quitting = true;
    unregisterShortcut();
    destroyTray();
  }

  function handleSecondInstance() {
    secondInstanceCount++;
    if (!initialized && app && typeof app.isReady === 'function' && !app.isReady()) {
      pendingShow = true;
      return false;
    }
    return showWindow();
  }

  function quitApp() {
    quitRequests++;
    quitting = true;
    unregisterShortcut();
    destroyTray();
    try {
      if (app && typeof app.quit === 'function') app.quit();
    } catch (e) {}
    return true;
  }

  function getState() {
    const settings = settingsNow();
    const win = getWindow();
    let windowVisible = null;
    let windowFocused = null;
    if (!isWindowGone(win)) {
      try { windowVisible = typeof win.isVisible === 'function' ? !!win.isVisible() : null; } catch (e) {}
      try { windowFocused = typeof win.isFocused === 'function' ? !!win.isFocused() : null; } catch (e) {}
    }
    return {
      platform,
      closeToTray: settings.closeToTray,
      globalShortcut: settings.globalShortcut,
      trayHintShown: settings.trayHintShown,
      shortcutAccelerator: currentAccelerator,
      shortcutLabel: acceleratorLabel(currentAccelerator, platform),
      shortcutRegistered,
      shortcutError,
      shortcutNotice,
      trayCreated: !!(tray && !isTrayGone(tray)),
      windowVisible,
      windowFocused,
      quitting
    };
  }

  function getDebugState() {
    let osShortcutRegistered = null;
    try {
      if (globalShortcut && typeof globalShortcut.isRegistered === 'function') {
        osShortcutRegistered = !!globalShortcut.isRegistered(currentAccelerator);
      }
    } catch (e) {}
    return {
      initialized,
      trayCreated: !!(tray && !isTrayGone(tray)),
      createdTrayCount,
      secondInstanceCount,
      quitRequests,
      hintAttempts,
      lastHint,
      lastHintMethod,
      shortcutAccelerator: currentAccelerator,
      shortcutLabel: acceleratorLabel(currentAccelerator, platform),
      shortcutRegistered,
      shortcutError,
      shortcutNotice,
      osShortcutRegistered,
      quitting,
      tooltip: lastTooltip,
      menuLabels: lastMenuTemplate.map(it => it && it.label).filter(Boolean)
    };
  }

  function clickTrayMenuItem(label) {
    const item = lastMenuTemplate.find(it => it && it.label === label);
    if (!item || typeof item.click !== 'function') return false;
    item.click();
    return true;
  }

  return {
    init,
    applySettings,
    attachWindow,
    ensureTray,
    destroyTray,
    showWindow,
    hideWindow,
    toggleWindow,
    handleTrayClick,
    registerShortcut,
    unregisterShortcut,
    handleBeforeQuit,
    handleWillQuit,
    handleSecondInstance,
    quitApp,
    getState,
    getDebugState,
    clickTrayMenuItem,
    getTray: () => tray,
    isQuitting: () => quitting
  };
}

module.exports = {
  ACCELERATOR,
  SHORTCUT_CANDIDATES,
  TRAY_TOOLTIP,
  TRAY_HINT,
  TRAY_MENU_LABELS,
  parseBool,
  normalizeSettings,
  acceleratorLabel,
  trayIconCandidates,
  createTrayController
};
