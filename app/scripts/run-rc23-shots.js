'use strict';

/* run-rc23-shots.js — 生成 RC23 交付截图与验收报告
 *
 *   cd app
 *   node scripts/run-rc23-shots.js
 *
 * 做法：
 *   1) 把内置示例项目复制到系统临时目录（不在真实项目 / 插件目录写入），刷新时间；
 *   2) 以已完成引导的普通用户启动（相对分组、浅色）；
 *   3) 截取最近改动（浅/深/1100）、详情（浅/深）、主/重行特写（浅/深）、
 *      设置导航（无返回应用、关于在外观下）、外观（相对）、主题切换前后、
 *      顶部/侧栏模式、新建项目弹窗（空白/填写/错误/深色）、创建成功后的列表与详情；
 *   4) 运行前后对比 D:\Project\2026、真实插件目录与仓库内 demo-projects，确认零改动；
 *   5) 截图输出：<repo>/screenshots/v3.0-rc.23（可用 PST_RC23_SHOTS 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sampleProjects = require('../sample-projects');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const shots = process.env.PST_RC23_SHOTS
  ? path.resolve(process.env.PST_RC23_SHOTS)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.23');
const tempBase = path.join(os.tmpdir(), 'pst-rc23-shots');
const demoRoot = path.join(tempBase, 'DemoProjects');
const userData = path.join(tempBase, 'userdata');
const pluginTargets = path.join(tempBase, 'plugin-targets');
const sourceDemo = path.join(repoDir, 'demo-projects');
const realProjectRoot = 'D:\\Project\\2026';

function log(msg) { console.log('[rc23-shots] ' + msg); }
function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function isInsideDir(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.indexOf(p + path.sep) === 0;
}

/* 防回归：测试根必须落在系统临时目录内，且绝不能落在真实项目根内。 */
const demoInsideTemp = isInsideDir(tempBase, demoRoot);
const demoInsideReal = isInsideDir(realProjectRoot, demoRoot);
if (!demoInsideTemp || demoInsideReal) {
  console.error('[rc23-shots] 测试根不安全，已中止：' + demoRoot + '（temp=' + demoInsideTemp + ', real=' + demoInsideReal + '）');
  process.exit(1);
}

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

/* ---------- 1. 准备临时示例目录（唯一可写测试根） ---------- */
fs.rmSync(tempBase, { recursive: true, force: true });
mkdirp(tempBase);
log('复制内置示例到 ' + demoRoot);
fs.cpSync(sourceDemo, demoRoot, { recursive: true, force: true });
sampleProjects.freshenDemoTimes(demoRoot);

const projects = listProjectDirs(demoRoot);
if (projects.length !== 8) {
  console.error('[rc23-shots] 临时示例目录项目数不是 8：' + projects.length);
  process.exit(1);
}
const p008 = projects.find(n => /^P008_/.test(n)) || projects[0];
const activeProjectPath = path.join(demoRoot, p008);
log('临时示例项目：' + projects.length + ' 个，激活 ' + p008);

/* ---------- 2. 普通用户配置（已完成引导，浅色、相对分组、顶部导航） ---------- */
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
    timeGroupExplicit: true,
    navLayout: 'top'
  },
  outputNotes: {}
}, null, 2) + '\n', 'utf8');

/* ---------- 3. 清理并运行 ---------- */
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

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[rc23-shots] 未找到 electron，请先 npm install'); process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[rc23-shots] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）'); process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();
const beforeSourceDemo = snapshot(sourceDemo);

log('启动 Electron：PST_RC23_CAPTURE=full');
const res = spawnSync(electronPath, ['.'], {
  cwd: appDir,
  env: cleanEnv({
    PST_CAPTURE_DIR: shots,
    PST_RC23_CAPTURE: 'full',
    PST_USER_DATA: userData,
    PST_TEST_ROOT: demoRoot,
    PST_INSTALL_DIR_OVERRIDE: 'Z:\\ProjectSpecTool',
    PST_PLUGIN_TARGET_OVERRIDE: pluginTargets,
    PST_PLUGIN_E2E: '1',
    PST_PLUGIN_E2E_C4D_EXTRA: '1'
  }),
  stdio: 'inherit'
});
const runOk = res.status === 0;

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const afterSourceDemo = snapshot(sourceDemo);
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);
const sourceDemoUnchanged = beforeSourceDemo.count === afterSourceDemo.count && beforeSourceDemo.maxMtimeMs === afterSourceDemo.maxMtimeMs;

function readReport(name) {
  try { return JSON.parse(fs.readFileSync(path.join(shots, name), 'utf8')); } catch (e) { return null; }
}
const fullReport = readReport('rc23-checks.json');
const checks = fullReport ? fullReport.checks : [];
const createdProjects = listProjectDirs(demoRoot);
const created = createdProjects.filter(n => !projects.includes(n));
const pass = !!(runOk && fullReport && fullReport.pass && realUnchanged && pluginsUnchanged && sourceDemoUnchanged && demoInsideTemp && !demoInsideReal);

const summary = {
  pass,
  binary: 'electron-dev',
  demoRoot,
  demoRootKind: 'temporary',
  testRootSafety: { insideTemp: demoInsideTemp, insideRealProjectRoot: demoInsideReal },
  projects,
  projectsAfter: createdProjects,
  createdByTest: created,
  activeProject: p008,
  screenshots: fs.existsSync(shots) ? fs.readdirSync(shots).filter(n => n.endsWith('.png')).sort() : [],
  suite: fullReport ? { pass: fullReport.pass, total: fullReport.checks.length, passed: fullReport.checks.filter(c => c.pass).length } : null,
  checksTotal: checks.length,
  checksPassed: checks.filter(c => c.pass).length,
  zeroWrite: {
    realProjectRoot: { path: 'D:\\Project\\2026', before: beforeReal, after: afterReal, unchanged: realUnchanged },
    realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
    repoDemoProjects: { before: beforeSourceDemo, after: afterSourceDemo, unchanged: sourceDemoUnchanged }
  },
  generatedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(shots, 'rc23-shots-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC23 截图结果 ================');
console.log('截图验收：' + (pass ? 'PASS' : 'FAIL'));
console.log((fullReport && fullReport.pass ? 'PASS  ' : 'FAIL  ') + 'full  ' +
  (fullReport ? fullReport.checks.filter(c => c.pass).length + '/' + fullReport.checks.length : '缺少报告'));
for (const c of checks.filter(c => !c.pass)) console.log('  FAIL ' + c.name + ' :: ' + c.detail);
console.log('本次创建的项目：' + (created.length ? created.join(', ') : '无'));
console.log('测试根位于临时目录且不在真实项目根内：' + (demoInsideTemp && !demoInsideReal ? '是' : '否'));
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('仓库示例目录未变化：' + (sourceDemoUnchanged ? '是' : '否'));
console.log('截图目录：' + shots);
console.log('=============================================');

process.exit(pass ? 0 : 1);
