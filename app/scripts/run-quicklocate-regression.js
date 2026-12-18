'use strict';

/* run-quicklocate-regression.js — RC30 工程标记筛选 + 激活项目强调 真实 Electron 回归
 *
 *   cd app
 *   node scripts/run-quicklocate-regression.js
 *
 * 启动一次真实 Electron（独立临时 userData + PST_E2E_ROOT 临时项目根，
 * 绝不读写真实 %APPDATA%\项目规范助手 配置，也不触碰真实项目目录），运行压力场景：
 *   - 5 个临时项目：P101 13 个工程（主工程 2 / 重点 3 / 测试 2 / 未标记 6，含草稿默认测试）；P105 为超长客户名空项目
 *   - 最近改动：按标记筛选控件（全部/主工程/重点/测试）筛选、与类型/仅当前/搜索组合、空状态与清除、
 *     选中行在改标记/类型/搜索后隐藏即清检查器、键盘焦点恢复
 *   - 项目详情：按工程标记筛选（全部/主工程/重点/测试），多主工程/多重点/多测试同时列出、
 *     与类型/搜索组合（类型/标记计数对称）、空状态与清除、检查器内改标记即时重算并落盘、键盘焦点恢复
 *   - 全部项目：列表/卡片当前激活项目强调（含暗色主题、1100 窄窗卡片几何、超长客户名省略号、激活行编号 600）
 *   - 几何 / 阴影 / 左侧竖线 / 对比度审计与截图
 *
 * 报告与截图输出到 screenshots/quicklocate-regression/（可用 PST_QUICKLOCATE_OUT 覆盖）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_QUICKLOCATE_TEMP
  ? path.resolve(process.env.PST_QUICKLOCATE_TEMP)
  : path.join(os.tmpdir(), 'pst-quicklocate-' + stamp);
const outDir = process.env.PST_QUICKLOCATE_OUT
  ? path.resolve(process.env.PST_QUICKLOCATE_OUT)
  : path.join(repoDir, 'screenshots', 'quicklocate-regression');

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function log(m) { console.log('[quicklocate-reg] ' + m); }
function isInsideDir(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.indexOf(p + path.sep) === 0;
}

mkdirp(base);
mkdirp(outDir);

const paths = {
  root: path.join(base, 'projects'),
  userData: path.join(base, 'userdata'),
  pluginTargets: path.join(base, 'plugin-targets')
};
for (const k of Object.keys(paths)) mkdirp(paths[k]);

/* 防回归：所有测试目录必须位于临时 base 内，绝不落在真实项目根内。 */
const realProjectRoot = 'D:\\Project\\2026';
const testRoots = [base].concat(Object.values(paths));
const unsafeRoots = testRoots.filter(p => !isInsideDir(base, p) || isInsideDir(realProjectRoot, p));
if (unsafeRoots.length) {
  console.error('[quicklocate-reg] 测试目录不安全，已中止：' + unsafeRoots.join(' | '));
  process.exit(1);
}

/* ---------------- 压力场景 fixture ---------------- */
const rules = JSON.parse(fs.readFileSync(path.join(appDir, 'rules.json'), 'utf8'));
const standardFolders = Array.isArray(rules.folders) ? rules.folders : [];
const now = Date.now();

function ensureStandardFolders(projPath) {
  for (const rel of standardFolders) {
    fs.mkdirSync(path.join(projPath, ...rel.split('\\')), { recursive: true });
  }
}

function makeProject(opts) {
  const folder = opts.id + '_' + opts.date + '_' + opts.client + '_' + opts.name;
  const projPath = path.join(paths.root, folder);
  fs.mkdirSync(projPath, { recursive: true });
  fs.writeFileSync(path.join(projPath, '.project_spec.json'), JSON.stringify({
    projectId: opts.id,
    startDate: opts.date,
    clientName: opts.client,
    projectName: opts.name,
    projectType: '企业宣传片',
    resolution: '1080p',
    filePrefix: opts.client,
    defaultAuthor: '凯文'
  }, null, 2) + '\n', 'utf8');
  ensureStandardFolders(projPath);
  const items = [];
  for (const e of (opts.entries || [])) {
    const full = path.join(projPath, ...e.rel.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'fixture ' + e.kind + ' ' + e.rel + '\n', 'utf8');
    const t = new Date(now - e.minutesAgo * 60000);
    fs.utimesSync(full, t, t);
    if (e.addNote !== false) {
      items.push({
        relPath: e.rel.split('/').join('\\'),
        kind: e.kind,
        star: e.mark || '',
        note: e.note || '',
        updatedAt: '2026-12-18 10:00'
      });
    }
  }
  if (items.length) {
    fs.writeFileSync(path.join(projPath, '.project_notes.json'), JSON.stringify({ version: 1, items }, null, 2) + '\n', 'utf8');
  }
  return { id: opts.id, path: projPath, folder, entries: opts.entries || [] };
}

