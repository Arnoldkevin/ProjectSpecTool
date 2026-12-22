'use strict';

/* run-rc23-regression.js — RC23 真机回归（v4 版式 + 新建项目）
 *
 *   cd app
 *   node scripts/run-rc23-regression.js
 *
 * 依次启动 11 次真实 Electron（write/persist 共用 userData 与临时根，migrate-persist 复用 migrate）：
 *   1) write              标记 / 备注 / 改名 / 全窗设置 10 项外观 + 导航切换 / 月份折叠 / 产出备注
 *   2) persist            同一用户配置重启，验证 10 项外观、navLayout 侧栏保留 / 折叠 / 产出备注保持
 *   3) notes-sync         外部备注写入自动重读 / 草稿保留 / 保存冲突确认 / 标记防覆盖
 *   4) onboarding-full    四步引导 + 示例项目 + 设置 13 项 + 详情页
 *   5) onboarding-empty   空目录首次启动 + 跳过 + 新用户默认值
 *   6) olduser            老用户升级（有根目录、无 onboardingCompleted、旧 fontScale/density）
 *   7) migrate            老配置 timeGroup=month 回正为相对
 *   8) migrate-persist    页面切成按月后重启保持
 *   9) migrate-week       week 视为显式选择，不被迁移重置
 *   10) migrate-user-month 用户显式选择的 month 不被重置
 *   11) ledger            输出关联 / 台账 2A（来源展示、未关联提示、选择器关联、状态、备注双写、待确认转正）
 *
 * 运行前后快照 D:\Project\2026 与真实插件目录，确认零写入。
 * 报告输出到 screenshots/v3.0-rc.23/regression/（可用 PST_RC23_REG_OUT 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_RC23_REG_TEMP
  ? path.resolve(process.env.PST_RC23_REG_TEMP)
  : path.join(os.tmpdir(), 'pst-rc23-reg-' + stamp);
const outDir = process.env.PST_RC23_REG_OUT
  ? path.resolve(process.env.PST_RC23_REG_OUT)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.23', 'regression');

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function rm(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} }
function log(m) { console.log('[rc23-reg] ' + m); }
function isInsideDir(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.indexOf(p + path.sep) === 0;
}
const realProjectRoot = 'D:\\Project\\2026';

mkdirp(base);
mkdirp(outDir);

const paths = {
  writeRoot: path.join(base, 'write-root'),
  userDataWrite: path.join(base, 'userdata-write'),
  notesRoot: path.join(base, 'notes-sync-root'),
  userDataNotes: path.join(base, 'userdata-notes-sync'),
  onboardRoot: path.join(base, 'onboard-root'),
  userDataOnboard: path.join(base, 'userdata-onboard'),
  emptyRoot: path.join(base, 'empty-root'),
  userDataEmpty: path.join(base, 'userdata-empty'),
  oldUserRoot: path.join(base, 'olduser-root'),
  userDataOld: path.join(base, 'userdata-old'),
  userDataMigrate: path.join(base, 'userdata-migrate'),
  userDataMigrateWeek: path.join(base, 'userdata-migrate-week'),
  userDataMigrateUserMonth: path.join(base, 'userdata-migrate-user-month'),
  pluginTargets: path.join(base, 'plugin-targets'),
  demoFull: path.join(base, 'demo-projects-full'),
  demoEmpty: path.join(base, 'demo-projects-empty'),
  demoOld: path.join(base, 'demo-projects-old'),
  ledgerRoot: path.join(base, 'ledger-root'),
  userDataLedger: path.join(base, 'userdata-ledger')
};
// I-5：测试模式只允许写入 PST_E2E_ROOT 之内；示例项目目标也必须落在对应测试根内，
// 否则加载示例后项目根会跳出测试根，详情 / 备注等写接口会被统一防线拒绝。
paths.demoFull = path.join(paths.onboardRoot, 'demo-projects-full');
paths.demoEmpty = path.join(paths.emptyRoot, 'demo-projects-empty');
paths.demoOld = path.join(paths.oldUserRoot, 'demo-projects-old');
for (const k of ['writeRoot', 'userDataWrite', 'notesRoot', 'userDataNotes', 'onboardRoot', 'userDataOnboard',
  'emptyRoot', 'userDataEmpty', 'oldUserRoot', 'userDataOld', 'userDataMigrate',
  'userDataMigrateWeek', 'userDataMigrateUserMonth', 'pluginTargets', 'ledgerRoot', 'userDataLedger']) mkdirp(paths[k]);

/* 防回归：所有测试根必须位于本次临时 base 内，且绝不能落在真实项目根内。 */
const testRoots = [base].concat(Object.values(paths));
const unsafeRoots = testRoots.filter(p => !isInsideDir(base, p) || isInsideDir(realProjectRoot, p));
if (unsafeRoots.length) {
  console.error('[rc23-reg] 测试根不安全，已中止：' + unsafeRoots.join(' | '));
  process.exit(1);
}

