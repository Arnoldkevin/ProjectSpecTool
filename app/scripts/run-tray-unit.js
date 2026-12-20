'use strict';

/* run-tray-unit.js — 托盘 / 关闭驻留 / 单实例 / 全局快捷键 纯 Node 单元测试
 *
 *   cd app
 *   node scripts/run-tray-unit.js
 *
 * 不启动 Electron：用假的 Tray / Menu / globalShortcut / BrowserWindow / nativeImage
 * 注入 tray-quickopen.js，验证所有可测逻辑。真实 Electron 冒烟见 scripts/run-tray-regression.js。
 * 报告输出到 screenshots/tray-quickopen/tray-unit-report.json（可用 PST_TRAY_OUT 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const outDir = process.env.PST_TRAY_OUT
  ? path.resolve(process.env.PST_TRAY_OUT)
  : path.join(repoDir, 'screenshots', 'tray-quickopen');
fs.mkdirSync(outDir, { recursive: true });

const tq = require(path.join(appDir, 'tray-quickopen.js'));

const checks = [];
function check(pass, name, detail) {
  checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
  console.log('[tray-unit] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------------- 假 Electron 对象 ---------------- */
function makeApp() {
  return {
    quitCalls: 0,
    quit() { this.quitCalls++; }
  };
}

function makeWindow(opts) {
  opts = opts || {};
  const w = {
    visible: opts.visible !== false,
    focused: opts.focused !== false,
    minimized: !!opts.minimized,
    destroyed: false,
    showCalls: 0,
    hideCalls: 0,
    focusCalls: 0,
    restoreCalls: 0,
    closeHandlers: [],
    sessionEndHandlers: [],
    isDestroyed() { return this.destroyed; },
    isVisible() { return this.visible; },
    isFocused() { return this.focused; },
    isMinimized() { return this.minimized; },
    show() { this.visible = true; this.showCalls++; },
    hide() { this.visible = false; this.focused = false; this.hideCalls++; },
    focus() { this.focused = true; this.focusCalls++; },
    restore() { this.minimized = false; this.restoreCalls++; },
    on(evt, fn) {
      if (evt === 'close') this.closeHandlers.push(fn);
      else if (evt === 'query-session-end') this.sessionEndHandlers.push(fn);
    },
    triggerClose() {
      const ev = { prevented: false, preventDefault() { this.prevented = true; } };
      this.closeHandlers.forEach(fn => fn(ev));
      return ev;
    },
    triggerSessionEnd() {
      this.sessionEndHandlers.forEach(fn => fn());
    }
  };
  return w;
}

class FakeTray {
  constructor(icon) {
    this.icon = icon;
    this.destroyed = false;
    this.destroyCalls = 0;
    this.balloons = [];
    this.tooltip = '';
    this.menu = null;
    this.handlers = {};
    FakeTray.instances.push(this);
  }
  on(evt, fn) { (this.handlers[evt] = this.handlers[evt] || []).push(fn); }
  emit(evt, ...args) { (this.handlers[evt] || []).forEach(fn => fn(...args)); }
  setTooltip(t) { this.tooltip = t; }
  setContextMenu(m) { this.menu = m; }
  displayBalloon(opts) { this.balloons.push(opts); }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; this.destroyCalls++; }
}
FakeTray.instances = [];

function makeMenu() {
  return { buildFromTemplate(tpl) { return { items: tpl.slice(), template: tpl }; } };
}

function makeShortcut(opts) {
  opts = opts || {};
  const registered = new Map();
  const calls = [];
  return {
    registered,
    calls,
    register(accel, cb) {
      calls.push(['register', accel]);
      if (opts.fail) return false;
      if (opts.throwError) throw new Error('boom');
      if (Array.isArray(opts.failAccels) && opts.failAccels.indexOf(accel) >= 0) return false;
      registered.set(accel, cb);
      return true;
    },
    unregister(accel) {
      calls.push(['unregister', accel]);
      registered.delete(accel);
    },
    isRegistered(accel) { return registered.has(accel); },
    trigger(accel) {
      const cb = registered.get(accel);
      if (cb) cb();
      return !!cb;
    }
  };
}

function makeNativeImage(opts) {
  opts = opts || {};
  return {
    createFromPath(p) {
      if (opts.pathEmpty) return { isEmpty: () => true };
      return { isEmpty: () => false, getSize: () => ({ width: 16, height: 16 }), resize() { return this; }, __from: p };
    },
    createFromBuffer(buf) {
      if (opts.bufferEmpty) return { isEmpty: () => true };
      return { isEmpty: () => false, getSize: () => ({ width: 256, height: 256 }), resize(o) { this.resized = o; return this; }, __bytes: buf && buf.length };
    }
  };
}

function makeNotificationClass(log) {
  function FakeNotification(opts) {
    this.opts = opts;
    this.showCalls = 0;
    log.push(this);
  }
  FakeNotification.isSupported = () => true;
  FakeNotification.prototype.show = function () { this.showCalls++; };
  return FakeNotification;
}

function makeHarness(overrides) {
  overrides = overrides || {};
  const settings = Object.assign({ closeToTray: true, globalShortcut: true, trayHintShown: false }, overrides.settings || {});
  const state = { settings, markCalls: 0, createdWindows: 0, warnings: [] };
  const app = overrides.app || makeApp();
  let win = overrides.win === undefined ? makeWindow() : overrides.win;
  const shortcut = overrides.shortcut === undefined ? makeShortcut(overrides.shortcutOpts) : overrides.shortcut;
  const Notifications = [];
  const NotificationClass = overrides.Notification === undefined ? makeNotificationClass(Notifications) : overrides.Notification;
  FakeTray.instances = [];
  const TrayClass = overrides.disableTray ? null : (overrides.Tray || FakeTray);
  const ctl = tq.createTrayController({
    app,
    Tray: TrayClass,
    Menu: overrides.Menu || makeMenu(),
    globalShortcut: shortcut,
    nativeImage: overrides.nativeImage || makeNativeImage(),
    Notification: NotificationClass,
    platform: overrides.platform || 'win32',
    appDir: overrides.appDir || appDir,
    resourcesPath: overrides.resourcesPath || '',
    readSettings: typeof overrides.readSettings === 'function' ? overrides.readSettings : () => Object.assign({}, state.settings),
    markHintShown: () => { state.markCalls++; state.settings.trayHintShown = true; },
    getWindow: () => win,
    createWindow: () => {
      state.createdWindows++;
      if (overrides.createWindowResult !== undefined) return overrides.createWindowResult;
      win = makeWindow({ visible: true, focused: true });
      return win;
    },
    onShortcut: overrides.onShortcut,
    logger: { warn(m) { state.warnings.push(String(m)); }, info() {} },
    fs: overrides.fs,
    path: overrides.path
  });
  return {
    ctl, app, shortcut, Notifications, state,
    get win() { return win; },
    setWin(w) { win = w; },
    trays: FakeTray.instances
  };
}