const p101 = makeProject({
  id: 'P101', date: '20261218', client: '星河汽车', name: '多工程压力片',
  entries: [
    { rel: '03_AE合成工程/02_工程素材/星河汽车_AE_素材整理_V01_凯文.aep', kind: 'AE', mark: '', note: '素材整理批处理，未标记', minutesAgo: 15 },
    { rel: '03_AE合成工程/01_主工程文件/星河汽车_AE_主合成_V05_凯文.aep', kind: 'AE', mark: 'main', note: '主工程：最终合成输出', minutesAgo: 75 },
    { rel: '04_CG三维工程/01_三维源工程/星河汽车_CG_产品镜头_V03_凯文.c4d', kind: 'C4D', mark: 'key', note: '重点镜头，客户确认版', minutesAgo: 180 },
    { rel: '04_CG三维工程/02_模型资产_MODEL/星河汽车_CG_车体模型_V01_凯文.c4d', kind: 'CG', mark: '', note: '车体模型资产', minutesAgo: 320 },
    { rel: '03_AE合成工程/02_工程素材/星河汽车_AE_测试版_V02_凯文.aep', kind: 'AE', mark: 'test', note: '测试版本，可清理', minutesAgo: 480 },
    { rel: '02_PRO剪辑工程/01_主工程文件/星河汽车_PR_粗剪_V01_凯文.prproj', kind: 'PR', mark: '', note: '粗剪时间线', minutesAgo: 680 },
    { rel: '04_CG三维工程/01_三维源工程/星河汽车_BL_灯光_V02_凯文.blend', kind: 'BL', mark: 'key', note: '重点：灯光工程', minutesAgo: 900 },
    { rel: '04_CG三维工程/02_模型资产_MODEL/星河汽车_BL_场景_V01_凯文.blend', kind: 'BL', mark: '', note: '场景搭建', minutesAgo: 1250 },
    { rel: '03_AE合成工程/01_主工程文件/00_测试草稿/星河汽车_AE_草稿测试_V01_凯文.aep', kind: 'AE', mark: '', addNote: false, note: '草稿目录默认测试（无备注条目）', minutesAgo: 1700 },
    { rel: '03_AE合成工程/02_工程素材/星河汽车_AE_备选合成_V01_凯文.aep', kind: 'AE', mark: '', note: '备选合成', minutesAgo: 2300 },
    { rel: '02_PRO剪辑工程/01_主工程文件/星河汽车_PR_剪辑主工程_V04_凯文.prproj', kind: 'PR', mark: 'main', note: '主工程：最终剪辑时间线', minutesAgo: 3100 },
    { rel: '02_PRO剪辑工程/01_主工程文件/星河汽车_PR_预告版_V02_凯文.prproj', kind: 'PR', mark: '', note: '预告版剪辑', minutesAgo: 6000 },
    { rel: '04_CG三维工程/01_三维源工程/星河汽车_CG_片头三维_V01_凯文.c4d', kind: 'C4D', mark: 'key', note: '重点：片头三维工程', minutesAgo: 9000 }
  ]
});

const p102 = makeProject({
  id: 'P102', date: '20261217', client: '新岚科技', name: '产品宣传片',
  entries: [
    { rel: '03_AE合成工程/01_主工程文件/新岚科技_AE_主合成_V03_凯文.aep', kind: 'AE', mark: 'main', note: '主工程：产品主合成', minutesAgo: 9500 },
    { rel: '04_CG三维工程/01_三维源工程/新岚科技_CG_产品渲染_V02_凯文.c4d', kind: 'C4D', mark: 'key', note: '重点：产品渲染', minutesAgo: 9700 },
    { rel: '02_PRO剪辑工程/01_主工程文件/新岚科技_PR_测试剪辑_V01_凯文.prproj', kind: 'PR', mark: 'test', note: '测试剪辑', minutesAgo: 9900 }
  ]
});

const p103 = makeProject({
  id: 'P103', date: '20261216', client: '城市文旅', name: '发布会',
  entries: [
    { rel: '03_AE合成工程/01_主工程文件/城市文旅_AE_开场_V01_阿林.aep', kind: 'AE', mark: '', note: '开场未标记', minutesAgo: 10100 },
    { rel: '04_CG三维工程/01_三维源工程/城市文旅_BL_场景_V01_阿林.blend', kind: 'BL', mark: '', addNote: false, note: '无备注条目', minutesAgo: 10300 }
  ]
});

const p104 = makeProject({
  id: 'P104', date: '20261215', client: '云图科技', name: '空项目',
  entries: []
});

const p105 = makeProject({
  id: 'P105', date: '20261214', client: '超级长客户名称国际影视广告传媒集团有限公司测试专用项目', name: '超长客户名项目',
  entries: []
});