const fixture = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.writeRoot], { stdio: 'inherit' });
if (fixture.status !== 0) { console.error('[rc23-reg] 写入 fixture 生成失败'); process.exit(1); }
const fixtureNotes = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.notesRoot], { stdio: 'inherit' });
if (fixtureNotes.status !== 0) { console.error('[rc23-reg] 备注同步 fixture 生成失败'); process.exit(1); }
const fixture2 = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.oldUserRoot, '--mini'], { stdio: 'inherit' });
if (fixture2.status !== 0) { console.error('[rc23-reg] 老用户 fixture 生成失败'); process.exit(1); }
const fixtureLedger = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), paths.ledgerRoot, '--ledger'], { stdio: 'inherit' });
if (fixtureLedger.status !== 0) { console.error('[rc23-reg] 台账 fixture 生成失败'); process.exit(1); }

fs.writeFileSync(path.join(paths.userDataLedger, 'config.json'), JSON.stringify({
  projectsRoot: paths.ledgerRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  outputNotes: {
    'P101_20261218_星河汽车_台账标准\\06_EXPORT输出成片\\02_REVIEW审片版\\星河汽车_审片_VF.mp4': '旧配置备注'
  }
}, null, 2) + '\n', 'utf8');

fs.writeFileSync(path.join(paths.userDataWrite, 'config.json'), JSON.stringify({
  projectsRoot: paths.writeRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

fs.writeFileSync(path.join(paths.userDataNotes, 'config.json'), JSON.stringify({
  projectsRoot: paths.notesRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

fs.writeFileSync(path.join(paths.userDataOld, 'config.json'), JSON.stringify({
  projectsRoot: paths.oldUserRoot,
  defaultAuthor: '老用户',
  lastProjectPath: '',
  defaultResolution: '1080p',
  firstRunCompleted: true,
  fontScale: 'large',
  density: 'compact'
}, null, 2) + '\n', 'utf8');

/* onboarding-empty：显式给出空的项目根（而不是依赖配置缺失），
 * 这样「根目录为临时目录」是可断言的，也不会因配置缺失而回退。 */
fs.writeFileSync(path.join(paths.userDataEmpty, 'config.json'), JSON.stringify({
  projectsRoot: paths.emptyRoot,
  defaultAuthor: '',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: false,
  firstRunCompleted: false
}, null, 2) + '\n', 'utf8');

/* RC23 老配置：RC18 曾把 wallGroupMode=month 写成 ui.timeGroup=month（无 explicit） */
fs.writeFileSync(path.join(paths.userDataMigrate, 'config.json'), JSON.stringify({
  projectsRoot: paths.writeRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  wallGroupMode: 'month',
  wallCollapsedMonths: [],
  settingsSection: 'root',
  ui: {
    theme: 'light', zoomScale: 100, fontFamily: 'default', fontSize: 'standard', density: 'standard',
    accent: 'jade', motion: 'standard', sidebarWidth: 240, timeFormat: 'relative', timeGroup: 'month'
  }
}, null, 2) + '\n', 'utf8');

/* week 无 explicit：RC18 自动迁移不会写 week，应视为用户选择保留。 */
fs.writeFileSync(path.join(paths.userDataMigrateWeek, 'config.json'), JSON.stringify({
  projectsRoot: paths.writeRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  settingsSection: 'root',
  ui: {
    theme: 'light', zoomScale: 100, fontFamily: 'default', fontSize: 'standard', density: 'standard',
    accent: 'jade', motion: 'standard', sidebarWidth: 240, timeFormat: 'relative', timeGroup: 'week'
  }
}, null, 2) + '\n', 'utf8');

/* 用户显式选择的 month（explicit=true，且老配置也有 wallGroupMode=month）不得被迁移回正。 */
fs.writeFileSync(path.join(paths.userDataMigrateUserMonth, 'config.json'), JSON.stringify({
  projectsRoot: paths.writeRoot,
  defaultAuthor: '凯文',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  wallGroupMode: 'month',
  wallCollapsedMonths: [],
  settingsSection: 'root',
  ui: {
    theme: 'light', zoomScale: 100, fontFamily: 'default', fontSize: 'standard', density: 'standard',
    accent: 'jade', motion: 'standard', sidebarWidth: 240, timeFormat: 'relative',
    timeGroup: 'month', timeGroupExplicit: true
  }
}, null, 2) + '\n', 'utf8');

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[rc23-reg] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[rc23-reg] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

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
        if (st.mtimeMs > out.maxMtimeMs) out.maxMtimeMs = st.mtimeMs;
      } catch (e) {}
    }
  }
}
function snapshot(root) {
  const out = { root, exists: fs.existsSync(root), count: 0, maxMtimeMs: 0 };
  if (out.exists) walkDir(root, out, 0);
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
    (function scan(dir, depth) {
      if (depth > 9) return;
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { scan(full, depth + 1); continue; }
        if (PLUGIN_FILES.indexOf(ent.name) < 0) continue;
        try { const st = fs.statSync(full); out.push({ file: full, size: st.size, mtimeMs: st.mtimeMs }); } catch (e) {}
      }
    })(root, 0);
  }
  return out;
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  /* 测试期间禁止 shell.openPath 真的拉起本机应用：统一抑制系统打开（返回 suppressed:true）。 */
  return Object.assign(env, { PST_QUICKNOTE_NO_OPEN: '1' }, extra);
}

