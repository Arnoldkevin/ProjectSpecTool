'use strict';

/* run-rc22-shots.js — 生成 RC22 交付截图与验收报告
 *
 *   cd app
 *   node scripts/run-rc22-shots.js
 *
 * 做法：
 *   1) 使用 D:\ProjectSpecTool\DemoProjects 的 8 个示例项目，并按当前日期刷新时间；
 *   2) 以已完成引导的普通用户启动（相对时间分组）；
 *   3) 截取最近改动（浅/深/1280）、全部项目（列表/卡片 × 浅/深）、详情页头与检查器
 *      （浅/深、380/560、110%/125%）、设置软件与插件（本机真实图标 + PR 卡片 + 真实模式）、
 *      设置外观、引导、默认值弹窗、1100 顶栏/侧栏（浅/深）、900 浮层；
 *   4) 运行前后对比 D:\Project\2026 与真实插件目录，确认零改动；
 *   5) 截图输出：<repo>/screenshots/v3.0-rc.22（可用 PST_RC22_SHOTS 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sampleProjects = require('../sample-projects');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const shots = process.env.PST_RC22_SHOTS
  ? path.resolve(process.env.PST_RC22_SHOTS)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.22');
const demoRoot = 'D:\\ProjectSpecTool\\DemoProjects';
const userData = path.join(process.env.APPDATA || os.homedir(), 'ProjectSpecTool', 'rc22-capture');
const pluginTargets = path.join(process.env.TEMP || os.tmpdir(), 'pst-rc22-plugin-targets');
const sourceDemo = path.join(repoDir, 'demo-projects');

function log(msg) { console.log('[rc22-shots] ' + msg); }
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
  console.error('[rc22-shots] ' + demoRoot + ' 已存在但不是示例目录（缺少 .demo_times.json），拒绝覆盖。');
  process.exit(1);
}
sampleProjects.freshenDemoTimes(demoRoot);

const projects = listProjectDirs(demoRoot);
if (projects.length !== 8) {
  console.error('[rc22-shots] 示例目录项目数不是 8：' + projects.length);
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
/* 只清理本套截图产物，保留 regression / update / update-states / plugins-e2e 证据子目录 */
if (fs.existsSync(shots)) {
  for (const name of fs.readdirSync(shots)) {
    const full = path.join(shots, name);
    if (fs.statSync(full).isDirectory()) continue;
    fs.rmSync(full, { recursive: true, force: true });
  }
}
mkdirp(shots);
fs.rmSync(pluginTargets, { recursive: true, force: true });
mkdirp(pluginTargets);

/* RC21→RC22 页头对比：把上一版详情截图复制为「改动前」 */
const rc21Shots = path.join(repoDir, 'screenshots', 'v3.0-rc.21');
const beforeCandidates = [
  'rc21-项目详情-浅色-检查器关-1280.png',
  'rc21-项目详情-浅色-检查器开-1280.png'
];
for (const name of beforeCandidates) {
  const src = path.join(rc21Shots, name);
  if (fs.existsSync(src)) {
    const dst = path.join(shots, '项目详情-页头-RC21对比-' + name.replace(/^rc21-项目详情-/, '').replace(/-1280\.png$/, '.png'));
    fs.copyFileSync(src, dst);
    log('复制改动前截图：' + path.basename(dst));
  }
}

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[rc22-shots] 未找到 electron，请先 npm install'); process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[rc22-shots] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）'); process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function runCapture(mode, realMode) {
  const base = {
    PST_CAPTURE_DIR: shots,
    PST_RC22_CAPTURE: mode,
    PST_USER_DATA: userData
  };
  if (!realMode) {
    Object.assign(base, {
      PST_INSTALL_DIR_OVERRIDE: 'Z:\\ProjectSpecTool',
      PST_PLUGIN_TARGET_OVERRIDE: pluginTargets,
      PST_PLUGIN_E2E: '1',
      PST_PLUGIN_E2E_C4D_EXTRA: '1'
    });
  }
  const env = cleanEnv(base);
  log('启动 Electron：PST_RC22_CAPTURE=' + mode + (realMode ? '（真实模式）' : ''));
  const res = spawnSync(electronPath, ['.'], { cwd: appDir, env, stdio: 'inherit' });
  return res.status === 0;
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();

const fullOk = runCapture('full');
/* 第二次启动：验证 navLayout=side 重启后保留 */
const restartOk = runCapture('restart-nav');
/* 第三次启动：真实模式（不设插件目标重定向），确认真实路径且无测试横幅 */
const realOk = runCapture('real-mode', true);

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

function readReport(name) {
  try { return JSON.parse(fs.readFileSync(path.join(shots, name), 'utf8')); } catch (e) { return null; }
}
const fullReport = readReport('rc22-checks.json');
const restartReport = readReport('rc22-checks-restart-nav.json');
const realReport = readReport('rc22-checks-real-mode.json');

const checks = [];
if (fullReport) fullReport.checks.forEach(c => checks.push({ suite: 'full', name: c.name, pass: c.pass, detail: c.detail }));
if (restartReport) restartReport.checks.forEach(c => checks.push({ suite: 'restart-nav', name: c.name, pass: c.pass, detail: c.detail }));
if (realReport) realReport.checks.forEach(c => checks.push({ suite: 'real-mode', name: c.name, pass: c.pass, detail: c.detail }));
const pass = !!(fullOk && restartOk && realOk && fullReport && fullReport.pass && restartReport && restartReport.pass &&
  realReport && realReport.pass && realUnchanged && pluginsUnchanged);

const summary = {
  pass,
  binary: 'electron-dev',
  demoRoot,
  projects,
  activeProject: p008,
  screenshots: fs.existsSync(shots) ? fs.readdirSync(shots).filter(n => n.endsWith('.png')).sort() : [],
  suites: {
    full: fullReport ? { pass: fullReport.pass, total: fullReport.checks.length, passed: fullReport.checks.filter(c => c.pass).length } : null,
    'restart-nav': restartReport ? { pass: restartReport.pass, total: restartReport.checks.length, passed: restartReport.checks.filter(c => c.pass).length } : null,
    'real-mode': realReport ? { pass: realReport.pass, total: realReport.checks.length, passed: realReport.checks.filter(c => c.pass).length } : null
  },
  checksTotal: checks.length,
  checksPassed: checks.filter(c => c.pass).length,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
  generatedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(shots, 'rc22-shots-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC22 截图结果 ================');
console.log('截图验收：' + (pass ? 'PASS' : 'FAIL'));
for (const key of ['full', 'restart-nav', 'real-mode']) {
  const v = summary.suites[key];
  console.log((v && v.pass ? 'PASS  ' : 'FAIL  ') + key + '  ' + (v ? v.passed + '/' + v.total : '缺少报告'));
}
for (const c of checks.filter(c => !c.pass)) console.log('  FAIL [' + c.suite + '] ' + c.name + ' :: ' + c.detail);
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('截图目录：' + shots);
console.log('=============================================');

process.exit(pass ? 0 : 1);
