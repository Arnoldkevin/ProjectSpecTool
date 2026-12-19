'use strict';

/* run-tray-regression.js — 托盘 / 关闭驻留 / 单实例 / 全局快捷键 真实 Electron 回归
 *
 *   cd app
 *   node scripts/run-tray-regression.js
 *
 * 依次启动真实 Electron（每次使用独立临时 userData + PST_E2E_ROOT，绝不读写真实 %APPDATA%\项目规范助手 配置）：
 *   1) smoke             默认配置：托盘创建 / 快捷键注册 / 托盘单击与双击 / X 隐藏 + 首次气泡提示 / 设置页 / 托盘退出
 *   2) persist-1         首次启动：X 隐藏触发提示 -> 设置页关闭两个开关 -> 托盘退出
 *   3) persist-2         复用 persist-1 userData：开关与「已提示」保持 -> 重新开启 -> X 隐藏不再提示 -> 托盘退出
 *   4) before-quit       X 隐藏后 app.quit()：真正退出不被托盘逻辑拦截（模拟更新重启）
 *   5) close-disabled    closeToTray=false：点 X 直接退出
 *   6) single-instance   X 隐藏后启动第二实例：第二实例退出，第一实例显示窗口
 *   7) shortcut          自定义快捷键：录制生效 / 非法拒绝 / 冲突回退 / 恢复默认 / 开关保留 / 托盘文案
 *   8) shortcut-restart  复用 shortcut 的 userData：重启后仍注册自定义快捷键；录制切页 / 失焦 / 关闭恢复
 *
 * 说明：若本机已安装版正在运行，会占用 Ctrl+Alt+P / Ctrl+Alt+Shift+P。
 * 为稳定验证「默认快捷键」相关场景，临时 userData 下通过测试专用环境变量
 * PST_TRAY_TEST_DEFAULT_SHORTCUT 把默认组合覆盖为未占用的 CommandOrControl+Alt+F11
 * （生产代码未设置 PST_USER_DATA 时仍固定默认 CommandOrControl+Alt+P；纯 Node 单元测试验证真实默认值）。
 *
 * 报告输出到 screenshots/tray-quickopen/（可用 PST_TRAY_OUT 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
/* 测试专用默认快捷键覆盖：避开本机已安装版占用的 Ctrl+Alt+P / Ctrl+Alt+Shift+P。 */
const TEST_DEFAULT_SHORTCUT = process.env.PST_TRAY_TEST_DEFAULT_SHORTCUT || 'CommandOrControl+Alt+F11';
const base = process.env.PST_TRAY_REG_TEMP
  ? path.resolve(process.env.PST_TRAY_REG_TEMP)
  : path.join(os.tmpdir(), 'pst-tray-reg-' + stamp);
const outDir = process.env.PST_TRAY_OUT
  ? path.resolve(process.env.PST_TRAY_OUT)
  : path.join(repoDir, 'screenshots', 'tray-quickopen');

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function log(m) { console.log('[tray-reg] ' + m); }
function isInsideDir(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.indexOf(p + path.sep) === 0;
}

mkdirp(base);
mkdirp(outDir);

const paths = {
  emptyRoot: path.join(base, 'empty-root'),
  userDataSmoke: path.join(base, 'userdata-smoke'),
  userDataPersist: path.join(base, 'userdata-persist'),
  userDataBeforeQuit: path.join(base, 'userdata-before-quit'),
  userDataCloseOff: path.join(base, 'userdata-close-off'),
  userDataSingle: path.join(base, 'userdata-single'),
  userDataShortcut: path.join(base, 'userdata-shortcut'),
  userDataShortcutCorrupt: path.join(base, 'userdata-shortcut-corrupt')
};
for (const k of Object.keys(paths)) mkdirp(paths[k]);

/* 防回归：所有测试根必须位于临时 base 内，绝不落在真实项目根内。 */
const realProjectRoot = 'D:\\Project\\2026';
const testRoots = [base].concat(Object.values(paths));
const unsafeRoots = testRoots.filter(p => !isInsideDir(base, p) || isInsideDir(realProjectRoot, p));
if (unsafeRoots.length) {
  console.error('[tray-reg] 测试根不安全，已中止：' + unsafeRoots.join(' | '));
  process.exit(1);
}

