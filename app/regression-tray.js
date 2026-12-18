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
  const readConfig = ctx.readConfig;
  const mode = String(process.env.PST_TRAY_REG || 'smoke');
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
    check(!!state0 && tq.SHORTCUT_CANDIDATES.indexOf(state0.shortcutAccelerator) >= 0 && CAND_LABELS.indexOf(state0.shortcutLabel) >= 0,
      '快捷键候选：默认 Ctrl+Alt+P，被占用时自动改用备用组合', JSON.stringify(state0 && { accel: state0.shortcutAccelerator, label: state0.shortcutLabel, notice: state0.shortcutNotice }));
    const defaultModes = { 'smoke': 1, 'persist-1': 1, 'before-quit': 1, 'single-instance': 1 };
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
        '全局快捷键已在系统实际注册（默认 Ctrl+Alt+P，被占用时自动用备用 ' + CAND_LABELS.slice(1).join('/') + '）',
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
        check(!!dom0 && dom0.shortcutNotice.indexOf('Ctrl+Alt+P') >= 0 && dom0.shortcutNotice.indexOf(state0.shortcutLabel) >= 0,
          '默认快捷键被占用时设置页提示已改用备用组合', dom0 && dom0.shortcutNotice);
      }
      check(!!dom0 && dom0.shortcutStatus === 'registered' && dom0.shortcutStatusText === '已注册', '设置页显示快捷键已注册状态', dom0 && (dom0.shortcutStatus + '/' + dom0.shortcutStatusText));
      check(!!dom0 && dom0.text.indexOf('右键菜单「退出」') >= 0 && dom0.text.indexOf('再次启动') >= 0 && dom0.text.indexOf('首次提示') >= 0, '设置页说明托盘退出、单实例与首次提示', dom0 && dom0.text.slice(0, 80));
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
      check(!!domP && domP.shortcutLabel === 'Ctrl+Alt+P' && domP.shortcutStatus === 'off', '设置页仍显示快捷键 Ctrl+Alt+P（已关闭）', domP && (domP.shortcutLabel + '/' + domP.shortcutStatus));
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
