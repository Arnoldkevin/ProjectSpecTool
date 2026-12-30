'use strict';

/* run-quicknote-regression.js — 悬浮球 + 当前工程速记面板 真实 Electron 回归
 *
 *   cd app
 *   node scripts/run-quicknote-regression.js
 *
 * 使用独立临时 userData、临时项目根、临时插件上报状态目录（PST_* 环境变量），
 * 子进程不读写真实 %APPDATA%\项目规范助手 状态文件或真实项目目录；
 * 真实用户目录只读校验仅比对真实 config.json（不读取/哈希真实 current_engineering_*.json，
 * 避免运行中的真实 AE 心跳导致误报）：
 *   1) main     完整功能：RC46 悬浮球独立窗口 + 独立面板窗口（9 位置坐标稳定 / DOM 隔离 / 拖动联动与持久化 / 快速切换），
 *               复核补充：打开态与关闭态 refresh(true) 不触发切换 / 不移动球窗口、打开态渲染层 PointerEvent 拖动（含 1 DIP 小步）、
 *               pointercancel 与 (0,0) 占位坐标防御、窄工作区 800×1280 垂直摆放 + 真实 OS 点击页签左端、失焦自动收起（不设 KEEP）与重开保留草稿、
 *               球/双页签（速记 / 快捷打开）共用同一面板、无悬停卡、快捷键 toggle、
 *                Esc/点外/拖动与位置夹取、真实键盘（0–30ms Space、Enter/Shift+Enter 换行、Ctrl+Enter 保存、IME 守卫）、
 *                未选工程 / 无工程拒绝保存、命中当前工程默认选中、三端状态上报与回退/TTL、
 *                追加备注与 2000 字上限、工程备忘同步、最近备注 3 条 + noteUpdatedAt 星标不改排序、
 *                跨项目上报点击才切换、快捷打开分组/类型说明/打开工程/项目目录/固定底栏、
 *                页签草稿保留/activeKey 清草稿、最近备注/底栏导航到主窗口、主题/强调色截图与两页溢出审计
 *   2) persist  复用 main userData 重启：验证悬浮球位置从 config.quicknoteBallPos 还原
 *   3) dpi125   高 DPI 125% 真实启动：布局/溢出审计 + 截图（quicknote-reg-dpi125.json）+ RC46 高 DPI 两窗口不变量套件（非对齐当前位置 + 坐标对齐位置：打开/切页签/详情/打开态与关闭态 refresh/收起，球窗口零 setBounds、非过渡阶段不重放切换）
 *   4) dpi150   高 DPI 150% 真实启动：布局/溢出审计 + 截图（quicknote-reg-dpi150.json）+ RC46 高 DPI 两窗口不变量套件
 *   5) dpi175   高 DPI 175% 真实启动（RC46 两窗口）：取整失配下球窗口 108×108 / 面板窗口 = layout.panelWindow ±2 DIP 落位 + RC46 高 DPI 两窗口不变量套件（quicknote-reg-dpi175.json）
 *               dpi125/dpi150 分支内还包含「工作区高度夹取为非对齐值（582 / 583 DIP）」的临时 screen 覆盖用例
 *
 * 报告与截图输出到 screenshots/quicknote-regression/（可用 PST_QUICKNOTE_OUT 覆盖）。
 * 临时目录可用 PST_QUICKNOTE_TEMP 覆盖；单个 Electron 子进程超时默认 900000ms（main 全量 + RC46 两窗口矩阵实测约 7–8 分钟），可用 PST_QUICKNOTE_REG_TIMEOUT 覆盖。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_QUICKNOTE_TEMP
  ? path.resolve(process.env.PST_QUICKNOTE_TEMP)
  : path.join(os.tmpdir(), 'pst-quicknote-' + stamp);
const outDir = process.env.PST_QUICKNOTE_OUT
  ? path.resolve(process.env.PST_QUICKNOTE_OUT)
  : path.join(repoDir, 'screenshots', 'quicknote-regression');
const TEST_DEFAULT_SHORTCUT = process.env.PST_TRAY_TEST_DEFAULT_SHORTCUT || 'CommandOrControl+Alt+F11';

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function log(m) { console.log('[quicknote-reg] ' + m); }
function isInsideDir(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.indexOf(p + path.sep) === 0;
}

mkdirp(base);
mkdirp(outDir);

const paths = {
  root: path.join(base, 'projects'),
  userDataMain: path.join(base, 'userdata-main'),
  userDataDpi: path.join(base, 'userdata-dpi'),
  statusMain: path.join(base, 'status-main'),
  statusDpi: path.join(base, 'status-dpi'),
  statusDpi175: path.join(base, 'status-dpi175')
};
for (const k of Object.keys(paths)) mkdirp(paths[k]);

/* 防回归：所有测试目录必须位于临时 base 内，绝不落在真实项目根内。 */
const realProjectRoot = 'D:\\Project\\2026';
const testRoots = [base].concat(Object.values(paths));
const unsafeRoots = testRoots.filter(p => !isInsideDir(base, p) || isInsideDir(realProjectRoot, p));
if (unsafeRoots.length) {
  console.error('[quicknote-reg] 测试目录不安全，已中止：' + unsafeRoots.join(' | '));
  process.exit(1);
}

