'use strict';

/* run-cards-group-regression.js — 全部项目「卡片模式 + 分组调整」真实 Electron 回归
 *
 *   cd app
 *   node scripts/run-cards-group-regression.js
 *
 * 依次启动真实 Electron（每次使用独立临时 userData + PST_E2E_ROOT/PST_DEMO_DEST，
 * 绝不读写真实 %APPDATA%\项目规范助手 配置，也不触碰真实项目目录）：
 *   1) write    加载示例项目（freshen 今天/昨天/本周/更早）→ 全部项目列表 → 切卡片 →
 *               卡片内真实点击 按周 / 按月 / 相对 → 角标与配置 → 切回列表同步 → 回卡片
 *   2) persist  复用 write 的 userData 重启：保持按月 → 卡片内改按周 / 相对 → 列表同步 → 收尾按月
 *
 * 报告与截图输出到 screenshots/cards-group-rc28/（可用 PST_CARDS_GROUP_OUT 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_CARDS_GROUP_TEMP
  ? path.resolve(process.env.PST_CARDS_GROUP_TEMP)
  : path.join(os.tmpdir(), 'pst-cards-group-' + stamp);
const outDir = process.env.PST_CARDS_GROUP_OUT
  ? path.resolve(process.env.PST_CARDS_GROUP_OUT)
  : path.join(repoDir, 'screenshots', 'cards-group-rc28');

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function log(m) { console.log('[cards-group-reg] ' + m); }
function isInsideDir(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.indexOf(p + path.sep) === 0;
}

mkdirp(base);
mkdirp(outDir);

const paths = {
  e2eRoot: path.join(base, 'e2e-root'),
  userData: path.join(base, 'userdata'),
  demoDest: path.join(base, 'e2e-root', 'demo-projects')
};
for (const k of Object.keys(paths)) mkdirp(paths[k]);

/* 防回归：所有测试目录必须位于临时 base 内，绝不落在真实项目根内。 */
const realProjectRoot = 'D:\\Project\\2026';
const testRoots = [base].concat(Object.values(paths));
const unsafeRoots = testRoots.filter(p => !isInsideDir(base, p) || isInsideDir(realProjectRoot, p));
if (unsafeRoots.length) {
  console.error('[cards-group-reg] 测试目录不安全，已中止：' + unsafeRoots.join(' | '));
  process.exit(1);
}

/* 初始配置：已完成引导、空的自定义项目根；测试内再用示例项目填充。 */
fs.writeFileSync(path.join(paths.userData, 'config.json'), JSON.stringify({
  projectsRoot: paths.e2eRoot,
  defaultAuthor: '回归测试',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[cards-group-reg] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[cards-group-reg] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function runApp(label, mode) {
  log('--- ' + label + ' (' + mode + ') ---');
  const startedAt = Date.now();
  const res = spawnSync(electronPath, ['.'], {
    cwd: appDir,
    env: cleanEnv({
      PST_USER_DATA: paths.userData,
      PST_E2E_ROOT: paths.e2eRoot,
      PST_DEMO_DEST: paths.demoDest,
      PST_DEMO_SRC: path.join(repoDir, 'demo-projects'),
      PST_CAPTURE_DIR: outDir,
      PST_CARDS_GROUP_REG: mode
    }),
    stdio: 'inherit',
    windowsHide: false,
    timeout: 180000
  });
  log('exit=' + res.status + ' (' + (Date.now() - startedAt) + 'ms)');
  return { ok: res.status === 0, status: res.status, error: res.error && res.error.message };
}

function readReport(mode) {
  try { return JSON.parse(fs.readFileSync(path.join(outDir, 'cards-group-' + mode + '.json'), 'utf8')); }
  catch (e) { return null; }
}

const results = {};
results.write = runApp('全部项目：卡片模式内调整分组', 'write');
results.write.report = readReport('write');
results.persist = runApp('重启保持并在卡片模式继续调整分组', 'persist');
results.persist.report = readReport('persist');

let total = 0, passed = 0;
for (const r of Object.values(results)) {
  const checks = (r.report && r.report.checks) || [];
  total += checks.length;
  passed += checks.filter(c => c.pass).length;
}
const appOk = Object.values(results).every(r => r.ok && r.report && r.report.pass);
const pass = appOk && unsafeRoots.length === 0;

const summary = {
  pass,
  testRootSafety: { base, checked: testRoots.length, unsafe: unsafeRoots.length },
  suites: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, {
    exitOk: v.ok,
    status: v.status,
    total: v.report ? v.report.checks.length : 0,
    passed: v.report ? v.report.checks.filter(c => c.pass).length : 0,
    failed: v.report ? v.report.checks.filter(c => !c.pass).map(c => c.name + ' :: ' + c.detail) : ['缺少报告']
  }])),
  checksTotal: total,
  checksPassed: passed,
  tempBase: base,
  finishedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(outDir, 'cards-group-regression-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ 卡片模式 + 分组调整 回归结果 ================');
for (const [k, v] of Object.entries(summary.suites)) {
  console.log((v.passed === v.total && v.exitOk ? 'PASS  ' : 'FAIL  ') + k + '  ' + v.passed + '/' + v.total);
  for (const f of v.failed) console.log('        - ' + f);
}
console.log('总计：' + passed + '/' + total);
console.log('报告目录：' + outDir);
console.log('==============================================================');

process.exit(pass ? 0 : 1);
