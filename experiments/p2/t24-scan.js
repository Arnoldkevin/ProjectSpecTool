'use strict';
/* T2.4 scan baseline: node t24-scan.js <workdir> [50x200 200x200]
 * Generates a synthetic library and times the real scan functions inside an isolated Electron app. */
const fs = require('fs');
const path = require('path');
const repo = path.resolve(__dirname, '..', '..');
const appDir = path.join(repo, 'app');

function layout() {
  const demo = path.join(repo, 'demo-projects');
  const src = path.join(demo, fs.readdirSync(demo).find((n) => /^P\d+/.test(n)));
  const dirs = [];
  (function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) { const r = path.join(rel, e.name); dirs.push(r); walk(path.join(d, e.name), r); } })(src, '');
  return dirs;
}
function generate(root, n, files) {
  const mark = path.join(root, '.done');
  if (fs.existsSync(mark)) return;
  fs.rmSync(root, { recursive: true, force: true });
  const dirs = layout();
  const ae = dirs.filter((d) => /AE/.test(d) && /主工程文件$/.test(d));
  const out = dirs.find((d) => /EXPORT/.test(d) && d.includes(path.sep));
  for (let i = 1; i <= n; i++) {
    const p = path.join(root, `P${String(i).padStart(3, '0')}_20261201_客户${i % 20}_项目${i}`);
    for (const d of dirs) fs.mkdirSync(path.join(p, d), { recursive: true });
    const items = [];
    for (let j = 0; j < files; j++) {
      const rel = path.join(ae[j % ae.length], `镜头${String.fromCharCode(65 + (j % 26))}${j}_1201.aep`);
      fs.writeFileSync(path.join(p, rel), 'x');
      if (j < 10) items.push({ relPath: rel, kind: 'AE', star: '', note: '备注' + j });
    }
    for (let j = 0; j < 20; j++) fs.writeFileSync(path.join(p, out, `out_${String.fromCharCode(97 + j)}.mp4`), 'x');
    fs.writeFileSync(path.join(p, '.project_notes.json'), JSON.stringify({ version: 1, items }));
  }
  fs.writeFileSync(mark, '1');
}

if (!process.versions.electron) {
  const { spawnSync } = require('child_process');
  const work = path.resolve(process.argv[2]);
  const sizes = process.argv.slice(3);
  const all = [];
  for (const size of sizes.length ? sizes : ['50x200', '200x200']) {
    const [n, files = 200] = size.split('x').map(Number);
    const base = path.join(work, `scan${n}x${files}`), root = path.join(base, 'root'), ud = path.join(base, 'ud');
    generate(root, n, files);
    for (const round of ['fresh-userdata', 'warm-userdata']) {
      if (round === 'fresh-userdata') fs.rmSync(ud, { recursive: true, force: true });
      fs.mkdirSync(ud, { recursive: true });
      const first = path.join(root, fs.readdirSync(root).find((d) => d[0] === 'P'));
      fs.writeFileSync(path.join(ud, 'config.json'), JSON.stringify({ projectsRoot: root, lastProjectPath: first, onboardingCompleted: true, ui: { showBall: false }, globalShortcut: false }));
      const env = Object.assign({}, process.env);
      for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
      const res = path.join(base, round + '.json');
      fs.rmSync(res, { force: true });
      Object.assign(env, { PST_USER_DATA: ud, PST_TEST_ROOT: root, PST_DEMO_DEST: path.join(base, 'demo'), PST_PLUGIN_TARGET_OVERRIDE: path.join(base, 'plugins'), PST_P2_OUT: res });
      spawnSync(require(path.join(appDir, 'node_modules', 'electron')), [__filename], { cwd: appDir, env, stdio: 'ignore', timeout: 600000 });
      const r = Object.assign({ n, files, round }, JSON.parse(fs.readFileSync(res, 'utf8')));
      console.log(JSON.stringify(r));
      all.push(r);
    }
  }
  fs.writeFileSync(path.join(work, 't24.json'), JSON.stringify(all, null, 1));
  process.exit(0);
}

const Module = require('module');
const { app, BrowserWindow } = require('electron');
const { monitorEventLoopDelay } = require('perf_hooks');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = path.join(appDir, 'main.js');
const m = new Module(file, module);
m.filename = file; m.paths = Module._nodeModulePaths(appDir);
global.__p2t = [];
let src = fs.readFileSync(file, 'utf8');
src = src.replace('function buildState() {', 'function buildState() { const t = performance.now(); try { return __bs(); } finally { global.__p2t.push(Math.round(performance.now() - t)); } }\nfunction __bs() {');
src += '\nmodule.exports.__p2 = { buildState, buildProjectDetail, scanAllRecentOutputs, loadConfig, loadRules, assertProjectPath };';
const t0 = performance.now();
m._compile(src, file);
const api = m.exports.__p2;
const time = (f) => { const t = performance.now(); const v = f(); return [Math.round((performance.now() - t) * 10) / 10, v]; };
app.whenReady().then(async () => {
  const r = {};
  try {
    let win;
    for (;;) {
      if (performance.now() - t0 > 400000) throw new Error('startup timeout');
      win = BrowserWindow.getAllWindows().find((w) => /index\.html/.test(w.webContents.getURL()));
      if (win) { try { if (await win.webContents.executeJavaScript('!!(window.__pst && window.__pst.hasState())')) break; } catch (e) {} }
      await sleep(100);
    }
    r.startupMs = Math.round(performance.now() - t0);
    r.startupBuildState = global.__p2t.slice();
    await sleep(2000);
    r.buildState = [];
    let st;
    for (let i = 0; i < 5; i++) { const [t, v] = time(api.buildState); r.buildState.push(t); st = v; }
    r.projects = st.projects.length;
    r.filesPerProject = st.projects[0].count;
    r.stateKB = Math.round(JSON.stringify(st).length / 1024);
    r.detail = [];
    for (let i = 0; i < Math.min(10, st.projects.length); i++) r.detail.push(time(() => api.buildProjectDetail(api.assertProjectPath(st.projects[i].path).project))[0]);
    const before = global.__p2t.length;
    const h = monitorEventLoopDelay({ resolution: 10 }); h.enable();
    r.recent = [];
    for (let i = 0; i < 2; i++) {
      const t = performance.now();
      const rep = await api.scanAllRecentOutputs(process.env.PST_TEST_ROOT, api.loadConfig(), api.loadRules());
      r.recent.push(Math.round(performance.now() - t));
      r.recentRows = rep.rows.length;
    }
    h.disable();
    r.recentOverlapBuildState = global.__p2t.slice(before);
    r.recentLoopP95 = Math.round(h.percentile(95) / 1e6); r.recentLoopMax = Math.round(h.max / 1e6);
    r.rssMB = Math.round(process.memoryUsage().rss / 1048576);
  } catch (e) { r.error = String(e.stack || e); }
  fs.writeFileSync(process.env.PST_P2_OUT, JSON.stringify(r));
  app.exit(0);
});
