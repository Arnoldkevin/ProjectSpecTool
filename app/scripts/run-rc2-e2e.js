'use strict';

/* run-rc2-e2e.js — RC2 真机验收：首次启动引导、示例项目、设置分项、原有写入 E2E。
 *
 *   cd app
 *   npm run e2e:rc2
 *
 * 依次启动 3 次真实 Electron 应用（每次独立 userData / 独立临时项目根目录）：
 *   1) 写入 E2E（PST_E2E=1）           —— 原有 43 项写操作检查
 *   2) 完整首次引导 + 加载示例项目      —— 引导 / 示例 / 设置 6 分项
 *   3) 空目录首次启动 + 跳过            —— 不写真实项目/插件目录
 *
 * 截图与报告默认输出到 <repo>/screenshots/v3.0-rc2（可用 PST_RC2_SHOTS 覆盖）。
 * 全程使用 PST_USER_DATA 与 PST_PLUGIN_TARGET_OVERRIDE 隔离，不读写真实用户目录。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_RC2_TEMP
  ? path.resolve(process.env.PST_RC2_TEMP)
  : path.join(os.tmpdir(), 'pst-rc2-e2e-' + stamp);
const shots = process.env.PST_RC2_SHOTS
  ? path.resolve(process.env.PST_RC2_SHOTS)
  : path.join(base, 'shots');

function mkdirp(dir) { fs.mkdirSync(dir, { recursive: true }); }
function rm(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} }

mkdirp(base);
mkdirp(shots);

const paths = {
  writeRoot: path.join(base, 'write-root'),
  writeRoot2: path.join(base, 'write-root2'),
  userDataWrite: path.join(base, 'userdata-write'),
  onboardRoot: path.join(base, 'onboard-root'),
  userDataOnboard: path.join(base, 'userdata-onboard'),
  emptyRoot: path.join(base, 'empty-root'),
  emptyRoot2: path.join(base, 'empty-root2'),
  userDataEmpty: path.join(base, 'userdata-empty'),
  oldUserRoot: path.join(base, 'olduser-root'),
  userDataOld: path.join(base, 'userdata-old'),
  pluginTargets: path.join(base, 'plugin-targets'),
  demoProjectsFull: path.join(base, 'demo-projects-full'),
  demoProjectsEmpty: path.join(base, 'demo-projects-empty'),
  demoProjectsOld: path.join(base, 'demo-projects-old')
};
for (const k of ['writeRoot', 'writeRoot2', 'userDataWrite', 'onboardRoot',
  'userDataOnboard', 'emptyRoot', 'emptyRoot2', 'userDataEmpty', 'oldUserRoot', 'userDataOld', 'pluginTargets']) {
  mkdirp(paths[k]);
}
mkdirp(path.join(paths.emptyRoot, 'should-stay-empty'));
rm(path.join(paths.emptyRoot, 'should-stay-empty'));
rm(paths.emptyRoot); mkdirp(paths.emptyRoot);
rm(paths.emptyRoot2); mkdirp(paths.emptyRoot2);

// 写入 E2E fixture
const fixture = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.writeRoot], { stdio: 'inherit' });
if (fixture.status !== 0) process.exit(1);
const fixture2 = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.writeRoot2, '--mini'], { stdio: 'inherit' });
if (fixture2.status !== 0) process.exit(1);
const fixture3 = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.oldUserRoot, '--mini'], { stdio: 'inherit' });
if (fixture3.status !== 0) process.exit(1);

// 写入 E2E 的 userData 配置（已完成引导，指向临时根目录）
fs.writeFileSync(path.join(paths.userDataWrite, 'config.json'), JSON.stringify({
  projectsRoot: paths.writeRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

// 老用户升级：有根目录、firstRunCompleted=true（RC1–RC4 用户），但没有 onboardingCompleted
fs.writeFileSync(path.join(paths.userDataOld, 'config.json'), JSON.stringify({
  projectsRoot: paths.oldUserRoot,
  defaultAuthor: '老用户',
  lastProjectPath: '',
  defaultResolution: '1080p',
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error('[rc2-e2e] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[rc2-e2e] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

/* ---------- 真实目录快照（运行前后对比，确认未被写入） ---------- */
function walkDir(root, out, depth) {
  if (depth > 9) return;
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(root, ent.name);
    if (ent.isDirectory()) walkDir(full, out, depth + 1);
    else if (ent.isFile()) {
      try {
        const st = fs.statSync(full);
        out.count++;
        if (st.mtimeMs > out.maxMtimeMs) { out.maxMtimeMs = st.mtimeMs; out.newest = full; }
      } catch (e) {}
    }
  }
}