async function main() {
  /* ---------- 1. 设置归一化 / 快捷键显示 ---------- */
  const d0 = tq.normalizeSettings({});
  check(d0.closeToTray === true && d0.globalShortcut === true && d0.trayHintShown === false,
    '设置默认值：关闭到托盘与全局快捷键默认开启、首次提示未展示', JSON.stringify(d0));
  const d1 = tq.normalizeSettings({ closeToTray: false, globalShortcut: false, trayHintShown: true });
  check(d1.closeToTray === false && d1.globalShortcut === false && d1.trayHintShown === true,
    '显式关闭 / 已提示保留在配置里', JSON.stringify(d1));
  const d2 = tq.normalizeSettings({ closeToTray: 'false', globalShortcut: '0', trayHintShown: 'yes' });
  check(d2.closeToTray === false && d2.globalShortcut === false && d2.trayHintShown === false,
    '字符串 false / 0 视为关闭，非法值回落默认', JSON.stringify(d2));
  check(tq.parseBool(true, false) === true && tq.parseBool(false, true) === false && tq.parseBool('abc', true) === true,
    'parseBool 解析布尔 / 回落默认值');
  check(tq.ACCELERATOR === 'CommandOrControl+Alt+P', '默认快捷键为 CommandOrControl+Alt+P', tq.ACCELERATOR);
  check(Array.isArray(tq.SHORTCUT_CANDIDATES) && tq.SHORTCUT_CANDIDATES[0] === 'CommandOrControl+Alt+P' && tq.SHORTCUT_CANDIDATES.length >= 2,
    '快捷键候选：默认 Ctrl+Alt+P 优先，备用组合兜底', JSON.stringify(tq.SHORTCUT_CANDIDATES));
  check(tq.acceleratorLabel('CommandOrControl+Alt+P', 'win32') === 'Ctrl+Alt+P', 'Windows 显示为 Ctrl+Alt+P', tq.acceleratorLabel('CommandOrControl+Alt+P', 'win32'));
  check(tq.acceleratorLabel('CommandOrControl+Alt+P', 'darwin') === 'Command+Alt+P', 'macOS 显示为 Command+Alt+P', tq.acceleratorLabel('CommandOrControl+Alt+P', 'darwin'));

  /* ---------- 2. 托盘图标路径候选 ---------- */
  const candsWin = tq.trayIconCandidates('C:\\app', 'C:\\res', path.win32, 'win32');
  check(candsWin[0].endsWith('C:\\app\\app.ico') && candsWin[1].endsWith('C:\\app\\renderer\\app-icon.png'),
    'Windows 托盘图标优先 app.ico，其次 renderer/app-icon.png', JSON.stringify(candsWin));
  check(candsWin.some(p => p.indexOf('app.asar.unpacked') >= 0 && p.endsWith('app.ico')) && candsWin.some(p => p.indexOf('app.asar.unpacked') >= 0 && p.endsWith('app-icon.png')),
    '打包后包含 app.asar.unpacked 图标兜底路径', JSON.stringify(candsWin));
  const candsMac = tq.trayIconCandidates('/app', '', path.posix, 'darwin');
  check(candsMac[0].endsWith('/app/renderer/app-icon.png'), '非 Windows 优先 PNG 图标', JSON.stringify(candsMac));

  /* ---------- 3. 托盘创建幂等 / 图标兜底 / 菜单 ---------- */
  {
    const h = makeHarness();
    h.ctl.ensureTray();
    h.ctl.ensureTray();
    h.ctl.init();
    check(h.trays.length === 1 && h.ctl.getDebugState().createdTrayCount === 1, '多次初始化 / ensureTray 只创建一个托盘', h.trays.length);
    const tray = h.trays[0];
    check(tray.tooltip.indexOf('项目规范助手') >= 0, '托盘设置 tooltip', tray.tooltip);
    const labels = h.ctl.getDebugState().menuLabels;
    check(labels.indexOf('退出') >= 0 && labels.indexOf('显示 / 隐藏主窗口') >= 0, '托盘右键菜单含显示/隐藏与「退出」', JSON.stringify(labels));
    check(!!tray.menu && Array.isArray(tray.menu.items), '托盘绑定了右键菜单');
    check(tray.handlers['click'] && tray.handlers['click'].length === 1, '托盘只绑定一次单击事件');
    check(tray.handlers['double-click'] && tray.handlers['double-click'].length === 1, '托盘绑定双击事件');
  }
  {
    // 只有 PNG 存在时通过 createFromBuffer 加载
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-tray-icon-'));
    fs.mkdirSync(path.join(tmp, 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'renderer', 'app-icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const h = makeHarness({
      appDir: tmp,
      nativeImage: makeNativeImage({ pathEmpty: true })
    });
    h.ctl.ensureTray();
    check(h.trays.length === 1 && h.trays[0].icon && h.trays[0].icon.__bytes === 4 && h.trays[0].icon.resized && h.trays[0].icon.resized.width === 32,
      '缺少 ICO 时回退到 renderer/app-icon.png（createFromBuffer）并缩放到 32px', JSON.stringify(h.trays[0] && h.trays[0].icon && h.trays[0].icon.resized));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  {
    // 图标完全缺失：不创建托盘，也不抛异常
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-tray-noicon-'));
    const h = makeHarness({ appDir: tmp });
    h.ctl.init();
    check(h.trays.length === 0 && h.ctl.getState().trayCreated === false && h.state.warnings.length >= 1,
      '缺少图标时不创建托盘并记录警告，不崩溃', h.state.warnings.join(' | '));
    h.ctl.attachWindow(h.win);
    const ev = h.win.triggerClose();
    check(ev.prevented === false && h.win.hideCalls === 0, '托盘不可用时关闭事件不拦截（窗口可正常关闭）');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  {
    // Tray 构造抛错：安全降级
    function BrokenTray() { throw new Error('tray boom'); }
    const h = makeHarness({ Tray: BrokenTray });
    h.ctl.init();
    check(h.ctl.getState().trayCreated === false && h.state.warnings.length >= 1, 'Tray 构造失败时安全降级不崩溃', h.state.warnings.join(' | '));
  }

  /* ---------- 4. 托盘点击 / 双击行为 ---------- */
  {
    const h = makeHarness({ win: makeWindow({ visible: false, focused: false }) });
    h.ctl.init();
    const tray = h.trays[0];
    tray.emit('click');
    check(h.win.visible === true && h.win.focused === true && h.win.showCalls === 1 && h.win.focusCalls === 1,
      '窗口隐藏时单击托盘：显示并聚焦', JSON.stringify({ v: h.win.visible, f: h.win.focused, show: h.win.showCalls, focus: h.win.focusCalls }));
    tray.emit('click');
    check(h.win.visible === false && h.win.hideCalls === 1, '窗口在前台时再次单击托盘：隐藏窗口', JSON.stringify({ v: h.win.visible, hide: h.win.hideCalls }));
    tray.emit('click');
    check(h.win.visible === true && h.win.focusCalls === 2, '隐藏后再单击托盘：重新显示并聚焦', JSON.stringify({ v: h.win.visible, focus: h.win.focusCalls }));
    // 可见但不在前台：单击只聚焦不隐藏
    h.win.focused = false;
    tray.emit('click');
    check(h.win.visible === true && h.win.focused === true && h.win.hideCalls === 1, '窗口可见但被遮挡时单击托盘：聚焦而不隐藏', JSON.stringify({ v: h.win.visible, f: h.win.focused, hide: h.win.hideCalls }));
    // 双击：即使已在前台也显示并聚焦（不隐藏）
    h.win.focused = true;
    tray.emit('double-click');
    check(h.win.visible === true && h.win.focused === true && h.win.hideCalls === 1, '双击托盘始终显示并聚焦，不隐藏', JSON.stringify({ v: h.win.visible, hide: h.win.hideCalls, show: h.win.showCalls }));
    // 最小化：双击恢复并聚焦
    h.win.visible = false; h.win.focused = false; h.win.minimized = true;
    tray.emit('double-click');
    check(h.win.minimized === false && h.win.restoreCalls === 1 && h.win.visible === true && h.win.focused === true,
      '最小化时双击托盘：还原并聚焦', JSON.stringify({ min: h.win.minimized, restore: h.win.restoreCalls, v: h.win.visible }));
    // 托盘气泡点击：显示窗口
    h.win.visible = false; h.win.focused = false;
    tray.emit('balloon-click');
    check(h.win.visible === true && h.win.focused === true, '点击托盘气泡提示：显示并聚焦窗口');
  }

  /* ---------- 5. 关闭按钮隐藏到托盘 + 首次提示只一次 ---------- */
  {
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: true, trayHintShown: false } });
    h.ctl.init();
    const tray = h.trays[0];
    h.ctl.attachWindow(h.win);
    // 重复 attach 不应绑定两次
    h.ctl.attachWindow(h.win);
    check(h.win.closeHandlers.length === 1, 'attachWindow 只绑定一次关闭事件', h.win.closeHandlers.length);
    const ev1 = h.win.triggerClose();
    check(ev1.prevented === true, 'closeToTray 开启时关闭事件被拦截（不退出）');
    check(h.win.visible === false && h.win.hideCalls === 1 && h.win.destroyed === false, '关闭后窗口隐藏而非销毁，进程继续运行', JSON.stringify({ v: h.win.visible, hide: h.win.hideCalls }));
    check(tray.balloons.length === 1, '首次关闭到托盘弹一次托盘气泡', tray.balloons.length);
    const b0 = tray.balloons[0] || {};
    check(b0.title === tq.TRAY_HINT.title && String(b0.content || '').indexOf('退出') >= 0 && String(b0.content || '').indexOf('后台') >= 0 && b0.iconType === 'info',
      '首次提示文案说明仍在后台以及从哪里退出', JSON.stringify(b0));
    check(h.state.markCalls === 1 && h.state.settings.trayHintShown === true, '首次提示后写入 trayHintShown=true', h.state.markCalls);
    check(h.ctl.getState().trayHintShown === true, '状态反映 trayHintShown 已记录');
    // 第二次关闭：仍然隐藏，但不再提示
    h.ctl.showWindow();
    const ev2 = h.win.triggerClose();
    check(ev2.prevented === true && h.win.visible === false, '第二次关闭仍隐藏到托盘');
    check(tray.balloons.length === 1 && h.state.markCalls === 1, '第二次关闭不再重复弹气泡提示', tray.balloons.length);
    check(h.win.closeHandlers.length === 1, '重复 attachWindow 不重复绑定 close 回调（只 1 个）', h.win.closeHandlers.length);
  }
  {
    // 首次提示失败时退回系统通知（displayBalloon 缺失）
    const trayLike = [];
    class NoBalloonTray extends FakeTray {
      constructor(icon) { super(icon); this.displayBalloon = undefined; trayLike.push(this); }
    }
    const h = makeHarness({ Tray: NoBalloonTray });
    h.ctl.init();
    h.ctl.attachWindow(h.win);
    h.win.triggerClose();
    check(h.Notifications.length === 1 && h.Notifications[0].showCalls === 1 && h.Notifications[0].opts.title === tq.TRAY_HINT.title && h.Notifications[0].opts.silent === true,
      '托盘不支持气泡时退回静默系统通知', JSON.stringify(h.Notifications[0] && h.Notifications[0].opts));
    check(h.state.settings.trayHintShown === true, '退回系统通知后也标记已提示');
  }
  {
    // 提示已展示过（老用户 / 重启）：不再提示
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: true, trayHintShown: true } });
    h.ctl.init();
    h.ctl.attachWindow(h.win);
    h.win.triggerClose();
    check(h.trays[0].balloons.length === 0 && h.Notifications.length === 0 && h.state.markCalls === 0,
      'trayHintShown=true 时关闭到托盘不再提示');
  }

  /* ---------- 6. 关闭按钮设置关闭 / 真正退出路径 ---------- */
  {
    const h = makeHarness({ settings: { closeToTray: false, globalShortcut: true, trayHintShown: false } });
    h.ctl.init();
    h.ctl.attachWindow(h.win);
    const ev = h.win.triggerClose();
    check(ev.prevented === false && h.win.hideCalls === 0, 'closeToTray 关闭时关闭事件不拦截（窗口关闭并退出）');
    check(h.trays[0].balloons.length === 0, 'closeToTray 关闭时不弹托盘提示');
  }
  {
    // before-quit（更新重启 / app.quit）：真正退出不被拦截，且释放快捷键
    const h = makeHarness();
    h.ctl.init();
    h.ctl.attachWindow(h.win);
    check(h.shortcut.registered.size === 1, '初始化后全局快捷键已注册');
    h.ctl.handleBeforeQuit();
    check(h.ctl.getState().quitting === true && h.shortcut.registered.size === 0, 'before-quit：标记退出意图并释放全局快捷键', h.ctl.getState().quitting);
    const ev = h.win.triggerClose();
    check(ev.prevented === false && h.win.hideCalls === 0, 'before-quit 后关闭事件不再被托盘拦截', JSON.stringify({ prevented: ev.prevented }));
    h.ctl.handleWillQuit();
    check(h.trays[0].destroyed === true && h.trays[0].destroyCalls === 1, 'will-quit：销毁托盘');
    h.ctl.handleWillQuit();
    check(h.trays[0].destroyCalls === 1 && h.ctl.getState().trayCreated === false, '重复 will-quit 安全幂等');
  }
  {
    // Windows 会话结束（关机/注销）：放行关闭
    const h = makeHarness();
    h.ctl.init();
    h.ctl.attachWindow(h.win);
    h.win.triggerSessionEnd();
    const ev = h.win.triggerClose();
    check(ev.prevented === false && h.ctl.isQuitting() === true, 'Windows query-session-end 后关闭事件放行（不阻塞关机/注销）');
  }
  {
    // 托盘菜单「退出」
    const h = makeHarness();
    h.ctl.init();
    h.ctl.attachWindow(h.win);
    const clicked = h.ctl.clickTrayMenuItem('退出');
    check(clicked === true && h.app.quitCalls === 1 && h.ctl.getDebugState().quitRequests === 1, '托盘菜单「退出」调用 app.quit()', JSON.stringify({ clicked, quit: h.app.quitCalls }));
    check(h.shortcut.registered.size === 0 && h.trays[0].destroyed === true && h.ctl.getState().quitting === true,
      '托盘「退出」释放快捷键并销毁托盘', JSON.stringify({ reg: h.shortcut.registered.size, destroyed: h.trays[0].destroyed }));
    const ev = h.win.triggerClose();
    check(ev.prevented === false && h.win.hideCalls === 0, '托盘「退出」后窗口关闭不再被拦截');
  }
  {
    // 托盘菜单「显示 / 隐藏主窗口」
    const h = makeHarness({ win: makeWindow({ visible: true, focused: true }) });
    h.ctl.init();
    h.ctl.clickTrayMenuItem('显示 / 隐藏主窗口');
    check(h.win.visible === false && h.win.hideCalls === 1, '托盘菜单「显示 / 隐藏」在前台时隐藏窗口');
    h.ctl.clickTrayMenuItem('显示 / 隐藏主窗口');
    check(h.win.visible === true && h.win.focused === true && h.win.focusCalls === 1, '托盘菜单「显示 / 隐藏」再次点击显示并聚焦');
  }

  /* ---------- 7. 全局快捷键 ---------- */
  {
    const h = makeHarness();
    h.ctl.init();
    check(h.shortcut.registered.has('CommandOrControl+Alt+P'), '启动时按默认值注册全局快捷键');
    check(h.ctl.getState().shortcutRegistered === true && h.ctl.getState().shortcutLabel === 'Ctrl+Alt+P' && h.ctl.getState().shortcutError === '',
      '状态显示已注册与 Ctrl+Alt+P', JSON.stringify(h.ctl.getState()));
    // 隐藏 -> 快捷键显示聚焦
    h.win.visible = false; h.win.focused = false;
    h.shortcut.trigger('CommandOrControl+Alt+P');
    check(h.win.visible === true && h.win.focused === true && h.win.focusCalls === 1, '按全局快捷键：隐藏时显示并聚焦窗口');
    // 在前台 -> 快捷键隐藏
    h.shortcut.trigger('CommandOrControl+Alt+P');
    check(h.win.visible === false && h.win.hideCalls === 1, '窗口在前台时按全局快捷键：隐藏窗口');
    // 可见但被遮挡 -> 快捷键聚焦而非隐藏
    h.ctl.showWindow(); h.win.focused = false;
    h.shortcut.trigger('CommandOrControl+Alt+P');
    check(h.win.visible === true && h.win.focused === true && h.win.hideCalls === 1, '窗口被遮挡时按全局快捷键：聚焦到前台');
  }
  {
    // 开关：关闭注销、再开重新注册
    const h = makeHarness();
    h.ctl.init();
    h.state.settings.globalShortcut = false;
    h.ctl.applySettings();
    check(h.shortcut.registered.size === 0 && h.ctl.getState().shortcutRegistered === false && h.ctl.getState().globalShortcut === false,
      '关闭全局快捷键：立即注销', JSON.stringify(h.shortcut.calls));
    h.state.settings.globalShortcut = true;
    h.ctl.applySettings();
    check(h.shortcut.registered.size === 1 && h.ctl.getState().shortcutRegistered === true && h.ctl.getState().globalShortcut === true,
      '重新开启全局快捷键：立即注册', JSON.stringify(h.shortcut.calls));
  }
  {
    // 配置默认关闭：启动不注册
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: false, trayHintShown: false } });
    h.ctl.init();
    check(h.shortcut.calls.length === 0 && h.ctl.getState().shortcutRegistered === false, '配置关闭全局快捷键时启动不注册', JSON.stringify(h.shortcut.calls));
  }
  {
    // 默认组合被占用：自动改用备用组合并提示实际生效的组合
    const h = makeHarness({ shortcutOpts: { failAccels: ['CommandOrControl+Alt+P'] } });
    h.ctl.init();
    const s = h.ctl.getState();
    const fallback = tq.SHORTCUT_CANDIDATES[1];
    check(h.shortcut.registered.has(fallback) && !h.shortcut.registered.has('CommandOrControl+Alt+P'),
      '默认快捷键被占用时自动注册备用组合', JSON.stringify(h.shortcut.calls));
    check(s.shortcutRegistered === true && s.shortcutAccelerator === fallback && s.shortcutLabel === 'Ctrl+Alt+Shift+P' &&
      s.shortcutError === '' && s.shortcutNotice.indexOf('Ctrl+Alt+P') >= 0 && s.shortcutNotice.indexOf('Ctrl+Alt+Shift+P') >= 0,
      '备用快捷键生效：状态显示实际组合与占用提示', JSON.stringify({ label: s.shortcutLabel, notice: s.shortcutNotice, err: s.shortcutError }));
    h.win.visible = false; h.win.focused = false;
    h.shortcut.trigger(fallback);
    check(h.win.visible === true && h.win.focused === true, '按备用全局快捷键：隐藏时显示并聚焦窗口');
    h.state.settings.globalShortcut = false;
    h.ctl.applySettings();
    check(h.shortcut.registered.size === 0 && h.ctl.getState().shortcutRegistered === false, '关闭开关时注销实际生效的备用快捷键', JSON.stringify(h.shortcut.calls));
  }
  {
    // 注册失败（被其他程序占用）：记录错误不崩溃
    const h = makeHarness({ shortcutOpts: { fail: true } });
    h.ctl.init();
    const s = h.ctl.getState();
    check(s.shortcutRegistered === false && s.shortcutError.indexOf('Ctrl+Alt+P') >= 0 && s.shortcutError.indexOf('占用') >= 0,
      '快捷键被占用时安全失败并给出中文原因', JSON.stringify({ reg: s.shortcutRegistered, err: s.shortcutError }));
    check(h.ctl.getTray() && !h.ctl.getTray().isDestroyed(), '快捷键注册失败不影响托盘创建');
  }
  {
    // register 抛异常：捕获
    const h = makeHarness({ shortcutOpts: { throwError: true } });
    h.ctl.init();
    const s = h.ctl.getState();
    check(s.shortcutRegistered === false && s.shortcutError.indexOf('boom') >= 0, '快捷键注册抛异常时捕获并记录', s.shortcutError);
  }
  {
    // 环境无 globalShortcut：优雅降级
    const h = makeHarness({ shortcut: null });
    h.ctl.init();
    check(h.ctl.getState().shortcutRegistered === false && h.ctl.getState().shortcutError.indexOf('不支持') >= 0,
      '无全局快捷键能力时优雅降级', h.ctl.getState().shortcutError);
  }

  /* ---------- 8. 单实例 second-instance ---------- */
  {
    const h = makeHarness({ win: makeWindow({ visible: false, focused: false }) });
    h.ctl.init();
    h.ctl.handleSecondInstance();
    check(h.ctl.getDebugState().secondInstanceCount === 1, 'second-instance 计数增加', h.ctl.getDebugState().secondInstanceCount);
    check(h.win.visible === true && h.win.focused === true && h.win.showCalls === 1 && h.win.focusCalls === 1,
      '第二实例触发时：隐藏的主窗口显示并聚焦', JSON.stringify({ v: h.win.visible, f: h.win.focused }));
  }
  {
    // 最小化时恢复
    const h = makeHarness({ win: makeWindow({ visible: true, focused: false, minimized: true }) });
    h.ctl.init();
    h.ctl.handleSecondInstance();
    check(h.win.minimized === false && h.win.restoreCalls === 1 && h.win.focused === true,
      '第二实例触发时：最小化窗口还原并聚焦', JSON.stringify({ min: h.win.minimized, restore: h.win.restoreCalls }));
  }
  {
    // 窗口已销毁 / 不存在：重新创建
    const h = makeHarness({ win: null });
    h.ctl.init();
    h.ctl.handleSecondInstance();
    check(h.state.createdWindows === 1 && h.win && h.win.visible === true && h.win.focused === true,
      '窗口不存在时收到第二实例：重新创建窗口并显示', JSON.stringify({ created: h.state.createdWindows }));
  }
  {
    // 窗口 destroyed 标记：重新创建
    const w0 = makeWindow();
    w0.destroyed = true;
    const h = makeHarness({ win: w0 });
    h.ctl.init();
    h.ctl.handleSecondInstance();
    check(h.state.createdWindows === 1 && h.win !== w0 && h.win.visible === true, '主窗口已销毁时收到第二实例：重建窗口', h.state.createdWindows);
  }

  /* ---------- 9. 状态 / 调试信息 ---------- */
  {
    const h = makeHarness({ settings: { closeToTray: false, globalShortcut: true, trayHintShown: false } });
    h.ctl.init();
    const s = h.ctl.getState();
    check(s.platform === 'win32' && s.closeToTray === false && s.globalShortcut === true && s.shortcutAccelerator === 'CommandOrControl+Alt+P' &&
      s.shortcutLabel === 'Ctrl+Alt+P' && s.shortcutNotice === '' && s.trayCreated === true && s.windowVisible === true && s.quitting === false,
      'getState 返回完整桌面状态', JSON.stringify(s));
    const dbg = h.ctl.getDebugState();
    check(dbg.createdTrayCount === 1 && dbg.osShortcutRegistered === true && dbg.menuLabels.length === 2 && dbg.tooltip.indexOf('项目规范助手') >= 0,
      'getDebugState 暴露托盘 / 菜单 / 系统快捷键状态', JSON.stringify(dbg));
  }

  /* ---------- 10. 自定义快速打开快捷键：解析 / 配置 / 录制 / 冲突回退 ---------- */
  {
    const sa = require(path.join(appDir, 'renderer', 'shortcut-accelerator.js'));

    const a1 = tq.normalizeAccelerator('Ctrl+Alt+K');
    check(a1.ok && a1.accelerator === 'CommandOrControl+Alt+K' && tq.acceleratorLabel(a1.accelerator, 'win32') === 'Ctrl+Alt+K',
      '快捷键解析：Ctrl+Alt+K 规范化并显示为 Ctrl+Alt+K', JSON.stringify(a1));
    const a2 = tq.normalizeAccelerator('ctrl+alt+CTRL+shift+k');
    check(a2.ok && a2.accelerator === 'CommandOrControl+Alt+Shift+K' && a2.modifiers.length === 3,
      '快捷键解析：大小写 / 重复修饰键去重并规范排序', JSON.stringify(a2));
    check(tq.normalizeAccelerator('CommandOrControl+Alt+P').ok === true, '快捷键解析：默认 CommandOrControl+Alt+P 合法');
    const aNoMod = tq.normalizeAccelerator('K');
    check(!aNoMod.ok && aNoMod.code === 'no-modifier', '快捷键解析：缺修饰键拒绝', JSON.stringify(aNoMod));
    const aModOnly = tq.normalizeAccelerator('Ctrl+Alt');
    check(!aModOnly.ok && aModOnly.code === 'modifier-only', '快捷键解析：仅修饰键拒绝', JSON.stringify(aModOnly));
    const aEsc = tq.normalizeAccelerator('Ctrl+Alt+Esc');
    const aEscape = tq.normalizeAccelerator('Ctrl+Alt+Escape');
    check(!aEsc.ok && aEsc.code === 'escape' && !aEscape.ok && aEscape.code === 'escape', '快捷键解析：Esc / Escape 拒绝作为保存键', JSON.stringify({ aEsc, aEscape }));
    const aF = tq.normalizeAccelerator('Ctrl+Shift+F12');
    const aF24 = tq.normalizeAccelerator('Alt+F24');
    const aF25 = tq.normalizeAccelerator('Alt+F25');
    check(aF.ok && aF.accelerator === 'CommandOrControl+Shift+F12' && aF24.ok && aF24.accelerator === 'Alt+F24' && !aF25.ok,
      '快捷键解析：F1–F24 合法，F25 拒绝', JSON.stringify({ aF, aF24, aF25 }));
    const aArrow = tq.normalizeAccelerator('Ctrl+Alt+ArrowLeft');
    check(aArrow.ok && aArrow.accelerator === 'CommandOrControl+Alt+Left' && tq.acceleratorLabel(aArrow.accelerator, 'win32') === 'Ctrl+Alt+←',
      '快捷键解析：方向键规范化为 Electron 名称并显示箭头', JSON.stringify(aArrow));
    const aDigit = tq.normalizeAccelerator('Alt+0');
    const aMulti = tq.normalizeAccelerator('Ctrl+Alt+K+J');
    const aBadKey = tq.normalizeAccelerator('Ctrl+Alt+Foo');
    const aNonStr = tq.normalizeAccelerator(123);
    check(aDigit.ok && aDigit.accelerator === 'Alt+0' && !aMulti.ok && !aBadKey.ok && !aNonStr.ok,
      '快捷键解析：数字合法，多主键 / 未知键 / 非字符串拒绝', JSON.stringify({ aDigit, aMulti, aBadKey, aNonStr }));
    check(tq.acceleratorLabel('Super+Alt+K', 'win32') === 'Win+Alt+K' && tq.acceleratorLabel('Super+Alt+K', 'darwin') === 'Cmd+Alt+K',
      '快捷键显示：Super 在 Windows / macOS 显示为 Win / Cmd');

    const e1 = sa.acceleratorFromEvent({ ctrlKey: true, altKey: true, key: 'k' });
    const e2 = sa.acceleratorFromEvent({ key: 'Control', ctrlKey: true });
    const e3 = sa.acceleratorFromEvent({ key: 'k' });
    const e4 = sa.acceleratorFromEvent({ key: 'Escape' });
    const e5 = sa.acceleratorFromEvent({ ctrlKey: true, altKey: true, shiftKey: true, metaKey: true, key: 'ArrowUp' });
    const e6 = sa.acceleratorFromEvent({ ctrlKey: true, key: ' ' });
    check(e1.ok && e1.accelerator === 'CommandOrControl+Alt+K' && e2.code === 'modifier-only' && e2.preview === 'Ctrl+…' &&
      e3.code === 'no-modifier' && e4.code === 'escape' &&
      e5.ok && e5.accelerator === 'CommandOrControl+Alt+Shift+Super+Up' &&
      e6.ok && e6.accelerator === 'CommandOrControl+Space',
      '键盘事件录制：组合键 / 仅修饰键预览 / 无修饰键 / Esc / 方向键 / 空格', JSON.stringify({ e1, e2, e3, e4, e5, e6 }));

    const n0 = tq.normalizeSettings({});
    check(n0.quickOpenShortcut === 'CommandOrControl+Alt+P' && n0.quickOpenShortcutInvalid === false,
      '配置迁移：旧配置缺少 quickOpenShortcut 时按默认 Ctrl+Alt+P 处理', JSON.stringify(n0));
    const n1 = tq.normalizeSettings({ quickOpenShortcut: 'Ctrl+Alt+K' });
    check(n1.quickOpenShortcut === 'CommandOrControl+Alt+K' && n1.quickOpenShortcutInvalid === false,
      '配置读取：合法自定义快捷键规范化保存值', JSON.stringify(n1));
    const n2 = tq.normalizeSettings({ quickOpenShortcut: 'Hello' });
    const n3 = tq.normalizeSettings({ quickOpenShortcut: 123 });
    const n4 = tq.normalizeSettings({ quickOpenShortcut: '' });
    check(n2.quickOpenShortcut === 'CommandOrControl+Alt+P' && n2.quickOpenShortcutInvalid === true && n2.quickOpenShortcutRaw === 'Hello' &&
      n3.quickOpenShortcutInvalid === true && n3.quickOpenShortcutRaw === '123' && n4.quickOpenShortcutInvalid === true,
      '配置损坏回退：非法 / 非字符串 / 空值回退默认并标记 invalid', JSON.stringify({ n2, n3, n4 }));
    const n2again = tq.normalizeSettings(n2);
    const n4again = tq.normalizeSettings(n4);
    check(n2again.quickOpenShortcut === 'CommandOrControl+Alt+P' && n2again.quickOpenShortcutInvalid === true &&
      n2again.quickOpenShortcutRaw === 'Hello' && n4again.quickOpenShortcutInvalid === true &&
      n4again.quickOpenShortcutRaw === '',
      '配置规范化幂等：已规范化的损坏配置再次规范化仍保留 invalid / raw（双重规范化不丢提示）',
      JSON.stringify({ n2again, n4again }));
  }
  {
    // 主进程 readSettings 若先做过一次 normalizeSettings（历史双重规范化路径），控制器仍应保留损坏标记与原值
    const rawCorrupt = { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'Hello' };
    const hDouble = makeHarness({ readSettings: () => tq.normalizeSettings(rawCorrupt) });
    hDouble.ctl.init();
    const sD = hDouble.ctl.getState();
    check(sD.shortcutConfigInvalid === true && sD.shortcutConfigRaw === 'Hello' &&
      sD.shortcutConfiguredAccelerator === 'CommandOrControl+Alt+P' && sD.shortcutAccelerator === 'CommandOrControl+Alt+P' &&
      sD.shortcutLabel === 'Ctrl+Alt+P' && sD.shortcutRegistered === true &&
      sD.shortcutNotice.indexOf('Hello') >= 0 && sD.shortcutNotice.indexOf('无效') >= 0 && sD.shortcutNotice.indexOf('Ctrl+Alt+P') >= 0,
      '双重规范化回退：控制器仍返回 invalid / 原值 Hello / 实际生效默认与回退提示',
      JSON.stringify({ invalid: sD.shortcutConfigInvalid, raw: sD.shortcutConfigRaw, label: sD.shortcutLabel, notice: sD.shortcutNotice }));
  }
  {
    // 自定义快捷键启动 + 开关保留自定义值
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'Ctrl+Alt+K' } });
    h.ctl.init();
    const s = h.ctl.getState();
    check(h.shortcut.registered.has('CommandOrControl+Alt+K') && !h.shortcut.registered.has('CommandOrControl+Alt+P'),
      '自定义快捷键：启动时注册自定义组合而不是默认组合', JSON.stringify(h.shortcut.calls));
    check(s.quickOpenShortcut === 'CommandOrControl+Alt+K' && s.shortcutConfiguredLabel === 'Ctrl+Alt+K' &&
      s.shortcutLabel === 'Ctrl+Alt+K' && s.shortcutRegistered === true && s.shortcutNotice === '' && s.shortcutConfigInvalid === false,
      '自定义快捷键：状态返回已配置 / 实际生效 / 已注册', JSON.stringify(s));
    h.win.visible = false; h.win.focused = false;
    check(h.ctl.triggerActiveShortcut() === true && h.win.visible === true && h.win.focused === true,
      '自定义快捷键：触发已注册回调可显示并聚焦窗口');
    h.ctl.triggerActiveShortcut();
    check(h.win.visible === false, '自定义快捷键：窗口在前台时再次触发可隐藏窗口');
    h.state.settings.globalShortcut = false;
    h.ctl.applySettings();
    const sOff = h.ctl.getState();
    check(h.shortcut.registered.size === 0 && sOff.globalShortcut === false && sOff.shortcutRegistered === false &&
      sOff.quickOpenShortcut === 'CommandOrControl+Alt+K' && sOff.shortcutLabel === 'Ctrl+Alt+K',
      '关闭全局快捷键：注销但保留自定义配置与显示', JSON.stringify({ calls: h.shortcut.calls, s: sOff }));
    h.state.settings.globalShortcut = true;
    h.ctl.applySettings();
    check(h.shortcut.registered.has('CommandOrControl+Alt+K') && h.ctl.getState().shortcutRegistered === true,
      '重新开启全局快捷键：仍按自定义值注册', JSON.stringify(h.shortcut.calls));
  }
  {
    // 自定义启动冲突：回退链合理且不覆盖用户配置
    const h = makeHarness({
      settings: { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'CommandOrControl+Alt+K' },
      shortcutOpts: { failAccels: ['CommandOrControl+Alt+K'] }
    });
    h.ctl.init();
    const s = h.ctl.getState();
    check(h.shortcut.registered.has('CommandOrControl+Alt+Shift+K') && !h.shortcut.registered.has('CommandOrControl+Alt+K'),
      '自定义快捷键被占用：自动改用加 Shift 的备用组合', JSON.stringify(h.shortcut.calls));
    check(s.shortcutConfiguredAccelerator === 'CommandOrControl+Alt+K' && s.shortcutConfiguredLabel === 'Ctrl+Alt+K' &&
      s.shortcutAccelerator === 'CommandOrControl+Alt+Shift+K' && s.shortcutLabel === 'Ctrl+Alt+Shift+K' &&
      s.shortcutNotice.indexOf('Ctrl+Alt+K') >= 0 && s.shortcutNotice.indexOf('Ctrl+Alt+Shift+K') >= 0 && s.shortcutNotice.indexOf('配置保持不变') >= 0 &&
      s.quickOpenShortcut === 'CommandOrControl+Alt+K',
      '自定义快捷键回退：提示已配置与实际生效组合，配置值不被覆盖', JSON.stringify({ label: s.shortcutLabel, configured: s.shortcutConfiguredLabel, notice: s.shortcutNotice }));
  }
  {
    // 自定义 + 加 Shift 都占用：继续回退默认链
    const h = makeHarness({
      settings: { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'CommandOrControl+Alt+K' },
      shortcutOpts: { failAccels: ['CommandOrControl+Alt+K', 'CommandOrControl+Alt+Shift+K'] }
    });
    h.ctl.init();
    const s = h.ctl.getState();
    check(h.shortcut.registered.has('CommandOrControl+Alt+P') && s.shortcutLabel === 'Ctrl+Alt+P' &&
      s.shortcutConfiguredLabel === 'Ctrl+Alt+K' && s.shortcutNotice.indexOf('Ctrl+Alt+K') >= 0 && s.shortcutNotice.indexOf('Ctrl+Alt+P') >= 0,
      '自定义 + Shift 均被占用：继续回退默认组合并提示', JSON.stringify({ reg: Array.from(h.shortcut.registered.keys()), notice: s.shortcutNotice }));
  }
  {
    // 存储值损坏：回退默认并提示
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'not-a-shortcut' } });
    h.ctl.init();
    const s = h.ctl.getState();
    check(h.shortcut.registered.has('CommandOrControl+Alt+P') && s.shortcutConfigInvalid === true &&
      s.shortcutConfigRaw === 'not-a-shortcut' && s.shortcutLabel === 'Ctrl+Alt+P' &&
      s.shortcutNotice.indexOf('无效') >= 0 && s.shortcutNotice.indexOf('Ctrl+Alt+P') >= 0,
      '配置中的快捷键损坏：启动回退默认并提示无效', JSON.stringify({ label: s.shortcutLabel, notice: s.shortcutNotice, invalid: s.shortcutConfigInvalid }));
  }
  {
    // setShortcut 成功：先注销旧再注册新
    const h = makeHarness();
    h.ctl.init();
    const before = h.shortcut.calls.length;
    const r = h.ctl.setShortcut('Ctrl+Alt+K');
    const calls = h.shortcut.calls.slice(before);
    const iUnreg = calls.findIndex(c => c[0] === 'unregister' && c[1] === 'CommandOrControl+Alt+P');
    const iReg = calls.findIndex(c => c[0] === 'register' && c[1] === 'CommandOrControl+Alt+K');
    const s = h.ctl.getState();
    check(r.ok && r.accelerator === 'CommandOrControl+Alt+K' && iUnreg >= 0 && iReg > iUnreg &&
      h.shortcut.registered.size === 1 && h.shortcut.registered.has('CommandOrControl+Alt+K') &&
      !h.shortcut.registered.has('CommandOrControl+Alt+P'),
      'setShortcut：先注销旧组合再注册新组合', JSON.stringify(calls));
    check(s.shortcutLabel === 'Ctrl+Alt+K' && s.shortcutConfiguredLabel === 'Ctrl+Alt+K' && s.shortcutRegistered === true && s.shortcutNotice === '' && s.shortcutError === '',
      'setShortcut：成功后状态与配置值同步', JSON.stringify(s));
  }
  {
    // setShortcut 非法输入：拒绝且不改动原快捷键
    const h = makeHarness();
    h.ctl.init();
    const before = h.shortcut.calls.length;
    const r = h.ctl.setShortcut('K');
    check(r.ok === false && r.code === 'no-modifier' && h.shortcut.registered.has('CommandOrControl+Alt+P') &&
      h.shortcut.registered.size === 1 && h.shortcut.calls.length === before && h.ctl.getState().shortcutLabel === 'Ctrl+Alt+P',
      'setShortcut：无修饰键被拒绝且原快捷键保持不变', JSON.stringify({ r, calls: h.shortcut.calls }));
  }
  {
    // setShortcut 冲突：恢复旧快捷键并保持原值
    const h = makeHarness({ shortcutOpts: { failAccels: ['CommandOrControl+Alt+K'] } });
    h.ctl.init();
    const r = h.ctl.setShortcut('Ctrl+Alt+K');
    const s = h.ctl.getState();
    check(r.ok === false && r.code === 'conflict' && r.error.indexOf('占用') >= 0 && r.restored === true,
      'setShortcut 冲突：返回占用错误并标记已恢复旧组合', JSON.stringify({ ok: r.ok, code: r.code, error: r.error, restored: r.restored }));
    check(h.shortcut.registered.has('CommandOrControl+Alt+P') && !h.shortcut.registered.has('CommandOrControl+Alt+K') &&
      h.shortcut.registered.size === 1 && s.shortcutLabel === 'Ctrl+Alt+P' && s.shortcutConfiguredLabel === 'Ctrl+Alt+P' && s.shortcutRegistered === true,
      'setShortcut 冲突：旧快捷键恢复注册且状态保持原值', JSON.stringify({ keys: Array.from(h.shortcut.registered.keys()), s }));
  }
  {
    // setShortcut 录制期间冲突：仍恢复旧快捷键
    const h = makeHarness({ shortcutOpts: { failAccels: ['CommandOrControl+Alt+K'] } });
    h.ctl.init();
    h.ctl.beginShortcutCapture();
    check(h.shortcut.registered.size === 0 && h.ctl.getState().shortcutCaptureActive === true,
      '录制开始：临时注销当前快捷键');
    const r = h.ctl.setShortcut('Ctrl+Alt+K');
    const s = h.ctl.getState();
    check(r.ok === false && r.code === 'conflict' && s.shortcutCaptureActive === false && s.shortcutRegistered === true &&
      h.shortcut.registered.has('CommandOrControl+Alt+P') && h.shortcut.registered.size === 1,
      '录制期间保存冲突：恢复旧快捷键并结束录制态', JSON.stringify({ r: { ok: r.ok, code: r.code }, s, reg: Array.from(h.shortcut.registered.keys()) }));
  }
  {
    // 关闭全局快捷键时修改自定义值：只保存不注册，重新开启后按新值注册
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: false, trayHintShown: false } });
    h.ctl.init();
    const r = h.ctl.setShortcut('Ctrl+Alt+J');
    const s = h.ctl.getState();
    check(r.ok && r.registered === false && h.shortcut.registered.size === 0 && h.shortcut.calls.length === 0 &&
      s.quickOpenShortcut === 'CommandOrControl+Alt+J' && s.shortcutConfiguredLabel === 'Ctrl+Alt+J' && s.shortcutRegistered === false,
      '关闭状态下修改快捷键：保留自定义值但不注册', JSON.stringify({ r: { ok: r.ok, registered: r.registered }, s, calls: h.shortcut.calls }));
    // 模拟主进程把新值写入 config.json 后再重新开启开关
    h.state.settings.quickOpenShortcut = 'CommandOrControl+Alt+J';
    h.state.settings.globalShortcut = true;
    h.ctl.applySettings();
    check(h.shortcut.registered.has('CommandOrControl+Alt+J') && h.ctl.getState().shortcutRegistered === true &&
      h.ctl.getState().shortcutLabel === 'Ctrl+Alt+J',
      '重新开启后按关闭期间保存的自定义值注册', JSON.stringify(h.shortcut.calls));
  }
  {
    // 录制 / 取消恢复 + 录制期间不响应快捷键 + 关闭窗口恢复
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'Ctrl+Alt+K' } });
    h.ctl.init();
    const st0 = h.ctl.beginShortcutCapture();
    const dbg0 = h.ctl.getDebugState();
    check(st0.shortcutCaptureActive === true && st0.shortcutRegistered === false && h.shortcut.registered.size === 0 && dbg0.osShortcutRegistered === false,
      '录制态：状态标记 captureActive 且系统已注销快捷键', JSON.stringify({ capture: st0.shortcutCaptureActive, reg: st0.shortcutRegistered, os: dbg0.osShortcutRegistered, keys: Array.from(h.shortcut.registered.keys()) }));
    check(h.ctl.triggerActiveShortcut() === false && h.win.visible === true,
      '录制态：不响应快捷键触发，窗口状态不变');
    const st1 = h.ctl.endShortcutCapture();
    check(st1.shortcutCaptureActive === false && st1.shortcutRegistered === true && h.shortcut.registered.has('CommandOrControl+Alt+K') &&
      h.shortcut.registered.size === 1 && h.ctl.triggerActiveShortcut() === true && h.win.visible === false,
      '取消录制：恢复原自定义快捷键并可正常触发', JSON.stringify({ s: { cap: st1.shortcutCaptureActive, reg: st1.shortcutRegistered }, keys: Array.from(h.shortcut.registered.keys()) }));
    h.ctl.showWindow();
    h.ctl.attachWindow(h.win);
    h.ctl.beginShortcutCapture();
    h.win.triggerClose();
    const st2 = h.ctl.getState();
    check(st2.shortcutCaptureActive === false && st2.shortcutRegistered === true && h.shortcut.registered.has('CommandOrControl+Alt+K') && h.win.visible === false,
      '录制中关闭窗口（隐藏到托盘）：恢复原快捷键注册', JSON.stringify({ cap: st2.shortcutCaptureActive, reg: st2.shortcutRegistered, keys: Array.from(h.shortcut.registered.keys()) }));
  }
  {
    // 录制后保存成功：走新组合且结束录制态
    const h = makeHarness();
    h.ctl.init();
    h.ctl.beginShortcutCapture();
    const r = h.ctl.setShortcut('Ctrl+Alt+J');
    const s = h.ctl.getState();
    check(r.ok && s.shortcutCaptureActive === false && s.shortcutRegistered === true &&
      h.shortcut.registered.has('CommandOrControl+Alt+J') && !h.shortcut.registered.has('CommandOrControl+Alt+P') && h.shortcut.registered.size === 1,
      '录制后保存成功：注册新组合并结束录制态', JSON.stringify({ keys: Array.from(h.shortcut.registered.keys()), s: { cap: s.shortcutCaptureActive, label: s.shortcutLabel } }));
  }
  {
    // 托盘文案 / tooltip / 菜单快捷键 / 首次提示随快捷键更新
    const h = makeHarness({ settings: { closeToTray: true, globalShortcut: true, trayHintShown: false, quickOpenShortcut: 'Ctrl+Alt+K' } });
    h.ctl.init();
    const dbg0 = h.ctl.getDebugState();
    const tray0 = h.trays[0];
    check(dbg0.tooltip.indexOf('Ctrl+Alt+K') >= 0 && tray0.tooltip.indexOf('Ctrl+Alt+K') >= 0 &&
      dbg0.menuLabels.length === 2 && dbg0.menuAccelerators.indexOf('CommandOrControl+Alt+K') >= 0,
      '托盘提示与右键菜单显示自定义快捷键', JSON.stringify({ tooltip: dbg0.tooltip, labels: dbg0.menuLabels, acc: dbg0.menuAccelerators }));
    h.ctl.attachWindow(h.win);
    h.win.triggerClose();
    const balloon = tray0.balloons[0] || {};
    const dbg1 = h.ctl.getDebugState();
    check(balloon.title === tq.TRAY_HINT.title && String(balloon.content || '').indexOf('Ctrl+Alt+K') >= 0 &&
      String(balloon.content || '').indexOf('后台') >= 0 && String(balloon.content || '').indexOf('退出') >= 0 &&
      dbg1.lastHintContent.indexOf('Ctrl+Alt+K') >= 0,
      '首次关闭气泡文案包含当前自定义快捷键', JSON.stringify(balloon));
    // 修改后再更新
    h.ctl.showWindow();
    h.ctl.setShortcut('Ctrl+Alt+J');
    const dbg2 = h.ctl.getDebugState();
    check(dbg2.tooltip.indexOf('Ctrl+Alt+J') >= 0 && h.trays[0].tooltip.indexOf('Ctrl+Alt+J') >= 0 &&
      dbg2.menuAccelerators.indexOf('CommandOrControl+Alt+J') >= 0 && dbg2.menuAccelerators.indexOf('CommandOrControl+Alt+K') < 0,
      '修改快捷键后托盘提示与菜单文案立即更新', JSON.stringify({ tooltip: dbg2.tooltip, acc: dbg2.menuAccelerators }));
    h.state.settings.globalShortcut = false;
    h.ctl.applySettings();
    const dbg3 = h.ctl.getDebugState();
    check(dbg3.tooltip === tq.TRAY_TOOLTIP && dbg3.menuAccelerators.length === 0,
      '关闭全局快捷键后托盘提示恢复基础文案且不显示菜单快捷键', JSON.stringify({ tooltip: dbg3.tooltip, acc: dbg3.menuAccelerators }));
  }
  {
    // onShortcut（悬浮速记面板）：快捷键改为切换速记面板，不切换主窗口；托盘点击/菜单仍显示隐藏主窗口
    let shortcutCalls = 0;
    const h = makeHarness({
      settings: { closeToTray: true, globalShortcut: true, trayHintShown: false },
      onShortcut: () => { shortcutCalls++; }
    });
    h.ctl.init();
    const dbg0 = h.ctl.getDebugState();
    const tray0 = h.trays[0];
    check(shortcutCalls === 0 && dbg0.menuLabels.indexOf('打开速记面板') >= 0 && dbg0.menuLabels.indexOf('显示 / 隐藏主窗口') >= 0 && dbg0.menuLabels.indexOf('退出') >= 0,
      'onShortcut：托盘菜单新增「打开速记面板」并保留显示/隐藏与退出', JSON.stringify(dbg0.menuLabels));
    check(dbg0.menuAccelerators.indexOf('CommandOrControl+Alt+P') >= 0 && dbg0.tooltip.indexOf('速记') >= 0 && dbg0.tooltip.indexOf('Ctrl+Alt+P') >= 0,
      'onShortcut：菜单快捷键与 tooltip 使用速记语义', JSON.stringify({ tooltip: dbg0.tooltip, acc: dbg0.menuAccelerators }));
    const winVis0 = h.win.visible;
    const trig = h.ctl.triggerActiveShortcut();
    check(trig === true && shortcutCalls === 1 && h.win.visible === winVis0 && h.win.hideCalls === 0 && h.win.showCalls === 0,
      'onShortcut：触发全局快捷键只调用速记面板回调，不显示/隐藏主窗口', JSON.stringify({ trig, shortcutCalls, vis: h.win.visible }));
    const quickItem = tray0.menu.template.find(it => it && it.label === '打开速记面板');
    const toggleItem = tray0.menu.template.find(it => it && it.label === '显示 / 隐藏主窗口');
    check(!!quickItem && typeof quickItem.click === 'function' && quickItem.accelerator === 'CommandOrControl+Alt+P' && quickItem.registerAccelerator === false,
      'onShortcut：菜单「打开速记面板」带当前快捷键展示且不重复注册', JSON.stringify(quickItem));
    if (quickItem) quickItem.click();
    check(shortcutCalls === 2, 'onShortcut：点击菜单「打开速记面板」调用同一回调', shortcutCalls);
    if (toggleItem) toggleItem.click();
    check(h.win.visible === false && h.win.hideCalls === 1, 'onShortcut：菜单「显示 / 隐藏主窗口」仍切换主窗口', JSON.stringify({ vis: h.win.visible, hide: h.win.hideCalls }));
    // 首次关闭到托盘的气泡文案也提示速记快捷键
    h.ctl.showWindow();
    h.ctl.attachWindow(h.win);
    h.win.triggerClose();
    const balloon = tray0.balloons[0] || {};
    check(String(balloon.content || '').indexOf('Ctrl+Alt+P') >= 0 && String(balloon.content || '').indexOf('速记面板') >= 0 && String(balloon.content || '').indexOf('退出') >= 0,
      'onShortcut：首次关闭气泡文案提示按快捷键打开/收起速记面板', JSON.stringify(balloon));
    // 自定义快捷键后沿用新组合
    h.ctl.showWindow();
    h.ctl.setShortcut('Ctrl+Alt+J');
    const dbg1 = h.ctl.getDebugState();
    check(dbg1.menuAccelerators.indexOf('CommandOrControl+Alt+J') >= 0 && dbg1.tooltip.indexOf('Ctrl+Alt+J') >= 0 && dbg1.tooltip.indexOf('速记') >= 0,
      'onShortcut：自定义快捷键后菜单与 tooltip 同步', JSON.stringify({ tooltip: dbg1.tooltip, acc: dbg1.menuAccelerators }));
    // 关闭全局快捷键：菜单仍保留「打开速记面板」但不显示快捷键
    h.state.settings.globalShortcut = false;
    h.ctl.applySettings();
    const dbg2 = h.ctl.getDebugState();
    const quickItem2 = h.trays[0].menu.template.find(it => it && it.label === '打开速记面板');
    check(dbg2.menuLabels.indexOf('打开速记面板') >= 0 && dbg2.menuAccelerators.length === 0 && !!quickItem2 && !quickItem2.accelerator,
      'onShortcut：关闭全局快捷键后菜单保留速记项且不显示快捷键', JSON.stringify({ labels: dbg2.menuLabels, acc: dbg2.menuAccelerators }));
    // 录制期间不触发速记回调
    h.state.settings.globalShortcut = true;
    h.ctl.applySettings();
    const callsBeforeCap = shortcutCalls;
    h.ctl.beginShortcutCapture();
    const capTrig = h.ctl.triggerActiveShortcut();
    check(capTrig === false && shortcutCalls === callsBeforeCap, 'onShortcut：录制期间不触发速记回调', JSON.stringify({ capTrig, callsBeforeCap, now: shortcutCalls }));
  }

  const failed = checks.filter(c => !c.pass);
  const report = {
    pass: failed.length === 0,
    suite: 'tray-unit',
    total: checks.length,
    passed: checks.length - failed.length,
    failed: failed.map(c => c.name + ' :: ' + c.detail),
    checks,
    finishedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(outDir, 'tray-unit-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log('\n[tray-unit] RESULT ' + (report.pass ? 'PASS' : 'FAIL') + ' (' + report.passed + '/' + report.total + ')');
  console.log('[tray-unit] 报告：' + path.join(outDir, 'tray-unit-report.json'));
  process.exit(report.pass ? 0 : 1);
}

main().catch(e => {
  console.error('[tray-unit] 执行异常：', e);
  process.exit(1);
});
