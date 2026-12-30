#!/usr/bin/env node
/* 核心端到端测试：在隔离的临时目录里启动真实 Electron。
 * node scripts/run-core-e2e.js [phase...]
 * PST_CORE_SHOTS 指定截图目录；PST_CORE_PERF_ROOT 指定性能用模拟库（只读）。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const AE = '03_AE合成工程\\01_主工程文件';
const OUT = '06_EXPORT输出成片\\03_FINAL最终交付版';
const REL = AE + '\\片头_1201.aep';
const REL2 = AE + '\\片尾_1201.aep';
const A = 'P001_20261201_客户甲_项目一', B = 'P002_20261202_客户乙_项目二';
const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body == null ? 'x' : (typeof body === 'string' ? body : JSON.stringify(body))); return f; };
const notesBody = (note, rel) => ({ version: 1, items: [{ relPath: rel || REL, kind: 'AE', star: '', note, updatedAt: '2026-12-01 10:00' }] });

const SETUP = {
  sync(root) { put(path.join(root, A, REL)); put(path.join(root, B, REL)); return path.join(root, A); }
};

if (!process.versions.electron) {
  const { spawnSync } = require('child_process');
  const only = process.argv.slice(2);
  const phases = process.env.PST_CORE_PERF_ROOT ? ['perf'] : Object.keys(SETUP).filter((k) => !only.length || only.includes(k));
  let code = 0;
  for (const phase of phases) {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pst-ce2e-')));
    const ud = path.join(base, 'userdata');
    const root = phase === 'perf' ? path.resolve(process.env.PST_CORE_PERF_ROOT) : path.join(base, 'root');
    const last = phase === 'perf' ? path.join(root, fs.readdirSync(root).find((d) => d[0] === 'P')) : SETUP[phase](root);
    put(path.join(ud, 'config.json'), { projectsRoot: root, lastProjectPath: last, onboardingCompleted: true, globalShortcut: false });
    const env = Object.assign({}, process.env);
    for (const k of Object.keys(env)) if (/^PST_/.test(k) && k !== 'PST_CORE_SHOTS') delete env[k];
    Object.assign(env, { PST_USER_DATA: ud, PST_TEST_ROOT: root, PST_DEMO_DEST: path.join(base, 'demo'), PST_PLUGIN_TARGET_OVERRIDE: path.join(base, 'plugins'),
      PST_QUICKNOTE_STATUS_DIR: path.join(base, 'status'), PST_CORE_E2E: phase });
    console.log('--- ' + phase);
    const r = spawnSync(require('electron'), [__filename], { cwd: appDir, env, stdio: 'inherit', timeout: 240000 });
    if (r.status !== 0) { code = 1; console.log('phase failed: ' + phase + ' exit=' + r.status); }
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
  console.log('RESULT ' + (code ? 'FAIL' : 'PASS'));
  process.exit(code);
}

/* ---------------- Electron 侧 ---------------- */
const { app, BrowserWindow } = require('electron');
const root = process.env.PST_TEST_ROOT, ud = process.env.PST_USER_DATA;
const pa = path.join(root, A), pb = path.join(root, B);
let failed = 0;
const check = (c, m, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + m + (!c && d !== undefined ? ' :: ' + String(JSON.stringify(d)).slice(0, 600) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let win, qn;
const js = (s) => win.webContents.executeJavaScript(s);
const qjs = (s) => qn.webContents.executeJavaScript(s);
async function waitFor(fn, ms) {
  const end = Date.now() + (ms || 8000);
  while (Date.now() < end) { try { if (await fn()) return true; } catch (e) { /* 页面尚未就绪 */ } await sleep(50); }
  return false;
}
const has = (sel) => js(`!!document.querySelector(${J(sel)})`);
const click = (sel) => js(`document.querySelector(${J(sel)}).click()`);
const findWin = (re) => BrowserWindow.getAllWindows().find((w) => re.test(w.webContents.getURL()));
async function shot(name, w) {
  const d = process.env.PST_CORE_SHOTS;
  if (!d) return;
  fs.mkdirSync(d, { recursive: true });
  await sleep(400);
  fs.writeFileSync(path.join(d, name + '.png'), ((await (w || win).webContents.capturePage())).toPNG());
}
async function needQn() {
  await waitFor(() => (qn = findWin(/quicknote-panel\.html/)), 15000);
  await waitFor(() => qjs('!!window.qnApi'));
  await qjs('window.__last=null; window.qnApi.onState(function(s){window.__last=s;}); true');
}
const qnNote = () => qjs('(window.__last && window.__last.engineering[0] || {}).note');

const phases = {
  async sync() {
    const core = global.__pstCore;
    check(core.scanClient.status().mode === 'worker' && core.scanClient.status().running, '扫描在工作线程中运行', core.scanClient.status());
    await needQn();
    win.show(); win.focus();
    await js(`window.api.saveNote(${J({ projectPath: pa, relPath: REL, note: '来自主窗口' })})`);
    check(await waitFor(async () => (await qnNote()) === '来自主窗口', 1000), '主窗口改备注后悬浮球 1 秒内更新');
    await js('window.__pst.reloadState()');
    await qjs(`window.qnApi.saveNote(${J({ projectPath: pa, relPath: REL, note: '来自悬浮球' })})`);
    check(await waitFor(() => js('window.__pst.notesSignature().includes("来自悬浮球")'), 1000), '悬浮球改备注后主窗口 1 秒内更新');

    check(!core.watcher.active().some((p) => p.toLowerCase() === pb.toLowerCase()), '第二个项目不在监听列表');
    const t0 = Date.now();
    put(path.join(pb, '.project_notes.json'), notesBody('外部修改'));
    check(await waitFor(() => js('window.__pst.notesSignature().includes("外部修改")'), 20000), '未聚焦项目的外部修改 20 秒内反映到界面');
    console.log('  用时 ' + (Date.now() - t0) + 'ms');

    put(path.join(pa, REL2));
    win.emit('focus');
    check(await waitFor(() => js('window.__pst.notesSignature().includes("片尾_1201")'), 5000), '窗口获得焦点后发现新增工程');

    const away = path.join(path.dirname(root), 'away');
    fs.renameSync(pa, away);
    check(await waitFor(() => !core.watcher.active().length, 6000), '目录移走后监听暂停');
    fs.renameSync(away, pa);
    check(await waitFor(() => core.watcher.active().length === 1, 6000), '目录移回后监听恢复');
    put(path.join(pa, '.project_notes.json'), notesBody('移回后的修改'));
    check(await waitFor(() => js('window.__pst.notesSignature().includes("移回后的修改")'), 5000), '恢复后的监听能收到修改');
  },
  async perf() {
    const { monitorEventLoopDelay } = require('perf_hooks');
    const core = global.__pstCore;
    console.log('  首次扫描 ' + J(core.store.info()));
    await sleep(2000);
    const h = monitorEventLoopDelay({ resolution: 10 });
    h.enable();
    await sleep(100);
    const t0 = Date.now();
    await core.store.backgroundScan();
    await sleep(100);
    h.disable();
    const p95 = h.percentile(95) / 1e6;
    console.log(`  后台全量扫描 ${Date.now() - t0}ms，事件循环延迟 P95=${p95.toFixed(1)}ms max=${(h.max / 1e6).toFixed(1)}ms`);
    check(p95 < 100, '后台全量扫描期间事件循环延迟 P95 < 100ms', p95);
    const t1 = Date.now();
    const n = await js('window.api.getState().then(r=>r.state.stats.totalEng)');
    console.log(`  getState ${Date.now() - t1}ms，工程数 ${n}`);
  }
};

require(path.join(appDir, 'main.js'));
app.whenReady().then(async () => {
  try {
    await waitFor(() => (win = findWin(/index\.html/)), 15000);
    if (process.env.PST_CORE_E2E === 'perf') {
      check(await waitFor(() => has('#boot-loading'), 5000), '首次加载显示加载状态');
      await shot('boot-loading');
    }
    check(await waitFor(() => js('!!(window.__pst && window.__pst.hasState())'), 120000), '界面就绪');
    await phases[process.env.PST_CORE_E2E]();
  } catch (e) { check(false, '异常 ' + ((e && e.stack) || e)); }
  await sleep(1200);
  app.exit(failed ? 1 : 0);
});