/* ---------------- 临时项目 fixture ---------------- */
const standardFolders = [
  '01_RAW原始素材\\01_CAM拍摄原片',
  '02_PRO剪辑工程\\01_主工程文件',
  '03_AE合成工程\\01_主工程文件',
  '03_AE合成工程\\02_工程素材',
  '03_AE合成工程\\00_测试草稿',
  '04_CG三维工程\\01_三维源工程',
  '04_CG三维工程\\02_模型资产_MODEL'
];

function makeProject(opts) {
  const folder = opts.id + '_' + opts.date + '_' + opts.client + '_' + opts.name;
  const projPath = path.join(paths.root, folder);
  mkdirp(projPath);
  for (const rel of standardFolders) mkdirp(path.join(projPath, rel));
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
  const items = [];
  for (const e of (opts.entries || [])) {
    const relWin = e.rel.split('/').join('\\');
    const full = path.join(projPath, ...e.rel.split('/'));
    mkdirp(path.dirname(full));
    fs.writeFileSync(full, 'fixture ' + e.kind + ' ' + e.rel + '\n', 'utf8');
    if (e.mtime) {
      const d = new Date(e.mtime);
      if (!isNaN(d.getTime())) fs.utimesSync(full, d, d);
    }
    if (e.noNoteItem) continue;
    const item = {
      relPath: relWin,
      kind: e.kind,
      star: e.mark || '',
      note: e.note || '',
      updatedAt: e.updatedAt || '2026-12-15 10:00'
    };
    if (e.noteUpdatedAt) item.noteUpdatedAt = e.noteUpdatedAt;
    items.push(item);
  }
  if (opts.writeNotes !== false) {
    const json = JSON.stringify({ version: 1, items }, null, 2) + '\n';
    fs.writeFileSync(path.join(projPath, '.project_notes.json'), opts.bom ? '\uFEFF' + json : json, 'utf8');
  }
  return { id: opts.id, path: projPath, folder };
}

const A_MAIN_REL = '03_AE合成工程/01_主工程文件/星河汽车_AE_主合成_V05_凯文.aep';
const A_MAIN_NOTE = '主工程：最终合成输出\n第二行：客户确认版本';
const A_C4D_REL = '04_CG三维工程/01_三维源工程/星河汽车_CG_产品镜头_V03_凯文.c4d';
const A_ALT_REL = '03_AE合成工程/02_工程素材/星河汽车_AE_备选合成_V01_凯文.aep';
const A_PR_REL = '02_PRO剪辑工程/01_主工程文件/星河汽车_预告版_V02_20261214_凯文.prproj';
const A_BL_REL = '04_CG三维工程/01_三维源工程/星河汽车_BL_灯光_V02_凯文.blend';
const A_BL_CG_REL = '04_CG三维工程/01_三维源工程/星河汽车_CG_灯光_V02_凯文.blend';
const A_TEST_REL = '03_AE合成工程/00_测试草稿/星河汽车_AE_预演小样_V01_凯文.aep';
const A_NONSTD_REL = '04_CG三维工程/01_三维源工程/灯光测试_最终版.c4d';
const A_PR_OLD_REL = '02_PRO剪辑工程/01_主工程文件/星河汽车_花絮剪辑_V03_凯文.prproj';

