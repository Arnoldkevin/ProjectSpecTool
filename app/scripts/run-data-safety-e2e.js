#!/usr/bin/env node
/* 数据安全端到端测试：在隔离的临时目录里启动真实 Electron。
 * node scripts/run-data-safety-e2e.js   （PST_SAFETY_SHOTS 可指定截图目录） */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const REL = '03_AE合成工程\\01_主工程文件\\a_1201.aep';

if (!process.versions.electron) {
  const { spawnSync } = require('child_process');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-safety-'));
  const ud = path.join(base, 'userdata'), root = path.join(base, 'root');
  const proj = path.join(root, 'P001_20261201_客户_测试');
  fs.mkdirSync(ud, { recursive: true });
  fs.mkdirSync(path.dirname(path.join(proj, REL)), { recursive: true });
  fs.writeFileSync(path.join(proj, REL), 'x');
  fs.writeFileSync(path.join(ud, 'config.json'), JSON.stringify({ projectsRoot: root, lastProjectPath: proj, onboardingCompleted: true, ui: { showBall: false }, globalShortcut: false }));
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k) && k !== 'PST_SAFETY_SHOTS') delete env[k];
  Object.assign(env, { PST_USER_DATA: ud, PST_TEST_ROOT: root, PST_DEMO_DEST: path.join(base, 'demo'), PST_PLUGIN_TARGET_OVERRIDE: path.join(base, 'plugins') });
  let code = 0;
  for (const phase of PHASES()) {
    const extra = {};
    if (phase === 'migrate') {
      const inst = path.join(base, 'inst');
      fs.mkdirSync(path.join(inst, 'DemoProjects', 'P002_20261201_a_b'), { recursive: true });
      fs.writeFileSync(path.join(ud, 'config.json'), JSON.stringify({ projectsRoot: path.join(inst, 'DemoProjects'), onboardingCompleted: true, ui: { showBall: false }, globalShortcut: false }));
      Object.assign(extra, { PST_INSTALL_DIR_OVERRIDE: inst, PST_DEMO_MIGRATE_TEST: '1', PST_TEST_ROOT: ud });
    }
    const r = spawnSync(require('electron'), [__filename], { cwd: appDir, env: Object.assign({}, env, extra, { PST_SAFETY_PHASE: phase }), stdio: 'inherit', timeout: 90000 });
    if (r.status !== 0) { code = 1; console.log('phase failed: ' + phase + ' exit=' + r.status); break; }
  }
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  console.log('RESULT ' + (code ? 'FAIL' : 'PASS'));
  process.exit(code);
}
function PHASES() { return ['main', 'restart', 'migrate']; }