function snapshotProjectRoot() {
  const root = 'D:\\Project\\2026';
  const out = { root, exists: fs.existsSync(root), count: 0, maxMtimeMs: 0, newest: '' };
  if (out.exists) walkDir(root, out, 0);
  return out;
}

const PLUGIN_FILES = ['项目规范助手.jsx', 'ProjectSpecHelper.pyp', 'project_spec_helper.py'];
function snapshotPluginFiles() {
  const roots = [
    'C:\\Program Files\\Adobe',
    'C:\\Program Files\\Maxon',
    path.join(process.env.APPDATA || '', 'Adobe', 'After Effects'),
    path.join(process.env.APPDATA || '', 'Maxon'),
    path.join(process.env.APPDATA || '', 'Blender Foundation')
  ].filter(p => p && fs.existsSync(p));
  const out = [];
  for (const root of roots) {
    (function scan(dir, depth) {
      if (depth > 9) return;
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { scan(full, depth + 1); continue; }
        if (PLUGIN_FILES.indexOf(ent.name) < 0) continue;
        try {
          const st = fs.statSync(full);
          out.push({ file: full, size: st.size, mtimeMs: st.mtimeMs });
        } catch (e) {}
      }
    })(root, 0);
  }
  return out;
}

function dirSnapshot(dir) {
  const out = { dir, exists: fs.existsSync(dir), count: 0, maxMtimeMs: 0, newest: '' };
  if (out.exists) walkDir(dir, out, 0);
  return out;
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env, extra);
  for (const k of ['PST_E2E', 'PST_E2E_ROOT', 'PST_E2E_ROOT2', 'PST_E2E_IGNORE_LEGACY_CONFIG',
    'PST_ONBOARD_E2E', 'PST_PLUGIN_E2E', 'PST_PLUGIN_FORCE_ELEVATE', 'PST_PLUGIN_ELEVATION_STUB',
    'PST_DEMO_SRC', 'PST_DEMO_DEST', 'PST_USER_DATA', 'PST_CAPTURE_DIR', 'PST_PLUGIN_TARGET_OVERRIDE']) {
    delete env[k];
  }
  for (const k of Object.keys(extra || {})) env[k] = extra[k];
  return env;
}

function runApp(label, extraEnv) {
  console.log('\n========== ' + label + ' ==========');
  const res = spawnSync(electronPath, ['.'], {
    cwd: appDir,
    env: cleanEnv(extraEnv),
    stdio: 'inherit',
    windowsHide: false
  });
  if (res.error) {
    console.error('[rc2-e2e] ' + label + ' 启动失败：', res.error.message || res.error);
    return { ok: false, error: String(res.error.message || res.error) };
  }
  return { ok: res.status === 0, status: res.status };
}

function readReport(name, dir) {
  const p = path.join(dir || shots, name);
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { console.error('[rc2-e2e] 缺少报告：', p); return null; }
}

/* ---------- 运行前快照 ---------- */
const beforeReal = snapshotProjectRoot();
const beforePlugins = snapshotPluginFiles();
console.log('[rc2-e2e] 真实项目目录快照：', beforeReal.count, '个文件；插件文件：', beforePlugins.length, '个');

const results = {};