const projA = makeProject({
  id: 'P201', date: '20261218', client: '星河汽车', name: '星河汽车TVC',
  bom: true,
  entries: [
    { rel: A_MAIN_REL, kind: 'AE', mark: 'main', note: A_MAIN_NOTE, updatedAt: '2026-12-17 09:00', mtime: '2026-12-19T16:38:00' },
    { rel: A_C4D_REL, kind: 'C4D', mark: 'key', note: '重点镜头，客户确认版', updatedAt: '2026-12-16 10:00', mtime: '2026-12-19T15:20:00' },
    { rel: A_ALT_REL, kind: 'AE', mark: '', note: '备选合成', updatedAt: '2026-12-15 11:00', mtime: '2026-12-18T17:40:00' },
    { rel: A_PR_REL, kind: 'PR', mark: '', note: '预告版剪辑', updatedAt: '2026-12-14 12:00', mtime: '2026-12-17T18:20:00' },
    { rel: A_BL_REL, kind: 'BL', mark: 'key', note: '', updatedAt: '2026-12-13 09:00', mtime: '2026-12-18T09:12:00' },
    { rel: A_BL_CG_REL, kind: 'BL', mark: '', note: '', updatedAt: '2026-12-13 08:00', mtime: '2026-12-16T14:05:00' },
    { rel: A_TEST_REL, kind: 'AE', mark: 'test', noNoteItem: true, mtime: '2026-12-18T08:00:00' },
    { rel: A_NONSTD_REL, kind: 'C4D', mark: 'key', note: '', updatedAt: '2026-12-13 07:00', mtime: '2026-12-17T18:20:00' },
    { rel: A_PR_OLD_REL, kind: 'PR', mark: '', note: '', updatedAt: '2026-12-13 06:00', mtime: '2026-12-15T09:30:00' }
  ]
});

const B_MAIN_REL = '03_AE合成工程/01_主工程文件/新岚科技_AE_主合成_V03_凯文.aep';
const projB = makeProject({
  id: 'P202', date: '20261217', client: '新岚科技', name: '新岚科技产品片',
  entries: [
    { rel: B_MAIN_REL, kind: 'AE', mark: 'main', note: 'B主工程备注', updatedAt: '2026-12-17 08:00', mtime: '2026-12-19T16:00:00' },
    { rel: '04_CG三维工程/01_三维源工程/新岚科技_CG_产品渲染_V02_凯文.c4d', kind: 'C4D', mark: 'key', note: 'B重点渲染', updatedAt: '2026-12-16 08:00', mtime: '2026-12-19T15:00:00' }
  ]
});

const projC = makeProject({
  id: 'P203', date: '20261216', client: '空白客户', name: '空项目',
  entries: []
});