/* ---------------- Electron 侧 ---------------- */
const { app, BrowserWindow, shell } = require('electron');
const ud = process.env.PST_USER_DATA, root = process.env.PST_TEST_ROOT;
const proj = path.join(root, 'P001_20261201_客户_测试');
const cfgFile = path.join(ud, 'config.json');
const notesFile = path.join(proj, '.project_notes.json');
let failed = 0;
const check = (c, m, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + m + (!c && d !== undefined ? ' :: ' + JSON.stringify(d).slice(0, 300) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
const js = (s) => win.webContents.executeJavaScript(s);
async function waitFor(fn, ms) {
  const end = Date.now() + (ms || 8000);
  while (Date.now() < end) { try { if (await fn()) return true; } catch (e) {} await sleep(100); }
  return false;
}
const has = (sel) => js(`!!document.querySelector(${JSON.stringify(sel)})`);
const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
async function shot(name) {
  const d = process.env.PST_SAFETY_SHOTS;
  if (!d) return;
  fs.mkdirSync(d, { recursive: true });
  await sleep(300);
  fs.writeFileSync(path.join(d, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
const readJ = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

async function phaseMain() {
  check(!(await has('.data-alert')), '正常启动无提示条');
  check(fs.existsSync(path.join(ud, 'logs', 'app.log')), '日志文件已生成');

  const save = (note) => js(`window.api.saveNote(${JSON.stringify({ projectPath: proj, relPath: REL, note })})`);
  check((await save('one')).ok, '保存备注');
  check((await save('two')).ok, '再次保存备注');
  fs.writeFileSync(notesFile, '{"items":[');
  const bad = await save('three');
  check(!bad.ok && fs.readFileSync(notesFile, 'utf8') === '{"items":[', '损坏的备注文件不被覆盖', bad);
  fs.writeFileSync(notesFile, '{"items":{}}');
  check(!(await save('three')).ok, 'items 非数组时拒绝写入');
  fs.writeFileSync(notesFile, '{"version":1,"items":[]}');

  check((await js(`window.api.setActiveProject(${JSON.stringify(proj)})`)).ok, '写入配置');
  fs.writeFileSync(cfgFile, '{"projectsRoot": ');
  const r = await js('window.api.clearActiveProject()');
  check(!r.ok && /配置文件已损坏/.test(r.error), '损坏配置时拒绝保存', r);
  check(fs.readFileSync(cfgFile, 'utf8') === '{"projectsRoot": ', '损坏配置原样保留');
  await js('window.dispatchEvent(new Event("focus"))');
  check(await waitFor(() => has('[data-alert="config"]')), '显示配置损坏提示条');
  await js('window.__pst.reloadState()');
  check(await js('window.__pst.onboardingCompleted()') === true, '配置损坏时不进入引导');
  await shot('config-error');
  let revealed = '';
  shell.showItemInFolder = (p) => { revealed = p; };
  await click('[data-alert-act="reveal-config"]');
  check(await waitFor(() => revealed === cfgFile), '打开所在文件夹');
  await click('[data-alert-act="restore-config"]');
  check(await waitFor(async () => !(await has('[data-alert="config"]'))), '恢复后提示条消失');
  check(readJ(cfgFile).projectsRoot === root, '配置内容已恢复');
  check((await js('window.api.getState()')).state.projects.length === 1, '项目列表恢复');
}

const manyNotes = (n) => JSON.stringify({ version: 1, items: Array.from({ length: n }, (_, i) => ({ relPath: i ? 'x' + i + '.aep' : REL, kind: 'AE', star: '', note: 'n' + i })) });
async function phaseGuard() {
  await js('window.__pst.reloadState()');
  fs.writeFileSync(notesFile, manyNotes(5));
  await js('window.api.getState()');
  fs.writeFileSync(notesFile, manyNotes(4));
  check(((await js('window.api.getState()')).state.notesGuard || [1]).length === 0, '删除单条不触发保护');
  fs.writeFileSync(notesFile, manyNotes(0));
  check(await waitFor(() => has('[data-alert="guard"]')), '外部清空后出现提示');
  await shot('guard');
  await click('[data-alert-act="restore-notes"]');
  check(await waitFor(async () => !(await has('[data-alert="guard"]'))), '恢复后提示消失');
  check(fs.readFileSync(notesFile, 'utf8') === manyNotes(4), '恢复后内容一致');
}
async function phaseRestart() {
  check(await waitFor(() => has('[data-alert="guard"]')), '启动时发现外部清空');
  await click('[data-alert-act="dismiss-notes"]');
  check(await waitFor(async () => !(await has('[data-alert="guard"]'))), '忽略后提示消失');
  check(readJ(notesFile).items.length === 0, '忽略不改动文件');
}

const phases = { main: async () => { await phaseMain(); await phaseGuard(); fs.writeFileSync(notesFile, manyNotes(0)); }, restart: phaseRestart, migrate: async () => {
  const st = (await js('window.api.getState()')).state;
  check(readJ(cfgFile).projectsRoot === path.join(ud, 'demo-projects') && st.projects.length === 1, '启动时迁移旧示例目录', st.root);
} };
require(path.join(appDir, 'main.js'));
app.whenReady().then(async () => {
  try {
    await waitFor(() => (win = BrowserWindow.getAllWindows().find((w) => /index\.html/.test(w.webContents.getURL()))), 15000);
    await waitFor(() => js('!!(window.__pst && window.__pst.hasState())'), 15000);
    await phases[process.env.PST_SAFETY_PHASE]();
  } catch (e) { check(false, '异常 ' + (e && e.stack || e)); }
  // 窗口刚创建就强制退出可能触发 Electron 崩溃
  await sleep(1500);
  app.exit(failed ? 1 : 0);
});
