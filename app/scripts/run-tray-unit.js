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
    readSettings: () => Object.assign({}, state.settings),
    markHintShown: () => { state.markCalls++; state.settings.trayHintShown = true; },
    getWindow: () => win,
    createWindow: () => {
      state.createdWindows++;
      if (overrides.createWindowResult !== undefined) return overrides.createWindowResult;
      win = makeWindow({ visible: true, focused: true });
      return win;
    },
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