const D_LONG_REL = '03_AE合成工程/01_主工程文件/超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文.aep';
const D_MAIN_PR_REL = '02_PRO剪辑工程/01_主工程文件/超长项目名称_PR主工程剪辑_客户确认最终版本_V12_凯文.prproj';
const D_KEY_C4D_REL = '04_CG三维工程/01_三维源工程/超长项目名称_CG三维产品镜头动画_客户确认最终版本_V20_凯文.c4d';
const D_KEY_BL_REL = '04_CG三维工程/01_三维源工程/超长项目名称_BL灯光渲染输出_客户确认最终版本_V08_凯文.blend';
const D_KEY_AE_REL = '03_AE合成工程/01_主工程文件/超长项目名称_AE片头包装动画_客户确认最终版本_V06_凯文.aep';
const D_KEY_PR2_REL = '02_PRO剪辑工程/01_主工程文件/超长项目名称_PR花絮短视频剪辑_客户确认最终版本_V02_凯文.prproj';
const D_ALT_AE_REL = '03_AE合成工程/02_工程素材/超长项目名称_AE备选合成镜头_客户确认版本_V01_凯文.aep';
const projD = makeProject({
  id: 'P204', date: '20261215', client: '超长客户名称国际影视广告传媒集团有限公司', name: '超长项目名称用于验证悬浮球面板文字截断与高字号布局不溢出',
  entries: [
    {
      rel: D_LONG_REL, kind: 'AE', mark: 'main',
      note: '这是一条非常非常长的备注摘要用于验证最近备注单行省略与完整内容悬浮提示不会撑破面板布局' + '超长文本'.repeat(24),
      updatedAt: '2026-12-13 09:00', mtime: '2026-12-19T16:30:00'
    },
    { rel: D_KEY_C4D_REL, kind: 'C4D', mark: 'key', note: '长名称重点 C4D 工程备注用于验证最近备注截断 ' + '镜头动画'.repeat(8), updatedAt: '2026-12-12 09:00', mtime: '2026-12-19T16:10:00' },
    { rel: D_ALT_AE_REL, kind: 'AE', mark: '', note: '长名称普通 AE 备选工程备注用于验证最近备注截断 ' + '备选镜头'.repeat(8), updatedAt: '2026-12-11 09:00', mtime: '2026-12-19T15:30:00' },
    { rel: D_MAIN_PR_REL, kind: 'PR', mark: 'main', note: 'PR 主工程剪辑备注', updatedAt: '2026-12-10 09:00', mtime: '2026-12-19T16:20:00' },
    { rel: D_KEY_BL_REL, kind: 'BL', mark: 'key', note: '', updatedAt: '2026-12-09 09:00', mtime: '2026-12-19T16:00:00' },
    { rel: D_KEY_AE_REL, kind: 'AE', mark: 'key', note: '', updatedAt: '2026-12-08 09:00', mtime: '2026-12-19T15:50:00' },
    { rel: D_KEY_PR2_REL, kind: 'PR', mark: 'key', note: '', updatedAt: '2026-12-07 09:00', mtime: '2026-12-19T15:40:00' }
  ]
});

