#!/usr/bin/env node
/* 接口服务端到端测试：在隔离的临时目录里启动真实 Electron，经 HTTP 调用。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const REL = '03_AE合成工程\\01_主工程文件\\片头_1201.aep';
const A = 'P001_20261201_客户甲_项目一', B = 'P002_20261202_客户乙_项目二';
const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body == null ? 'x' : JSON.stringify(body)); return f; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms) {
  const end = Date.now() + (ms || 10000);
  while (Date.now() < end) { try { if (await fn()) return true; } catch (e) { /* 尚未就绪 */ } await sleep(80); }
  return false;
}
const readJ = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

if (!process.versions.electron) {
  (async () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pst-be2e-')));
    const ud = path.join(base, 'userdata'), root = path.join(base, 'root');
    put(path.join(root, A, REL)); put(path.join(root, B, REL));
    put(path.join(ud, 'config.json'), { projectsRoot: root, lastProjectPath: path.join(root, A), onboardingCompleted: true, globalShortcut: false });
    const env = Object.assign({}, process.env);
    for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
    Object.assign(env, { PST_USER_DATA: ud, PST_TEST_ROOT: root, PST_DEMO_DEST: path.join(base, 'demo'), PST_PLUGIN_TARGET_OVERRIDE: path.join(base, 'plugins'),
      PST_QUICKNOTE_STATUS_DIR: path.join(base, 'status'), PST_CORE_E2E: 'bridge', PST_BRIDGE: '1' });
    env.PST_BRIDGE_LAUNCH_SCRIPT = __filename;
    let code = 0;
    for (const extra of [[], ['--background']]) {
      const child = spawn(require('electron'), [__filename].concat(extra), { cwd: appDir, env, stdio: 'inherit' });
      const timer = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']), 120000);
      const c = await new Promise((r) => child.on('exit', (x) => r(x == null ? 1 : x)));
      clearTimeout(timer);
      if (c) code = 1;
      const cleaned = !fs.existsSync(path.join(ud, 'bridge', 'endpoint.json'));
      console.log((cleaned ? 'PASS ' : 'FAIL ') + '正常退出后删除发现文件');
      if (!cleaned) code = 1;
    }
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
    console.log('RESULT ' + (code ? 'FAIL' : 'PASS'));
    process.exit(code ? 1 : 0);
  })();
  return;
}

const { app, BrowserWindow } = require('electron');
const root = process.env.PST_TEST_ROOT, ud = process.env.PST_USER_DATA;
const pa = path.join(root, A), pb = path.join(root, B);
let failed = 0, n = 0, ep;
const check = (c, m, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + m + (!c && d !== undefined ? ' :: ' + String(JSON.stringify(d)).slice(0, 500) : '')); };
async function rpc(method, params) {
  const r = await fetch(`http://127.0.0.1:${ep.port}/rpc`, { method: 'POST', body: JSON.stringify({ v: 1, id: 'e' + (++n), token: ep.token, client: { host: 'ae', instanceId: 'e2e', pluginVersion: '1' }, method, params: params || {} }) });
  const j = await r.json();
  if (!j.ok) throw new Error(method + ' ' + JSON.stringify(j));
  return j.result;
}
const findWin = (re) => BrowserWindow.getAllWindows().find((w) => re.test(w.webContents.getURL()));