fs.writeFileSync(path.join(paths.userData, 'config.json'), JSON.stringify({
  projectsRoot: paths.root,
  defaultAuthor: '凯文',
  lastProjectPath: p101.path,
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true,
  ui: {
    theme: 'light', zoomScale: 100, fontFamily: 'default', fontSize: 'standard', density: 'standard',
    accent: 'jade', motion: 'standard', sidebarWidth: 240, timeFormat: 'relative', timeGroup: 'day',
    navLayout: 'top', cardCover: 'number'
  }
}, null, 2) + '\n', 'utf8');

let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[quicklocate-reg] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[quicklocate-reg] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

/* 真实目录 / 配置零改动快照 */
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
function snapshotDir(root) {
  const out = { root, exists: fs.existsSync(root), count: 0, maxMtimeMs: 0 };
  if (out.exists) walkDir(root, out, 0);
  return out;
}
const realCfgPath = path.join(process.env.APPDATA || '', '项目规范助手', 'config.json');
function snapshotCfg() {
  try {
    const st = fs.statSync(realCfgPath);
    return { path: realCfgPath, exists: true, size: st.size, mtimeMs: st.mtimeMs, content: fs.readFileSync(realCfgPath, 'utf8') };
  } catch (e) {
    return { path: realCfgPath, exists: false };
  }
}

const beforeReal = snapshotDir(realProjectRoot);
const beforeCfg = snapshotCfg();

log('--- 启动真实 Electron：工程标记筛选 + 激活项目强调压力回归 ---');
const startedAt = Date.now();
const res = spawnSync(electronPath, ['.'], {
  cwd: appDir,
  env: cleanEnv({
    PST_USER_DATA: paths.userData,
    PST_E2E_ROOT: paths.root,
    PST_PLUGIN_TARGET_OVERRIDE: paths.pluginTargets,
    PST_PLUGIN_E2E: '1',
    PST_CAPTURE_DIR: outDir,
    PST_QUICKLOCATE_REG: 'run'
  }),
  stdio: 'inherit',
  windowsHide: false,
  timeout: 240000
});
log('exit=' + res.status + ' (' + (Date.now() - startedAt) + 'ms)');

const afterReal = snapshotDir(realProjectRoot);
const afterCfg = snapshotCfg();
const realUnchanged = beforeReal.exists === afterReal.exists && beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const cfgUnchanged = beforeCfg.exists === afterCfg.exists && beforeCfg.size === afterCfg.size && beforeCfg.mtimeMs === afterCfg.mtimeMs && beforeCfg.content === afterCfg.content;

let report = null;
try { report = JSON.parse(fs.readFileSync(path.join(outDir, 'quicklocate-reg-run.json'), 'utf8')); }
catch (e) { report = null; }

const checks = (report && report.checks) || [];
const total = checks.length;
const passed = checks.filter(c => c.pass).length;
const pass = res.status === 0 && !!report && report.pass && realUnchanged && cfgUnchanged && unsafeRoots.length === 0;

const summary = {
  pass,
  testRootSafety: { base, checked: testRoots.length, unsafe: unsafeRoots.length },
  fixture: {
    root: paths.root,
    projects: [
      { id: 'P101', path: p101.path, eng: p101.entries.length, main: 2, key: 3, test: 2, unmarked: 6, note: '13 个工程压力场景（含 00_测试草稿 默认 test 无备注条目）' },
      { id: 'P102', path: p102.path, eng: p102.entries.length, main: 1, key: 1, test: 1 },
      { id: 'P103', path: p103.path, eng: p103.entries.length, main: 0, key: 0, test: 0 },
      { id: 'P104', path: p104.path, eng: 0, note: '空项目' },
      { id: 'P105', path: p105.path, eng: 0, note: '空项目 · 超长客户名（1100 卡片省略号场景）' }
    ]
  },
  app: { exitOk: res.status === 0, status: res.status, error: res.error && res.error.message, durationMs: Date.now() - startedAt },
  total, passed,
  failed: checks.filter(c => !c.pass).map(c => c.name + ' :: ' + c.detail),
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realUserConfig: { path: realCfgPath, exists: afterCfg.exists, unchanged: cfgUnchanged },
  tempBase: base,
  outputDir: outDir,
  finishedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(outDir, 'quicklocate-regression-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ 工程标记筛选 + 激活项目强调 回归结果 ================');
console.log((pass ? 'PASS  ' : 'FAIL  ') + 'checks ' + passed + '/' + total);
for (const f of summary.failed) console.log('        - ' + f);
if (!report) console.log('        - 缺少报告 quicklocate-reg-run.json（exit=' + res.status + '）');
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实 userData 配置未变化：' + (cfgUnchanged ? '是' : '否') + '（' + realCfgPath + '）');
console.log('报告与截图目录：' + outDir);
console.log('===============================================================');

process.exit(pass ? 0 : 1);
