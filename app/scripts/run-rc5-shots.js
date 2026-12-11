'use strict';

/* run-rc5-shots.js — 生成 RC5 交付截图（纯示例数据、正常模式、无 E2E 痕迹）。
 *
 *   cd app
 *   node scripts/run-rc5-shots.js
 *
 * 做法：
 *   1) 把仓库内置示例复制到正常示例目录 D:\ProjectSpecTool\DemoProjects（仅在该目录
 *      不存在或带有 .demo_times.json 时使用），并按当前日期刷新时间分组；
 *   2) 第一次启动真实 Electron：模拟 RC1–RC4 老用户（有 projectsRoot、firstRunCompleted=true、
 *      没有 onboardingCompleted），截取升级引导；
 *   3) 第二次启动：正常主界面，截取最近改动四个时间组、全部项目、项目详情、检查器、设置、插件页；
 *   4) 前后对比 D:\Project\2026 与真实插件目录，确认零改动。
 *
 * 截图输出：<repo>/screenshots/v3.0-rc5（可用 PST_RC5_SHOTS 覆盖）。
 * E2E 临时数据不进入该目录；所有 E2E 继续使用独立临时根目录。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sampleProjects = require('../sample-projects');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const shots = process.env.PST_RC5_SHOTS
  ? path.resolve(process.env.PST_RC5_SHOTS)
  : path.join(repoDir, 'screenshots', 'v3.0-rc5');
const demoRoot = 'D:\\ProjectSpecTool\\DemoProjects';
const userData = path.join(process.env.APPDATA || os.homedir(), 'ProjectSpecTool', 'rc5-capture');
const sourceDemo = path.join(repoDir, 'demo-projects');

function log(msg) { console.log('[rc5-shots] ' + msg); }
function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }

function listProjectDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory() && /^P\d+_\d{8}_/.test(e.name))
      .map(e => e.name).sort();
  } catch (e) { return []; }
}

function snapshot(root, depth) {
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
  console.error('[rc5-shots] ' + demoRoot + ' 已存在但不是示例目录（缺少 .demo_times.json），拒绝覆盖。');
  process.exit(1);
}
sampleProjects.freshenDemoTimes(demoRoot);

const projects = listProjectDirs(demoRoot);
if (projects.length !== 8) {
  console.error('[rc5-shots] 示例目录项目数不是 8：' + projects.length);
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
  console.error('[rc5-shots] 示例目录含测试造数据文件：', badFiles.slice(0, 5));
  process.exit(1);
}
log('示例项目：' + projects.length + ' 个，路径 ' + demoRoot);

/* ---------- 2. 准备“老用户升级”配置 ---------- */
fs.rmSync(userData, { recursive: true, force: true });
mkdirp(userData);
fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
  projectsRoot: demoRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

/* ---------- 3. 清理并运行 ---------- */
fs.rmSync(shots, { recursive: true, force: true });
mkdirp(shots);

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[rc5-shots] 未找到 electron，请先 npm install'); process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();

function run(mode) {
  log('启动 Electron：PST_RC5_CAPTURE=' + mode);
  const res = spawnSync(electronPath, ['.'], {
    cwd: appDir,
    env: cleanEnv({
      PST_CAPTURE_DIR: shots,
      PST_RC5_CAPTURE: mode,
      PST_USER_DATA: userData,
      PST_INSTALL_DIR_OVERRIDE: 'Z:\\ProjectSpecTool'
    }),
    stdio: 'inherit'
  });
  return res.status === 0;
}

const okOnboard = run('onboarding');
const okShots = run('shots');

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

function readReport(name) {
  try { return JSON.parse(fs.readFileSync(path.join(shots, name), 'utf8')); } catch (e) { return null; }
}
const onboarding = readReport('rc5-onboarding-report.json');
const mainShots = readReport('rc5-shots-report.json');

const summary = {
  pass: !!(okOnboard && okShots && onboarding && onboarding.pass && mainShots && mainShots.pass && realUnchanged && pluginsUnchanged),
  demoRoot,
  projects,
  screenshots: fs.readdirSync(shots).filter(n => n.endsWith('.png')).sort(),
  onboarding,
  mainShots,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
  generatedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(shots, 'rc5-shots-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC5 截图结果 ================');
console.log('引导截图：' + (onboarding && onboarding.pass ? 'PASS' : 'FAIL'));
console.log('主界面截图：' + (mainShots && mainShots.pass ? 'PASS' : 'FAIL'));
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('截图目录：' + shots);
console.log('=============================================');

process.exit(summary.pass ? 0 : 1);
