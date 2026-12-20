'use strict';

/* 后台驻留与快速打开：
 *  - 关闭窗口（X）默认隐藏到系统托盘并在后台继续运行，只有托盘菜单「退出」才真正退出；
 *  - 托盘图标单击显示 / 隐藏主窗口，双击始终显示并聚焦；
 *  - 全局快捷键（默认 Ctrl+Alt+P，可在「设置 → 关于 → 后台与快速打开」自定义录制）：
 *    主程序传入 onShortcut 时用于打开 / 收起当前工程速记面板（不显示或聚焦主窗口）；
 *    未传 onShortcut 的旧调用保持切换主窗口；被占用时按候选链自动回退并提示，配置保持不变；
 *  - 首次关闭到托盘时弹一次托盘气泡（或系统通知），说明仍在后台与从哪里退出；
 *  - 单实例由 main.js 的 app.requestSingleInstanceLock + second-instance 负责，收到第二实例时调用这里 showWindow()。
 *
 * 本模块不直接 require('electron')，所有能力通过依赖注入传入，便于在纯 Node 下做单元测试。
 */

const shortcutAccel = require('./renderer/shortcut-accelerator');

/* 自动化测试专用：临时 userData 下可用 PST_TRAY_TEST_DEFAULT_SHORTCUT 覆盖默认组合，
 * 避免已安装应用占用 Ctrl+Alt+P / Ctrl+Alt+Shift+P 导致回归无法验证默认行为。
 * 正常运行（未设置 PST_USER_DATA）始终使用标准默认 CommandOrControl+Alt+P。 */
function resolveDefaultAccelerator() {
  const raw = process.env.PST_TRAY_TEST_DEFAULT_SHORTCUT;
  if (raw && process.env.PST_USER_DATA) {
    const parsed = shortcutAccel.normalizeAccelerator(raw);
    if (parsed.ok) return parsed.accelerator;
  }
  return shortcutAccel.DEFAULT_ACCELERATOR;
}

const ACCELERATOR = resolveDefaultAccelerator();
const FALLBACK_ACCELERATOR = shortcutAccel.withShift(ACCELERATOR) || 'CommandOrControl+Alt+Shift+P';
// 默认组合被其他程序占用时，自动尝试的备用组合（设置页会显示实际生效的组合）。
const SHORTCUT_CANDIDATES = [ACCELERATOR, FALLBACK_ACCELERATOR];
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

function normalizeStoredShortcut(raw) {
  if (raw === undefined || raw === null) {
    return { value: ACCELERATOR, invalid: false, raw: '' };
  }
  const parsed = shortcutAccel.normalizeAccelerator(raw);
  if (parsed.ok) return { value: parsed.accelerator, invalid: false, raw: '' };
  return { value: ACCELERATOR, invalid: true, raw: String(raw) };
}

/* 写入 config.json 的桌面端设置（顶层字段，与 config.ui 外观设置分开）：
 *   closeToTray        关闭按钮最小化到托盘，默认开启
 *   globalShortcut     全局快捷键开关，默认开启
 *   trayHintShown      首次关闭到托盘提示是否已展示，默认否
 *   quickOpenShortcut  快速打开全局快捷键（Electron Accelerator 字符串），默认 CommandOrControl+Alt+P
 */
function normalizeSettings(raw) {
  const c = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  let shortcut = normalizeStoredShortcut(c.quickOpenShortcut);
  // 幂等：若入参已经是 normalizeSettings 的输出（含损坏值元数据），再次规范化仍保留
  // invalid / raw，不因第一遍已回落默认而丢失「配置原值无效」提示与恢复默认清理入口。
  if (!shortcut.invalid && c.quickOpenShortcutInvalid === true &&
      Object.prototype.hasOwnProperty.call(c, 'quickOpenShortcutInvalid') &&
      Object.prototype.hasOwnProperty.call(c, 'quickOpenShortcutRaw') &&
      typeof c.quickOpenShortcutRaw === 'string') {
    const prev = normalizeStoredShortcut(c.quickOpenShortcutRaw);
    if (prev.invalid) shortcut = prev;
  }
  return {
    closeToTray: parseBool(c.closeToTray, true),
    globalShortcut: parseBool(c.globalShortcut, true),
    trayHintShown: parseBool(c.trayHintShown, false),
    quickOpenShortcut: shortcut.value,
    quickOpenShortcutInvalid: shortcut.invalid,
    quickOpenShortcutRaw: shortcut.raw
  };
}

