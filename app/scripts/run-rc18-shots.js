'use strict';

/* run-rc18-shots.js — 生成 RC18 交付截图与验收报告（设置全窗 / 9 项外观 / 深色）。
 *
 *   cd app
 *   node scripts/run-rc18-shots.js
 *
 * 做法：
 *   1) 使用 D:\ProjectSpecTool\DemoProjects 的 8 个示例项目，并按当前日期刷新时间；
 *   2) 启动真实 Electron：设置整窗 + 深色主界面 + 浅色 16 页 + 缩放 / 强调色 /
 *      侧栏 / 时间，共 50+ 张截图与断言；设置 PST_RC18_SHOTS_EXE 可改用打包版
 *      （dist/win-unpacked/ProjectSpecTool.exe）取证，规则来源显示安装包内置；
 *   3) 运行前后对比 D:\Project\2026 与真实插件目录，确认零改动；
 *   4) 截图输出：<repo>/screenshots/v3.0-rc.18（可用 PST_RC18_SHOTS 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sampleProjects = require('../sample-projects');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const shots = process.env.PST_RC18_SHOTS
  ? path.resolve(process.env.PST_RC18_SHOTS)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.18');
const demoRoot = 'D:\\ProjectSpecTool\\DemoProjects';
const userData = path.join(process.env.APPDATA || os.homedir(), 'ProjectSpecTool', 'rc18-capture');
const sourceDemo = path.join(repoDir, 'demo-projects');

function log(msg) { console.log('[rc18-shots] ' + msg); }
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

/* ---------- 1. 准备正常示例目录 ---------- */
if (!fs.existsSync(demoRoot)) {
  log('复制内置示例到 ' + demoRoot);
  mkdirp(path.dirname(demoRoot));
  fs.cpSync(sourceDemo, demoRoot, { recursive: true, force: true });
} else if (!fs.existsSync(path.join(demoRoot, '.demo_times.json'))) {
  console.error('[rc18-shots] ' + demoRoot + ' 已存在但不是示例目录（缺少 .demo_times.json），拒绝覆盖。');
  process.exit(1);
}
sampleProjects.freshenDemoTimes(demoRoot);

const projects = listProjectDirs(demoRoot);
if (projects.length !== 8) {
  console.error('[rc18-shots] 示例目录项目数不是 8：' + projects.length);
  process.exit(1);
}
const badFiles = [];
(function walk(dir) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(full); continue; }
    if (/^(内部_|测试_)/.test(ent.name) || /测试合成|测试剪辑|测试场景|测试布光/.test(ent.name)) badFiles.push(full);
  }
})(demoRoot);
if (badFiles.length) {
  console.error('[rc18-shots] 示例目录含测试造数据文件：', badFiles.slice(0, 5));
  process.exit(1);
}
log('示例项目：' + projects.length + ' 个，路径 ' + demoRoot);

/* 默认值改名验证 fixture：截图末尾由 capture 临时创建并整体删除，这里只提供临时项目路径与清理兜底。 */
const renameProject = path.join(demoRoot, 'P999_20261212_RC18默认值验证_临时');
const renameRel = 'rc18-defaults-check.aep';
function cleanupRenameFixture() {
  try { fs.rmSync(renameProject, { recursive: true, force: true }); } catch (e) {}
}

/* ---------- 2. 正常用户配置（已完成引导，默认外观：标准字号 + 标准间距） ---------- */
fs.rmSync(userData, { recursive: true, force: true });
mkdirp(userData);
fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
  projectsRoot: demoRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  wallGroupMode: 'time',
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
    timeFormat: 'relative'
  },
  outputNotes: {},
  settingsSection: 'root'
}, null, 2) + '\n', 'utf8');

/* ---------- 3. 清理并运行 ---------- */
fs.rmSync(shots, { recursive: true, force: true });
mkdirp(shots);

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[rc18-shots] 未找到 electron，请先 npm install'); process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[rc18-shots] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）'); process.exit(1);
}

/* 可选：用打包版取证（规则模板来源显示安装包内置 rules.json，而非开发模式路径）。 */
const packagedExe = process.env.PST_RC18_SHOTS_EXE ? path.resolve(process.env.PST_RC18_SHOTS_EXE) : '';
if (packagedExe && !fs.existsSync(packagedExe)) {
  console.error('[rc18-shots] PST_RC18_SHOTS_EXE 不存在：' + packagedExe);
  process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function runCapture() {
  const env = cleanEnv({
    PST_CAPTURE_DIR: shots,
    PST_RC18_CAPTURE: 'full',
    PST_USER_DATA: userData,
    PST_INSTALL_DIR_OVERRIDE: 'Z:\\ProjectSpecTool',
    PST_RC18_RENAME_PROJECT: renameProject,
    PST_RC18_RENAME_RELPATH: renameRel
  });
  let bin;
  let args;
  let cwd;
  if (packagedExe) {
    bin = packagedExe;
    args = [];
    cwd = path.dirname(packagedExe);
    log('启动打包版：' + packagedExe);
  } else {
    bin = electronPath;
    args = ['.'];
    cwd = appDir;
    log('启动 Electron：PST_RC18_CAPTURE=full');
  }
  const res = spawnSync(bin, args, { cwd, env, stdio: 'inherit' });
  return res.status === 0;
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();

let ok = false;
try {
  ok = runCapture();
} finally {
  cleanupRenameFixture();
}

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

let report = null;
try { report = JSON.parse(fs.readFileSync(path.join(shots, 'rc18-checks.json'), 'utf8')); } catch (e) {}

const pass = !!(ok && report && report.pass && realUnchanged && pluginsUnchanged);

const summary = {
  pass,
  binary: packagedExe || 'electron-dev',
  demoRoot,
  projects,
  screenshots: fs.existsSync(shots) ? fs.readdirSync(shots).filter(n => n.endsWith('.png')).sort() : [],
  report,
  checksTotal: report ? report.checks.length : 0,
  checksPassed: report ? report.checks.filter(c => c.pass).length : 0,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
  generatedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(shots, 'rc18-shots-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC18 截图结果 ================');
console.log('截图验收：' + (pass ? 'PASS' : 'FAIL'));
if (report) {
  const failed = report.checks.filter(c => !c.pass);
  console.log('检查项：' + (report.checks.length - failed.length) + '/' + report.checks.length);
  for (const f of failed) console.log('  FAIL ' + f.name + ' :: ' + f.detail);
} else {
  console.log('没有生成报告');
}
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('截图目录：' + shots);
console.log('=============================================');

process.exit(pass ? 0 : 1);