function writeConfig(userDataDir, extra) {
  mkdirp(userDataDir);
  const cfg = Object.assign({
    projectsRoot: paths.emptyRoot,
    defaultAuthor: '',
    lastProjectPath: '',
    defaultResolution: '1080p',
    onboardingCompleted: true,
    firstRunCompleted: true
  }, extra || {});
  fs.writeFileSync(path.join(userDataDir, 'config.json'), JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}
function readConfig(userDataDir) {
  try { return JSON.parse(fs.readFileSync(path.join(userDataDir, 'config.json'), 'utf8')); }
  catch (e) { return null; }
}

writeConfig(paths.userDataSmoke);
writeConfig(paths.userDataPersist);
writeConfig(paths.userDataBeforeQuit);
writeConfig(paths.userDataCloseOff, { closeToTray: false });
writeConfig(paths.userDataSingle);
writeConfig(paths.userDataShortcut);
writeConfig(paths.userDataShortcutCorrupt, { quickOpenShortcut: 'Hello' });

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[tray-reg] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[tray-reg] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function fileSignature(p) {
  try {
    const st = fs.statSync(p);
    const buf = fs.readFileSync(p);
    return { exists: true, size: st.size, mtimeMs: st.mtimeMs, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
  } catch (e) {
    return { exists: false };
  }
}

function runApp(label, mode, userDataDir, timeoutMs) {
  log('--- ' + label + ' (' + mode + ') ---');
  const startedAt = Date.now();
  const res = spawnSync(electronPath, ['.'], {
    cwd: appDir,
    env: cleanEnv({
      PST_USER_DATA: userDataDir,
      PST_E2E_ROOT: paths.emptyRoot,
      PST_CAPTURE_DIR: outDir,
      PST_TRAY_REG: mode,
      PST_TRAY_TEST_DEFAULT_SHORTCUT: TEST_DEFAULT_SHORTCUT
    }),
    stdio: 'inherit',
    windowsHide: false,
    timeout: timeoutMs || 120000
  });
  const durationMs = Date.now() - startedAt;
  log('exit=' + res.status + ' signal=' + (res.signal || '') + ' (' + durationMs + 'ms)');
  return {
    ok: res.status === 0 && !res.signal,
    status: res.status,
    signal: res.signal || '',
    error: res.error && res.error.message,
    durationMs
  };
}

function readReport(mode) {
  try { return JSON.parse(fs.readFileSync(path.join(outDir, 'tray-reg-' + mode + '.json'), 'utf8')); }
  catch (e) { return null; }
}

const realUserDataCfg = path.join(process.env.APPDATA || '', '项目规范助手', 'config.json');
const beforeRealCfg = fileSignature(realUserDataCfg);
const beforeSummary = {
  smoke: readConfig(paths.userDataSmoke),
  persist: readConfig(paths.userDataPersist),
  beforeQuit: readConfig(paths.userDataBeforeQuit),
  closeOff: readConfig(paths.userDataCloseOff),
  single: readConfig(paths.userDataSingle),
  shortcut: readConfig(paths.userDataShortcut)
};

const results = {};
const runs = [
  ['smoke', '默认配置：托盘 / 快捷键 / X 隐藏 / 首次提示 / 托盘退出', 'smoke', paths.userDataSmoke],
  ['persist1', '首次启动并关闭两个开关', 'persist-1', paths.userDataPersist],
  ['persist2', '复用 userData 验证持久化并重新开启', 'persist-2', paths.userDataPersist],
  ['beforeQuit', 'X 隐藏后 app.quit() 真正退出不被拦截', 'before-quit', paths.userDataBeforeQuit],
  ['closeDisabled', 'closeToTray=false 点 X 直接退出', 'close-disabled', paths.userDataCloseOff],
  ['singleInstance', '第二实例不启动第二份并显示已有窗口', 'single-instance', paths.userDataSingle],
  ['shortcut', '自定义快捷键：录制 / 非法拒绝 / 冲突回退 / 恢复默认 / 开关保留 / 托盘文案', 'shortcut', paths.userDataShortcut],
  ['shortcutRestart', '重启后仍注册自定义快捷键 + 录制切页 / 失焦 / 关闭恢复', 'shortcut-restart', paths.userDataShortcut],
  ['shortcutCorrupt', '损坏快捷键配置：真实 main 回退提示 + 恢复默认清理坏值', 'shortcut-corrupt', paths.userDataShortcutCorrupt]
];

for (const [key, label, mode, userDataDir] of runs) {
  // 删除旧报告，避免读取上一次运行的残留。
  try { fs.unlinkSync(path.join(outDir, 'tray-reg-' + mode + '.json')); } catch (e) {}
  const run = runApp(label, mode, userDataDir);
  const report = readReport(mode);
  results[key] = Object.assign({ mode, label, run, report }, {
    total: report ? report.total : 0,
    passed: report ? report.passed : 0,
    failed: report ? report.failed.slice() : ['缺少报告 tray-reg-' + mode + '.json']
  });
  if (report && report.pass !== true && report.failed && report.failed.length === 0) {
    results[key].failed = ['报告 pass=false'];
  }
}

/* 退出后的持久化与运行期状态检查 */
const afterRealCfg = fileSignature(realUserDataCfg);
const realConfigUnchanged = JSON.stringify(beforeRealCfg) === JSON.stringify(afterRealCfg);

const cfgSmoke = readConfig(paths.userDataSmoke) || {};
const cfgPersist = readConfig(paths.userDataPersist) || {};
const cfgBefore = readConfig(paths.userDataBeforeQuit) || {};
const cfgCloseOff = readConfig(paths.userDataCloseOff) || {};
const cfgSingle = readConfig(paths.userDataSingle) || {};
const cfgShortcut = readConfig(paths.userDataShortcut) || {};
const cfgShortcutCorrupt = readConfig(paths.userDataShortcutCorrupt) || {};

const extraChecks = [];
function extra(pass, name, detail) {
  extraChecks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
}
extra(realConfigUnchanged, '真实用户配置 %APPDATA%\\项目规范助手\\config.json 未被测试改动', JSON.stringify({ before: beforeRealCfg.exists, after: afterRealCfg.exists }));
extra(cfgSmoke.trayHintShown === true && cfgSmoke.closeToTray !== false && cfgSmoke.globalShortcut !== false,
  'smoke 用户配置：首次提示已记录，两个开关保持默认开启', JSON.stringify({ hint: cfgSmoke.trayHintShown, close: cfgSmoke.closeToTray, sc: cfgSmoke.globalShortcut }));
extra(cfgPersist.closeToTray === true && cfgPersist.globalShortcut === true && cfgPersist.trayHintShown === true,
  'persist 用户配置：persist-2 重新开启后两个开关为 true 且保留已提示标记', JSON.stringify({ close: cfgPersist.closeToTray, sc: cfgPersist.globalShortcut, hint: cfgPersist.trayHintShown }));
extra(cfgBefore.trayHintShown === true && cfgBefore.closeToTray !== false,
  'before-quit 用户配置：仍为默认关闭到托盘且记录首次提示', JSON.stringify({ hint: cfgBefore.trayHintShown, close: cfgBefore.closeToTray }));
extra(cfgCloseOff.closeToTray === false,
  'close-disabled 用户配置：closeToTray 保持 false', JSON.stringify({ close: cfgCloseOff.closeToTray }));
extra(cfgSingle.trayHintShown === true,
  'single-instance 用户配置：隐藏时记录首次提示', JSON.stringify({ hint: cfgSingle.trayHintShown }));
extra(cfgShortcut.quickOpenShortcut === 'CommandOrControl+Alt+J' && cfgShortcut.globalShortcut === true && cfgShortcut.closeToTray !== false,
  'shortcut 用户配置：保留最终自定义快捷键 CommandOrControl+Alt+J，全局快捷键开启且关闭到托盘保持开启',
  JSON.stringify({ sc: cfgShortcut.quickOpenShortcut, gs: cfgShortcut.globalShortcut, close: cfgShortcut.closeToTray }));
extra(cfgShortcutCorrupt.quickOpenShortcut === 'CommandOrControl+Alt+F11' && cfgShortcutCorrupt.globalShortcut !== false,
  'shortcut-corrupt 用户配置：恢复默认后损坏值 Hello 被有效默认 CommandOrControl+Alt+F11 替换',
  JSON.stringify({ sc: cfgShortcutCorrupt.quickOpenShortcut, gs: cfgShortcutCorrupt.globalShortcut }));

for (const r of Object.values(results)) {
  if (!r.report) continue;
  if (r.mode === 'smoke' || r.mode === 'persist-1' || r.mode === 'persist-2' || r.mode === 'single-instance' || r.mode === 'shortcut' || r.mode === 'shortcut-restart' || r.mode === 'shortcut-corrupt') {
    if (r.report.expectNaturalExit !== 'tray-exit') extra(false, r.mode + '：报告应记录托盘退出的自然退出预期', r.report.expectNaturalExit);
  }
  if (r.mode === 'before-quit' && r.report.expectNaturalExit !== 'app-quit') extra(false, 'before-quit：报告应记录 app.quit 自然退出预期', r.report.expectNaturalExit);
  if (r.mode === 'close-disabled' && r.report.expectNaturalExit !== 'window-close') extra(false, 'close-disabled：报告应记录窗口关闭自然退出预期', r.report.expectNaturalExit);
  if (r.mode === 'single-instance') {
    extra(r.report.secondInstanceCode === 0 && r.report.secondInstanceTimedOut === false, '第二实例进程以退出码 0 退出（未超时）', JSON.stringify({ code: r.report.secondInstanceCode, timedOut: r.report.secondInstanceTimedOut }));
  }
}

let checksTotal = 0, checksPassed = 0;
const suiteSummary = {};
for (const [k, r] of Object.entries(results)) {
  checksTotal += r.total; checksPassed += r.passed;
  suiteSummary[k] = {
    mode: r.mode, label: r.label,
    exitOk: r.run.ok, status: r.run.status, signal: r.run.signal, durationMs: r.run.durationMs,
    total: r.total, passed: r.passed, failed: r.failed
  };
}
checksTotal += extraChecks.length;
checksPassed += extraChecks.filter(c => c.pass).length;

const appOk = Object.values(results).every(r => r.run.ok && r.report && r.report.pass === true && r.total > 0 && r.passed === r.total);
const extraOk = extraChecks.every(c => c.pass);
const pass = appOk && extraOk && unsafeRoots.length === 0 && realConfigUnchanged;

const summary = {
  pass,
  suite: 'tray-regression',
  testRootSafety: { base, checked: testRoots.length, unsafe: unsafeRoots.length },
  suites: suiteSummary,
  extraChecks,
  checksTotal,
  checksPassed,
  realUserConfig: { path: realUserDataCfg, before: beforeRealCfg, after: afterRealCfg, unchanged: realConfigUnchanged },
  tempBase: base,
  finishedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(outDir, 'tray-regression-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ 托盘 / 后台驻留回归结果 ================');
for (const [k, v] of Object.entries(suiteSummary)) {
  console.log((v.passed === v.total && v.exitOk && v.failed.length === 0 ? 'PASS  ' : 'FAIL  ') + k + '  ' + v.passed + '/' + v.total + '  exit=' + v.status + ' (' + v.durationMs + 'ms)');
  for (const f of v.failed) console.log('        - ' + f);
}
for (const c of extraChecks) console.log((c.pass ? 'PASS  ' : 'FAIL  ') + c.name + (c.pass ? '' : ' :: ' + c.detail));
console.log('总计：' + checksPassed + '/' + checksTotal);
console.log('真实用户配置未变化：' + (realConfigUnchanged ? '是' : '否'));
console.log('报告目录：' + outDir);
console.log('==========================================================');

process.exit(pass ? 0 : 1);