function acceleratorLabel(accel, platform) {
  return shortcutAccel.acceleratorLabel(accel || ACCELERATOR, platform);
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
  // 传入 onShortcut 时（悬浮速记面板），全局快捷键改为打开 / 收起速记面板，不再显示/隐藏主窗口。
  // 不传时保持原有切换主窗口行为，兼容既有单元测试与旧调用。
  const onShortcut = typeof o.onShortcut === 'function' ? o.onShortcut : null;
  const logger = o.logger || console;
  const warn = (msg) => { try { if (logger && typeof logger.warn === 'function') logger.warn(msg); } catch (e) {} };

  let tray = null;
  let shortcutRegistered = false;
  let shortcutError = '';
  let shortcutNotice = '';
  let shortcutConfigInvalid = false;
  let shortcutConfigRaw = '';
  let configuredAccelerator = ACCELERATOR;
  let appliedConfigured = '';
  let currentAccelerator = ACCELERATOR;
  let captureActive = false;
  let quitting = false;
  let initialized = false;
  let pendingShow = false;
  let hintAttempts = 0;
  let lastHint = '';
  let lastHintContent = '';
  let lastHintMethod = 'none';
  let createdTrayCount = 0;
  let secondInstanceCount = 0;
  let quitRequests = 0;
  let lastTooltip = '';
  let lastMenuTemplate = [];
  const attachedWindows = typeof WeakSet === 'function' ? new WeakSet() : null;

  function displayLabel(accel) {
    return acceleratorLabel(accel || configuredAccelerator, platform);
  }

  function defaultShortcutLabel() {
    return displayLabel(ACCELERATOR);
  }

  function settingsNow() {
    return normalizeSettings(readSettings());
  }

  function syncSettingsFrom(settings) {
    const s = settings || settingsNow();
    configuredAccelerator = s.quickOpenShortcut || ACCELERATOR;
    shortcutConfigInvalid = !!s.quickOpenShortcutInvalid;
    shortcutConfigRaw = s.quickOpenShortcutRaw || '';
    return s;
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
    const toggle = { label: TRAY_MENU_LABELS.toggle, click: () => { toggleWindow(); } };
    const items = [];
    if (onShortcut) {
      const quick = {
        label: '打开速记面板',
        click: () => { try { onShortcut(); } catch (e) { warn('[tray] 打开速记面板失败：' + (e && e.message || e)); } }
      };
      if (shortcutRegistered && currentAccelerator) {
        // 只用于右键菜单显示当前快捷键（不重复注册，实际全局注册由 globalShortcut 负责）。
        quick.accelerator = currentAccelerator;
        quick.registerAccelerator = false;
      }
      items.push(quick, toggle);
    } else {
      if (shortcutRegistered && currentAccelerator) {
        // 只用于右键菜单显示当前快捷键（不重复注册，实际全局注册由 globalShortcut 负责）。
        toggle.accelerator = currentAccelerator;
        toggle.registerAccelerator = false;
      }
      items.push(toggle);
    }
    items.push({ type: 'separator' }, { label: TRAY_MENU_LABELS.quit, click: () => { quitApp(); } });
    return items;
  }

  function applyTrayPresentation() {
    const label = shortcutRegistered ? displayLabel(currentAccelerator) : displayLabel(configuredAccelerator);
    const tooltip = shortcutRegistered
      ? (onShortcut
        ? ('项目规范助手 · 速记 ' + label + ' · 点击显示 / 隐藏窗口，右键退出')
        : ('项目规范助手 · 快速打开 ' + label + ' · 点击显示 / 隐藏窗口，右键退出'))
      : TRAY_TOOLTIP;
    lastTooltip = tooltip;
    if (tray && !isTrayGone(tray) && typeof tray.setTooltip === 'function') {
      try { tray.setTooltip(tooltip); } catch (e) {}
    }
    lastMenuTemplate = buildMenuTemplate();
    try {
      if (tray && !isTrayGone(tray) && Menu && typeof Menu.buildFromTemplate === 'function') {
        const menu = Menu.buildFromTemplate(lastMenuTemplate);
        if (menu && typeof tray.setContextMenu === 'function') tray.setContextMenu(menu);
      }
    } catch (e) {}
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
      applyTrayPresentation();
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

  const shortcutHandler = onShortcut
    ? () => { try { onShortcut(); } catch (e) { warn('[tray] 全局快捷键处理失败：' + (e && e.message || e)); } }
    : () => { toggleWindow(); };

  function hintContentForCurrent() {
    if (!shortcutRegistered) return TRAY_HINT.content;
    const label = displayLabel(currentAccelerator);
    if (onShortcut) {
      return '程序仍在后台运行：点击托盘图标显示主窗口，或按 ' + label + ' 打开 / 收起速记面板；右键托盘图标选择「退出」可完全关闭。';
    }
    return '程序仍在后台运行：点击托盘图标或按 ' + label + ' 可重新打开窗口；右键托盘图标选择「退出」可完全关闭。';
  }

  function showFirstHintOnce() {
    const settings = settingsNow();
    if (settings.trayHintShown) return false;
    hintAttempts++;
    lastHint = TRAY_HINT.title;
    const content = hintContentForCurrent();
    lastHintContent = content;
    let method = 'none';
    try {
      if (tray && !isTrayGone(tray) && typeof tray.displayBalloon === 'function') {
        tray.displayBalloon({
          iconType: 'info',
          title: TRAY_HINT.title,
          content: content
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
            const n = new Notification({ title: TRAY_HINT.title, body: content, silent: true });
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
      // 关闭窗口时若正处于快捷键录制态，先结束录制并恢复原快捷键，避免停留在未注册状态。
      if (captureActive) endShortcutCapture();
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

  function isAcceleratorRegistered(accel) {
    try {
      if (globalShortcut && typeof globalShortcut.isRegistered === 'function') return !!globalShortcut.isRegistered(accel);
    } catch (e) {}
    return false;
  }

  function unregisterCurrentInternal() {
    try {
      if (globalShortcut && typeof globalShortcut.unregister === 'function') {
        const isReg = isAcceleratorRegistered(currentAccelerator);
        if (shortcutRegistered || isReg) globalShortcut.unregister(currentAccelerator);
      }
    } catch (e) {}
    shortcutRegistered = false;
  }

  function registerCandidate(cand) {
    try {
      const ok = globalShortcut.register(cand, shortcutHandler);
      if (ok) return { ok: true };
      return { ok: false, reason: displayLabel(cand) + ' 可能已被其他程序占用' };
    } catch (e) {
      return { ok: false, reason: displayLabel(cand) + ' 注册失败：' + (e && e.message || e) };
    }
  }

  function buildCandidates(configured) {
    const list = [];
    const add = (a) => { if (a && list.indexOf(a) < 0) list.push(a); };
    add(configured);
    add(shortcutAccel.withShift(configured));
    for (const c of SHORTCUT_CANDIDATES) add(c);
    return list;
  }

  function invalidConfigWarning() {
    if (!shortcutConfigInvalid) return '';
    const rawLabel = shortcutConfigRaw === '' ? '（空）' : shortcutConfigRaw;
    return '配置中的快捷键「' + rawLabel + '」无效，已回退默认 ' + defaultShortcutLabel() + '（配置保持不变）';
  }

  function buildNotice(effective) {
    const parts = [];
    if (shortcutConfigInvalid) {
      const rawLabel = shortcutConfigRaw === '' ? '（空）' : shortcutConfigRaw;
      parts.push('配置中的快捷键「' + rawLabel + '」无效，已回退默认 ' + defaultShortcutLabel() + '（配置保持不变）');
    }
    if (effective !== configuredAccelerator) {
      if (!shortcutConfigInvalid) {
        if (configuredAccelerator === ACCELERATOR) {
          parts.push('默认快捷键 ' + displayLabel(configuredAccelerator) + ' 已被其他程序占用，已自动改用 ' + displayLabel(effective));
        } else {
          parts.push('已配置的快捷键 ' + displayLabel(configuredAccelerator) + ' 已被其他程序占用，已自动改用 ' + displayLabel(effective) + '（配置保持不变）');
        }
      } else {
        parts.push('默认组合被占用，已自动改用 ' + displayLabel(effective) + '（配置保持不变）');
      }
    }
    return parts.join('；');
  }

  function registerShortcutChain() {
    if (captureActive) return false;
    if (!globalShortcut || typeof globalShortcut.register !== 'function') {
      shortcutRegistered = false;
      currentAccelerator = configuredAccelerator;
      shortcutError = '当前环境不支持全局快捷键';
      shortcutNotice = invalidConfigWarning();
      appliedConfigured = configuredAccelerator;
      return false;
    }
    const candidates = buildCandidates(configuredAccelerator);
    const reasons = [];
    for (const cand of candidates) {
      const res = registerCandidate(cand);
      if (res.ok) {
        shortcutRegistered = true;
        currentAccelerator = cand;
        shortcutError = '';
        shortcutNotice = buildNotice(cand);
        appliedConfigured = configuredAccelerator;
        return true;
      }
      reasons.push(res.reason);
    }
    shortcutRegistered = false;
    currentAccelerator = configuredAccelerator;
    shortcutNotice = invalidConfigWarning();
    shortcutError = '快捷键注册失败：' + reasons.join('；');
    appliedConfigured = configuredAccelerator;
    return false;
  }

  // 兼容旧调用：按当前配置重新注册（启动 / 重新开启时走候选链）。
  function registerShortcut() {
    if (shortcutRegistered) return true;
    syncSettingsFrom(settingsNow());
    const ok = registerShortcutChain();
    applyTrayPresentation();
    return ok;
  }

  function unregisterShortcut() {
    unregisterCurrentInternal();
    applyTrayPresentation();
  }

  function init() {
    if (initialized) return getState();
    initialized = true;
    ensureTray();
    const settings = syncSettingsFrom(settingsNow());
    if (settings.globalShortcut) {
      registerShortcutChain();
    } else {
      unregisterCurrentInternal();
      currentAccelerator = configuredAccelerator;
      shortcutError = '';
      shortcutNotice = invalidConfigWarning();
      appliedConfigured = configuredAccelerator;
    }
    applyTrayPresentation();
    if (pendingShow) {
      pendingShow = false;
      showWindow();
    }
    return getState();
  }

  function applySettings() {
    const settings = syncSettingsFrom(settingsNow());
    if (captureActive) {
      // 录制期间保持未注册，等取消 / 保存后恢复。
      if (!settings.globalShortcut) {
        unregisterCurrentInternal();
        currentAccelerator = configuredAccelerator;
        shortcutError = '';
        shortcutNotice = invalidConfigWarning();
      }
      if (!tray || isTrayGone(tray)) ensureTray();
      applyTrayPresentation();
      return getState();
    }
    if (!settings.globalShortcut) {
      unregisterCurrentInternal();
      currentAccelerator = configuredAccelerator;
      shortcutError = '';
      shortcutNotice = invalidConfigWarning();
      appliedConfigured = configuredAccelerator;
    } else if (shortcutRegistered && appliedConfigured === configuredAccelerator && !shortcutConfigInvalid) {
      // 已按同一配置注册成功（例如 setShortcut 成功后主进程写入 config 再调用 applySettings）：保持。
    } else {
      unregisterCurrentInternal();
      appliedConfigured = '';
      registerShortcutChain();
    }
    if (!tray || isTrayGone(tray)) ensureTray();
    applyTrayPresentation();
    return getState();
  }

  function beginShortcutCapture() {
    if (captureActive) return getState();
    syncSettingsFrom(settingsNow());
    captureActive = true;
    unregisterCurrentInternal();
    // 保留 currentAccelerator 作为旧的生效组合，取消录制 / 注册失败时恢复。
    if (!shortcutRegistered && !settingsNow().globalShortcut) currentAccelerator = configuredAccelerator;
    applyTrayPresentation();
    return getState();
  }

  function endShortcutCapture() {
    if (!captureActive) return getState();
    captureActive = false;
    const settings = syncSettingsFrom(settingsNow());
    if (settings.globalShortcut) {
      if (shortcutRegistered && appliedConfigured === configuredAccelerator && !shortcutConfigInvalid) {
        // 已在录制后保存成功并注册，保持。
      } else {
        if (shortcutRegistered) unregisterCurrentInternal();
        appliedConfigured = '';
        shortcutRegistered = false;
        registerShortcutChain();
      }
    } else {
      unregisterCurrentInternal();
      currentAccelerator = configuredAccelerator;
      shortcutError = '';
      shortcutNotice = invalidConfigWarning();
      appliedConfigured = configuredAccelerator;
    }
    applyTrayPresentation();
    return getState();
  }

  function cancelShortcutCapture() {
    return endShortcutCapture();
  }

  /* 用户显式设置新快捷键：先注销旧组合再注册新组合；
   * 注册失败时恢复旧组合（旧不可用再尝试候选链），不改变配置（由 main.js 决定是否写盘）。 */
  function setShortcut(input) {
    const parsed = shortcutAccel.normalizeAccelerator(input);
    if (!parsed.ok) {
      return {
        ok: false,
        code: parsed.code || 'invalid',
        error: parsed.error || '快捷键格式无效',
        desktop: getState()
      };
    }
    const cand = parsed.accelerator;
    const settings = settingsNow();
    const prev = {
      configured: configuredAccelerator,
      invalid: shortcutConfigInvalid,
      raw: shortcutConfigRaw,
      current: currentAccelerator,
      registered: shortcutRegistered,
      error: shortcutError,
      notice: shortcutNotice,
      appliedConfigured: appliedConfigured
    };
    const wasCapture = captureActive;
    captureActive = false;

    if (!settings.globalShortcut || !globalShortcut || typeof globalShortcut.register !== 'function') {
      unregisterCurrentInternal();
      configuredAccelerator = cand;
      shortcutConfigInvalid = false;
      shortcutConfigRaw = '';
      currentAccelerator = cand;
      shortcutRegistered = false;
      appliedConfigured = cand;
      if (settings.globalShortcut) {
        shortcutError = '当前环境不支持全局快捷键';
        shortcutNotice = '';
      } else {
        shortcutError = '';
        shortcutNotice = '';
      }
      applyTrayPresentation();
      return { ok: true, accelerator: cand, registered: false, desktop: getState() };
    }

    // 先注销旧快捷键（录制期间已经注销也没关系，避免残留）。
    unregisterCurrentInternal();
    const res = registerCandidate(cand);
    if (res.ok) {
      configuredAccelerator = cand;
      shortcutConfigInvalid = false;
      shortcutConfigRaw = '';
      currentAccelerator = cand;
      shortcutRegistered = true;
      shortcutError = '';
      shortcutNotice = '';
      appliedConfigured = cand;
      applyTrayPresentation();
      return { ok: true, accelerator: cand, registered: true, desktop: getState() };
    }

    // 注册失败：恢复旧的生效组合；旧组合也失败时再走旧配置的候选链。
    const oldEffective = prev.current || prev.configured;
    let restored = false;
    if (oldEffective) {
      const r = registerCandidate(oldEffective);
      if (r.ok) {
        restored = true;
        configuredAccelerator = prev.configured;
        shortcutConfigInvalid = prev.invalid;
        shortcutConfigRaw = prev.raw;
        currentAccelerator = oldEffective;
        shortcutRegistered = true;
        shortcutError = prev.error || '';
        shortcutNotice = prev.notice || '';
        appliedConfigured = prev.appliedConfigured || prev.configured;
      }
    }
    if (!restored) {
      configuredAccelerator = prev.configured;
      shortcutConfigInvalid = prev.invalid;
      shortcutConfigRaw = prev.raw;
      currentAccelerator = oldEffective;
      shortcutRegistered = false;
      appliedConfigured = '';
      registerShortcutChain();
    }
    applyTrayPresentation();
    return {
      ok: false,
      code: 'conflict',
      error: '该快捷键被其他程序占用，请换一组',
      accelerator: cand,
      restored: shortcutRegistered,
      wasCapture,
      desktop: getState()
    };
  }

  function triggerActiveShortcut() {
    if (!shortcutRegistered) return false;
    shortcutHandler();
    return true;
  }

  function handleBeforeQuit() {
    quitting = true;
    captureActive = false;
    unregisterCurrentInternal();
  }

  function handleWillQuit() {
    quitting = true;
    captureActive = false;
    unregisterCurrentInternal();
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
    captureActive = false;
    unregisterCurrentInternal();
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
      quickOpenShortcut: configuredAccelerator,
      defaultShortcutAccelerator: ACCELERATOR,
      defaultShortcutLabel: defaultShortcutLabel(),
      shortcutConfiguredAccelerator: configuredAccelerator,
      shortcutConfiguredLabel: displayLabel(configuredAccelerator),
      shortcutConfigInvalid,
      shortcutConfigRaw,
      shortcutAccelerator: currentAccelerator,
      shortcutLabel: displayLabel(currentAccelerator),
      shortcutRegistered,
      shortcutError,
      shortcutNotice,
      shortcutCaptureActive: captureActive,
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
      lastHintContent,
      lastHintMethod,
      shortcutAccelerator: currentAccelerator,
      shortcutLabel: displayLabel(currentAccelerator),
      shortcutConfiguredAccelerator: configuredAccelerator,
      shortcutConfiguredLabel: displayLabel(configuredAccelerator),
      defaultShortcutAccelerator: ACCELERATOR,
      defaultShortcutLabel: defaultShortcutLabel(),
      shortcutRegistered,
      shortcutCaptureActive: captureActive,
      shortcutConfigInvalid,
      shortcutError,
      shortcutNotice,
      osShortcutRegistered,
      quitting,
      tooltip: lastTooltip,
      menuLabels: lastMenuTemplate.map(it => it && it.label).filter(Boolean),
      menuAccelerators: lastMenuTemplate.map(it => it && it.accelerator).filter(Boolean)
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
    beginShortcutCapture,
    endShortcutCapture,
    cancelShortcutCapture,
    isShortcutCaptureActive: () => captureActive,
    setShortcut,
    triggerActiveShortcut,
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
  normalizeAccelerator: shortcutAccel.normalizeAccelerator,
  acceleratorLabel,
  trayIconCandidates,
  createTrayController
};