function runApp(label, extraEnv) {
  log('--- ' + label + ' ---');
  const res = spawnSync(electronPath, ['.'], {
    cwd: appDir,
    env: cleanEnv(extraEnv),
    stdio: 'inherit',
    windowsHide: false
  });
  return { ok: res.status === 0, status: res.status, error: res.error && res.error.message };
}

function readReport(name) {
  try { return JSON.parse(fs.readFileSync(path.join(outDir, name), 'utf8')); }
  catch (e) { return null; }
}

const beforeReal = snapshot('D:\\Project\\2026');
const beforePlugins = snapshotPlugins();

const results = {};
results.write = runApp('写操作（标记 / 备注 / 改名）', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'write',
  PST_E2E_ROOT: paths.writeRoot, PST_USER_DATA: paths.userDataWrite,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets, PST_PLUGIN_E2E: '1'
});
results.write.report = readReport('rc23-reg-write.json');

results.persist = runApp('重启保持（外观 / 月份折叠 / 产出备注）', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'persist',
  PST_E2E_ROOT: paths.writeRoot, PST_USER_DATA: paths.userDataWrite,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.persist.report = readReport('rc23-reg-persist.json');

results.notesSync = runApp('备注自动同步与防覆盖', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'notes-sync',
  PST_E2E_ROOT: paths.notesRoot, PST_USER_DATA: paths.userDataNotes,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.notesSync.report = readReport('rc23-reg-notes-sync.json');

results.onboarding = runApp('完整首次引导 + 示例项目', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'onboarding-full',
  PST_E2E_ROOT: paths.onboardRoot, PST_USER_DATA: paths.userDataOnboard,
  PST_DEMO_DEST: paths.demoFull, PST_E2E_IGNORE_LEGACY_CONFIG: '1',
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.onboarding.report = readReport('rc23-reg-onboarding-full.json');

results.empty = runApp('空目录首次启动', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'onboarding-empty',
  PST_E2E_ROOT: paths.emptyRoot, PST_USER_DATA: paths.userDataEmpty,
  PST_DEMO_DEST: paths.demoEmpty, PST_E2E_IGNORE_LEGACY_CONFIG: '1',
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.empty.report = readReport('rc23-reg-onboarding-empty.json');

results.olduser = runApp('老用户升级', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'olduser',
  PST_E2E_ROOT: paths.oldUserRoot, PST_USER_DATA: paths.userDataOld,
  PST_DEMO_DEST: paths.demoOld, PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.olduser.report = readReport('rc23-reg-olduser.json');

/* RC23：老配置回正 + 页面切按月后重启保持 */
results.migrate = runApp('老配置迁移回正', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'migrate',
  PST_E2E_ROOT: paths.writeRoot, PST_USER_DATA: paths.userDataMigrate,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.migrate.report = readReport('rc23-reg-migrate.json');

results.migratePersist = runApp('切按月至重启保持', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'migrate-persist',
  PST_E2E_ROOT: paths.writeRoot, PST_USER_DATA: paths.userDataMigrate,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.migratePersist.report = readReport('rc23-reg-migrate-persist.json');

results.migrateWeek = runApp('week 不被迁移重置', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'migrate-week',
  PST_E2E_ROOT: paths.writeRoot, PST_USER_DATA: paths.userDataMigrateWeek,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.migrateWeek.report = readReport('rc23-reg-migrate-week.json');

results.migrateUserMonth = runApp('显式 month 不被迁移重置', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'migrate-user-month',
  PST_E2E_ROOT: paths.writeRoot, PST_USER_DATA: paths.userDataMigrateUserMonth,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.migrateUserMonth.report = readReport('rc23-reg-migrate-user-month.json');

results.ledger = runApp('输出关联 / 台账 2A（临时根）', {
  PST_CAPTURE_DIR: outDir, PST_RC23_REG: 'ledger',
  PST_E2E_ROOT: paths.ledgerRoot, PST_USER_DATA: paths.userDataLedger,
  PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets
});
results.ledger.report = readReport('rc23-reg-ledger.json');

const afterReal = snapshot('D:\\Project\\2026');
const afterPlugins = snapshotPlugins();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginsUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

let total = 0, passed = 0;
for (const r of Object.values(results)) {
  const checks = (r.report && r.report.checks) || [];
  total += checks.length;
  passed += checks.filter(c => c.pass).length;
}
const appOk = Object.values(results).every(r => r.ok && r.report && r.report.pass);
const pass = appOk && realUnchanged && pluginsUnchanged && unsafeRoots.length === 0;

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
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins.length, after: afterPlugins.length, unchanged: pluginsUnchanged },
  tempBase: base,
  finishedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(outDir, 'rc23-regression-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ RC23 回归结果 ================');
for (const [k, v] of Object.entries(summary.suites)) {
  console.log((v.passed === v.total && v.exitOk ? 'PASS  ' : 'FAIL  ') + k + '  ' + v.passed + '/' + v.total);
  for (const f of v.failed) console.log('        - ' + f);
}
console.log('总计：' + passed + '/' + total);
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginsUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('报告目录：' + outDir);
console.log('==============================================');

process.exit(pass ? 0 : 1);