function baseConfig(lastProjectPath) {
  return {
    projectsRoot: paths.root,
    defaultAuthor: '凯文',
    lastProjectPath,
    defaultResolution: '1080p',
    onboardingCompleted: true,
    firstRunCompleted: true,
    closeToTray: true,
    globalShortcut: true,
    ui: {
      theme: 'light',
      accent: 'jade',
      fontFamily: 'default',
      fontSize: 'standard',
      density: 'standard',
      motion: 'standard',
      zoomScale: 100,
      sidebarWidth: 240,
      timeFormat: 'relative',
      timeGroup: 'day',
      navLayout: 'top',
      cardCover: 'number',
      ballStyle: 'helper'
    }
  };
}
fs.writeFileSync(path.join(paths.userDataMain, 'config.json'), JSON.stringify(baseConfig(projA.path), null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(paths.userDataDpi, 'config.json'), JSON.stringify(baseConfig(projA.path), null, 2) + '\n', 'utf8');

/* ---------------- Electron 启动 ---------------- */
let electronPath;
try { electronPath = require('electron'); } catch (e) {
  console.error('[quicknote-reg] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[quicknote-reg] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function cleanEnv(extra) {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function cleanArgs(args) {
  return args.filter(a => typeof a === 'string' && !/^--force-device-scale-factor=/.test(a));
}

function runApp(label, mode, userDataDir, statusDir, extraArgs) {
  log('--- ' + label + ' (' + mode + ') ---');
  const startedAt = Date.now();
  const reportPath = path.join(outDir, 'quicknote-reg-' + mode + '.json');
  try { fs.unlinkSync(reportPath); } catch (e) {}
  const argv = ['.'].concat(extraArgs || []);
  const res = spawnSync(electronPath, argv, {
    cwd: appDir,
    env: cleanEnv({
      PST_USER_DATA: userDataDir,
      PST_E2E_ROOT: paths.root,
      PST_TEST_ROOT: paths.root,
      PST_CAPTURE_DIR: outDir,
      PST_QUICKNOTE_REG: mode,
      PST_QUICKNOTE_STATUS_DIR: statusDir,
      PST_QUICKNOTE_STATUS_TTL_MS: '8000',
      PST_QUICKNOTE_STATUS_POLL_MS: '200',
      PST_QUICKNOTE_NO_OPEN: '1',
      PST_QUICKNOTE_KEEP_PANEL_ON_BLUR: '1',
      PST_QUICKNOTE_BALLSTYLE_SHOTS: process.env.PST_QUICKNOTE_BALLSTYLE_SHOTS || '',
      PST_TRAY_TEST_DEFAULT_SHORTCUT: TEST_DEFAULT_SHORTCUT
    }),
    stdio: 'inherit',
    windowsHide: false,
    timeout: Number(process.env.PST_QUICKNOTE_REG_TIMEOUT) || 900000
  });
  const durationMs = Date.now() - startedAt;
  log('exit=' + res.status + ' signal=' + (res.signal || '') + ' (' + durationMs + 'ms)');
  let report = null;
  try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch (e) { report = null; }
  return {
    ok: res.status === 0 && !res.signal,
    status: res.status,
    signal: res.signal || '',
    error: res.error && res.error.message,
    durationMs,
    report,
    reportPath
  };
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
const realAppDataDir = path.join(process.env.APPDATA || '', '项目规范助手');
const realCfgPath = path.join(realAppDataDir, 'config.json');
// P3-2：只读校验真实 config.json 不应被测试改动；真实状态文件由正在运行的真实 AE 持续心跳更新，
// 不纳入测试运行前后对比（也不读取），测试自身状态上报改为检查临时状态目录。
const beforeRealCfg = fileSignature(realCfgPath);
const beforeDefaults = fileSignature(path.join(paths.userDataMain, 'config.json'));

const results = {};

/* main */
results.main = runApp('主回归：悬浮球/速记面板/上报/最近备注/导航/主题截图', 'main', paths.userDataMain, paths.statusMain, []);

/* persist：复用 main 的 userData 验证悬浮球位置还原 */
if (results.main.ok && results.main.report && results.main.report.pass === true) {
  results.persist = runApp('重启持久化：悬浮球位置从 config.quicknoteBallPos 还原', 'persist', paths.userDataMain, paths.statusMain, []);
} else {
  results.persist = { ok: false, status: -1, report: { pass: false, failed: ['main 未通过，跳过 persist'], total: 0, passed: 0 }, durationMs: 0 };
}

/* 高 DPI 125% / 150% 真实启动（分别输出 quicknote-reg-dpi125.json / quicknote-reg-dpi150.json） */
results.dpi125 = runApp('高 DPI 125%：布局不溢出审计 + 截图', 'dpi125', paths.userDataDpi, paths.statusDpi, ['--force-device-scale-factor=1.25']);
results.dpi150 = runApp('高 DPI 150%：布局不溢出审计 + 截图', 'dpi150', paths.userDataDpi, paths.statusDpi, ['--force-device-scale-factor=1.5']);
/* RC46 两窗口：175% 取整失配（108×108→109×109、436×696→437×697 级取整偏差）下球窗口 / 面板窗口按 layout 落位回归（单独分支，不放宽 125%/150% 既有断言） */
results.dpi175 = runApp('高 DPI 175%：取整失配下两窗口落位（quicknote-reg-dpi175.json）', 'dpi175', paths.userDataDpi, paths.statusDpi175, ['--force-device-scale-factor=1.75']);

/* ---------------- 退出后文件层校验 ---------------- */
const afterRealCfg = fileSignature(realCfgPath);
const realConfigUnchanged = JSON.stringify(beforeRealCfg) === JSON.stringify(afterRealCfg);
/* 断言测试子进程的状态上报只写入临时状态目录：子进程报告里的「状态监听目录」检查必须通过且指向本次临时
 * status 目录，退出后目录内不得残留状态文件；不再依赖真实 %APPDATA% 状态文件（真实 AE 运行时会实时改写）。 */
function auditTempStatusDir(dir, mode) {
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => /^current_engineering_.*\.json$/i.test(n)).sort(); } catch (e) { names = []; }
  let report = null;
  try { report = JSON.parse(fs.readFileSync(path.join(outDir, 'quicknote-reg-' + mode + '.json'), 'utf8')); } catch (e) { report = null; }
  const checks = report && Array.isArray(report.checks) ? report.checks : [];
  const statusCheck = checks.find(c => c && /状态监听目录指向临时 PST_QUICKNOTE_STATUS_DIR/.test(String(c.name || ''))) || null;
  let got = '';
  try { got = statusCheck && statusCheck.detail ? String(JSON.parse(statusCheck.detail).got || '') : ''; } catch (e) { got = ''; }
  const resolved = path.resolve(dir);
  const reportedDirMatches = !!got && path.resolve(got).toLowerCase() === resolved.toLowerCase() && isInsideDir(base, got);
  const usedTempDir = !!(report && report.pass === true && statusCheck && statusCheck.pass === true && reportedDirMatches);
  return {
    dir,
    insideBase: isInsideDir(base, dir),
    reportFound: !!report,
    reportPass: !!(report && report.pass === true),
    statusCheckPassed: !!(statusCheck && statusCheck.pass === true),
    reportedStatusDir: got,
    reportedDirMatches,
    filesLeft: names.length,
    usedTempDir
  };
}
const tempStatusMain = auditTempStatusDir(paths.statusMain, 'main');
const tempStatusDpi = auditTempStatusDir(paths.statusDpi, 'dpi125');
const tempStatusDpi175 = auditTempStatusDir(paths.statusDpi175, 'dpi175');
const tempStatusUsed = tempStatusMain.insideBase && tempStatusDpi.insideBase && tempStatusDpi175.insideBase &&
  tempStatusMain.usedTempDir && tempStatusDpi.usedTempDir && tempStatusDpi175.usedTempDir &&
  tempStatusMain.filesLeft === 0 && tempStatusDpi.filesLeft === 0 && tempStatusDpi175.filesLeft === 0;
const cfgMain = (() => { try { return JSON.parse(fs.readFileSync(path.join(paths.userDataMain, 'config.json'), 'utf8')); } catch (e) { return null; } })();

function readNotesFile(projPath) {
  try {
    const raw = fs.readFileSync(path.join(projPath, '.project_notes.json'), 'utf8');
    const bom = raw.charCodeAt(0) === 0xFEFF;
    const obj = JSON.parse(bom ? raw.slice(1) : raw);
    return { raw, bom, obj };
  } catch (e) { return null; }
}

const finalNotesA = readNotesFile(projA.path);
const mainEng = finalNotesA && finalNotesA.obj.items.find(it => String(it.relPath).toLowerCase() === A_MAIN_REL.replace(/\//g, '\\').toLowerCase());
const altEng = finalNotesA && finalNotesA.obj.items.find(it => String(it.relPath).toLowerCase() === A_ALT_REL.replace(/\//g, '\\').toLowerCase());
const memoPathA = path.join(projA.path, '工程备忘.txt');
const finalMemoA = fs.existsSync(memoPathA) ? fs.readFileSync(memoPathA, 'utf8') : '';
const savedPos = cfgMain && cfgMain.quicknoteBallPos;

const extraChecks = [];
function extra(pass, name, detail) {
  extraChecks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
}
extra(realConfigUnchanged, '真实 %APPDATA%\\项目规范助手\\config.json 未被测试改动（只读校验，不比较真实 AE 状态文件）',
  JSON.stringify({ config: beforeRealCfg, after: afterRealCfg }));
extra(tempStatusUsed, '测试子进程状态上报仅写入临时状态目录（不读写真实状态文件）',
  JSON.stringify({ main: tempStatusMain, dpi: tempStatusDpi, dpi175: tempStatusDpi175, tempProjectsRoot: paths.root }));
extra(!!savedPos && Number.isFinite(savedPos.x) && Number.isFinite(savedPos.y), 'config.quicknoteBallPos 已持久化悬浮球位置', JSON.stringify(savedPos));
extra(finalNotesA && finalNotesA.bom === true, 'A 项目 .project_notes.json 写回后保留 BOM（格式校验通过）');
extra(!!mainEng && mainEng.star === 'main' && typeof mainEng.note === 'string' && mainEng.note.indexOf(A_MAIN_NOTE) === 0 &&
  !!mainEng.noteUpdatedAt && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(mainEng.noteUpdatedAt),
  'A 主工程备注保留原多行内容 + 追加新行 + noteUpdatedAt 秒级时间戳',
  mainEng && JSON.stringify({ note: mainEng.note, noteUpdatedAt: mainEng.noteUpdatedAt, updatedAt: mainEng.updatedAt }));
extra(!!altEng && altEng.star === 'main' && altEng.noteUpdatedAt === '2026-12-15 11:00' &&
  altEng.updatedAt && altEng.updatedAt !== '2026-12-15 11:00',
  '只改标记时更新 updatedAt，但 noteUpdatedAt 保持旧时间（星标不改备注排序）',
  altEng && JSON.stringify({ star: altEng.star, updatedAt: altEng.updatedAt, noteUpdatedAt: altEng.noteUpdatedAt }));
extra(finalMemoA.indexOf('项目重点工程与版本备忘') >= 0 && finalMemoA.indexOf('追加速记') >= 0, '工程备忘.txt 已随速记保存同步更新', finalMemoA.slice(0, 160));
extra(fs.existsSync(path.join(projA.path, '.project_notes.json')), 'A 项目备注文件存在');

/* ---------------- 汇总 ---------------- */
function reportScreenshots(report) {
  return (report && Array.isArray(report.screenshots)) ? report.screenshots : [];
}
const expectedShots = [
  'quicknote-light-jade.png', 'quicknote-light-indigo.png', 'quicknote-light-graphite.png',
  'quicknote-dark-jade.png', 'quicknote-dark-indigo.png', 'quicknote-dark-graphite.png',
  'quicknote-recent-light.png', 'quicknote-recent-dark.png',
  'quicknote-open-light.png', 'quicknote-open-dark.png',
  'quicknote-open-test-light.png', 'quicknote-open-normal-light.png',
  'quicknote-detail-light-note.png', 'quicknote-detail-dark-note.png',
  'quicknote-detail-light-empty.png', 'quicknote-detail-dark-empty.png',
  'quicknote-detail-long-xlarge.png',
  'quicknote-long-xlarge.png', 'quicknote-open-long-xlarge.png',
  'quicknote-state-none.png', 'quicknote-state-active.png', 'quicknote-state-other.png',
  'quicknote-ball-light.png', 'quicknote-ball-dark.png',
  'quicknote-dpi125.png', 'quicknote-dpi150.png',
  'quicknote-open-dpi125.png', 'quicknote-open-dpi150.png',
  /* RC36：白底阴影不裁切（面板 / 切换项目弹层 / 六种球样式 × 明暗 × 常规与悬停） */
  'quicknote-white-panel-light.png', 'quicknote-white-panel-dark.png',
  'quicknote-white-panel-menu-light.png', 'quicknote-white-panel-menu-dark.png',
  'quicknote-white-ball-helper-light.png', 'quicknote-white-ball-helper-dark.png',
  'quicknote-white-ball-nib-light.png', 'quicknote-white-ball-nib-dark.png',
  'quicknote-white-ball-porcelain-light.png', 'quicknote-white-ball-porcelain-dark.png',
  'quicknote-white-ball-mark-light.png', 'quicknote-white-ball-mark-dark.png',
  'quicknote-white-ball-ring-light.png', 'quicknote-white-ball-ring-dark.png',
  'quicknote-white-ball-note-light.png', 'quicknote-white-ball-note-dark.png',
  'quicknote-white-ball-hover-helper-light.png', 'quicknote-white-ball-hover-helper-dark.png',
  'quicknote-white-ball-hover-nib-light.png', 'quicknote-white-ball-hover-nib-dark.png',
  'quicknote-white-ball-hover-porcelain-light.png', 'quicknote-white-ball-hover-porcelain-dark.png',
  'quicknote-white-ball-hover-mark-light.png', 'quicknote-white-ball-hover-mark-dark.png',
  'quicknote-white-ball-hover-ring-light.png', 'quicknote-white-ball-hover-ring-dark.png',
  'quicknote-white-ball-hover-note-light.png', 'quicknote-white-ball-hover-note-dark.png',
  /* RC36：面板 header「打开主页面」按钮（速记 / 快捷打开 / 工程详情 + 深色）与显示悬浮球关闭态截图 */
  'quicknote-homebtn-note-light.png', 'quicknote-homebtn-open-light.png', 'quicknote-homebtn-detail-light.png', 'quicknote-homebtn-note-dark.png',
  'quicknote-showball-off-light.png'
];
const missingShots = expectedShots.filter(n => !fs.existsSync(path.join(outDir, n)));
extra(missingShots.length === 0, '主题/最近备注/筛选/详情两态/长文本/关键状态/关闭态球/高 DPI 真实截图齐全', missingShots.join(','));
const forbiddenShots = ['quicknote-peek-light.png'].filter(n => fs.existsSync(path.join(outDir, n)));
extra(forbiddenShots.length === 0, '旧悬停卡截图 quicknote-peek-light.png 已删除且不再生成', forbiddenShots.join(','));

let checksTotal = 0, checksPassed = 0;
const suites = {};
for (const [k, r] of Object.entries(results)) {
  const rep = r.report || {};
  const total = Number(rep.total) || 0;
  const passed = Number(rep.passed) || 0;
  const failed = Array.isArray(rep.failed) ? rep.failed.slice() : ['缺少报告'];
  if (rep.pass !== true && failed.length === 0) failed.push('报告 pass=false');
  if (!r.ok) failed.push('进程退出码=' + r.status + ' signal=' + r.signal);
  suites[k] = {
    exitOk: r.ok, status: r.status, signal: r.signal, durationMs: r.durationMs,
    total, passed, failed,
    reportPass: rep.pass === true,
    reportPath: r.reportPath,
    screenshots: reportScreenshots(rep)
  };
  checksTotal += total;
  checksPassed += passed;
}
checksTotal += extraChecks.length;
checksPassed += extraChecks.filter(c => c.pass).length;

const appOk = Object.values(suites).every(s => s.exitOk && s.reportPass && s.total > 0 && s.passed === s.total && s.failed.length === 0);
const extraOk = extraChecks.every(c => c.pass);
const pass = appOk && extraOk && unsafeRoots.length === 0 && realConfigUnchanged;

const summary = {
  pass,
  suite: 'quicknote-regression',
  tempBase: base,
  outDir,
  testRootSafety: { checked: testRoots.length, unsafe: unsafeRoots.length },
  suites,
  extraChecks,
  checksTotal,
  checksPassed,
  realAppData: { configPath: realCfgPath, before: beforeRealCfg, after: afterRealCfg, unchanged: realConfigUnchanged },
  tempStatusDirs: { main: tempStatusMain, dpi: tempStatusDpi, used: tempStatusUsed },
  savedBallPos: savedPos || null,
  finishedAt: new Date().toISOString()
};
fs.writeFileSync(path.join(outDir, 'quicknote-regression-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ 悬浮球 + 当前工程速记面板回归结果 ================');
for (const [k, v] of Object.entries(suites)) {
  console.log((v.exitOk && v.reportPass && v.passed === v.total && v.failed.length === 0 ? 'PASS  ' : 'FAIL  ') + k + '  ' + v.passed + '/' + v.total + '  exit=' + v.status + ' (' + v.durationMs + 'ms)');
  for (const f of v.failed) console.log('        - ' + f);
}
for (const c of extraChecks) console.log((c.pass ? 'PASS  ' : 'FAIL  ') + c.name + (c.pass ? '' : ' :: ' + c.detail));
console.log('总计：' + checksPassed + '/' + checksTotal);
const panelClicks = (results.main.report && results.main.report.details && results.main.report.details.rc46PanelClicks) || [];
const fbClicks = panelClicks.filter(c => c.via === 'fallback');
if (fbClicks.length) {
  console.log('注意：' + fbClicks.length + '/' + panelClicks.length + ' 处面板点击因环境干扰改用回退点击，未覆盖系统输入到窗口这一段：' +
    fbClicks.map(c => c.name + (c.osInputBlocked ? '（系统注入点击被拦截）' : '（光标被移动）')).join('、'));
}
console.log('真实用户配置未变化：' + (realConfigUnchanged ? '是' : '否') + ' · 临时状态目录已隔离：' + (tempStatusUsed ? '是' : '否'));
console.log('报告与截图目录：' + outDir);
console.log('===============================================================');

process.exit(pass ? 0 : 1);
