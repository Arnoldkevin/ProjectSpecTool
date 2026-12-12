'use strict';

/* run-update-states-shots.js — 更新四态标题栏证据截图
 *
 *   cd app
 *   node scripts/run-update-states-shots.js
 *
 * 用真实 Electron + 临时 userData / 临时项目根目录运行 update-states-capture.js，
 * 通过 window.__pst.setUpdateState() 注入四种更新状态后截图：
 *   1) 无更新：标题栏不显示胶囊
 *   2) 发现新版本：琥珀胶囊 + 「发现新版本 vX」
 *   3) 下载中：「正在下载更新 N%」
 *   4) 已下载：「更新已下载，重启安装」
 * 全程不发真实网络请求（不访问 GitHub、不读取 latest.yml、不下载安装包）。
 * 输出：<repo>/screenshots/v3.0-rc.15/update-states（可用 PST_UPDATE_STATES_OUT 覆盖）。
 * 运行前后对比真实项目目录与真实插件目录，确认零写入。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_UPDATE_STATES_TEMP
  ? path.resolve(process.env.PST_UPDATE_STATES_TEMP)
  : path.join(os.tmpdir(), 'pst-update-states-' + stamp);
const outDir = process.env.PST_UPDATE_STATES_OUT
  ? path.resolve(process.env.PST_UPDATE_STATES_OUT)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.15', 'update-states');

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function rm(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} }
function log(m) { console.log('[update-states] ' + m); }

const root = path.join(base, 'projects');
const userData = path.join(base, 'userdata');
const pluginTargets = path.join(base, 'plugin-targets');
mkdirp(base);
mkdirp(root);
mkdirp(userData);
mkdirp(pluginTargets);
mkdirp(outDir);

const fixture = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), root, '--mini'], { stdio: 'inherit' });
if (fixture.status !== 0) { console.error('[update-states] 临时项目 fixture 生成失败'); process.exit(1); }

fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
  projectsRoot: root,
  defaultAuthor: '更新状态验收',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

function snapshot(rootDir) {
  const out = { root: rootDir, exists: fs.existsSync(rootDir), count: 0, maxMtimeMs: 0 };
  if (!out.exists) return out;
  (function walk(dir, d) {
    if (d > 9) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full, d + 1); continue; }
      try { const st = fs.statSync(full); out.count++; if (st.mtimeMs > out.maxMtimeMs) out.maxMtimeMs = st.mtimeMs; } catch (e) {}
    }
  })(rootDir, 0);
  return out;
}

const PLUGIN_FILES = ['项目规范助手.jsx', 'ProjectSpecHelper.pyp', 'project_spec_helper.py'];
function snapshotPlugins() {
  const roots = [
    'C:\\Program Files\\Adobe',
    'C:\\Program Files\\Maxon',
    path.join(process.env.APPDATA || '', 'Adobe', 'After Effects'),
    path.join(process.env.APPDATA || '', 'Maxon'),
    path.join(process.env.APPDATA || '', 'Blender Foundation')
  ].filter(p => p && fs.existsSync(p));
  const out = [];
  for (const r of roots) {
    (function walk(dir, d) {
      if (d > 9) return;
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { walk(full, d + 1); continue; }
        if (PLUGIN_FILES.indexOf(ent.name) < 0) continue;
        try { const st = fs.statSync(full); out.push({ file: full, size: st.size, mtimeMs: st.mtimeMs }); } catch (e) {}
      }
    })(r, 0);
  }
  return out;
}

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[update-states] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[update-states] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();

rm(outDir);
mkdirp(outDir);

log('启动 Electron：PST_UPDATE_STATES_CAPTURE=1（注入状态，无网络）');
const res = spawnSync(electronPath, ['.'], {
  cwd: appDir,
  env: cleanEnv({
    PST_CAPTURE_DIR: outDir,
    PST_UPDATE_STATES_CAPTURE: '1',
    PST_USER_DATA: userData,
    PST_E2E_ROOT: root,
    PST_E2E_IGNORE_LEGACY_CONFIG: '1',
    PST_PLUGIN_TARGET_OVERRIDE: pluginTargets,
    PST_INSTALL_DIR_OVERRIDE: 'Z:\\ProjectSpecTool'
  }),
  stdio: 'inherit',
  windowsHide: false
});

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

let report = null;
try { report = JSON.parse(fs.readFileSync(path.join(outDir, 'update-states-checks.json'), 'utf8')); } catch (e) {}

const files = fs.existsSync(outDir)
  ? fs.readdirSync(outDir).filter(n => /^\d{2}-.*\.png$/.test(n)).sort()
  : [];
const pass = !!(res.status === 0 && report && report.pass && files.length === 4 && realUnchanged && pluginsUnchanged);

const summary = {
  pass,
  base,
  screenshots: files,
  report,
  checksTotal: report ? report.checks.length : 0,
  checksPassed: report ? report.checks.filter(c => c.pass).length : 0,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
  generatedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(outDir, 'update-states-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ 更新四态截图结果 ================');
console.log('截图验收：' + (pass ? 'PASS' : 'FAIL'));
if (report) {
  const failed = report.checks.filter(c => !c.pass);
  console.log('检查项：' + (report.checks.length - failed.length) + '/' + report.checks.length);
  for (const f of failed) console.log('  FAIL ' + f.name + ' :: ' + f.detail);
} else {
  console.log('没有生成报告');
}
console.log('截图：' + files.join(' | '));
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('截图目录：' + outDir);
console.log('=================================================');

process.exit(pass ? 0 : 1);