const BG = process.argv.includes('--background');
let shown = 0;
app.on('browser-window-created', (_e, w) => w.on('show', () => { if (/index\.html/.test(w.webContents.getURL()) || !w.webContents.getURL()) shown++; }));
require(path.join(appDir, 'main.js'));
if (!app.hasSingleInstanceLock()) return;
const second = (extra) => new Promise((r) => spawn(process.execPath, [__filename].concat(extra), { cwd: appDir, env: process.env, stdio: 'ignore' }).on('exit', r));
async function background(win, qn) {
  await sleep(1500);
  check(!win.isVisible() && shown === 0, '后台启动不显示主窗口', shown);
  check(!!qn && await waitFor(() => BrowserWindow.getAllWindows().some((w) => w !== win && w.isVisible())), '后台启动时悬浮球照常显示', BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()));
  const ds = await win.webContents.executeJavaScript('window.api.getDesktopState()');
  check(JSON.stringify(ds).includes('"trayCreated":true'), '后台启动时托盘照常创建', ds);
  await second(['--background']);
  await sleep(800);
  check(!win.isVisible() && shown === 0, '再次后台启动不弹出窗口');
  await rpc('app.open', {});
  check(await waitFor(() => win.isVisible()), '后台启动后 app.open 可显示主窗口');
  win.hide();
  await second([]);
  check(await waitFor(() => win.isVisible()), '普通的再次启动照常显示窗口');
}
app.whenReady().then(async () => {
  try {
    check(await waitFor(() => (ep = readJ(path.join(ud, 'bridge', 'endpoint.json')))), '接口服务启动');
    check((await rpc('hello')).appVersion === app.getVersion(), 'hello 返回应用版本');
    let win, qn;
    await waitFor(() => (win = findWin(/index\.html/)));
    const js = (s) => win.webContents.executeJavaScript(s);
    check(await waitFor(() => js('!!(window.__pst && window.__pst.hasState())'), 20000), '界面就绪');
    await waitFor(() => (qn = findWin(/quicknote-panel\.html/)), 15000);
    const qstate = () => qn.webContents.executeJavaScript('window.qnApi.getState()');
    await waitFor(qstate);
    if (BG) { await background(win, qn); return; }
    check(await waitFor(() => win.isVisible()), '普通启动显示主窗口');
    const info = readJ(path.join(ud, 'bridge', 'launcher.json'));
    check(info.exePath === process.execPath && info.args.includes('--background') && info.appVersion === app.getVersion(), '写入 launcher.json', info);
    const lnk = require('electron').shell.readShortcutLink(path.join(ud, 'bridge', 'launch.lnk'));
    check(lnk.target.toLowerCase() === process.execPath.toLowerCase() && /--background$/.test(lnk.args), '生成后台启动快捷方式', lnk);
    await js("window.__ev=[]; window.api.onActiveChanged(function(p){window.__ev.push(['active',p.projectPath]);}); window.api.onNotesChanged(function(p){window.__ev.push(['notes',p.projectPath]);}); window.api.onCoreChanged(function(b){b.forEach(function(e){window.__ev.push([e.type,e.origin]);});}); true");
    const seen = (a, b) => waitFor(() => js(`window.__ev.some(function(e){return e[0]===${JSON.stringify(a)}&&e[1]===${JSON.stringify(b)};})`));

    const st = await rpc('state.get', { filePath: path.join(pa, REL) });
    check(st.projects.length === 2 && st.current.projectPath === pa, '读取状态', st);
    await rpc('notes.set', { projectPath: pa, relPath: REL, note: '来自插件' });
    check(await seen('notes', pa), '备注变更通知主窗口');
    check(await waitFor(async () => JSON.stringify(await qstate()).includes('来自插件')), '悬浮球看到新备注');
    await rpc('config.patch', { defaultAuthor: '测试' });
    check(await seen('projects', 'external'), '配置变更通知主窗口');
    const plan = await rpc('save.plan', { projectPath: pa, mode: 'major', content: '新镜头' });
    put(plan.fullPath);
    check((await rpc('save.commit', { planId: plan.planId, savedPath: plan.fullPath })).recorded, '提交保存');
    check(await seen('files', 'external'), '新工程通知主窗口');
    await rpc('status.report', { filePath: plan.fullPath, docId: 'd1', projectPath: pa, projectName: A });
    check(await waitFor(async () => JSON.stringify(await qstate()).includes('新镜头')), '悬浮球跟随上报的工程');
    await rpc('status.report', { clear: true });
    await rpc('project.activate', { projectPath: pb });
    check(await seen('active', pb), '切换项目通知主窗口');
    await rpc('app.open', { projectPath: pb });
    check(await waitFor(() => win.isVisible()), 'app.open 显示主窗口');
  } catch (e) { check(false, '异常 ' + ((e && e.stack) || e)); }
  finally {
    await sleep(1000);
    process.exitCode = failed ? 1 : 0;
    app.on('quit', () => { if (failed) process.exit(1); });
    app.quit();
  }
});
