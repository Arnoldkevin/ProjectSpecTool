'use strict';

/* regression-tray.js — 托盘 / 关闭驻留 / 单实例 / 全局快捷键 真实 Electron 冒烟
 *
 * 由 main.js 的 runCapture 在 PST_TRAY_REG 模式下调用（只使用临时 userData，见 scripts/run-tray-regression.js）：
 *   smoke             默认配置：托盘创建 / 快捷键注册 / 托盘点击 / X 关闭隐藏 + 首次提示 / 设置页展示 / 托盘退出
 *   persist-1         首次启动：X 关闭触发一次提示 -> 设置页关闭两个开关 -> 持久化 -> 托盘退出
 *   persist-2         复用 persist-1 的 userData：确认两个开关与「已提示」保持 -> 托盘点击 -> 设置页重新开启 -> X 隐藏不再提示 -> 托盘退出
 *   before-quit       X 隐藏后调用 app.quit()：真正退出不被托盘逻辑拦截（模拟更新重启等退出路径）
 *   close-disabled    prewritten closeToTray=false：点 X 直接退出（窗口关闭 -> 退出 0）
 *   single-instance   X 隐藏后启动第二个 Electron 实例（同 userData）：第二实例自动退出，第一实例窗口显示、second-instance 计数增加
 *
 * 每个模式在真正退出前写好报告 tray-reg-<mode>.json；退出路径依赖脚本 run-tray-regression.js 观察进程退出码与耗时。
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const tq = require('./tray-quickopen');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function runRegression(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const app = ctx.app;
  const tray = ctx.tray;
  const quicknote = ctx.quicknote || null;
  const readConfig = ctx.readConfig;
  const mode = String(process.env.PST_TRAY_REG || 'smoke');
  const qnDebug = () => { try { return quicknote && typeof quicknote.getDebugState === 'function' ? quicknote.getDebugState() : null; } catch (e) { return null; } };
  /* RC46 两窗口：速记相关窗口按标题统计（球窗口「项目规范助手 · 速记球」1 个 + 面板窗口「项目规范助手 · 速记面板」1 个；
   * 主窗口隐藏但仍在窗口列表 → 共 3 个窗口），产出条窗口（「项目规范助手 · 新产出」）出现时才计 1。 */
  const qnWinTitles = (dbg) => {
    const ws = (dbg && Array.isArray(dbg.windows)) ? dbg.windows : [];
    const cnt = (re) => ws.filter(w => re.test(String((w && w.title) || ''))).length;
    return { ball: cnt(/速记球$/), panel: cnt(/速记面板$/), strip: cnt(/新产出$/), total: ws.length };
  };
  const qnQuicknoteWindowsOk = (dbg, win) => {
    const wc = qnWinTitles(dbg);
    const stripWanted = dbg && dbg.strip && dbg.strip.exists ? 1 : 0;
    return !!(dbg && dbg.panelOpen === true && dbg.panelWindowVisible === true && dbg.windowCount === 3 && dbg.windowVisible === true &&
      win.isVisible() === false && wc.ball === 1 && wc.panel === 1 && wc.strip === stripWanted && wc.total === 3);
  };
  const waitQnPanel = async (open, timeout) => {
    let last = null;
    await (async () => {
      const end = Date.now() + (timeout || 5000);
      while (Date.now() < end) {
        last = qnDebug();
        if (last && last.panelOpen === open) return true;
        await sleep(80);
      }
      return false;
    })();
    return !!(last && last.panelOpen === open);
  };
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[tray-reg] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const js = code => win.webContents.executeJavaScript(code);
  const waitFor = async (fn, timeout, interval) => {
    const end = Date.now() + (timeout || 12000);
    while (Date.now() < end) {
      try {
        const v = await fn();
        if (v) return v;
      } catch (e) {}
      await sleep(interval || 120);
    }
    return false;
  };
  const appDir = path.resolve(__dirname);
  const reportName = 'tray-reg-' + mode + '.json';

  const writeReport = (extra) => {
    const failed = checks.filter(c => !c.pass);
    const report = Object.assign({
      pass: failed.length === 0,
      mode,
      total: checks.length,
      passed: checks.length - failed.length,
      failed: failed.map(c => c.name + ' :: ' + c.detail),
      checks,
      finishedAt: new Date().toISOString()
    }, extra || {});
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  };

  // 等待真正退出；如果 8 秒后进程还活着，说明退出被卡住，更新报告为失败并返回，让 runCapture 以 app.exit(1) 收尾。
  const expectExit = async (label) => {
    await sleep(8000);
    check(false, label + '：进程应在 8 秒内退出（未卡住）', '8 秒后进程仍在运行');
    writeReport({ hung: true });
    return { pass: false };
  };

  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;e.click();return true;})()');
  const trayDom = () => js('window.__pst && window.__pst.desktopSettingsDom ? window.__pst.desktopSettingsDom() : null');
  const openAbout = async () => {
    await js('window.__pst.apply({page:"settings",settingsSection:"about"})');
    return await waitFor(async () => !!(await trayDom()), 8000);
  };
  const electron = require('electron');
  const osRegistered = (accel) => {
    try { return electron.globalShortcut.isRegistered(accel) === true; } catch (e) { return false; }
  };
  const captureShot = async (name) => {
    try {
      await js('(function(){var e=document.querySelector("[data-desktop-row=\\"globalShortcut\\"]");if(e&&e.scrollIntoView)try{e.scrollIntoView({block:"center"});}catch(x){}})()');
      await sleep(300);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(dir, name), img.toPNG());
      return true;
    } catch (e) { return false; }
  };
  const sendKey = async (keyCode, modifiers) => {
    try { win.webContents.focus(); } catch (e) {}
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    await sleep(60);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(140);
  };
  const enterRecording = async () => {
    const clicked = await click('[data-act="shortcut-record"]');
    if (!clicked) return false;
    return await waitFor(async () => {
      const st = await desktopSafe();
      const d = await trayDom();
      return !!(st && st.shortcutCaptureActive === true && st.shortcutRegistered === false &&
        d && d.recordButton && d.recordButton.pressed === true &&
        d.recordingHint.indexOf('请按下新的组合键') >= 0 && d.recordingHint.indexOf('Esc 取消') >= 0);
    }, 6000);
  };
  const desktopSafe = async () => {
    try { return await js('window.api.getDesktopState().then(function(r){return r && r.ok ? r.desktop : null;})'); }
    catch (e) { return null; }
  };
  const waitCaptureRestored = async (expectAccel) => {
    return await waitFor(async () => {
      const st = await desktopSafe();
      const dbg = tray.getDebugState();
      if (!st || st.shortcutCaptureActive) return false;
      if (expectAccel) {
        if (st.shortcutAccelerator !== expectAccel || st.shortcutRegistered !== true) return false;
        if (osRegistered(expectAccel) !== true) return false;
        if (dbg.shortcutRegistered !== true || dbg.osShortcutRegistered !== true) return false;
      }
      return true;
    }, 7000);
  };

  try {
    fs.mkdirSync(dir, { recursive: true });
    const loaded = await waitFor(() => js('!!window.__pst && window.__pst.hasState && window.__pst.hasState()'), 25000);
    check(loaded, '应用启动并加载界面状态');
    if (!loaded) {
      writeReport();
      return { pass: false };
    }

    const desktop = () => js('window.api.getDesktopState().then(function(r){return r && r.ok ? r.desktop : null;})');
    const state0 = await desktop();
    const dbg0 = tray.getDebugState();
    check(!!state0 && state0.trayCreated === true && dbg0.trayCreated === true, '主进程创建系统托盘', JSON.stringify({ state: state0 && state0.trayCreated, dbg: dbg0.trayCreated }));
    check(dbg0.createdTrayCount === 1, '只创建一个托盘实例（createdTrayCount=1）', dbg0.createdTrayCount);
    check(!!tray.getTray() && typeof tray.getTray().setContextMenu === 'function', '托盘对象可用');
    const CAND_LABELS = tq.SHORTCUT_CANDIDATES.map(a => tq.acceleratorLabel(a, 'win32'));
    const DEFAULT_ACCEL = tq.ACCELERATOR;
    const DEFAULT_LABEL = tq.acceleratorLabel(DEFAULT_ACCEL, 'win32');
    const accelAllowed = !!state0 && (state0.shortcutAccelerator === state0.quickOpenShortcut || tq.SHORTCUT_CANDIDATES.indexOf(state0.shortcutAccelerator) >= 0);
    check(accelAllowed && state0.shortcutLabel === tq.acceleratorLabel(state0.shortcutAccelerator, 'win32'),
      '快捷键候选：默认 ' + DEFAULT_LABEL + '，被占用时自动改用备用组合 ' + CAND_LABELS.slice(1).join('/'),
      JSON.stringify(state0 && { accel: state0.shortcutAccelerator, label: state0.shortcutLabel, configured: state0.quickOpenShortcut, notice: state0.shortcutNotice }));
    const defaultModes = { 'smoke': 1, 'persist-1': 1, 'before-quit': 1, 'single-instance': 1, 'shortcut': 1, 'shortcut-restart': 1, 'shortcut-corrupt': 1 };
    if (defaultModes[mode]) {
      check(!!state0 && state0.closeToTray === true && state0.globalShortcut === true, '默认配置：关闭到托盘与全局快捷键均开启', JSON.stringify(state0 && { close: state0.closeToTray, sc: state0.globalShortcut }));
    }
    check(win.isVisible() === true && win.isDestroyed() === false, '启动后主窗口可见');
    const cb0 = await js('window.__pst.closeButtonInfo()');
    check(!!cb0 && (state0 && state0.closeToTray ? cb0.title.indexOf('托盘') >= 0 : cb0.title === '关闭'), '标题栏关闭按钮提示与开关一致', cb0 && cb0.title);
    if (state0 && state0.globalShortcut) {
      let osReg = false;
      try { osReg = require('electron').globalShortcut.isRegistered(state0.shortcutAccelerator) === true; } catch (e) {}
      check(state0.shortcutRegistered === true && dbg0.osShortcutRegistered === true && osReg === true,
        '全局快捷键已在系统实际注册（默认 ' + DEFAULT_LABEL + '，被占用时自动用备用 ' + CAND_LABELS.slice(1).join('/') + '）',
        JSON.stringify({ registered: state0.shortcutRegistered, osDebug: dbg0.osShortcutRegistered, os: osReg, accelerator: state0.shortcutAccelerator, label: state0.shortcutLabel, notice: state0.shortcutNotice, error: state0.shortcutError }));
    }

    /* ---------- 模式：smoke ---------- */
    if (mode === 'smoke') {
      check(state0 && state0.shortcutRegistered === true && dbg0.osShortcutRegistered === true, '全局快捷键已在系统注册', JSON.stringify({ s: state0 && state0.shortcutRegistered, os: dbg0.osShortcutRegistered }));

      // 托盘点击/双击事件（真实 Tray 对象事件监听）：隐藏 -> 单击显示、隐藏 -> 双击显示
      const realTray = tray.getTray();
      win.hide();
      await sleep(200);
      check(win.isVisible() === false, '测试前主窗口已隐藏');
      realTray.emit('click');
      await sleep(350);
      check(win.isVisible() === true, '单击托盘图标：隐藏的窗口显示出来', win.isVisible());
      win.hide();
      await sleep(200);
      realTray.emit('double-click');
      await sleep(350);
      check(win.isVisible() === true, '双击托盘图标：隐藏的窗口显示并聚焦', win.isVisible());
      // 如果窗口确实在前台（自动化环境有时会被系统前台锁限制），验证再次单击会隐藏。
      if (win.isFocused()) {
        realTray.emit('click');
        await sleep(350);
        check(win.isVisible() === false, '窗口在前台时再次单击托盘：隐藏窗口', win.isVisible());
        realTray.emit('double-click');
        await sleep(350);
        check(win.isVisible() === true, '双击托盘重新显示窗口', win.isVisible());
      } else {
        check(true, '窗口在前台时再次单击托盘：隐藏窗口（自动化环境窗口未获前台焦点，按设计跳过实测；单元测试覆盖）', 'focused=false');
      }

      // 设置页：「后台与快速打开」卡片
      check(await openAbout(), '打开 设置 → 关于 页');
      const dom0 = await trayDom();
      check(!!dom0 && !!dom0.closeToTray && dom0.closeToTray.checked === true && dom0.closeToTray.pressed === true, '设置页「关闭按钮最小化到托盘」开关默认开启', JSON.stringify(dom0 && dom0.closeToTray));
      check(!!dom0 && !!dom0.globalShortcut && dom0.globalShortcut.checked === true && dom0.globalShortcut.pressed === true, '设置页「全局快捷键」开关默认开启', JSON.stringify(dom0 && dom0.globalShortcut));
      check(!!dom0 && dom0.shortcutLabel === state0.shortcutLabel, '设置页能看清当前生效的快捷键', dom0 && dom0.shortcutLabel);
      if (state0.shortcutNotice) {
        check(!!dom0 && dom0.shortcutNotice.indexOf(DEFAULT_LABEL) >= 0 && dom0.shortcutNotice.indexOf(state0.shortcutLabel) >= 0,
          '默认快捷键被占用时设置页提示已改用备用组合', dom0 && dom0.shortcutNotice);
      }
      check(!!dom0 && dom0.shortcutStatus === 'registered' && dom0.shortcutStatusText === '已注册', '设置页显示快捷键已注册状态', dom0 && (dom0.shortcutStatus + '/' + dom0.shortcutStatusText));
      check(!!dom0 && dom0.text.indexOf('右键菜单「退出」') < 0 && dom0.text.indexOf('再次启动') < 0 && dom0.text.indexOf('首次提示') < 0 &&
        dom0.text.indexOf('左键单击') < 0 && dom0.text.indexOf('在任意程序下按') < 0 && dom0.text.indexOf('点右上角关闭') < 0 &&
        /已配置快捷键/.test(dom0.shortcutConfigured || ''),
        '设置页已移除托盘/单实例/首次提示/关闭与快捷键解释性说明，保留「已配置快捷键」等功能信息', dom0 && { configured: dom0.shortcutConfigured, text: dom0.text.slice(0, 120) });
      const domClean0 = await js('(function(){var c=document.querySelector("[data-desktop-settings]");return c?{cardDesc:c.querySelectorAll(".card-desc").length,sr:c.querySelectorAll(".setrules .sr").length,muted:c.querySelectorAll(".formctl > span.muted:not([data-shortcut-configured]):not([data-shortcut-notice])").length}:null;})()');
      check(!!domClean0 && domClean0.cardDesc === 0 && domClean0.sr === 0 && domClean0.muted === 0,
        '后台与快速打开卡片无 card-desc、无托盘说明行、控件下无解释段落', JSON.stringify(domClean0));
      try {
        await sleep(250);
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(dir, 'tray-settings-about.png'), img.toPNG());
      } catch (e) {}

      // X 关闭：隐藏到托盘 + 首次气泡提示一次 + 进程继续运行
      check(await click('#win-close'), '点击标题栏关闭按钮（X）');
      const hidden1 = await waitFor(() => !win.isVisible(), 6000);
      check(hidden1, '点 X 后窗口隐藏而不是退出', win.isVisible());
      await sleep(400);
      check(win.isDestroyed() === false, '窗口未被销毁，主进程继续后台运行');
      const alive = await js('1 + 1').catch(() => 0);
      check(alive === 2, '后台状态下渲染进程仍可响应（未退出）', alive);
      const d1 = tray.getDebugState();
      check(d1.hintAttempts === 1 && d1.lastHintMethod === 'balloon', '首次关闭到托盘调用真实托盘气泡提示一次', JSON.stringify({ n: d1.hintAttempts, method: d1.lastHintMethod, title: d1.lastHint }));
      const cfg1 = readConfig();
      check(cfg1 && cfg1.trayHintShown === true, '首次提示标记写入用户 config.json（trayHintShown=true）', cfg1 && cfg1.trayHintShown);
      check(!!d1.lastHint && d1.lastHint.indexOf('后台') >= 0, '提示标题说明仍在后台运行', d1.lastHint);

      // 托盘单击恢复窗口；再次 X 隐藏不重复提示
      realTray.emit('click');
      await sleep(400);
      check(win.isVisible() === true, '隐藏后单击托盘图标恢复窗口');
      check(await click('#win-close'), '再次点击 X');
      const hidden2 = await waitFor(() => !win.isVisible(), 6000);
      check(hidden2, '再次点 X 仍隐藏到托盘');
      await sleep(400);
      const d2 = tray.getDebugState();
      check(d2.hintAttempts === 1 && d2.createdTrayCount === 1, '第二次关闭不重复提示 / 不重复创建托盘', JSON.stringify({ hints: d2.hintAttempts, trays: d2.createdTrayCount }));

      check(tray.getDebugState().menuLabels.indexOf('退出') >= 0, '托盘右键菜单包含「退出」', JSON.stringify(tray.getDebugState().menuLabels));
      writeReport({ expectNaturalExit: 'tray-exit', hintShown: true });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    /* ---------- 模式：persist-1 ---------- */
    if (mode === 'persist-1') {
      check(state0 && state0.shortcutRegistered === true && dbg0.osShortcutRegistered === true, '全局快捷键已注册', JSON.stringify({ s: state0 && state0.shortcutRegistered, os: dbg0.osShortcutRegistered }));
      check(tray.getDebugState().hintAttempts === 0, '启动时未触发托盘提示', tray.getDebugState().hintAttempts);
      // 先 X 关闭一次，记录首次提示（跨重启保持「已提示」）
      check(await click('#win-close'), '点击 X 关闭到托盘');
      check(await waitFor(() => !win.isVisible(), 6000), '窗口已隐藏');
      await sleep(400);
      const d1 = tray.getDebugState();
      check(d1.hintAttempts === 1 && d1.lastHintMethod === 'balloon', '首次关闭弹一次真实托盘气泡', JSON.stringify({ n: d1.hintAttempts, m: d1.lastHintMethod }));
      check(readConfig().trayHintShown === true, 'trayHintShown 写入 config.json', readConfig().trayHintShown);
      // 托盘点击恢复，进入设置页关闭两个开关
      tray.getTray().emit('click');
      await sleep(400);
      check(win.isVisible() === true, '单击托盘恢复窗口');
      check(await openAbout(), '打开 设置 → 关于');
      check(await click('[data-act="toggle-global-shortcut"]'), '点击关闭「全局快捷键」开关');
      check(await waitFor(() => readConfig().globalShortcut === false, 6000), 'globalShortcut=false 写入 config.json', readConfig().globalShortcut);
      check(await waitFor(() => { try { const gs = require('electron').globalShortcut; return tq.SHORTCUT_CANDIDATES.every(a => gs.isRegistered(a) === false); } catch (e) { return false; } }, 4000),
        '关闭开关后系统快捷键已注销');
      check(await waitFor(async () => { const d = await trayDom(); return !!(d && d.globalShortcut && !d.globalShortcut.checked && d.shortcutStatus === 'off'); }, 5000),
        '设置页快捷键开关与状态同步为关闭', JSON.stringify(await trayDom()));
      check(await click('[data-act="toggle-close-to-tray"]'), '点击关闭「关闭按钮最小化到托盘」开关');
      check(await waitFor(() => readConfig().closeToTray === false, 6000), 'closeToTray=false 写入 config.json', readConfig().closeToTray);
      check(await waitFor(async () => { const d = await trayDom(); return !!(d && d.closeToTray && !d.closeToTray.checked); }, 5000), '设置页托盘开关同步为关闭');
      const st1 = await desktop();
      check(!!st1 && st1.closeToTray === false && st1.globalShortcut === false && st1.shortcutRegistered === false && st1.trayCreated === true,
        '主进程状态反映两个开关已关闭且托盘仍在', JSON.stringify(st1 && { c: st1.closeToTray, g: st1.globalShortcut, r: st1.shortcutRegistered, t: st1.trayCreated }));
      check(tray.getDebugState().menuLabels.indexOf('退出') >= 0, '托盘右键菜单包含「退出」', JSON.stringify(tray.getDebugState().menuLabels));
      writeReport({ expectNaturalExit: 'tray-exit' });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    /* ---------- 模式：persist-2（复用 persist-1 的 userData） ---------- */
    if (mode === 'persist-2') {
      check(dbg0.createdTrayCount === 1, '重启后重新创建一个托盘', dbg0.createdTrayCount);
      check(!!state0 && state0.closeToTray === false && state0.globalShortcut === false, '重启后保留两个开关关闭状态', JSON.stringify(state0 && { c: state0.closeToTray, g: state0.globalShortcut }));
      check(!!state0 && state0.shortcutRegistered === false && dbg0.osShortcutRegistered === false, '重启后快捷键保持未注册', JSON.stringify({ s: state0 && state0.shortcutRegistered, os: dbg0.osShortcutRegistered }));
      check(!!state0 && state0.trayHintShown === true && readConfig().trayHintShown === true, '重启后保留首提示已展示标记', state0 && state0.trayHintShown);
      check(await openAbout(), '打开 设置 → 关于');
      const domP = await trayDom();
      check(!!domP && domP.closeToTray && domP.closeToTray.checked === false && domP.globalShortcut && domP.globalShortcut.checked === false,
        '设置页开关显示上次关闭状态', JSON.stringify(domP && { c: domP.closeToTray, g: domP.globalShortcut }));
      check(!!domP && domP.shortcutLabel === DEFAULT_LABEL && domP.shortcutStatus === 'off', '设置页仍显示默认快捷键 ' + DEFAULT_LABEL + '（已关闭）', domP && (domP.shortcutLabel + '/' + domP.shortcutStatus));
      // 重新开启两个开关
      check(await click('[data-act="toggle-global-shortcut"]'), '点击重新开启「全局快捷键」');
      check(await waitFor(() => readConfig().globalShortcut === true, 6000), 'globalShortcut=true 写回 config.json', readConfig().globalShortcut);
      check(await waitFor(() => { try { const gs = require('electron').globalShortcut; return tq.SHORTCUT_CANDIDATES.some(a => gs.isRegistered(a) === true); } catch (e) { return false; } }, 4000),
        '重新开启后系统快捷键已注册');
      check(await waitFor(async () => { const d = await trayDom(); if (!(d && d.globalShortcut && d.globalShortcut.checked && d.shortcutStatus === 'registered' && d.shortcutStatusText === '已注册')) return false; const st = await desktop(); return !!(st && st.shortcutRegistered && d.shortcutLabel === st.shortcutLabel); }, 5000),
        '设置页快捷键开关与状态同步为已注册', JSON.stringify(await trayDom()));
      check(await click('[data-act="toggle-close-to-tray"]'), '点击重新开启「关闭按钮最小化到托盘」');
      check(await waitFor(() => readConfig().closeToTray === true, 6000), 'closeToTray=true 写回 config.json', readConfig().closeToTray);
      check(await waitFor(async () => { const d = await trayDom(); return !!(d && d.closeToTray && d.closeToTray.checked); }, 5000), '设置页托盘开关同步为开启');
      // 再次 X 关闭：隐藏，但不再重复提示（跨重启记住 trayHintShown）
      check(await click('#win-close'), '重新开启后点击 X 关闭');
      check(await waitFor(() => !win.isVisible(), 6000), '窗口隐藏到托盘');
      await sleep(500);
      const d2 = tray.getDebugState();
      check(d2.hintAttempts === 0, '跨重启后再次关闭到托盘不再重复提示', d2.hintAttempts);
      check(win.isDestroyed() === false, '窗口仍在后台运行');
      tray.getTray().emit('click');
      await sleep(400);
      check(win.isVisible() === true, '托盘单击恢复窗口');
      check(tray.getDebugState().menuLabels.indexOf('退出') >= 0, '托盘右键菜单包含「退出」', JSON.stringify(tray.getDebugState().menuLabels));
      writeReport({ expectNaturalExit: 'tray-exit' });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    /* ---------- 模式：before-quit ---------- */
    if (mode === 'before-quit') {
      check(state0 && state0.shortcutRegistered === true, '全局快捷键已注册（退出时将被释放）');
      check(await click('#win-close'), '点击 X 隐藏到托盘');
      check(await waitFor(() => !win.isVisible(), 6000), '窗口已隐藏到托盘');
      await sleep(300);
      check(tray.getDebugState().hintAttempts === 1, '首次关闭到托盘触发一次提示', tray.getDebugState().hintAttempts);
      writeReport({ expectNaturalExit: 'app-quit', note: '调用 app.quit() 模拟更新重启等真正退出' });
      console.log('[tray-reg] 调用 app.quit()（模拟更新重启等真正退出）…');
      app.quit();
      return await expectExit('app.quit() 真正退出（before-quit）');
    }

    /* ---------- 模式：close-disabled ---------- */
    if (mode === 'close-disabled') {
      check(!!state0 && state0.closeToTray === false && state0.shortcutRegistered === true && state0.trayCreated === true,
        '配置 closeToTray=false 时托盘与快捷键仍可用', JSON.stringify(state0 && { c: state0.closeToTray, s: state0.shortcutRegistered, t: state0.trayCreated }));
      check(await openAbout(), '打开 设置 → 关于');
      const domC = await trayDom();
      check(!!domC && domC.closeToTray && domC.closeToTray.checked === false, '设置页「关闭按钮最小化到托盘」显示已关闭', JSON.stringify(domC && domC.closeToTray));
      const cbC = await js('window.__pst.closeButtonInfo()');
      check(!!cbC && cbC.title === '关闭', '关闭按钮提示为普通「关闭」', cbC && cbC.title);
      writeReport({ expectNaturalExit: 'window-close' });
      check(await click('#win-close'), '点击 X（此时应直接退出程序）');
      return await expectExit('关闭按钮直接退出（closeToTray=false）');
    }

    /* ---------- 模式：single-instance ---------- */
    if (mode === 'single-instance') {
      check(await click('#win-close'), '点击 X 隐藏到托盘');
      check(await waitFor(() => !win.isVisible(), 6000), '窗口已隐藏（准备验证第二实例能把它显示出来）');
      const envChild = Object.assign({}, process.env);
      delete envChild.PST_TRAY_REG;
      delete envChild.PST_CAPTURE_DIR;
      envChild.PST_TRAY_SECOND = '1';
      console.log('[tray-reg] 启动第二个 Electron 实例（同 userData）…');
      const child = spawn(process.execPath, [appDir], {
        cwd: appDir,
        env: envChild,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false
      });
      let childOut = '';
      let childErr = '';
      child.stdout.on('data', d => { childOut += String(d); });
      child.stderr.on('data', d => { childErr += String(d); });
      const childResult = await new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { child.kill(); } catch (e) {}
          resolve({ timedOut: true, code: null, signal: null });
        }, 20000);
        child.on('error', (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ timedOut: false, code: -1, error: err && err.message || String(err) });
        });
        child.on('exit', (code, signal) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ timedOut: false, code, signal });
        });
      });
      check(childResult.timedOut === false && childResult.code === 0, '第二个实例自动退出（未启动第二份程序）',
        JSON.stringify({ timedOut: childResult.timedOut, code: childResult.code, signal: childResult.signal, err: childResult.error || childErr.slice(0, 200) }));
      const restored = await waitFor(async () => {
        const d = tray.getDebugState();
        return d.secondInstanceCount >= 1 && win.isVisible();
      }, 10000);
      const dS = tray.getDebugState();
      check(restored === true, '第一实例收到 second-instance 并显示隐藏的窗口', JSON.stringify({ count: dS.secondInstanceCount, visible: win.isVisible() }));
      check(win.isDestroyed() === false && tray.getDebugState().createdTrayCount === 1, '第一实例继续运行且未重复创建托盘', JSON.stringify({ destroyed: win.isDestroyed(), trays: tray.getDebugState().createdTrayCount }));
      check(readConfig().trayHintShown === true, '第一实例「已提示」状态保持', readConfig().trayHintShown);
      check(tray.getDebugState().menuLabels.indexOf('退出') >= 0, '托盘右键菜单包含「退出」', JSON.stringify(tray.getDebugState().menuLabels));
      writeReport({ expectNaturalExit: 'tray-exit', secondInstanceCode: childResult.code, secondInstanceTimedOut: !!childResult.timedOut, childStderr: childErr.slice(0, 400) });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    /* ---------- 模式：shortcut（自定义快捷键完整流程） ---------- */
    if (mode === 'shortcut') {
      const defaultAccel = tq.ACCELERATOR;
      const defaultLabel = tq.acceleratorLabel(defaultAccel, 'win32');
      const customAccel = tq.normalizeAccelerator('Ctrl+Alt+K').accelerator;
      const customLabel = tq.acceleratorLabel(customAccel, 'win32');
      const finalAccel = tq.normalizeAccelerator('Ctrl+Alt+J').accelerator;
      const finalLabel = tq.acceleratorLabel(finalAccel, 'win32');

      check(!!state0 && state0.quickOpenShortcut === defaultAccel && state0.shortcutConfiguredAccelerator === defaultAccel &&
        state0.shortcutLabel === defaultLabel && state0.shortcutRegistered === true && state0.shortcutConfigInvalid === false,
        '默认配置使用默认快捷键 ' + defaultLabel + ' 并已注册', JSON.stringify(state0 && { cfg: state0.quickOpenShortcut, label: state0.shortcutLabel }));
      check(await openAbout(), '打开 设置 → 关于 页');
      const domS0 = await trayDom();
      check(!!domS0 && domS0.shortcutLabel === defaultLabel && domS0.shortcutConfigured.indexOf(defaultLabel) >= 0 &&
        !!domS0.recordButton && domS0.recordButton.text.indexOf('修改快捷键') >= 0 && domS0.recordButton.pressed === false &&
        !!domS0.resetButton && domS0.resetButton.disabled === true,
        '设置页显示默认快捷键、修改入口与恢复默认按钮（默认态禁用恢复）',
        JSON.stringify({ d: domS0 && { label: domS0.shortcutLabel, cfg: domS0.shortcutConfigured, rec: domS0.recordButton, reset: domS0.resetButton } }));
      await captureShot('shortcut-settings-default.png');

      /* --- 进入录制态：临时注销 + 界面提示 + 截图 --- */
      check(await enterRecording(), '点击「修改快捷键」进入录制态（界面提示按下新组合 / Esc 取消）', JSON.stringify(await trayDom()));
      const stDuring = await desktopSafe();
      const dbgDuring = tray.getDebugState();
      check(!!stDuring && stDuring.shortcutCaptureActive === true && stDuring.shortcutRegistered === false &&
        dbgDuring.shortcutCaptureActive === true && dbgDuring.osShortcutRegistered === false && osRegistered(defaultAccel) === false,
        '录制期间当前快捷键在系统级临时注销',
        JSON.stringify({ st: stDuring && { cap: stDuring.shortcutCaptureActive, reg: stDuring.shortcutRegistered }, os: osRegistered(defaultAccel) }));
      const visDuring = win.isVisible();
      const panelDuring = qnDebug() ? qnDebug().panelOpen : false;
      check(tray.triggerActiveShortcut() === false && win.isVisible() === visDuring && (qnDebug() ? qnDebug().panelOpen : false) === panelDuring,
        '录制期间不响应快捷键触发，窗口不被切走且速记面板不弹出', JSON.stringify({ visibleBefore: visDuring, visibleAfter: win.isVisible(), panel: qnDebug() && qnDebug().panelOpen }));
      await captureShot('shortcut-recording.png');

      /* --- 非法：无修饰键拒绝 --- */
      await sendKey('k', []);
      const noModRejected = await waitFor(async () => {
        const d = await trayDom();
        const st = await desktopSafe();
        return !!(d && d.feedback && d.feedback.kind === 'err' && d.feedback.text.indexOf('修饰键') >= 0 &&
          st && st.shortcutCaptureActive === true);
      }, 4000);
      check(noModRejected, '非法（无修饰键）被拒绝：提示需要修饰键且不保存', JSON.stringify(await trayDom()));
      check(readConfig().quickOpenShortcut === undefined && (await desktopSafe()).shortcutLabel === defaultLabel,
        '非法按键不写 config.json 且原快捷键不变', JSON.stringify({ cfg: readConfig().quickOpenShortcut, label: (await desktopSafe()).shortcutLabel }));

      /* --- 非法：仅修饰键拒绝（保持录制态） --- */
      await sendKey('Control', ['control']);
      const modOnlyRejected = await waitFor(async () => {
        const hint = await js('(function(){var e=document.querySelector("[data-shortcut-record-hint]");return e ? e.textContent : "";})()');
        return hint.indexOf('仅修饰键') >= 0 && hint.indexOf('继续按下主键') >= 0;
      }, 3000);
      check(modOnlyRejected, '非法（仅修饰键）被拒绝：提示继续按下主键且不保存',
        await js('(function(){var e=document.querySelector("[data-shortcut-record-hint]");return e ? e.textContent : "";})()'));
      check((await desktopSafe()).shortcutCaptureActive === true && readConfig().quickOpenShortcut === undefined,
        '仅修饰键被拒绝后仍留在录制态且原配置不变');

      /* --- 仅修饰键预览后按无修饰键（错误分支）：清空 preview，录制提示不残留「当前按下」 --- */
      await sendKey('k', []);
      const previewCleared = await waitFor(async () => {
        const st = await desktopSafe();
        const d = await trayDom();
        const pr = await js('window.__pst.shortcutPreview()');
        return !!(st && st.shortcutCaptureActive === true && pr === '' && d &&
          d.recordingHint.indexOf('当前按下') < 0 && d.recordingHint.indexOf('请按下新的组合键') >= 0 &&
          d.feedback && d.feedback.kind === 'err' && d.feedback.text.indexOf('修饰键') >= 0);
      }, 4000);
      check(previewCleared, '仅修饰键预览后按无修饰键被拒绝：清空 preview，录制提示不残留「当前按下」',
        JSON.stringify({ pr: await js('window.__pst.shortcutPreview()'), d: await trayDom() }));

      /* --- Esc 取消：恢复原快捷键 --- */
      await sendKey('Escape', []);
      const cancelRestored = await waitFor(async () => {
        const st = await desktopSafe();
        const d = await trayDom();
        return !!(st && st.shortcutCaptureActive === false && st.shortcutRegistered === true &&
          st.shortcutLabel === defaultLabel && d && d.recordButton && d.recordButton.pressed === false &&
          d.feedback && d.feedback.kind === 'ok' && d.feedback.text.indexOf('取消录制') >= 0);
      }, 7000);
      check(cancelRestored && osRegistered(defaultAccel) === true && readConfig().quickOpenShortcut === undefined,
        'Esc 取消录制：恢复原快捷键注册并提示已取消，不写 config.json',
        JSON.stringify({ st: await desktopSafe(), d: await trayDom(), os: osRegistered(defaultAccel), cfg: readConfig().quickOpenShortcut }));

      /* --- 冲突：测试进程预先占用目标组合（真实 OS 注册失败） --- */
      let blockerKey = '';
      let blockerAccel = '';
      for (const k of ['L', 'N', 'M', 'U', 'I', 'O', 'Y']) {
        const cand = tq.normalizeAccelerator('Ctrl+Alt+' + k).accelerator;
        let ok = false;
        try { ok = electron.globalShortcut.register(cand, () => {}) === true; } catch (e) { ok = false; }
        if (ok) { blockerKey = k; blockerAccel = cand; break; }
      }
      check(!!blockerAccel && osRegistered(blockerAccel) === true,
        '测试进程先占用一个组合模拟被其他程序占用', blockerAccel);
      check(await enterRecording(), '再次点击「修改快捷键」进入录制态');
      await sendKey(blockerKey.toLowerCase(), ['control', 'alt']);
      const conflictShown = await waitFor(async () => {
        const st = await desktopSafe();
        const d = await trayDom();
        return !!(st && st.shortcutCaptureActive === false && st.shortcutRegistered === true &&
          st.shortcutLabel === defaultLabel && d && d.feedback && d.feedback.kind === 'err' &&
          d.feedback.text.indexOf('占用') >= 0 && d.recordButton && d.recordButton.pressed === false &&
          d.shortcutLabel === defaultLabel);
      }, 7000);
      check(conflictShown, '录制被占用组合：界面明确提示被占用并保持原快捷键显示', JSON.stringify(await trayDom()));
      check(readConfig().quickOpenShortcut === undefined && (await desktopSafe()).shortcutConfiguredAccelerator === defaultAccel,
        '冲突失败不把坏值写入 config.json，配置保持原值', JSON.stringify(readConfig().quickOpenShortcut));
      try { electron.globalShortcut.unregister(blockerAccel); } catch (e) {}
      const dbgConflict = tray.getDebugState();
      check(dbgConflict.shortcutRegistered === true && dbgConflict.osShortcutRegistered === true &&
        osRegistered(defaultAccel) === true && osRegistered(blockerAccel) === false &&
        dbgConflict.shortcutLabel === defaultLabel,
        '冲突失败后恢复注册旧快捷键（系统级已注册）',
        JSON.stringify({ dbg: { reg: dbgConflict.shortcutRegistered, os: dbgConflict.osShortcutRegistered, label: dbgConflict.shortcutLabel }, osDefault: osRegistered(defaultAccel), osBlocker: osRegistered(blockerAccel) }));
      await captureShot('shortcut-error-conflict.png');
      win.hide();
      await sleep(200);
      const conflictTriggered = tray.triggerActiveShortcut();
      const conflictPanelOpen = await waitQnPanel(true, 5000);
      const dbgConflictPanel = qnDebug();
      check(conflictTriggered === true && conflictPanelOpen && win.isVisible() === false &&
        qnQuicknoteWindowsOk(dbgConflictPanel, win),
        '冲突后旧快捷键仍能触发速记面板（不切换主窗口：主窗口隐藏 + 悬浮球窗口 + 面板窗口共 3 个，球/面板窗口各 1 个）',
        JSON.stringify({ triggered: conflictTriggered, panelOpen: dbgConflictPanel && dbgConflictPanel.panelOpen, mode: dbgConflictPanel && dbgConflictPanel.mode, winVisible: win.isVisible(), windows: dbgConflictPanel && dbgConflictPanel.windowCount, winTitles: qnWinTitles(dbgConflictPanel), panelVisible: dbgConflictPanel && dbgConflictPanel.panelWindowVisible }));
      tray.triggerActiveShortcut();
      const conflictPanelClosed = await waitQnPanel(false, 5000);
      check(conflictPanelClosed && win.isVisible() === false, '冲突后旧快捷键再次触发收起速记面板（主窗口保持隐藏）',
        JSON.stringify({ panelOpen: qnDebug() && qnDebug().panelOpen, winVisible: win.isVisible() }));
      win.show();
      await sleep(250);

      /* --- 成功：录制 Ctrl+Alt+K --- */
      check(await enterRecording(), '点击「修改快捷键」进入录制态（准备录制新组合）');
      await sendKey('k', ['control', 'alt']);
      const customOk = await waitFor(async () => {
        const st = await desktopSafe();
        const d = await trayDom();
        const cfg = readConfig();
        return !!(st && st.shortcutCaptureActive === false && st.shortcutRegistered === true &&
          st.shortcutAccelerator === customAccel && st.shortcutConfiguredAccelerator === customAccel &&
          st.shortcutLabel === customLabel && cfg && cfg.quickOpenShortcut === customAccel &&
          osRegistered(customAccel) === true && osRegistered(defaultAccel) === false &&
          d && d.shortcutLabel === customLabel && d.shortcutAccelerator === customAccel &&
          d.feedback && d.feedback.kind === 'ok' && d.feedback.text.indexOf(customLabel) >= 0 &&
          d.recordButton && d.recordButton.pressed === false && d.resetButton && d.resetButton.disabled === false);
      }, 8000);
      check(customOk, '录制 ' + customLabel + ' 成功：立即生效、写入 config.json、释放旧组合并提示成功',
        JSON.stringify({ cfg: readConfig().quickOpenShortcut, st: await desktopSafe(), d: await trayDom(), osNew: osRegistered(customAccel), osOld: osRegistered(defaultAccel) }));
      await captureShot('shortcut-success.png');
      const dbgCustom = tray.getDebugState();
      check(dbgCustom.tooltip.indexOf(customLabel) >= 0 && dbgCustom.menuAccelerators.indexOf(customAccel) >= 0,
        '托盘 tooltip 与右键菜单文案同步为新快捷键',
        JSON.stringify({ tooltip: dbgCustom.tooltip, acc: dbgCustom.menuAccelerators }));
      win.hide();
      await sleep(200);
      const customTriggered = tray.triggerActiveShortcut();
      const customPanelOpen = await waitQnPanel(true, 5000);
      const dbgCustomPanel = qnDebug();
      check(customTriggered === true && customPanelOpen && win.isVisible() === false &&
        qnQuicknoteWindowsOk(dbgCustomPanel, win),
        '新自定义快捷键触发速记面板（点击同一面板 toggle，不显示主窗口：主窗口隐藏 + 悬浮球窗口 + 面板窗口共 3 个，球/面板窗口各 1 个）',
        JSON.stringify({ triggered: customTriggered, panelOpen: dbgCustomPanel && dbgCustomPanel.panelOpen, mode: dbgCustomPanel && dbgCustomPanel.mode, winVisible: win.isVisible(), windows: dbgCustomPanel && dbgCustomPanel.windowCount, winTitles: qnWinTitles(dbgCustomPanel), panelVisible: dbgCustomPanel && dbgCustomPanel.panelWindowVisible }));
      tray.triggerActiveShortcut();
      const customPanelClosed = await waitQnPanel(false, 5000);
      check(customPanelClosed && win.isVisible() === false, '新自定义快捷键再次触发收起速记面板',
        JSON.stringify({ panelOpen: qnDebug() && qnDebug().panelOpen, winVisible: win.isVisible() }));
      win.show();
      await sleep(250);
      check(await click('#win-close'), '点击 X 隐藏到托盘（触发首次提示）');
      check(await waitFor(() => !win.isVisible(), 6000), '窗口已隐藏到托盘');
      await sleep(400);
      const dbgHint = tray.getDebugState();
      check(dbgHint.hintAttempts === 1 && dbgHint.lastHintContent.indexOf(customLabel) >= 0 &&
        readConfig().trayHintShown === true && readConfig().quickOpenShortcut === customAccel,
        '首次隐藏气泡文案同步使用新快捷键，配置保留自定义值',
        JSON.stringify({ hints: dbgHint.hintAttempts, content: dbgHint.lastHintContent, cfg: readConfig().quickOpenShortcut }));
      tray.getTray().emit('click');
      await sleep(450);
      check(win.isVisible() === true, '托盘单击恢复窗口');

      /* --- 关闭 / 重新开启 globalShortcut 保留自定义值 --- */
      check(await click('[data-act="toggle-global-shortcut"]'), '点击关闭「全局快捷键」开关');
      const offKept = await waitFor(async () => {
        const st = await desktopSafe();
        const cfg = readConfig();
        return !!(cfg.globalShortcut === false && cfg.quickOpenShortcut === customAccel && st &&
          st.globalShortcut === false && st.shortcutRegistered === false &&
          st.shortcutConfiguredLabel === customLabel && osRegistered(customAccel) === false);
      }, 6000);
      check(offKept && tray.getDebugState().menuAccelerators.length === 0,
        '关闭开关：注销快捷键但保留自定义配置与显示', JSON.stringify({ cfg: readConfig(), st: await desktopSafe(), acc: tray.getDebugState().menuAccelerators }));

      /* --- 关闭开关时修改快捷键：只保存不注册，反馈 / toast 不声称立即生效 --- */
      check(await enterRecording(), '关闭开关后点击「修改快捷键」进入录制态');
      await sendKey('k', ['control', 'alt']);
      const offSaved = await waitFor(async () => {
        const st = await desktopSafe();
        const cfg = readConfig();
        const d = await trayDom();
        return !!(st && st.globalShortcut === false && st.shortcutCaptureActive === false &&
          st.shortcutRegistered === false && cfg.globalShortcut === false &&
          cfg.quickOpenShortcut === customAccel && st.shortcutConfiguredLabel === customLabel &&
          osRegistered(customAccel) === false && d && d.recordButton && d.recordButton.pressed === false &&
          d.feedback && d.feedback.kind === 'ok' && d.feedback.text.indexOf(customLabel) >= 0 &&
          d.feedback.text.indexOf('立即生效') < 0 && d.feedback.text.indexOf('开启全局快捷键后生效') >= 0);
      }, 7000);
      const toastOff = await js('(function(){var e=document.querySelector(".toast");return e?e.textContent:"";})()');
      check(offSaved && toastOff.indexOf(customLabel) >= 0 && toastOff.indexOf('立即生效') < 0 &&
        toastOff.indexOf('开启全局快捷键后生效') >= 0,
        '关闭开关时保存快捷键：反馈与 toast 准确提示开启后生效，不写“立即生效”',
        JSON.stringify({ feedback: (await trayDom()).feedback, toast: toastOff, st: await desktopSafe() }));

      check(await click('[data-act="toggle-global-shortcut"]'), '点击重新开启「全局快捷键」开关');
      const onKept = await waitFor(async () => {
        const st = await desktopSafe();
        const cfg = readConfig();
        const d = await trayDom();
        return !!(cfg.globalShortcut === true && cfg.quickOpenShortcut === customAccel && st &&
          st.shortcutRegistered === true && st.shortcutLabel === customLabel && st.shortcutAccelerator === customAccel &&
          osRegistered(customAccel) === true && d && d.shortcutLabel === customLabel && d.shortcutStatus === 'registered');
      }, 6000);
      check(onKept, '重新开启开关：按保留的自定义快捷键 ' + customLabel + ' 注册', JSON.stringify({ st: await desktopSafe(), cfg: readConfig() }));

      /* --- 恢复默认 --- */
      check(await click('[data-act="shortcut-reset"]'), '点击「恢复默认」');
      const resetOk = await waitFor(async () => {
        const st = await desktopSafe();
        const cfg = readConfig();
        const d = await trayDom();
        return !!(cfg.quickOpenShortcut === defaultAccel && st && st.shortcutRegistered === true &&
          st.shortcutAccelerator === defaultAccel && st.shortcutConfiguredAccelerator === defaultAccel &&
          st.shortcutLabel === defaultLabel && st.shortcutConfiguredLabel === defaultLabel &&
          osRegistered(defaultAccel) === true && osRegistered(customAccel) === false &&
          d && d.shortcutLabel === defaultLabel && d.feedback && d.feedback.kind === 'ok' &&
          d.feedback.text.indexOf(defaultLabel) >= 0 && d.resetButton && d.resetButton.disabled === true);
      }, 8000);
      check(resetOk, '恢复默认：回到 ' + defaultLabel + ' 并写入 config.json',
        JSON.stringify({ cfg: readConfig().quickOpenShortcut, st: await desktopSafe(), d: await trayDom(), osDef: osRegistered(defaultAccel), osOld: osRegistered(customAccel) }));

      /* --- 写入最终自定义 Ctrl+Alt+J，供重启回归验证 --- */
      check(await enterRecording(), '设置最终自定义快捷键前进入录制态');
      await sendKey('j', ['control', 'alt']);
      const finalOk = await waitFor(async () => {
        const st = await desktopSafe();
        const cfg = readConfig();
        const d = await trayDom();
        return !!(cfg.quickOpenShortcut === finalAccel && st && st.shortcutRegistered === true &&
          st.shortcutAccelerator === finalAccel && st.shortcutLabel === finalLabel &&
          osRegistered(finalAccel) === true && osRegistered(defaultAccel) === false &&
          d && d.shortcutLabel === finalLabel && d.feedback && d.feedback.kind === 'ok');
      }, 8000);
      check(finalOk, '录制最终自定义快捷键 ' + finalLabel + ' 成功并写入 config.json',
        JSON.stringify({ cfg: readConfig().quickOpenShortcut, st: await desktopSafe(), d: await trayDom() }));
      const dbgFinal = tray.getDebugState();
      check(dbgFinal.tooltip.indexOf(finalLabel) >= 0 && dbgFinal.menuAccelerators.indexOf(finalAccel) >= 0,
        '托盘文案更新为最终自定义快捷键', JSON.stringify({ tooltip: dbgFinal.tooltip, acc: dbgFinal.menuAccelerators }));
      writeReport({ expectNaturalExit: 'tray-exit', defaultAccel, defaultLabel, customAccel, finalAccel });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    /* ---------- 模式：shortcut-restart（复用 shortcut 的 userData） ---------- */
    if (mode === 'shortcut-restart') {
      const defaultAccel = tq.ACCELERATOR;
      const defaultLabel = tq.acceleratorLabel(defaultAccel, 'win32');
      const finalAccel = tq.normalizeAccelerator('Ctrl+Alt+J').accelerator;
      const finalLabel = tq.acceleratorLabel(finalAccel, 'win32');
      const cfg0 = readConfig();
      check(!!state0 && cfg0.quickOpenShortcut === finalAccel && state0.quickOpenShortcut === finalAccel &&
        state0.shortcutConfiguredAccelerator === finalAccel && state0.shortcutConfiguredLabel === finalLabel &&
        state0.shortcutAccelerator === finalAccel && state0.shortcutLabel === finalLabel && state0.shortcutRegistered === true,
        '重启后仍按自定义快捷键 ' + finalLabel + ' 注册并显示',
        JSON.stringify({ cfg: cfg0.quickOpenShortcut, st: state0 && { reg: state0.shortcutRegistered, accel: state0.shortcutAccelerator, label: state0.shortcutLabel } }));
      check(osRegistered(finalAccel) === true && osRegistered(defaultAccel) === false && dbg0.osShortcutRegistered === true,
        '重启后系统级注册的是自定义组合，默认组合已释放',
        JSON.stringify({ osCustom: osRegistered(finalAccel), osDefault: osRegistered(defaultAccel), dbgOs: dbg0.osShortcutRegistered }));
      check(dbg0.tooltip.indexOf(finalLabel) >= 0 && dbg0.menuAccelerators.indexOf(finalAccel) >= 0,
        '重启后托盘 tooltip 与右键菜单保留自定义快捷键文案',
        JSON.stringify({ tooltip: dbg0.tooltip, acc: dbg0.menuAccelerators }));
      check(await openAbout(), '打开 设置 → 关于 页');
      const domR = await trayDom();
      check(!!domR && domR.shortcutLabel === finalLabel && domR.shortcutConfigured.indexOf(finalLabel) >= 0 &&
        !!domR.recordButton && domR.recordButton.pressed === false && !!domR.resetButton && domR.resetButton.disabled === false &&
        domR.shortcutStatus === 'registered',
        '设置页展示重启后保留的自定义快捷键', JSON.stringify(domR && { label: domR.shortcutLabel, cfg: domR.shortcutConfigured, rec: domR.recordButton, reset: domR.resetButton }));
      win.hide();
      await sleep(200);
      const restartTriggered = tray.triggerActiveShortcut();
      const restartPanelOpen = await waitQnPanel(true, 5000);
      const dbgRestartPanel = qnDebug();
      check(restartTriggered === true && restartPanelOpen && win.isVisible() === false &&
        qnQuicknoteWindowsOk(dbgRestartPanel, win),
        '重启后自定义快捷键仍能触发速记面板（不切换主窗口：主窗口隐藏 + 悬浮球窗口 + 面板窗口共 3 个）',
        JSON.stringify({ triggered: restartTriggered, panelOpen: dbgRestartPanel && dbgRestartPanel.panelOpen, winVisible: win.isVisible(), windows: dbgRestartPanel && dbgRestartPanel.windowCount, winTitles: qnWinTitles(dbgRestartPanel), panelVisible: dbgRestartPanel && dbgRestartPanel.panelWindowVisible }));
      tray.triggerActiveShortcut();
      const restartPanelClosed = await waitQnPanel(false, 5000);
      check(restartPanelClosed && win.isVisible() === false, '重启后自定义快捷键再次触发收起速记面板',
        JSON.stringify({ panelOpen: qnDebug() && qnDebug().panelOpen, winVisible: win.isVisible() }));
      win.show();
      await sleep(250);

      /* --- 录制中切页取消并恢复 --- */
      check(await enterRecording(), '录制态：准备测试切页取消');
      check(osRegistered(finalAccel) === false && (await desktopSafe()).shortcutCaptureActive === true,
        '录制期间自定义快捷键已临时注销', JSON.stringify({ os: osRegistered(finalAccel) }));
      check(await click('[data-set="appearance"]'), '录制中切换到其它设置分页');
      const pageSwitchOk = await waitCaptureRestored(finalAccel);
      const setSection = await js('window.__pst.settingsSection()');
      check(pageSwitchOk && setSection === 'appearance' && osRegistered(finalAccel) === true,
        '切页取消录制：恢复原自定义快捷键注册并完成切页',
        JSON.stringify({ restored: pageSwitchOk, section: setSection, os: osRegistered(finalAccel) }));
      check(await openAbout(), '返回 设置 → 关于 页');

      /* --- 录制中失焦取消并恢复 --- */
      check(await enterRecording(), '录制态：准备测试失焦取消');
      await js('window.dispatchEvent(new Event("blur"))');
      const blurOk = await waitCaptureRestored(finalAccel);
      const domBlur = await trayDom();
      check(blurOk && osRegistered(finalAccel) === true && !!domBlur && domBlur.recordButton && domBlur.recordButton.pressed === false,
        '失焦取消录制：恢复原自定义快捷键注册与界面状态',
        JSON.stringify({ restored: blurOk, os: osRegistered(finalAccel), rec: domBlur && domBlur.recordButton }));

      /* --- 录制中关闭窗口取消并恢复 --- */
      check(await enterRecording(), '录制态：准备测试关闭窗口取消');
      check(await click('#win-close'), '录制中点击窗口关闭（隐藏到托盘）');
      const closedHidden = await waitFor(() => !win.isVisible(), 6000);
      const closeRestored = await waitCaptureRestored(finalAccel);
      check(closedHidden && closeRestored && osRegistered(finalAccel) === true,
        '录制中关闭窗口：隐藏到托盘且恢复原自定义快捷键注册',
        JSON.stringify({ hidden: closedHidden, restored: closeRestored, os: osRegistered(finalAccel) }));
      tray.getTray().emit('click');
      await sleep(400);
      check(win.isVisible() === true, '托盘单击恢复窗口');
      check(readConfig().quickOpenShortcut === finalAccel && readConfig().trayHintShown === true,
        '重启与取消录制未改动自定义配置', JSON.stringify({ sc: readConfig().quickOpenShortcut }));
      writeReport({ expectNaturalExit: 'tray-exit', finalAccel, finalLabel });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    /* ---------- 模式：shortcut-corrupt（真实 main 启动路径：config.json 中损坏的快捷键值） ---------- */
    if (mode === 'shortcut-corrupt') {
      const defaultAccel = tq.ACCELERATOR;
      const defaultLabel = tq.acceleratorLabel(defaultAccel, 'win32');
      const cfgStart = readConfig();
      check(!!cfgStart && cfgStart.quickOpenShortcut === 'Hello',
        '启动前临时 config.json 预置损坏值 Hello', JSON.stringify(cfgStart && { sc: cfgStart.quickOpenShortcut }));
      check(!!state0 && state0.shortcutConfigInvalid === true && state0.shortcutConfigRaw === 'Hello' &&
        state0.shortcutConfiguredAccelerator === defaultAccel && state0.shortcutAccelerator === defaultAccel &&
        state0.shortcutLabel === defaultLabel && state0.shortcutRegistered === true &&
        state0.shortcutNotice.indexOf('Hello') >= 0 && state0.shortcutNotice.indexOf('无效') >= 0 &&
        state0.shortcutNotice.indexOf(defaultLabel) >= 0 && state0.shortcutNotice.indexOf('配置保持不变') >= 0,
        '损坏配置经真实 main 启动：状态保留 invalid / 原值 Hello、实际生效默认与回退说明',
        JSON.stringify(state0 && { invalid: state0.shortcutConfigInvalid, raw: state0.shortcutConfigRaw, accel: state0.shortcutAccelerator, label: state0.shortcutLabel, notice: state0.shortcutNotice }));
      check(readConfig().quickOpenShortcut === 'Hello' && osRegistered(defaultAccel) === true,
        '启动阶段不覆盖 config.json 中的损坏原值，并按默认组合实际注册',
        JSON.stringify({ cfg: readConfig().quickOpenShortcut, osDefault: osRegistered(defaultAccel) }));
      check(await openAbout(), '打开 设置 → 关于 页');
      const domCorrupt = await trayDom();
      check(!!domCorrupt && domCorrupt.shortcutLabel === defaultLabel && domCorrupt.shortcutAccelerator === defaultAccel &&
        domCorrupt.shortcutNotice.indexOf('Hello') >= 0 && domCorrupt.shortcutNotice.indexOf('无效') >= 0 &&
        domCorrupt.shortcutNotice.indexOf(defaultLabel) >= 0 &&
        !!domCorrupt.resetButton && domCorrupt.resetButton.disabled === false &&
        domCorrupt.feedback === null,
        '设置页显示无效原值 Hello / 实际生效默认 / 回退提示，且「恢复默认」可点击清理坏值',
        JSON.stringify(domCorrupt && { label: domCorrupt.shortcutLabel, notice: domCorrupt.shortcutNotice, reset: domCorrupt.resetButton, fb: domCorrupt.feedback }));
      check(readConfig().quickOpenShortcut === 'Hello', '用户操作前未自动改写 config.json 的损坏值', readConfig().quickOpenShortcut);
      await captureShot('shortcut-corrupt-config.png');
      check(await click('[data-act="shortcut-reset"]'), '点击「恢复默认」清理损坏配置');
      const cleaned = await waitFor(async () => {
        const st = await desktopSafe();
        const cfg = readConfig();
        const d = await trayDom();
        return !!(cfg && cfg.quickOpenShortcut === defaultAccel && st &&
          st.shortcutConfigInvalid === false && st.shortcutConfigRaw === '' &&
          st.shortcutConfiguredAccelerator === defaultAccel && st.shortcutAccelerator === defaultAccel &&
          st.shortcutLabel === defaultLabel && st.shortcutRegistered === true &&
          st.shortcutNotice === '' && osRegistered(defaultAccel) === true &&
          d && d.shortcutNotice === '' && d.shortcutLabel === defaultLabel &&
          d.feedback && d.feedback.kind === 'ok' && d.feedback.text.indexOf(defaultLabel) >= 0 &&
          d.resetButton && d.resetButton.disabled === true);
      }, 8000);
      check(cleaned, '恢复默认：写回有效默认并清理 invalid / raw / 提示，恢复默认按钮重新禁用',
        JSON.stringify({ cfg: readConfig().quickOpenShortcut, st: await desktopSafe(), d: await trayDom(), osDefault: osRegistered(defaultAccel) }));
      writeReport({ expectNaturalExit: 'tray-exit', defaultAccel, defaultLabel });
      console.log('[tray-reg] 调用托盘菜单「退出」…');
      tray.clickTrayMenuItem('退出');
      return await expectExit('托盘菜单退出');
    }

    check(false, '未知的回归模式：' + mode);
    writeReport();
    return { pass: false };
  } catch (e) {
    check(false, '回归执行异常', e && (e.stack || e.message || String(e)));
    try { writeReport({ exception: true }); } catch (_) {}
    return { pass: false };
  }
}

module.exports = { runRegression };
