'use strict';

/* run-rc20-shots.js — 生成 RC20 交付截图与验收报告
 *
 *   cd app
 *   node scripts/run-rc20-shots.js
 *
 * 做法：
 *   1) 使用 D:\ProjectSpecTool\DemoProjects 的 8 个示例项目，并按当前日期刷新时间；
 *   2) 以已完成引导的普通用户启动（相对时间分组）；
 *   3) 截取最近改动（浅/深）、全部项目（1280/900）、详情检查器前后（1280）、
 *      最近改动检查器、900 宽详情检查器；
 *   4) 运行前后对比 D:\Project\2026 与真实插件目录，确认零改动；
 *   5) 截图输出：<repo>/screenshots/v3.0-rc.20（可用 PST_RC20_SHOTS 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sampleProjects = require('../sample-projects');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const shots = process.env.PST_RC20_SHOTS
  ? path.resolve(process.env.PST_RC20_SHOTS)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.20');
const demoRoot = 'D:\\ProjectSpecTool\\DemoProjects';
const userData = path.join(process.env.APPDATA || os.homedir(), 'ProjectSpecTool', 'rc20-capture');
const pluginTargets = path.join(process.env.TEMP || os.tmpdir(), 'pst-rc20-plugin-targets');
const sourceDemo = path.join(repoDir, 'demo-projects');

function log(msg) { console.log('[rc20-shots] ' + msg); }
function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }

function listProjectDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory() && /^P\d+_\d{8}_/.test(e.name))
      .map(e => e.name).sort();
  } catch (e) { return []; }
}

function snapshot(root) {
  const out = { count: 0, maxMtimeMs: 0 };
  (function walk(dir, d) {
    if (d > 9) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full, d + 1); continue; }
      try { const st = fs.statSync(full); out.count++; if (st.mtimeMs > out.maxMtimeMs) out.maxMtimeMs = st.mtimeMs; } catch (e) {}
    }
  })(root, 0);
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
  for (const root of roots) {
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
    })(root, 0);
  }
  return out;
}

/* ---------- 1. 准备示例目录 ---------- */
if (!fs.existsSync(demoRoot)) {
  log('复制内置示例到 ' + demoRoot);
  mkdirp(path.dirname(demoRoot));
  fs.cpSync(sourceDemo, demoRoot, { recursive: true, force: true });
} else if (!fs.existsSync(path.join(demoRoot, '.demo_times.json'))) {
  console.error('[rc20-shots] ' + demoRoot + ' 已存在但不是示例目录（缺少 .demo_times.json），拒绝覆盖。');
  process.exit(1);
}
sampleProjects.freshenDemoTimes(demoRoot);

const projects = listProjectDirs(demoRoot);
if (projects.length !== 8) {
  console.error('[rc20-shots] 示例目录项目数不是 8：' + projects.length);
  process.exit(1);
}
const p008 = projects.find(n => /^P008_/.test(n)) || projects[0];
const activeProjectPath = path.join(demoRoot, p008);
log('示例项目：' + projects.length + ' 个，激活 ' + p008);

/* ---------- 2. 普通用户配置（已完成引导，相对分组） ---------- */
fs.rmSync(userData, { recursive: true, force: true });
mkdirp(userData);
fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
  projectsRoot: demoRoot,
  defaultAuthor: '凯文',
  lastProjectPath: activeProjectPath,
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  wallCollapsedMonths: [],
  settingsSection: 'root',
  ui: {
    theme: 'light',
    zoomScale: 100,
    fontFamily: 'default',
    fontSize: 'standard',
    density: 'standard',
    accent: 'jade',
    motion: 'standard',
    sidebarWidth: 240,
    timeFormat: 'relative',
    timeGroup: 'day',
    timeGroupExplicit: true
  },
  outputNotes: {}
}, null, 2) + '\n', 'utf8');

/* ---------- 3. 清理并运行 ---------- */
fs.rmSync(shots, { recursive: true, force: true });
mkdirp(shots);
fs.rmSync(pluginTargets, { recursive: true, force: true });
mkdirp(pluginTargets);

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[rc20-shots] 未找到 electron，请先 npm install'); process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[rc20-shots] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）'); process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function runCapture(mode) {
  const env = cleanEnv({
    PST_CAPTURE_DIR: shots,
    PST_RC20_CAPTURE: mode,
    PST_USER_DATA: userData,
    PST_INSTALL_DIR_OVERRIDE: 'Z:\\ProjectSpecTool',
    PST_PLUGIN_TARGET_OVERRIDE: pluginTargets,
    PST_PLUGIN_E2E: '1',
    PST_PLUGIN_E2E_C4D_EXTRA: '1'
  });
  log('启动 Electron：PST_RC20_CAPTURE=' + mode);
  const res = spawnSync(electronPath, ['.'], { cwd: appDir, env, stdio: 'inherit' });
  return res.status === 0;
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();

const fullOk = runCapture('full');

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

function readReport(name) {
  try { return JSON.parse(fs.readFileSync(path.join(shots, name), 'utf8')); } catch (e) { return null; }
}
const fullReport = readReport('rc20-checks.json');

const checks = fullReport ? fullReport.checks.map(c => ({ suite: 'full', name: c.name, pass: c.pass, detail: c.detail })) : [];
const pass = !!(fullOk && fullReport && fullReport.pass && realUnchanged && pluginsUnchanged);

const summary = {
  pass,
  binary: 'electron-dev',
  demoRoot,
  projects,
  activeProject: p008,
  screenshots: fs.existsSync(shots) ? fs.readdirSync(shots).filter(n => n.endsWith('.png')).sort() : [],
  suites: {
    full: fullReport ? { pass: fullReport.pass, total: fullReport.checks.length, passed: fullReport.checks.filter(c => c.pass).length } : null
  },
  checksTotal: checks.length,
  checksPassed: checks.filter(c => c.pass).length,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
  generatedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(shots, 'rc20-shots-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC20 截图结果 ================');
console.log('截图验收：' + (pass ? 'PASS' : 'FAIL'));
const v = summary.suites.full;
console.log((v && v.pass ? 'PASS  ' : 'FAIL  ') + 'full  ' + (v ? v.passed + '/' + v.total : '缺少报告'));
for (const c of checks.filter(c => !c.pass)) console.log('  FAIL [' + c.suite + '] ' + c.name + ' :: ' + c.detail);
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('截图目录：' + shots);
console.log('=============================================');

process.exit(pass ? 0 : 1);