// 1) 原有写入 E2E
const shotsWrite = path.join(shots, 'write'); mkdirp(shotsWrite);
results.write = runApp('写入 E2E（PST_E2E）', {
  PST_CAPTURE_DIR: shotsWrite,
  PST_E2E: '1',
  PST_DEMO_DEST: paths.demoProjectsFull,
  PST_E2E_ROOT: paths.writeRoot,
  PST_E2E_ROOT2: paths.writeRoot2,
  PST_USER_DATA: paths.userDataWrite,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.write.report = readReport('e2e-report.json', shotsWrite);

// 2) 完整首次启动引导 + 示例项目
const shotsOnboard = path.join(shots, 'onboarding'); mkdirp(shotsOnboard);
results.onboarding = runApp('首次启动引导 + 示例项目（PST_ONBOARD_E2E=full）', {
  PST_CAPTURE_DIR: shotsOnboard,
  PST_ONBOARD_E2E: 'full',
  PST_DEMO_DEST: paths.demoProjectsFull,
  PST_E2E_ROOT: paths.onboardRoot,
  PST_USER_DATA: paths.userDataOnboard,
  PST_E2E_IGNORE_LEGACY_CONFIG: '1',
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.onboarding.report = readReport('e2e-onboarding-report.json', shotsOnboard);

// 3) 空目录首次启动 + 跳过
const shotsFirst = path.join(shots, 'firstrun'); mkdirp(shotsFirst);
results.firstrun = runApp('空目录首次启动（PST_ONBOARD_E2E=empty）', {
  PST_CAPTURE_DIR: shotsFirst,
  PST_ONBOARD_E2E: 'empty',
  PST_DEMO_DEST: paths.demoProjectsEmpty,
  PST_E2E_ROOT: paths.emptyRoot,
  PST_E2E_ROOT2: paths.emptyRoot2,
  PST_USER_DATA: paths.userDataEmpty,
  PST_E2E_IGNORE_LEGACY_CONFIG: '1',
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.firstrun.report = readReport('e2e-firstrun-report.json', shotsFirst);

// 4) 老用户升级：已有根目录的旧配置不弹引导
const shotsOld = path.join(shots, 'olduser'); mkdirp(shotsOld);
results.olduser = runApp('老用户升级（PST_ONBOARD_E2E=olduser）', {
  PST_CAPTURE_DIR: shotsOld,
  PST_ONBOARD_E2E: 'olduser',
  PST_DEMO_DEST: paths.demoProjectsOld,
  PST_E2E_ROOT: paths.oldUserRoot,
  PST_USER_DATA: paths.userDataOld,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.olduser.report = readReport('e2e-olduser-report.json', shotsOld);

/* ---------- 运行后校验 ---------- */
const afterReal = snapshotProjectRoot();
const afterPlugins = snapshotPluginFiles();
const pluginTargetsSnap = dirSnapshot(paths.pluginTargets);
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);
const overrideEmpty = pluginTargetsSnap.count === 0;
const emptyRootEmpty = dirSnapshot(paths.emptyRoot).count === 0;

const summaries = [
  ['写入 E2E', results.write.report],
  ['首次引导', results.onboarding.report],
  ['空目录首次启动', results.firstrun.report],
  ['老用户升级', results.olduser.report]
].map(([label, r]) => {
  const checks = (r && r.checks) || [];
  const failed = checks.filter(c => !c.pass);
  return { label, present: !!r, pass: !!(r && r.pass), total: checks.length, failed: failed.length, failedNames: failed.map(c => c.name) };
});

const allPass = results.write.ok && results.onboarding.ok && results.firstrun.ok && results.olduser.ok &&
  summaries.every(s => s.present && s.pass) &&
  realUnchanged && pluginUnchanged && overrideEmpty && emptyRootEmpty;

const summary = {
  pass: allPass,
  generatedAt: new Date().toISOString(),
  base,
  shots,
  runs: summaries,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins, after: afterPlugins, unchanged: pluginUnchanged },
  pluginOverride: { dir: paths.pluginTargets, files: pluginTargetsSnap.count, empty: overrideEmpty },
  emptyRoot: { dir: paths.emptyRoot, files: emptyRootEmpty ? 0 : dirSnapshot(paths.emptyRoot).count, empty: emptyRootEmpty }
};
fs.writeFileSync(path.join(shots, 'rc2-run-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC2 验收结果 ================');
for (const s of summaries) {
  console.log((s.present && s.pass ? 'PASS' : 'FAIL') + '  ' + s.label +
    '  ' + (s.present ? (s.total - s.failed) + '/' + s.total : '缺少报告') +
    (s.failedNames.length ? '  失败：' + s.failedNames.join(' | ') : ''));
}
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('插件测试重定向目录为空：' + (overrideEmpty ? '是' : '否'));
console.log('空目录保持为空：' + (emptyRootEmpty ? '是' : '否'));
console.log('截图与报告：' + shots);
console.log('=============================================');

process.exit(allPass ? 0 : 1);
