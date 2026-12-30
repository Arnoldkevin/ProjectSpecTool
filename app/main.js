'use strict';

/* 项目规范助手 v3.0 桌面版
 * 主进程：文件系统扫描 + 打开文件/文件夹 + 备注/标记写入 + 工程改名 + 窗口控制。
 * 所有写操作都限制在 config.projectsRoot 内，并采用原子写入。 */

const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, globalShortcut, nativeImage, Notification, screen, clipboard, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const pluginDeploy = require('./plugin-deploy');
const pluginAutoSync = require('./plugin-autosync');
const softwareIcons = require('./software-icons');
const sampleProjects = require('./sample-projects');
const trayQuickOpen = require('./tray-quickopen');
const quicknoteCore = require('./quicknote-core');
const quicknoteBallModule = require('./quicknote-ball');
const aeRevive = require('./ae-revive');
const namingCore = require('./naming-core');
const ledgerCore = require('./ledger-core');
const recentOutputsCore = require('./recent-outputs-core');
const thumbnailCacheModule = require('./thumbnail-cache');
let latestProjectsSnapshot = null;

/* 自动化测试专用：把 userData 重定向到临时目录，避免读写真实用户配置。
 * 必须在 app ready 之前设置。正常运行不设置该变量。 */
if (process.env.PST_USER_DATA) {
  try {
    app.setPath('userData', path.resolve(String(process.env.PST_USER_DATA)));
  } catch (e) {
    console.error('[pst] PST_USER_DATA 设置失败：', e && e.message || e);
  }
}

/* 单实例锁：必须在 app ready 之前、userData 重定向之后申请。
 * 再次启动时第二个实例立刻退出，由第一个实例的 second-instance 事件把窗口显示并聚焦。
 * 单实例锁按 userData 区分，自动化测试各自使用临时 userData，互不影响。 */
let hasSingleInstanceLock = true;
try {
  if (typeof app.requestSingleInstanceLock === 'function') hasSingleInstanceLock = app.requestSingleInstanceLock();
} catch (e) {
  hasSingleInstanceLock = true;
}
if (!hasSingleInstanceLock) {
  app.quit();
}

// 必须在 userData 重定向之后再加载：updater 会在模块初始化时读取应用版本。
const updater = require('./updater');

const APP_DIR = __dirname;
const CONFIG_EXAMPLE_PATH = path.join(APP_DIR, 'config.example.json');
const LEGACY_CONFIG_PATH = path.join(APP_DIR, 'config.json');
const APP_VERSION = app.getVersion();

const logger = require('./core/logger').createLogger({
  dir: (() => { try { return path.join(app.getPath('userData'), 'logs'); } catch (e) { return ''; } })()
});
// uncaughtExceptionMonitor 只旁观，不改变原有的异常处理与退出行为。
process.on('uncaughtExceptionMonitor', (err, origin) => {
  logger.error('process', '未捕获异常', { code: (err && err.code) || origin, detail: String((err && err.stack) || err) });
});
// Electron 主进程默认把未处理的 Promise 拒绝转成 warning；监听 warning 不改变该行为。
process.on('warning', (w) => {
  if (w && /UnhandledPromiseRejection/.test(String(w.name)) && !/^Unhandled promise rejection/.test(String(w.message))) logger.error('process', '未处理的 Promise 拒绝', w);
});

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    try {
      return JSON.parse(text);
    } catch (e) {
      // 容错：Windows 路径常写成单反斜杠（非法 JSON 转义），把未转义的 \ 补成 \\
      const repaired = text.replace(/\\([^"\\/bfnrtu])/g, '\\\\$1');
      return JSON.parse(repaired);
    }
  } catch (e) {
    return null;
  }
}

function formatSize(bytes) {
  if (bytes == null || isNaN(bytes)) return '—';
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = -1;
  do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
}

function pad2(n) { return String(n).padStart(2, '0'); }

function relPath(root, full) {
  const r = path.resolve(root);
  const f = path.resolve(full);
  if (f === r) return '';
  if (f.startsWith(r + path.sep)) return f.slice(r.length + 1);
  return f;
}

/* ------------------------------------------------------------------ */
/* 配置与规则                                                          */
/* ------------------------------------------------------------------ */

function userConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

const jsonStoreModule = require('./core/json-store');
const jsonStore = jsonStoreModule.createJsonStore({
  backupRoot: path.join(app.getPath('userData'), 'backups'),
  logger
});
const CONFIG_STORE_OPTS = {
  category: 'config',
  label: 'config.json',
  validate: jsonStoreModule.isPlainObject,
  minBackupIntervalMs: 10 * 60 * 1000,
  forceBackupIf: (a, b) => String(a.projectsRoot || '') !== String(b.projectsRoot || '')
};
const NOTES_STORE_OPTS = {
  category: 'notes',
  label: '.project_notes.json',
  validate: jsonStoreModule.hasItemsArray,
  preserveBom: true,
  defaults: () => ({ version: 1, items: [] })
};
const PENDING_STORE_OPTS = {
  category: 'pending',
  label: 'pending_unsaved_notes.json',
  validate: jsonStoreModule.hasItemsArray,
  defaults: () => ({ version: 1, items: [] })
};

const notesGuard = require('./core/notes-guard').createNotesGuard({ store: jsonStore, logger });

// 原子写入：同目录临时文件 + rename，避免写一半损坏原文件。
function writeFileAtomic(filePath, data) {
  jsonStore.writeFileAtomic(filePath, data);
}

function writeJsonAtomic(filePath, obj) {
  writeFileAtomic(filePath, JSON.stringify(obj, null, 2) + '\n');
}

/* 自动化测试模式：PST_USER_DATA（测试 userData）或任意 PST_* 环境变量。
 * 该模式下配置缺失时严禁迁移开发机的 app/config.json：它通常指向真实项目根目录，
 * 临时 userData 一旦缺配置就会把真实根带进测试，进而可能误写真实目录。 */
function isTestMode() {
  if (process.env.PST_USER_DATA) return true;
  return Object.keys(process.env).some(k => k.indexOf('PST_') === 0);
}

/* 测试模式允许写入的根目录：PST_TEST_ROOT 优先，兼容旧测试的 PST_E2E_ROOT。
 * 新建项目必须落在该目录内，否则直接中止；两者都没设置时同样中止。 */
function testWriteRoot() {
  const v = process.env.PST_TEST_ROOT || process.env.PST_E2E_ROOT || '';
  return v ? path.resolve(String(v)) : '';
}

/* 测试模式配置缺失时强制播种的根：只认显式的 PST_TEST_ROOT；
 * 旧测试的 PST_E2E_ROOT 在非引导场景（未设 IGNORE_LEGACY_CONFIG）下也接受，
 * 引导类测试会显式忽略旧配置，保持空根以走首次引导。 */
function forcedTestSeedRoot() {
  if (!isTestMode()) return '';
  if (process.env.PST_TEST_ROOT) return path.resolve(String(process.env.PST_TEST_ROOT));
  if (process.env.PST_E2E_ROOT && process.env.PST_E2E_IGNORE_LEGACY_CONFIG !== '1') {
    return path.resolve(String(process.env.PST_E2E_ROOT));
  }
  return '';
}

/* 首次运行：把包内 config.example.json 播种到 userData；
 * 旧版 APP_DIR/config.json 存在且 userData 还没有配置时，先迁移旧配置。
 * 迁移后只读写 userData，旧文件保留不动（不影响新版运行）。 */
function ensureConfigSeeded() {
  const cfgPath = userConfigPath();
  try {
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  } catch (e) {}

  if (!fs.existsSync(cfgPath) && fs.existsSync(cfgPath + '.bak-swap')) jsonStore.readJson(cfgPath);
  if (fs.existsSync(cfgPath)) return { seeded: false, from: 'userData' };

  // 旧位置迁移（开发目录里通常有 config.json）
  // 测试模式严禁迁移：开发机 config.json 可能指向真实项目根目录，临时 userData
  // 缺配置时会被带到真实根；测试请显式写 config 或用 PST_TEST_ROOT 指定测试根。
  // 首次启动引导 E2E 需要干净配置，可用 PST_E2E_IGNORE_LEGACY_CONFIG 跳过迁移。
  try {
    if (!isTestMode() && process.env.PST_E2E_IGNORE_LEGACY_CONFIG !== '1' && fs.existsSync(LEGACY_CONFIG_PATH)) {
      const raw = fs.readFileSync(LEGACY_CONFIG_PATH);
      writeFileAtomic(cfgPath, raw);
      return { seeded: true, from: 'legacy' };
    }
  } catch (e) {
    logger.warn('config', '迁移旧配置失败', e);
    // 迁移失败则继续用示例配置兜底
  }

  const example = readJsonSafe(CONFIG_EXAMPLE_PATH);
  const cfg = (example && typeof example === 'object' && !Array.isArray(example))
    ? example
    : { projectsRoot: '', defaultAuthor: '', lastProjectPath: '', defaultResolution: '1080p' };
  if (!Object.prototype.hasOwnProperty.call(cfg, 'onboardingCompleted')) cfg.onboardingCompleted = false;
  // 测试模式配置缺失时强制播种测试根（若已显式提供），绝不继承真实根。
  const forcedRoot = forcedTestSeedRoot();
  if (forcedRoot) {
    cfg.projectsRoot = forcedRoot;
    cfg.onboardingCompleted = true;
  }
  writeJsonAtomic(cfgPath, cfg);
  return { seeded: true, from: forcedRoot ? 'test-root' : 'example' };
}

// 记录每个读出的配置对象的原始快照，保存时只把改动过的键合并回磁盘上的最新配置。
const configSnapshots = new WeakMap();
let configProblem = null;

function readConfigObject() {
  ensureConfigSeeded();
  const r = jsonStore.readJson(userConfigPath(), CONFIG_STORE_OPTS);
  if (r.status === 'corrupt' || r.status === 'unreadable') {
    if (!configProblem || configProblem.hash !== r.hash || configProblem.status !== r.status) {
      jsonStore.refusal(userConfigPath(), r, CONFIG_STORE_OPTS);
    }
    configProblem = { status: r.status, hash: r.hash };
    const empty = {};
    configSnapshots.set(empty, null);
    return empty;
  }
  configProblem = null;
  const cfg = r.status === 'ok' ? r.data : {};
  configSnapshots.set(cfg, JSON.stringify(cfg));
  return cfg;
}

function configError(res) {
  const msg = res.code === 'DATA_CORRUPT' ? '配置文件已损坏，已暂停保存设置' : (res.error || '保存配置失败');
  return Object.assign(new Error(msg), { code: res.code });
}

/* 在锁内重读并修改配置；失败抛出带 code 的错误。 */
function updateConfig(mutator) {
  ensureConfigSeeded();
  const res = jsonStore.updateJson(userConfigPath(), (cfg) => { mutator(cfg); }, CONFIG_STORE_OPTS);
  if (!res.ok) throw configError(res);
  configSnapshots.set(res.data, JSON.stringify(res.data));
  return res.data;
}

function saveConfigObject(cfg) {
  const snap = configSnapshots.get(cfg);
  if (snap === null) throw configError({ code: 'DATA_CORRUPT' });
  const base = snap ? JSON.parse(snap) : null;
  updateConfig((disk) => {
    for (const k of Object.keys(cfg)) {
      if (!base || JSON.stringify(base[k]) !== JSON.stringify(cfg[k])) disk[k] = cfg[k];
    }
    if (base) for (const k of Object.keys(base)) if (!(k in cfg)) delete disk[k];
  });
  configSnapshots.set(cfg, JSON.stringify(cfg));
}

let demoMigrationError = '';
function runDemoMigration() {
  // 开发期和测试不碰真实安装目录
  if (isTestMode() ? !process.env.PST_DEMO_MIGRATE_TEST : !app.isPackaged) return { ok: true };
  const res = sampleProjects.migrateLegacyDemo(() => {
    const cfg = readConfigObject();
    if (configProblem) throw new Error('配置文件无法读取');
    return cfg;
  }, updateConfig);
  demoMigrationError = res.ok ? '' : res.error;
  if (!res.ok) logger.error('demo', '迁移旧示例目录失败', { detail: res.error });
  else if (res.migrated) logger.info('demo', '已迁移旧示例目录', { detail: res.target });
  return res;
}

function configErrorInfo() {
  if (!configProblem) return null;
  const latest = jsonStore.listBackups(userConfigPath(), 'config')[0] || null;
  return {
    status: configProblem.status,
    message: configProblem.status === 'corrupt' ? '配置文件已损坏，已暂停保存设置' : '暂时无法读取配置文件，已暂停保存设置',
    backupId: latest ? latest.id : '',
    backupAt: latest ? latest.at : 0
  };
}

function loadConfig() {
  const seeded = ensureConfigSeeded();
  const cfg = readConfigObject();
  const projectsRoot = (cfg.projectsRoot || '').replace(/\\/g, path.sep).replace(/\//g, path.sep);
  const ui = normalUiConfig(cfg);
  const desktop = trayQuickOpen.normalizeSettings(cfg);

  // 新手引导只看 onboardingCompleted 标记：
  // 已有 projectsRoot 的老用户（RC1–RC4 升级上来）第一次也应看到引导，
  // 根目录预填当前值，确认/更换/加载示例均可，不覆盖原设置。
  // 配置损坏时不进入新手引导，避免引导流程尝试覆盖配置。
  const onboardingCompleted = cfg.onboardingCompleted === true || !!configProblem;
  // RC37 更新源：默认国内静态源；旧配置无字段或非法值回落 domestic，不自动回退 GitHub。
  const updateSettings = updater.normalizeUpdateSettings({ source: cfg.updateSource, customUrl: cfg.updateCustomUrl });

  return {
    source: 'userData',
    seededFrom: seeded.from,
    projectsRoot,
    defaultAuthor: cfg.defaultAuthor || '',
    lastProjectPath: cfg.lastProjectPath || '',
    noActiveProject: cfg.noActiveProject === true,
    defaultResolution: cfg.defaultResolution || '1080p',
    onboardingCompleted,
    firstRunCompleted: onboardingCompleted,
    inspectorWidth: normalInspectorWidth(cfg.inspectorWidth),
    wallGroupMode: normalWallGroupMode(cfg.wallGroupMode),
    wallCollapsedMonths: normalWallCollapsedMonths(cfg.wallCollapsedMonths),
    settingsSection: normalSettingsSection(cfg.settingsSection),
    // RC39：全部项目默认卡片模式；最近改动页内视图（最近改动 / 最近产出）分别记忆
    wallMode: normalWallMode(cfg.wallMode),
    recentView: normalRecentView(cfg.recentView),
    ui,
    // 兼容旧字段名：RC16 及更早的渲染层 / 回归脚本读 fontScale、density。
    fontScale: ui.fontSize,
    density: ui.density,
    outputNotes: normalOutputNotes(cfg.outputNotes),
    // 后台驻留与快速打开（顶层字段，与外观 config.ui 独立；默认均开启）
    closeToTray: desktop.closeToTray,
    globalShortcut: desktop.globalShortcut,
    trayHintShown: desktop.trayHintShown,
    quickOpenShortcut: desktop.quickOpenShortcut,
    // 命名双模式（工程 / 产出独立）：simple（默认，内容名_MMDD[_序号]）/ standard（按 rules.json 模板）；缺失或非法值回落到 simple。
    namingModeEngineering: namingCore.normalizeNamingMode(cfg.namingModeEngineering),
    namingModeOutput: namingCore.normalizeNamingMode(cfg.namingModeOutput),
    // RC37 更新源：domestic（默认，国内静态源）/ github / custom（需合法 https 地址）
    updateSource: updateSettings.source,
    updateCustomUrl: updateSettings.customUrl,
    configPath: userConfigPath()
  };
}

// 全部项目分组：time（今天/昨天/本周/更早，默认）/ month（按月份）
function normalWallGroupMode(v) {
  return v === 'month' ? 'month' : 'time';
}

// RC39 Step 4：全部项目视图默认卡片；用户手动切回列表后按持久化值保持
function normalWallMode(v) {
  return v === 'list' ? 'list' : 'cards';
}

// RC39 Step 4：最近改动页内视图（默认最近改动；可切到最近产出并持久化）
function normalRecentView(v) {
  return v === 'outputs' ? 'outputs' : 'changes';
}

function normalFontScale(v) {
  return ['small', 'standard', 'large', 'xlarge'].indexOf(v) >= 0 ? v : 'standard';
}

/* ------------------------------------------------------------------ */
/* 界面设置（config.ui）：主题 / 缩放 / 字体 / 字号 / 间距 / 强调色 /   */
/* 动效 / 侧栏宽度 / 时间显示。读取时逐项校验，非法值回落到默认值。     */
/* ------------------------------------------------------------------ */
const UI_DEFAULTS = {
  theme: 'light',
  zoomScale: 100,
  fontFamily: 'default',
  fontSize: 'standard',
  density: 'standard',
  accent: 'jade',
  motion: 'standard',
  sidebarWidth: 240,
  timeFormat: 'relative',
  // RC18：时间分组方式 —— day（今天/昨天/本周/更早，默认）/ week（按周）/ month（按月）
  timeGroup: 'day',
  // RC21：导航布局 —— top（顶栏居中胶囊，默认）/ side（240px 左侧栏）
  navLayout: 'top',
  // RC24：全部项目卡片封面大字 —— number（编号，默认）/ name（项目名）
  cardCover: 'number',
  // v3.0：悬浮球样式 —— helper（小助手，默认）/ nib / porcelain / mark / ring / note
  ballStyle: 'helper',
  // RC36：显示悬浮球 —— 外观设置里的桌面悬浮球开关（默认 true）；关闭后隐藏球窗口、不响应点击，全局快捷键仍可唤起 / 收起速记面板
  showBall: true
};

function normalTheme(v) { return ['light', 'dark', 'system'].indexOf(v) >= 0 ? v : UI_DEFAULTS.theme; }
function normalZoomScale(v) { return [90, 100, 110, 125].indexOf(Number(v)) >= 0 ? Number(v) : UI_DEFAULTS.zoomScale; }
function normalFontFamily(v) { return ['default', 'system'].indexOf(v) >= 0 ? v : UI_DEFAULTS.fontFamily; }
function normalFontSize(v) { return ['small', 'standard', 'large', 'xlarge'].indexOf(v) >= 0 ? v : UI_DEFAULTS.fontSize; }
function normalDensity(v) { return ['compact', 'standard', 'relaxed'].indexOf(v) >= 0 ? v : UI_DEFAULTS.density; }
function normalAccent(v) { return ['jade', 'indigo', 'graphite'].indexOf(v) >= 0 ? v : UI_DEFAULTS.accent; }
function normalMotion(v) { return ['standard', 'reduced'].indexOf(v) >= 0 ? v : UI_DEFAULTS.motion; }
function normalSidebarWidth(v) { return [220, 240, 260].indexOf(Number(v)) >= 0 ? Number(v) : UI_DEFAULTS.sidebarWidth; }
function normalTimeFormat(v) { return ['relative', 'absolute'].indexOf(v) >= 0 ? v : UI_DEFAULTS.timeFormat; }
function normalTimeGroup(v) { return ['day', 'week', 'month'].indexOf(v) >= 0 ? v : UI_DEFAULTS.timeGroup; }
function normalNavLayout(v) { return v === 'side' ? 'side' : 'top'; }
function normalCardCover(v) { return v === 'name' ? 'name' : 'number'; }
function normalBallStyle(v) { return ['helper', 'nib', 'porcelain', 'mark', 'ring', 'note'].indexOf(v) >= 0 ? v : 'helper'; }
function normalShowBall(v) { return v === false || v === 'false' || v === 0 || v === '0' ? false : true; }

const UI_NORMALIZERS = {
  theme: normalTheme,
  zoomScale: normalZoomScale,
  fontFamily: normalFontFamily,
  fontSize: normalFontSize,
  density: normalDensity,
  accent: normalAccent,
  motion: normalMotion,
  sidebarWidth: normalSidebarWidth,
  timeFormat: normalTimeFormat,
  timeGroup: normalTimeGroup,
  navLayout: normalNavLayout,
  cardCover: normalCardCover,
  ballStyle: normalBallStyle,
  showBall: normalShowBall
};

function normalUiConfig(cfg) {
  const src = (cfg && cfg.ui && typeof cfg.ui === 'object' && !Array.isArray(cfg.ui)) ? cfg.ui : {};
  // 迁移：RC16 及更早把字号 / 间距写在 config 顶层（fontScale / density）。
  // 老配置里已有的值优先保留，不会被新默认值覆盖。
  const legacyFont = ['small', 'standard', 'large', 'xlarge'].indexOf(cfg && cfg.fontScale) >= 0 ? cfg.fontScale : '';
  const legacyDensity = ['compact', 'standard', 'relaxed'].indexOf(cfg && cfg.density) >= 0 ? cfg.density : '';
  const out = {};
  for (const key of Object.keys(UI_DEFAULTS)) {
    out[key] = UI_NORMALIZERS[key](src[key]);
  }
  if (src.fontSize == null && legacyFont) out.fontSize = normalFontSize(legacyFont);
  if (src.density == null && legacyDensity) out.density = normalDensity(legacyDensity);
  // RC19：时间分组迁移只在「大概率是 RC18 自动写入」时回正：
  //   - 用户显式选过（timeGroupExplicit=true）→ 原样保留；
  //   - week 视为用户选择，保留并补记 explicit（RC18 自动迁移只会写 month）；
  //   - month + 老配置 wallGroupMode=month 且无 explicit → RC18 自动迁移遗留，回正为 day；
  //   - 其它 month（没有 wallGroupMode 佐证）也保留并补记 explicit，避免升级重置用户选择。
  out.timeGroupExplicit = src.timeGroupExplicit === true;
  if (!out.timeGroupExplicit) {
    if (out.timeGroup === 'week') {
      out.timeGroupExplicit = true;
    } else if (out.timeGroup === 'month' && cfg && cfg.wallGroupMode === 'month') {
      out.timeGroup = 'day';
      out.timeGroupExplicit = true;
    } else if (out.timeGroup === 'month') {
      out.timeGroupExplicit = true;
    }
  }
  return out;
}

// 产出备注：key 为相对 projectsRoot 的路径（项目目录移动后仍能命中），值限制 500 字。
function outputNoteKeyNorm(k) {
  return String(k || '').replace(/\//g, '\\').toLowerCase();
}
function outputNoteRelKey(root, fullPath) {
  if (!root || !fullPath) return '';
  const rel = path.relative(path.resolve(root), path.resolve(fullPath));
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return '';
  return rel.replace(/\//g, '\\');
}
function normalOutputNotes(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out = {};
  let n = 0;
  for (const k of Object.keys(v)) {
    if (n >= 2000) break;
    if (!k || typeof k !== 'string') continue;
    const text = typeof v[k] === 'string' ? v[k] : '';
    if (!text) continue;
    out[k] = text.slice(0, 500);
    n++;
  }
  return out;
}

// 分组折叠状态：月份 YYYY-MM、时间组 today/yesterday/week/older、
// 按周分组的周起始日 wYYYY-MM-DD；去重，默认空 = 全部展开。
// 键名保持 wallCollapsedMonths 以兼容 RC17 及更早的配置文件。
function normalWallCollapsedMonths(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const item of v) {
    const k = String(item || '');
    if (!/^(today|yesterday|week|older|\d{4}-\d{2}|w\d{4}-\d{2}-\d{2})$/.test(k)) continue;
    if (out.indexOf(k) < 0) out.push(k);
  }
  return out.slice(0, 120);
}

function normalSettingsSection(v) {
  // RC18：外观并入单一入口；RC17 及更早的分项设置映射到「外观」。
  if (['theme', 'zoom', 'fontFamily', 'fontSize', 'density', 'accent', 'motion', 'sidebarTime'].indexOf(v) >= 0) return 'appearance';
  if (v === 'defaults') return 'root';
  return ['root', 'appearance', 'plugins', 'rules', 'about'].indexOf(v) >= 0 ? v : 'root';
}

function normalInspectorWidth(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 380;
  return Math.max(320, Math.min(560, Math.round(n)));
}

function loadRulesPath() {
  return path.join(APP_DIR, 'rules.json');
}

function loadRules() {
  const rulesPath = loadRulesPath();
  const rules = readJsonSafe(rulesPath) || {};
  const sr = rules.scanRoots || {};
  return {
    sourcePath: rulesPath,
    schemeName: rules.schemeName || '',
    version: rules.version || 1,
    project: rules.project || {},
    scanRoots: {
      PR: { dir: (sr.PR && sr.PR.dir) || '02_PRO剪辑工程', exts: [(sr.PR && sr.PR.ext) || '.prproj'] },
      AE: { dir: (sr.AE && sr.AE.dir) || '03_AE合成工程', exts: [(sr.AE && sr.AE.ext) || '.aep'] },
      CG: {
        dir: (sr.CG && sr.CG.dir) || '04_CG三维工程',
        exts: normalizeExts(sr.CG && sr.CG.exts, (sr.CG && sr.CG.ext) || '.c4d', ['.c4d', '.blend'])
      }
    },
    draftFolderName: sr.draftFolderName || '00_测试草稿',
    folders: (rules.folders || []).map(s => String(s).trim()).filter(Boolean),
    namingRules: Array.isArray(rules.namingRules) ? rules.namingRules : []
  };
}

function normalizeExts(exts, single, fallback) {
  let list = [];
  if (Array.isArray(exts)) list = exts.map(s => String(s).trim().toLowerCase()).filter(Boolean);
  if (list.length === 0 && single) list.push(String(single).trim().toLowerCase());
  if (list.length === 0) list = fallback.slice();
  return list;
}

/* ------------------------------------------------------------------ */
/* 项目扫描                                                            */
/* ------------------------------------------------------------------ */

// 项目文件夹：Pxxx_YYYYMMDD_客户_项目名
const PROJ_RE = /^P(\d+)_(\d{8})_(.+)$/;

function parseProjectFolder(name) {
  const m = name.match(PROJ_RE);
  if (!m) return null;
  const id = 'P' + m[1];
  const date = m[2];
  const rest = m[3];
  const idx = rest.indexOf('_');
  const client = idx >= 0 ? rest.slice(0, idx) : rest;
  const pname = idx >= 0 ? rest.slice(idx + 1) : '';
  return { id, date, client, name: pname, fullName: name };
}

/* 分类文件夹穿透（RC24）：项目文件夹允许放在根目录下的分类子文件夹里，
   如 玄策电力/P043_20261105_玄策电力_企业宣传片。最多向下 2 层；
   一旦命中项目文件夹就不再深入，避免把项目内的备份 / 拷贝目录当成新项目。 */
const PROJECT_SCAN_MAX_DEPTH = 2;
const PROJECT_SCAN_SKIP_RE = /^(\.|~|__)|^(node_modules|\$RECYCLE\.BIN|System Volume Information)$|(备份|缓存|Backup|Cache)$/i;

function scanProjects(root) {
  const out = [];
  if (!root || !fs.existsSync(root)) return out;
  /* 同编号只保留一个（RC24）：分类穿透后根目录 / 分类目录 / 副本目录
     可能出现重复编号，而界面与“当前激活”都按编号索引；浅层优先，
     即根目录的项目胜过分类目录里的同名编号。 */
  const seenIds = new Set();
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    const subDirs = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const full = path.join(dir, ent.name);
      const parsed = parseProjectFolder(ent.name);
      if (!parsed) {
        if (depth < PROJECT_SCAN_MAX_DEPTH && !PROJECT_SCAN_SKIP_RE.test(ent.name)) subDirs.push(full);
        continue;
      }
      if (seenIds.has(parsed.id)) continue;
      seenIds.add(parsed.id);
      let meta = readJsonSafe(path.join(full, '.project_spec.json'));
      const notes = readNotes(full);
      // 空项目没有工程文件，列表时间回退到项目文件夹自身的修改时间（而不是 0）。
      let dirMtimeMs = 0;
      try { dirMtimeMs = fs.statSync(full).mtimeMs; } catch (e) {}
      out.push({
        id: parsed.id,
        date: parsed.date,
        client: parsed.client,
        name: parsed.name,
        fullName: parsed.fullName,
        path: full,
        meta,
        dirMtimeMs,
        notesCount: notes.items.length,
        hasNotes: fs.existsSync(path.join(full, '.project_notes.json'))
      });
    }
    // 先收当前层的项目，再进入分类子目录，保证浅层编号优先。
    for (const sub of subDirs) walk(sub, depth + 1);
  };
  walk(root, 0);
  // 按编号倒序
  out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return out;
}

/* ------------------------------------------------------------------ */
/* 按模板新建项目（RC23）                                              */
/* 模板与目录清单全部来自 rules.json，与扫描 / 结构检查共用一份定义；   */
/* 只写入当前项目根目录内，创建前做完整校验，失败回滚已建目录。          */
/* ------------------------------------------------------------------ */

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function todayStamp(d) {
  const x = d || new Date();
  return x.getFullYear() + pad2(x.getMonth() + 1) + pad2(x.getDate());
}

/* Windows 不允许出现在名称里的字符（含控制字符）。命中时直接拒绝创建，绝不静默替换。 */
const PROJECT_PART_ILLEGAL_RE = /[\u0000-\u001f\\/:*?"<>|]/;

/* 只做允许的清洗：首尾空格、连续空格、结尾的句点与空格。
 * 非法字符必须先由调用方拒绝，这里不再替换成 '-'，避免悄悄改名。 */
function sanitizeProjectPart(v) {
  let s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  s = s.replace(/[. ]+$/g, '');
  return s;
}

function projectCreateRules(rules) {
  const p = rules.project || {};
  const prefix = String(p.idPrefix || 'P');
  const digits = Math.max(1, Math.min(8, Number(p.idDigits) || 3));
  return {
    prefix,
    digits,
    template: String(p.folderTemplate || '{ID}_{DATE}_{CLIENT}_{PROJECT}')
  };
}

function nextProjectId(rules, existing) {
  const r = projectCreateRules(rules);
  let max = 0;
  for (const p of existing || []) {
    const m = String(p.id || '').match(/^[A-Za-z]+(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return r.prefix + String(max + 1).padStart(r.digits, '0');
}

function friendlyFsError(e, action) {
  const code = e && e.code;
  if (code === 'EACCES' || code === 'EPERM') return action + '失败：没有写入权限，请检查项目根目录权限或换一个目录';
  if (code === 'ENOSPC') return action + '失败：磁盘空间不足';
  if (code === 'ENAMETOOLONG') return action + '失败：路径过长，请缩短项目名称或客户名';
  if (code === 'EEXIST') return action + '失败：目标文件夹已存在';
  if (code === 'ENOENT') return action + '失败：项目根目录不存在或已被移动';
  if (code === 'EROFS') return action + '失败：目标磁盘为只读';
  return action + '失败：' + (e && e.message || e);
}

/* 返回创建信息 + 计划。预览与创建共用同一套校验，避免两边规则漂移。 */
function planProjectCreate(payload) {
  payload = payload || {};
  const config = loadConfig();
  const rules = loadRules();
  const rc = projectCreateRules(rules);
  const root = String(config.projectsRoot || '');
  let rootExists = false;
  try { rootExists = !!root && fs.statSync(root).isDirectory(); } catch (e) { rootExists = false; }
  const existing = rootExists ? scanProjects(root) : [];
  const suggestedId = nextProjectId(rules, existing);

  const rawId = String(payload.id == null ? '' : payload.id).trim();
  const idMatch = rawId.match(new RegExp('^' + escapeRegExp(rc.prefix) + '(\\d{' + rc.digits + '})$', 'i'));
  const id = idMatch ? rc.prefix + idMatch[1] : rawId.toUpperCase();
  // 原始输入（仅 trim）先做非法字符检查：命中即报错，不做静默替换。
  const rawName = String(payload.name == null ? '' : payload.name).trim();
  const rawClient = String(payload.client == null ? '' : payload.client).trim();
  const name = sanitizeProjectPart(rawName);
  const client = sanitizeProjectPart(rawClient);
  const date = todayStamp(new Date());

  const errors = { id: '', name: '', client: '', path: '' };
  if (!rawId) errors.id = '请输入项目编号';
  else if (!idMatch) errors.id = '编号格式：' + rc.prefix + ' + ' + rc.digits + ' 位数字（例如 ' + suggestedId + '）';
  else if (existing.some(p => String(p.id).toUpperCase() === id.toUpperCase())) errors.id = '项目编号 ' + id + ' 已存在';
  if (!rawName) errors.name = '请输入项目名称';
  else if (PROJECT_PART_ILLEGAL_RE.test(rawName)) errors.name = '项目名称包含非法字符（\\ / : * ? " < > | 或控制字符），请修改';
  else if (!name) errors.name = '项目名称清理后为空，请修改';
  if (!rawClient) errors.client = '请输入客户';
  // 客户段按第一个 '_' 与项目名分隔，客户名带 '_' 会导致列表/详情解析错位，必须在创建端拒绝。
  else if (rawClient.indexOf('_') >= 0) errors.client = '客户名称不能包含下划线 _（会与「编号_日期_客户_项目名」文件夹格式冲突），请修改';
  else if (PROJECT_PART_ILLEGAL_RE.test(rawClient)) errors.client = '客户名称包含非法字符（\\ / : * ? " < > | 或控制字符），请修改';
  else if (!client) errors.client = '客户名称清理后为空，请修改';

  let folderName = '';
  let target = '';
  if (!errors.id && !errors.name && !errors.client) {
    folderName = expandTemplate(rc.template, { ID: id, DATE: date, CLIENT: client, PROJECT: name });
    folderName = sanitizeProjectPart(folderName);
    if (!folderName || folderName === '.' || folderName === '..' || PROJECT_PART_ILLEGAL_RE.test(folderName)) {
      errors.path = '文件夹名为空或包含非法字符，请修改项目名称 / 客户名或检查 rules.json 的文件夹模板';
    } else {
      target = path.resolve(root, folderName);
      if (path.dirname(target).toLowerCase() !== path.resolve(root).toLowerCase() || !isInsideOrEqual(root, target)) {
        errors.path = '拒绝越界操作：目标文件夹不在当前项目根目录内';
      } else if (isTestMode() && !(testWriteRoot() && isInsideOrEqual(testWriteRoot(), target))) {
        // 防回归：测试模式只允许写入 PST_TEST_ROOT / PST_E2E_ROOT 之内。
        // 临时 userData 缺配置或配置被改坏时，宁可中止也不碰真实项目目录。
        errors.path = '测试模式：拒绝在测试根目录之外创建项目' + (testWriteRoot() ? '（' + target + '）' : '（未设置 PST_TEST_ROOT / PST_E2E_ROOT）');
      } else if (fs.existsSync(target)) {
        errors.path = '目标文件夹已存在：' + folderName;
      } else if (target.length > 240) {
        errors.path = '目标路径过长（' + target.length + ' 字符），请缩短项目名称或客户名';
      } else {
        for (const rel of rules.folders) {
          const full = path.resolve(target, String(rel).replace(/\//g, path.sep));
          if (!isInsideOrEqual(target, full) || full.toLowerCase() === target.toLowerCase()) {
            errors.path = '标准目录模板包含非法路径：' + rel;
            break;
          }
          if (full.length > 250) {
            errors.path = '标准目录路径过长（' + full.length + ' 字符），请缩短项目名称或客户名';
            break;
          }
        }
      }
    }
  }

  let firstField = '';
  for (const k of ['id', 'name', 'client', 'path']) { if (errors[k]) { firstField = k; break; } }
  const rootError = rootExists ? '' : (root ? '项目根目录不存在或不可访问：' + root : '尚未设置项目根目录，请先在 设置 → 项目根目录 中配置');
  const firstError = rootError || (firstField ? errors[firstField] : '');

  return {
    ok: true,
    root,
    rootExists,
    suggestedId,
    date,
    template: rc.template,
    idPrefix: rc.prefix,
    idDigits: rc.digits,
    id,
    name,
    client,
    filePrefix: defaultFilePrefix(client, name),
    folderName,
    path: target,
    topDirs: topLevelDirs(rules),
    leafDirs: rules.folders.slice(),
    leafCount: rules.folders.length,
    errors,
    field: rootExists ? firstField : 'root',
    error: firstError,
    canCreate: rootExists && !firstError
  };
}

function createProjectFromTemplate(payload) {
  const plan = planProjectCreate(payload);
  if (!plan.canCreate) return { ok: false, error: plan.error || '创建条件不满足', field: plan.field };
  let created = false;
  try {
    fs.mkdirSync(plan.path);
    created = true;
  } catch (e) {
    return { ok: false, error: friendlyFsError(e, '创建项目文件夹'), field: 'path' };
  }
  try {
    for (const top of plan.topDirs) {
      const full = path.join(plan.path, top);
      if (!isInsideOrEqual(plan.path, full)) throw new Error('标准目录越界：' + top);
      fs.mkdirSync(full, { recursive: true });
    }
    for (const rel of plan.leafDirs) {
      const full = path.resolve(plan.path, String(rel).replace(/\//g, path.sep));
      if (!isInsideOrEqual(plan.path, full)) throw new Error('标准目录越界：' + rel);
      fs.mkdirSync(full, { recursive: true });
    }
    // RC26：写入项目标识 .project_spec.json（与 v2.x 同一份结构），AE/C4D/Blender 插件靠它识别
    // 当前工程所属项目；此前 v3 新建项目不写此文件，插件无法识别，只能回退到“上一个项目”。
    const cfg = readConfigObject();
    const meta = {
      projectId: plan.id,
      startDate: plan.date,
      clientName: plan.client,
      projectName: plan.name,
      filePrefix: plan.filePrefix,
      defaultAuthor: String(cfg.defaultAuthor || '')
    };
    const metaPath = path.join(plan.path, '.project_spec.json');
    if (!isInsideOrEqual(plan.path, metaPath)) throw new Error('标准目录越界：.project_spec.json');
    writeJsonAtomic(metaPath, meta);
  } catch (e) {
    let rollback = '已删除本次创建的目录';
    try {
      if (created) fs.rmSync(plan.path, { recursive: true, force: true });
    } catch (e2) {
      rollback = '自动回滚失败，残留目录：' + plan.path;
    }
    return { ok: false, error: friendlyFsError(e, '创建标准目录') + '（' + rollback + '）', field: 'path', residual: rollback.indexOf('残留') >= 0 ? plan.path : '' };
  }
  return {
    ok: true,
    id: plan.id,
    folderName: plan.folderName,
    path: plan.path,
    topDirs: plan.topDirs,
    subdirCount: plan.leafDirs.length
  };
}

/* ------------------------------------------------------------------ */
/* 标记与备注                                                          */
/* ------------------------------------------------------------------ */

function readNotes(projectPath) {
  const data = readJsonSafe(path.join(projectPath, '.project_notes.json'));
  const items = (data && Array.isArray(data.items)) ? data.items : [];
  const map = new Map();
  for (const it of items) {
    if (!it || !it.relPath) continue;
    const key = it.relPath.replace(/\//g, path.sep).replace(/^[\\/]+/, '').toLowerCase();
    map.set(key, {
      star: it.star === 'main' || it.star === 'key' || it.star === 'test' ? it.star : '',
      note: String(it.note || ''),
      kind: it.kind || ''
    });
  }
  return { items, map };
}

/* ------------------------------------------------------------------ */
/* 写路径安全与备注写入                                                */
/* ------------------------------------------------------------------ */

// Windows 路径大小写不敏感，比较前统一小写。
function isInsideOrEqual(parent, child) {
  const p = path.resolve(parent);
  const c = path.resolve(child);
  const pl = p.toLowerCase();
  const cl = c.toLowerCase();
  return cl === pl || cl.startsWith(pl.endsWith(path.sep) ? pl : pl + path.sep);
}

function assertProjectPath(projectPath) {
  const cfg = loadConfig();
  const root = cfg.projectsRoot;
  if (!root || !fs.existsSync(root)) return { ok: false, error: '项目根目录不存在，请先在设置里选择项目根目录' };
  if (!projectPath) return { ok: false, error: '缺少项目路径' };
  const project = path.resolve(projectPath);
  if (!isInsideOrEqual(root, project) || path.resolve(root).toLowerCase() === project.toLowerCase()) {
    return { ok: false, error: '拒绝越界操作：项目不在当前项目根目录内' };
  }
  // 测试模式统一防线：标记 / 备注 / 产出备注 / 改名 / 详情等所有调用点都经过这里。
  // 即使测试 userData 的 config 指向真实根或测试根之外的目录，也一律拒绝，绝不落盘。
  if (isTestMode() && !(testWriteRoot() && isInsideOrEqual(testWriteRoot(), project))) {
    return {
      ok: false,
      error: '测试模式：拒绝写入测试根目录之外' + (testWriteRoot() ? '（' + project + '）' : '（未设置 PST_TEST_ROOT / PST_E2E_ROOT）')
    };
  }
  let st = null;
  try { st = fs.statSync(project); } catch (e) { return { ok: false, error: '项目文件夹不存在' }; }
  if (!st.isDirectory()) return { ok: false, error: '项目路径不是文件夹' };
  return { ok: true, project };
}

function resolveFileInProject(project, relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  const full = path.resolve(project, relPath.replace(/\//g, path.sep));
  if (!isInsideOrEqual(project, full) || full.toLowerCase() === project.toLowerCase()) return null;
  return full;
}

function notesFilePath(projectPath) {
  return path.join(projectPath, '.project_notes.json');
}

function ledgerFilePath(projectPath) {
  return path.join(projectPath, ledgerCore.LEDGER_FILE);
}

/* 外部备注同步：监听当前查看/激活项目的 .project_notes.json 与 .project_ledger.ndjson
 * （项目目录监听可兼容原子替换），变化后通知渲染层轻量重读；桌面端自己写盘时记录指纹，
 * 避免自己触发一次多余刷新。 */
const notesWatchers = new Map();

function fileStatFingerprint(p) {
  try {
    const st = fs.statSync(p);
    return st.mtimeMs + ':' + st.size;
  } catch (e) {
    return 'none';
  }
}

function notesFingerprint(projectPath) {
  return fileStatFingerprint(notesFilePath(projectPath)) + '|' + fileStatFingerprint(ledgerFilePath(projectPath));
}

function sendNotesChanged(projectPath) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('notes:changed', { projectPath });
    }
  } catch (e) { logger.warn('watch', '发送备注变更通知失败', e); }
  scheduleRecentOutputsInvalidate();
  try { invalidateAllEngineeringCache(); } catch (e) {}
  notifyQuicknoteRefresh(false);
}

function noteLocalWrite(projectPath) {
  notesGuard.accept(projectPath);
  try {
    const key = path.resolve(projectPath).toLowerCase();
    const w = notesWatchers.get(key);
    if (w) {
      clearTimeout(w.timer);
      w.lastFp = notesFingerprint(w.projectPath);
    }
  } catch (e) { logger.warn('watch', '记录本地写入指纹失败', e); }
}

let rendererWatchedNoteProjects = [];
let quicknoteWatchedProject = '';
function applyWatchedNoteProjects() {
  const want = new Map();
  const list = rendererWatchedNoteProjects.slice(0, 6);
  if (quicknoteWatchedProject) list.push(quicknoteWatchedProject);
  for (const p of list.slice(0, 8)) {
    const chk = assertProjectPath(p);
    if (!chk.ok) continue;
    const key = path.resolve(chk.project).toLowerCase();
    if (!want.has(key)) want.set(key, chk.project);
  }
  for (const [key, w] of Array.from(notesWatchers.entries())) {
    if (want.has(key)) continue;
    try { if (w.watcher) w.watcher.close(); } catch (e) {}
    clearTimeout(w.timer);
    notesWatchers.delete(key);
  }
  for (const [key, project] of want.entries()) {
    const existing = notesWatchers.get(key);
    if (existing && existing.watcher) continue;
    if (existing) notesWatchers.delete(key);
    const w = { projectPath: project, watcher: null, timer: null, lastFp: notesFingerprint(project) };
    notesGuard.observe(project);
    try {
      w.watcher = fs.watch(project, { persistent: false }, (_event, filename) => {
        const nm = filename ? path.basename(String(filename)).toLowerCase() : '';
        if (nm && nm !== '.project_notes.json' && nm !== ledgerCore.LEDGER_FILE) return;
        clearTimeout(w.timer);
        w.timer = setTimeout(() => {
          if (notesWatchers.get(key) !== w) return;
          const fp = notesFingerprint(project);
          if (fp === w.lastFp) return;
          w.lastFp = fp;
          notesGuard.observe(project);
          sendNotesChanged(project);
        }, 120);
      });
      // RC36 P3④：watcher 失效（如目录被临时移走 / 重建）时从表中移除，下次登记会重新创建
      w.watcher.on('error', (err) => {
        logger.warn('watch', '项目监听中断', err);
        try { if (w.watcher) w.watcher.close(); } catch (e) {}
        w.watcher = null;
        clearTimeout(w.timer);
        if (notesWatchers.get(key) === w) notesWatchers.delete(key);
      });
    } catch (e) {
      logger.warn('watch', '创建项目监听失败', e);
      w.watcher = null;
    }
    if (w.watcher) notesWatchers.set(key, w);
  }
  return Array.from(notesWatchers.values()).filter(w => w && w.watcher).map(w => w.projectPath);
}

function setWatchedNoteProjects(paths) {
  rendererWatchedNoteProjects = Array.isArray(paths) ? paths.slice(0, 6) : [];
  return applyWatchedNoteProjects();
}

/* 悬浮球聚焦工程可能不在主窗口当前监听列表（多开聚焦其他项目）：登记它的备注/台账监听，
 * 插件原生输出写入 .project_ledger.ndjson 后即时触发悬浮球快照刷新。 */
function ensureQuicknoteWatchProject(projectPath) {
  const p = projectPath ? path.resolve(String(projectPath)) : '';
  if (p === quicknoteWatchedProject) return;
  quicknoteWatchedProject = p;
  try { applyWatchedNoteProjects(); } catch (e) { logger.warn('watch', '更新监听列表失败', e); }
}

function closeAllNotesWatchers() {
  quicknoteWatchedProject = '';
  for (const w of notesWatchers.values()) {
    try { if (w.watcher) w.watcher.close(); } catch (e) {}
    clearTimeout(w.timer);
  }
  notesWatchers.clear();
}

function readNotesForWrite(projectPath) {
  const p = notesFilePath(projectPath);
  const r = jsonStore.readJson(p, NOTES_STORE_OPTS);
  if (r.status === 'missing') return { ok: true, obj: { version: 1, items: [] }, exists: false, hadBom: false };
  if (r.status !== 'ok') return jsonStore.refusal(p, r, NOTES_STORE_OPTS);
  if (!Array.isArray(r.data.items)) r.data.items = [];
  return { ok: true, obj: r.data, exists: true, hadBom: r.hadBom };
}

/* 在锁内重读备注并修改。fn(obj, exists) 返回 {ok:false,...} 时放弃写入；返回 {skip:true} 时不写盘。 */
function updateNotes(projectPath, fn) {
  // 先检查尚未处理的外部变化，避免本地写入把它盖过去
  notesGuard.observe(projectPath);
  const res = jsonStore.updateJson(notesFilePath(projectPath), (obj, info) => {
    if (!Array.isArray(obj.items)) obj.items = [];
    const out = fn(obj, info.exists) || { ok: true };
    if (!out.ok || out.skip) return { abort: out };
    return { result: out };
  }, NOTES_STORE_OPTS);
  if (!res.result) return res;
  noteLocalWrite(projectPath);
  return res.result;
}

function sameRelPath(a, b) {
  const na = String(a || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
  const nb = String(b || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
  return na === nb;
}

function formatNow() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function formatNowSec() {
  const d = new Date();
  return formatNow() + ':' + pad2(d.getSeconds());
}

// 仅备注文本变化时更新 noteUpdatedAt；只改星标/主/重点/路径不改它。
// 旧数据缺 noteUpdatedAt 且有非空备注时，用旧 updatedAt 回填，避免一次星标修改把旧备注顶到最新。
function backfillNoteUpdatedAt(item) {
  if (!item) return;
  if (String(item.note || '').trim() && !item.noteUpdatedAt && item.updatedAt) {
    item.noteUpdatedAt = String(item.updatedAt);
  }
}

// 串行化所有备注写入，避免备注失焦保存与标记切换同时读写同一个文件导致覆盖。
let notesWriteChain = Promise.resolve();
function queueNotesWrite(fn) {
  const run = notesWriteChain.then(fn, fn);
  notesWriteChain = run.catch((e) => { logger.error('notes', '备注写入任务异常', e); });
  return run;
}

/* 读取-修改-写回：只改目标条目的指定字段，其它字段原样保留。
 * 可选 baseNote / baseStar（桌面端保存时带上打开编辑器时看到的内容）：
 * 若磁盘上该字段已被插件/其他软件改过，则拒绝覆盖并返回 conflict + 最新内容。 */
function mutateNotes(projectPath, relPath, kindHint, patch) {
  return updateNotes(projectPath, (obj, exists) => mutateNotesIn(obj, exists, relPath, kindHint, patch));
}

function mutateNotesIn(obj, exists, relPath, kindHint, patch) {
  let item = null;
  for (const it of obj.items) {
    if (it && sameRelPath(it.relPath, relPath)) { item = it; break; }
  }
  if (patch.note != null && typeof patch.baseNote === 'string' && patch.force !== true) {
    const currentNote = item ? String(item.note || '') : '';
    if (currentNote !== patch.baseNote) {
      return {
        ok: false,
        conflict: true,
        field: 'note',
        error: '这条备注刚在别处被修改过',
        currentNote,
        currentUpdatedAt: item ? String(item.updatedAt || '') : ''
      };
    }
  }
  if (patch.star != null && typeof patch.baseStar === 'string' && patch.force !== true) {
    const currentStar = item ? String(item.star || '') : '';
    if (currentStar !== patch.baseStar) {
      return {
        ok: false,
        conflict: true,
        field: 'star',
        error: '这个工程的标记刚在别处被修改过',
        currentStar,
        currentUpdatedAt: item ? String(item.updatedAt || '') : ''
      };
    }
  }
  if (!item) {
    item = {
      relPath: relPath.replace(/\//g, '\\'),
      kind: kindHint || kindForRelPath(relPath),
      star: '',
      note: '',
      updatedAt: formatNow()
    };
    obj.items.push(item);
  }
  if (patch.relPath != null) item.relPath = String(patch.relPath).replace(/\//g, '\\');
  if (patch.star != null) item.star = patch.star;
  if (patch.appendNote != null) {
    const appended = quicknoteCore.appendQuickNote(item.note || '', patch.appendNote, quicknoteCore.NOTE_LIMIT);
    if (!appended.ok) return { ok: false, code: appended.code, error: appended.error };
    if (String(item.note || '') !== appended.note) {
      item.note = appended.note;
      item.noteUpdatedAt = formatNowSec();
    }
  } else if (patch.note != null) {
    const nextNote = String(patch.note);
    if (String(item.note || '') !== nextNote) {
      item.note = nextNote;
      if (nextNote.trim()) item.noteUpdatedAt = formatNowSec();
      else delete item.noteUpdatedAt;
    }
  }
  if (patch.kind != null) item.kind = String(patch.kind);
  backfillNoteUpdatedAt(item);
  item.updatedAt = formatNow();
  return { ok: true, item, created: !exists };
}

// 工程备忘.txt 写入失败的简述（面板 toast 用），完整错误由调用方记录日志。
function memoWriteErrorBrief(e) {
  const code = e && e.code ? String(e.code) : '';
  if (code === 'EISDIR' || code === 'EPERM' || code === 'EACCES' || code === 'EROFS') {
    return '目标文件不可写或被同名目录占用（' + code + '）';
  }
  if (code === 'EBUSY') return '文件正被其他程序占用（EBUSY）';
  if (code === 'ENOSPC') return '磁盘空间不足（ENOSPC）';
  return String((e && e.message) || e || '未知错误');
}

// 同步 工程备忘.txt（与三端插件写出的文本格式一致，供现有流程/用户查看）
function syncProjectMemo(projectPath) {
  try {
    const loaded = readNotesForWrite(projectPath);
    if (!loaded.ok) {
      return { ok: false, error: String(loaded.error || '读取 .project_notes.json 失败'), rawError: String(loaded.error || '') };
    }
    writeFileAtomic(path.join(projectPath, '工程备忘.txt'), quicknoteCore.buildMemoText(loaded.obj.items));
    return { ok: true };
  } catch (e) {
    logger.warn('notes', '写入工程备忘失败', e);
    const brief = memoWriteErrorBrief(e);
    return { ok: false, code: e && e.code ? String(e.code) : '', error: brief, rawError: String((e && e.message) || e || brief) };
  }
}

/* ------------------------------------------------------------------ */
/* 未保存新工程待迁移备注（存桌面端 userData，不写入任何项目目录）        */
/* ------------------------------------------------------------------ */

function pendingUnsavedNotesPath() {
  try { return path.join(app.getPath('userData'), 'pending_unsaved_notes.json'); } catch (e) { return ''; }
}

// 同一未保存文档以 host + docId 为稳定 key（docId 由插件在一次文档会话内生成并在保存后沿用）；
// 旧状态缺 docId 时退回 host + projectPath + title，不同未保存文档不会互相覆盖。
function pendingNoteStoreKey(host, docId, projectPath, title) {
  const h = quicknoteCore.normalizeHost(host) || String(host || '').trim().toLowerCase();
  const did = String(docId || '').trim();
  if (did) return h + '|doc|' + did;
  return h + '|fallback|' + quicknoteCore.normPathKey(projectPath || '') + '|' + String(title || '').trim();
}

function readPendingUnsavedStore() {
  const p = pendingUnsavedNotesPath();
  if (!p) return { version: 1, items: [] };
  const r = jsonStore.readJson(p, PENDING_STORE_OPTS);
  if (r.status !== 'ok') {
    if (r.status === 'corrupt') jsonStore.keepCorrupt(p, 'pending');
    return { version: 1, items: [] };
  }
  if (!Array.isArray(r.data.items)) r.data.items = [];
  return r.data;
}

/* 在锁内重读暂存备注并修改；fn 返回 {ok:false} 时放弃写入。 */
function updatePendingUnsavedStore(fn) {
  const p = pendingUnsavedNotesPath();
  if (!p) return { ok: false, error: '无法定位用户数据目录' };
  const res = jsonStore.updateJson(p, (store) => {
    store.version = 1;
    if (!Array.isArray(store.items)) store.items = [];
    const out = fn(store) || { ok: true };
    return out.ok ? { result: out } : { abort: out };
  }, PENDING_STORE_OPTS);
  return res.result || res;
}

function findPendingNoteItem(store, host, docId, projectPath, title) {
  if (!store || !Array.isArray(store.items)) return null;
  const h = quicknoteCore.normalizeHost(host);
  const did = String(docId || '').trim();
  if (did) {
    for (const it of store.items) {
      if (it && quicknoteCore.normalizeHost(it.host) === h && String(it.docId || '').trim() === did) return it;
    }
    return null;
  }
  const key = pendingNoteStoreKey(h, '', projectPath, title);
  for (const it of store.items) {
    if (it && pendingNoteStoreKey(it.host, it.docId, it.projectPath, it.title) === key) return it;
  }
  return null;
}

function appendPendingUnsavedNote(payload) {
  const p = payload || {};
  const host = quicknoteCore.normalizeHost(p.host);
  if (!host) return { ok: false, error: '宿主信息无效' };
  if (typeof p.note !== 'string') return { ok: false, error: '备注内容无效' };
  const docId = String(p.docId || '').trim();
  const title = String(p.title || '').trim() || '无标题项目';
  const projectPath = String(p.projectPath || '').trim();
  const projectName = String(p.projectName || '').trim();
  return updatePendingUnsavedStore((store) => appendPendingIn(store, p, host, docId, title, projectPath, projectName));
}

function appendPendingIn(store, p, host, docId, title, projectPath, projectName) {
  const key = pendingNoteStoreKey(host, docId, projectPath, title);
  let item = null;
  for (const it of store.items) {
    if (it && pendingNoteStoreKey(it.host, it.docId, it.projectPath, it.title) === key) { item = it; break; }
  }
  const existingNote = item ? String(item.note || '') : '';
  const appended = quicknoteCore.appendQuickNote(existingNote, p.note, quicknoteCore.NOTE_LIMIT);
  if (!appended.ok) return { ok: false, code: appended.code, error: appended.error };
  const now = formatNowSec();
  if (!item) {
    item = { host: host, docId: docId, title: title, projectPath: projectPath, projectName: projectName, note: '', updatedAt: formatNow() };
    store.items.push(item);
  }
  item.host = host;
  item.docId = docId;
  item.title = title;
  item.projectPath = projectPath;
  item.projectName = projectName;
  if (String(item.note || '') !== appended.note) {
    item.note = appended.note;
    item.noteUpdatedAt = now;
  }
  item.updatedAt = formatNow();
  return { ok: true, item: item };
}

function projectNoteAlreadyContains(projectPath, relPath, text) {
  const norm = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!norm) return true;
  const loaded = readNotesForWrite(projectPath);
  if (!loaded.ok) return false;
  for (const it of loaded.obj.items) {
    if (!it || !sameRelPath(it.relPath, relPath)) continue;
    const cur = String(it.note || '').replace(/\r\n?/g, '\n');
    if (cur === norm || cur.endsWith('\n' + norm)) return true;
  }
  return false;
}

let pendingMigrationInProgress = false;

/* 已保存状态携带同一 docId 时，把该未保存文档的待迁移备注并入对应工程备注（追加合并，保留原备注与星标），
 * 成功后移除待迁移记录；docId 不匹配/缺失时不猜测迁移，待迁移记录保留在 userData。 */
function migratePendingNotesForSavedStatus(effectiveStatus) {
  if (pendingMigrationInProgress) return null;
  if (!effectiveStatus || effectiveStatus.unsaved || !effectiveStatus.filePath) return null;
  const docId = String(effectiveStatus.docId || '').trim();
  if (!docId) return null;
  const host = quicknoteCore.normalizeHost(effectiveStatus.host);
  if (!host) return null;
  let store;
  try { store = readPendingUnsavedStore(); } catch (e) { logger.error('pending', '读取暂存备注失败', e); return null; }
  const matches = (store.items || []).filter(it => it && quicknoteCore.normalizeHost(it.host) === host && String(it.docId || '').trim() === docId);
  if (!matches.length) return null;
  pendingMigrationInProgress = true;
  try {
    const fileExists = (p) => {
      try { return fs.statSync(p).isFile(); } catch (e) { return false; }
    };
    if (!fileExists(effectiveStatus.filePath)) return null;
    const config = loadConfig();
    const projects = scanProjects(config.projectsRoot).map(p => ({ id: p.id, name: p.name, path: p.path }));
    const owner = quicknoteCore.findProjectForPath(projects, effectiveStatus.filePath);
    if (!owner) return null;
    const rel = quicknoteCore.relativeInProject(owner.path, effectiveStatus.filePath);
    if (!rel) return null;
    const kind = quicknoteKindForFileName(effectiveStatus.filePath) || '';
    let anyNote = false;
    for (const m of matches) {
      const text = String(m.note || '');
      if (!text.trim()) continue;
      if (projectNoteAlreadyContains(owner.path, rel, text)) { anyNote = true; continue; }
      const r = mutateNotes(owner.path, rel, kind, { appendNote: text });
      if (!r.ok) {
        logger.error('pending', '未保存新工程备注迁移失败', String(r.error || '未知错误'));
        return { migrated: false, error: String(r.error || '迁移失败'), projectPath: owner.path, relPath: rel };
      }
      anyNote = true;
    }
    const w = updatePendingUnsavedStore((cur) => {
      cur.items = cur.items.filter(it => !(it && quicknoteCore.normalizeHost(it.host) === host && String(it.docId || '').trim() === docId));
    });
    if (!w.ok) {
      logger.error('pending', '清除待迁移备注记录失败', String(w.error || ''));
    }
    if (anyNote) {
      try { syncProjectMemo(owner.path); } catch (e) { logger.warn('notes', '同步工程备忘失败', e); }
      try { sendNotesChanged(owner.path); } catch (e) { logger.warn('watch', '通知备注变更失败', e); }
      return { migrated: true, projectPath: owner.path, relPath: rel };
    }
    return { migrated: true, clearedOnly: true };
  } finally {
    pendingMigrationInProgress = false;
  }
}

/* ------------------------------------------------------------------ */
/* 工程改名（沿用 v2.2 命名规则）                                       */
/* ------------------------------------------------------------------ */

const ILLEGAL_NAME_RE = /[\\/:*?"<>|\u0000-\u001f]/;
const RESERVED_NAME_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

function expandTemplate(template, vars) {
  let out = String(template || '');
  if (!out) return '';
  const oVal = vars && vars.O ? String(vars.O) : '';
  out = out.split('{_O}').join(oVal ? '_' + oVal : '');
  Object.keys(vars || {}).forEach(k => {
    out = out.split('{' + k + '}').join(vars[k] == null ? '' : String(vars[k]));
  });
  return out;
}

// 与 v2.2 core/ProjectSpecCore.ps1 Get-DefaultFilePrefix 一致
function defaultFilePrefix(clientName, projectName) {
  const c = String(clientName || '').replace(/\s+/g, '').trim();
  let p = String(projectName || '').replace(/\s+/g, '').trim();
  if (!c && !p) return '';
  const cShort = c.length >= 4 ? c.slice(0, 2) : c;
  if (p.startsWith('企业') && p.length > 2) p = p.slice(2);
  return cShort + p;
}

function namingRuleFor(rules, key) {
  return (rules.namingRules || []).find(r => r && r.key === key) || null;
}

function renameRuleForFile(projectPath, relPath, kind) {
  const rules = loadRules();
  const inDraft = /(^|[\\/])00_测试草稿([\\/]|$)/.test(relPath);
  let key = 'CG_PROJ';
  if (kind === 'AE') key = 'AE_PROJ';
  else if (kind === 'PR') key = 'PR_PROJ';
  else if (kind === 'C4D' || kind === 'BL') key = 'CG_PROJ';
  const rule = namingRuleFor(rules, key);
  if (!rule) return { rule: null, template: '', ext: path.extname(relPath) };
  if (inDraft && rule.draftTemplate) {
    return { rule, template: rule.draftTemplate, ext: path.extname(relPath), draft: true };
  }
  return { rule, template: rule.template || '', ext: path.extname(relPath) };
}

/* 文件名解析统一由 quicknote-core 提供，主窗口改名与悬浮球显示共用同一口径。 */
function parseEngineeringName(stem, kind, opts) {
  return quicknoteCore.parseEngineeringName(stem, kind, opts);
}

function quicknoteKindForFileName(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (ext === '.aep') return 'AE';
  if (ext === '.c4d') return 'C4D';
  if (ext === '.blend') return 'BL';
  if (ext === '.prproj') return 'PR';
  return '';
}

function prefixForProject(projectPath) {
  const meta = readJsonSafe(path.join(projectPath, '.project_spec.json'));
  if (meta && meta.filePrefix) return String(meta.filePrefix).trim();
  const parsed = parseProjectFolder(path.basename(projectPath));
  if (parsed) {
    const p = defaultFilePrefix(parsed.client, parsed.name);
    if (p) return p;
  }
  return path.basename(projectPath);
}

function projectPrefixCandidates(projectPath) {
  const meta = readJsonSafe(path.join(projectPath, '.project_spec.json')) || {};
  const out = [];
  const push = (v) => {
    const s = String(v == null ? '' : v).trim();
    if (s && out.indexOf(s) < 0) out.push(s);
  };
  push(meta.filePrefix);
  push(prefixForProject(projectPath));
  push(meta.clientName);
  push(meta.projectName);
  return out;
}

function todayStr() {
  const d = new Date();
  return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate());
}

/* 计算改名方案；newContent 为 null 时返回解析出的当前名称，供界面初始化。 */
function computeRenamePlan(projectPath, relPath, newContent) {
  const chk = assertProjectPath(projectPath);
  if (!chk.ok) return chk;
  const project = chk.project;
  const oldPath = resolveFileInProject(project, relPath);
  if (!oldPath) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
  let st = null;
  try { st = fs.statSync(oldPath); } catch (e) { return { ok: false, error: '工程文件不存在，可能已被移动或删除' }; }
  if (!st.isFile()) return { ok: false, error: '目标不是工程文件' };

  const fileName = path.basename(oldPath);
  const stem = fileName.slice(0, fileName.length - path.extname(fileName).length);
  const kind = kindForRelPath(relPath);
  const pick = renameRuleForFile(project, relPath, kind);
  const parsed = parseEngineeringName(stem, kind, { draft: pick.draft });
  const initContent = parsed.matched ? parsed.content : parsed.content;

  if (newContent == null) {
    return {
      ok: true,
      init: true,
      content: initContent,
      fileName: fileName,
      previewName: fileName,
      previewPath: oldPath,
      ruleKey: pick.rule ? pick.rule.key : '',
      ruleLabel: pick.rule ? pick.rule.label : '',
      draft: !!pick.draft,
      warnings: parsed.matched ? [] : ['当前文件名不符合 v2.2 命名模板，保存时将按规则重建文件名']
    };
  }

  const content = String(newContent).trim();
  if (!content) return { ok: false, error: '工程名不能为空' };
  if (ILLEGAL_NAME_RE.test(content)) {
    const bad = Array.from(new Set(content.match(new RegExp(ILLEGAL_NAME_RE.source, 'g')) || []));
    return { ok: false, error: '工程名包含非法字符：' + bad.join(' ') };
  }
  if (content.length > 120) return { ok: false, error: '工程名过长（最多 120 个字符）' };

  // 工程命名模式：简洁（默认）生成 内容名_MMDD[_序号]，绝不覆盖已有文件；标准模式完全沿用下方模板逻辑。
  const namingMode = namingCore.normalizeNamingMode(loadConfig().namingModeEngineering);
  if (namingMode === 'simple') {
    const simpleParsed = namingCore.parseSimpleName(stem);
    const targetContent = namingCore.simpleContentName(content, projectPrefixCandidates(project), content);
    if (!targetContent) return { ok: false, error: '工程名不能为空' };
    if (simpleParsed && targetContent === simpleParsed.content) {
      return { ok: false, error: '新文件名与当前文件名一致', unchanged: true, previewName: fileName, content: targetContent };
    }
    const mmdd = simpleParsed ? simpleParsed.mmdd : namingCore.getTodayMmdd();
    const dir = path.dirname(oldPath);
    const target = namingCore.resolveSimpleTargetInDir(dir, targetContent, mmdd, pick.ext, oldPath);
    const newName = target.fileName;
    const newPath = target.fullPath;
    if (!isInsideOrEqual(project, newPath)) return { ok: false, error: '拒绝越界操作：目标路径不在项目目录内' };
    if (newPath.toLowerCase() === oldPath.toLowerCase()) {
      return { ok: false, error: '新文件名与当前文件名一致', unchanged: true, previewName: newName, content: targetContent };
    }
    if (fs.existsSync(newPath)) {
      return { ok: false, error: '同名文件已存在：' + newName, conflict: true, previewName: newName, content: targetContent };
    }
    const lockedSimple = probeWriteLock(oldPath);
    if (lockedSimple) return { ok: false, error: lockedSimple, previewName: newName, content: targetContent };
    return {
      ok: true,
      content: targetContent,
      fileName: fileName,
      previewName: newName,
      previewPath: newPath,
      ruleKey: pick.rule ? pick.rule.key : '',
      ruleLabel: pick.rule ? pick.rule.label : '',
      draft: !!pick.draft,
      namingMode: 'simple',
      warnings: []
    };
  }

  let newStem;
  const templateMatched = parsed.matched && !parsed.simple;
  if (templateMatched && pick.template) {
    // 只替换 O 段，避免改动版本 / 日期 / 署名等其它字段；
    // 原文件名没有 O 段时，补上下划线再接新工程名。
    const anchor = parsed.content ? content : '_' + content;
    newStem = stem.slice(0, parsed.contentStart) + anchor + stem.slice(parsed.contentEnd);
  } else {
    const meta = readJsonSafe(path.join(project, '.project_spec.json')) || {};
    const cfg = loadConfig();
    const prefix = parsed.prefix || prefixForProject(project);
    const version = parsed.version || 'V01';
    const author = parsed.author || meta.defaultAuthor || cfg.defaultAuthor || '未署名';
    const date = parsed.date || todayStr();
    const vars = {
      P: prefix,
      O: content,
      V: version,
      D: date,
      A: author,
      R: cfg.defaultResolution || '1080p',
      SEQ: parsed.seq || '01'
    };
    newStem = expandTemplate(pick.template || '{P}_AE_{O}_{V}_{A}', vars);
  }

  if (!newStem) return { ok: false, error: '无法按命名规则生成文件名' };
  if (/[. ]$/.test(newStem)) return { ok: false, error: '文件名不能以空格或句点结尾' };
  if (RESERVED_NAME_RE.test(newStem)) return { ok: false, error: '文件名是 Windows 保留名，请换一个工程名' };
  const newName = newStem + pick.ext;
  const newPath = path.join(path.dirname(oldPath), newName);

  if (!isInsideOrEqual(project, newPath)) return { ok: false, error: '拒绝越界操作：目标路径不在项目目录内' };
  if (newPath.toLowerCase() === oldPath.toLowerCase()) {
    return { ok: false, error: '新文件名与当前文件名一致', unchanged: true, previewName: newName, content };
  }
  if (fs.existsSync(newPath)) {
    return { ok: false, error: '同名文件已存在：' + newName, conflict: true, previewName: newName, content };
  }
  const locked = probeWriteLock(oldPath);
  if (locked) return { ok: false, error: locked, previewName: newName, content };

  return {
    ok: true,
    content,
    fileName: fileName,
    previewName: newName,
    previewPath: newPath,
    ruleKey: pick.rule ? pick.rule.key : '',
    ruleLabel: pick.rule ? pick.rule.label : '',
    draft: !!pick.draft,
    namingMode: 'standard',
    warnings: templateMatched ? [] : ['当前文件名不符合 v2.2 命名模板，将按规则重建']
  };
}

function probeWriteLock(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r+');
    fs.closeSync(fd);
    return '';
  } catch (e) {
    const code = e && e.code;
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      return '工程文件可能正被其他程序占用或没有写入权限（' + code + '），请关闭后重试';
    }
    return '无法检查文件写入权限：' + (e && e.message || e);
  }
}

function kindForRelPath(relPath) {
  const ext = path.extname(String(relPath || '')).toLowerCase();
  if (ext === '.aep' || ext === '.aepx') return 'AE';
  if (ext === '.prproj') return 'PR';
  if (ext === '.blend') return 'BL';
  return 'C4D';
}

/* ------------------------------------------------------------------ */
/* 工程扫描                                                            */
/* ------------------------------------------------------------------ */

// 排除自动保存与备份目录
const EXCLUDE_RE = /(Adobe Premiere Pro Auto-Save|Adobe Premiere Pro Audio Previews|Adobe After Effects 自动保存|Adobe After Effects Auto-Save|02_工程缓存|03_工程备份|04_工程缓存|05_工程备份|备份)([\\/]|$)/i;

function kindForExt(ext, group) {
  if (group === 'PR') return 'PR';
  if (group === 'AE') return 'AE';
  return ext === '.blend' ? 'BL' : 'C4D';
}

function scanEngineering(projectPath, rules, notesMap) {
  const rows = [];
  const groups = [
    { group: 'PR', dir: rules.scanRoots.PR.dir, exts: rules.scanRoots.PR.exts },
    { group: 'AE', dir: rules.scanRoots.AE.dir, exts: rules.scanRoots.AE.exts },
    { group: 'CG', dir: rules.scanRoots.CG.dir, exts: rules.scanRoots.CG.exts }
  ];
  for (const g of groups) {
    const scanDir = path.join(projectPath, g.dir);
    if (!fs.existsSync(scanDir)) continue;
    walk(scanDir, g, projectPath, rules, notesMap, rows);
  }
  return rows;
}

function walk(dir, g, projectPath, rules, notesMap, rows) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const rel = relPath(projectPath, full);
      if (EXCLUDE_RE.test(rel + path.sep)) continue;
      walk(full, g, projectPath, rules, notesMap, rows);
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (!g.exts.includes(ext)) continue;
    const rel = relPath(projectPath, full);
    if (EXCLUDE_RE.test(rel)) continue;
    const noteMeta = notesMap.get(rel.toLowerCase());
    const isDraft = rel.split(/[\\/]/).includes(rules.draftFolderName);
    // 有备注条目时以条目为准（空 star 表示用户主动清除标记），没有条目时草稿目录默认“测试”
    const mark = noteMeta ? noteMeta.star : (isDraft ? 'test' : '');
    let stat = null;
    try { stat = fs.statSync(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      dir: g.dir,
      kind: kindForExt(ext, g.group),
      mark: mark,
      note: noteMeta ? noteMeta.note : '',
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
  }
}

/* RC39 复核 P2-4：悬浮球「全部项目」快捷打开的异步分片扫描。
 * 与 scanProjects / readNotes / scanEngineering 保持相同口径（分类穿透、浅层编号优先、
 * 排除目录、草稿默认标记、产物字段/排序），但全部走 fs.promises 并在目录/文件之间
 * 让出事件循环，避免大工程或网络盘上的同步 statSync 卡住主进程。 */
const ALL_ENG_CACHE_TTL_MS = 5000;
let allEngineeringCache = { at: 0, root: '', rows: null, scanId: 0 };
let allEngineeringScan = null;
let allEngineeringScanSeq = 0;
const allEngineeringStats = {
  scans: 0, cacheHits: 0, staleHits: 0, bgRefreshes: 0, invalidations: 0,
  yields: 0, lastScanMs: 0, lastRows: 0,
  cacheRows: 0, cacheAt: 0, scanId: 0, scanning: false
};
try { global.__pstAllEngStats = allEngineeringStats; } catch (e) {}

function refreshAllEngineeringStatsView() {
  allEngineeringStats.cacheRows = allEngineeringCache.rows ? allEngineeringCache.rows.length : 0;
  allEngineeringStats.cacheAt = allEngineeringCache.at;
  allEngineeringStats.scanId = allEngineeringCache.scanId || 0;
  allEngineeringStats.scanning = !!allEngineeringScan;
}

/* 备注变化（桌面端写入笔记 / 星标 / watcher 检测到外部修改）后让缓存失效，
 * 下次打开「全部项目」重新扫描而不是继续用旧标记。 */
function invalidateAllEngineeringCache() {
  allEngineeringCache.rows = null;
  allEngineeringCache.at = 0;
  allEngineeringCache.root = '';
  allEngineeringStats.invalidations += 1;
  refreshAllEngineeringStatsView();
}

function parseNotesData(data) {
  const items = (data && Array.isArray(data.items)) ? data.items : [];
  const map = new Map();
  for (const it of items) {
    if (!it || !it.relPath) continue;
    const key = it.relPath.replace(/\//g, path.sep).replace(/^[\\/]+/, '').toLowerCase();
    map.set(key, {
      star: it.star === 'main' || it.star === 'key' || it.star === 'test' ? it.star : '',
      note: String(it.note || ''),
      kind: it.kind || ''
    });
  }
  return { items, map };
}

async function readJsonSafeAsync(filePath) {
  try {
    const raw = await fs.promises.readFile(filePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    try {
      return JSON.parse(text);
    } catch (e) {
      const repaired = text.replace(/\\([^"\\/bfnrtu])/g, '\\\\$1');
      return JSON.parse(repaired);
    }
  } catch (e) {
    return null;
  }
}

async function readNotesAsync(projectPath, tick) {
  const data = await readJsonSafeAsync(path.join(projectPath, '.project_notes.json'));
  if (tick) await tick();
  return parseNotesData(data);
}

async function scanProjectsAsync(root, tick) {
  const out = [];
  if (!root) return out;
  let rootStat = null;
  try { rootStat = await fs.promises.stat(root); } catch (e) { rootStat = null; }
  if (tick) await tick();
  if (!rootStat || !rootStat.isDirectory()) return out;
  const seenIds = new Set();
  const walkAsync = async (dir, depth) => {
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { entries = []; }
    if (tick) await tick();
    const subDirs = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const full = path.join(dir, ent.name);
      const parsed = parseProjectFolder(ent.name);
      if (!parsed) {
        if (depth < PROJECT_SCAN_MAX_DEPTH && !PROJECT_SCAN_SKIP_RE.test(ent.name)) subDirs.push(full);
        continue;
      }
      if (seenIds.has(parsed.id)) continue;
      seenIds.add(parsed.id);
      let meta = null;
      try { meta = await readJsonSafeAsync(path.join(full, '.project_spec.json')); } catch (e) { meta = null; }
      const notes = await readNotesAsync(full, tick);
      let dirMtimeMs = 0;
      let hasNotes = false;
      try { const st = await fs.promises.stat(full); dirMtimeMs = st.mtimeMs; } catch (e) {}
      try { const ns = await fs.promises.stat(path.join(full, '.project_notes.json')); hasNotes = !!ns; } catch (e) {}
      out.push({
        id: parsed.id,
        date: parsed.date,
        client: parsed.client,
        name: parsed.name,
        fullName: parsed.fullName,
        path: full,
        meta,
        dirMtimeMs,
        notesCount: notes.items.length,
        hasNotes
      });
      if (tick) await tick();
    }
    for (const sub of subDirs) await walkAsync(sub, depth + 1);
  };
  await walkAsync(root, 0);
  out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return out;
}

async function walkEngineeringAsync(dir, g, projectPath, rules, notesMap, rows, state) {
  let entries = [];
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  state.yieldsLeft = Math.max(0, (state.yieldsLeft || 0) - 1);
  if (state.yieldsLeft <= 0) {
    await state.tick();
    state.yieldsLeft = 24;
  }
  const subDirs = [];
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const rel = relPath(projectPath, full);
      if (EXCLUDE_RE.test(rel + path.sep)) continue;
      subDirs.push(full);
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (!g.exts.includes(ext)) continue;
    const rel = relPath(projectPath, full);
    if (EXCLUDE_RE.test(rel)) continue;
    const noteMeta = notesMap.get(rel.toLowerCase());
    const isDraft = rel.split(/[\\/]/).includes(rules.draftFolderName);
    const mark = noteMeta ? noteMeta.star : (isDraft ? 'test' : '');
    let stat = null;
    try { stat = await fs.promises.stat(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      dir: g.dir,
      kind: kindForExt(ext, g.group),
      mark: mark,
      note: noteMeta ? noteMeta.note : '',
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
    state.files += 1;
    if (state.files % 24 === 0) {
      await state.tick();
      state.yieldsLeft = 24;
    }
  }
  for (const sub of subDirs) await walkEngineeringAsync(sub, g, projectPath, rules, notesMap, rows, state);
}

async function scanEngineeringAsync(projectPath, rules, notesMap, tick) {
  const rows = [];
  const groups = [
    { group: 'PR', dir: rules.scanRoots.PR.dir, exts: rules.scanRoots.PR.exts },
    { group: 'AE', dir: rules.scanRoots.AE.dir, exts: rules.scanRoots.AE.exts },
    { group: 'CG', dir: rules.scanRoots.CG.dir, exts: rules.scanRoots.CG.exts }
  ];
  const state = { files: 0, yieldsLeft: 24, tick };
  for (const g of groups) {
    const scanDir = path.join(projectPath, g.dir);
    let st = null;
    try { st = await fs.promises.stat(scanDir); } catch (e) { st = null; }
    if (!st || !st.isDirectory()) continue;
    await walkEngineeringAsync(scanDir, g, projectPath, rules, notesMap, rows, state);
    await tick();
  }
  return rows;
}

async function runAllEngineeringScan(root, rules) {
  const scanId = ++allEngineeringScanSeq;
  const t0 = Date.now();
  const tick = async () => {
    allEngineeringStats.yields += 1;
    await new Promise((resolve) => setImmediate(resolve));
  };
  const projects = await scanProjectsAsync(root, tick);
  const rows = [];
  const nowMs = t0;
  for (const p of projects) {
    try {
      const notes = await readNotesAsync(p.path, tick);
      const eng = await scanEngineeringAsync(p.path, rules, notes.map, tick);
      for (const e of eng) {
        const fileName = e.name;
        const kind = e.kind;
        const mtimeRaw = Number(e.mtime);
        const mtimeMs = Number.isFinite(mtimeRaw) && mtimeRaw > 0 ? mtimeRaw : 0;
        rows.push({
          projectId: p.id,
          projectName: p.name,
          projectFullName: p.fullName || '',
          projectPath: p.path,
          relPath: e.relPath,
          fileName: fileName,
          fullPath: e.fullPath,
          kind: kind,
          mark: e.mark || '',
          displayName: quicknoteCore.engineeringDisplayName(fileName, kind),
          mtimeMs: mtimeMs,
          mtimeLabel: mtimeMs > 0 ? quicknoteCore.formatTimeLabel(mtimeMs, nowMs) : ''
        });
      }
    } catch (e) {}
    await tick();
  }
  rows.sort((a, b) => {
    const d = (b.mtimeMs || 0) - (a.mtimeMs || 0);
    if (d) return d;
    return String(a.fileName || '').localeCompare(String(b.fileName || ''), 'zh-CN');
  });
  const at = Date.now();
  allEngineeringCache = { at: at, root: root, rows: rows, scanId: scanId };
  allEngineeringStats.scans += 1;
  allEngineeringStats.lastScanMs = at - t0;
  allEngineeringStats.lastRows = rows.length;
  refreshAllEngineeringStatsView();
  try {
    /* RC46：球 / 面板拆成两个窗口后，两窗口各自的渲染层都要收到全部工程扫描更新（面板「全部项目」列表重载）。 */
    const qwinList = [];
    if (quicknoteBall && typeof quicknoteBall.getBallWindow === 'function') qwinList.push(quicknoteBall.getBallWindow());
    if (quicknoteBall && typeof quicknoteBall.getPanelWindow === 'function') qwinList.push(quicknoteBall.getPanelWindow());
    for (const qw of qwinList) {
      if (qw && !qw.isDestroyed()) {
        qw.webContents.send('quicknote:allEngineeringUpdated', { at: at, scanId: scanId, rowsCount: rows.length });
      }
    }
  } catch (e) {}
  return { rows: rows, at: at, scanId: scanId, ms: at - t0 };
}

function startAllEngineeringScan(root, rules) {
  const p = runAllEngineeringScan(root, rules).catch((e) => ({ error: String((e && e.message) || e) })).then((r) => {
    if (allEngineeringScan === p) {
      allEngineeringScan = null;
      refreshAllEngineeringStatsView();
    }
    return r;
  });
  allEngineeringScan = p;
  refreshAllEngineeringStatsView();
  return p;
}

/* ------------------------------------------------------------------ */
/* 产出（视频成片）扫描                                                */
/* ------------------------------------------------------------------ */

const MEDIA_EXTS = ['.mp4', '.mov', '.avi', '.mkv', '.mxf', '.wmv'];
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const OUTPUT_EXTS = MEDIA_EXTS.concat(IMAGE_EXTS);
// RC39 Step 4：最近产出汇总额外覆盖音频文件（详情页产出列表口径不变）
const RECENT_OUTPUT_AUDIO_EXTS = ['.wav', '.mp3', '.aac', '.m4a', '.flac', '.ogg', '.aif', '.aiff'];
const RECENT_OUTPUT_EXTS = OUTPUT_EXTS.concat(RECENT_OUTPUT_AUDIO_EXTS);

function useForOutput(rel) {
  const lower = rel.toLowerCase();
  if (/04_POSTER|封面/.test(rel) || IMAGE_EXTS.includes(path.extname(rel).toLowerCase())) return '封面截图';
  if (/渲染输出/.test(rel)) {
    if (/01_测试小样|测试小样|测试/.test(rel)) return 'AE 小样';
    return '交付同事';
  }
  if (/02_REVIEW|审片/.test(rel)) return '审片';
  if (/03_FINAL|最终交付/.test(rel)) return '最终交付';
  if (/01_DRAFT|草稿/.test(rel)) return '草稿';
  return '成片';
}

/* 产出分类（RC4）：DRAFT 草稿 / REVIEW 审片 / FINAL 最终交付 / POSTER 封面。
 * 无法明确归类的成片按草稿处理，保证四个标签覆盖全部产出。 */
function categoryForOutput(rel) {
  if (/04_POSTER|封面/.test(rel) || IMAGE_EXTS.includes(path.extname(rel).toLowerCase())) return 'POSTER';
  if (/03_FINAL|最终交付/.test(rel)) return 'FINAL';
  if (/02_REVIEW|审片/.test(rel)) return 'REVIEW';
  if (/06_AE渲染输出/.test(rel) && !/01_测试小样|测试小样|测试/.test(rel)) return 'FINAL';
  return 'DRAFT';
}

function scanOutputs(projectPath, rules) {
  const roots = [
    path.join(projectPath, '06_EXPORT输出成片'),
    path.join(projectPath, '03_AE合成工程', '06_AE渲染输出')
  ];
  const rows = [];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    walkMedia(r, projectPath, rows);
  }
  return rows;
}

function walkMedia(dir, projectPath, rows) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) { walkMedia(full, projectPath, rows); continue; }
    const ext = path.extname(ent.name).toLowerCase();
    if (!OUTPUT_EXTS.includes(ext)) continue;
    const rel = relPath(projectPath, full);
    let stat = null;
    try { stat = fs.statSync(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      relDir: path.dirname(rel),
      ext: ext.replace('.', '').toUpperCase(),
      category: categoryForOutput(rel),
      use: useForOutput(rel),
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
  }
}

/* ------------------------------------------------------------------ */
/* 结构（标准目录）扫描                                                */
/* ------------------------------------------------------------------ */

function topLevelDirs(rules) {
  const seen = new Set();
  const out = [];
  for (const f of rules.folders) {
    const top = f.split(/[\\/]/)[0];
    if (!top || seen.has(top)) continue;
    seen.add(top);
    out.push(top);
  }
  return out;
}

function countFiles(dir) {
  let count = 0, size = 0;
  (function walk(d) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) { walk(full); continue; }
      count++;
      try { size += fs.statSync(full).size; } catch (e) {}
    }
  })(dir);
  return { count, size };
}

function scanStructure(projectPath, rules) {
  const tops = topLevelDirs(rules);
  return tops.map(name => {
    const full = path.join(projectPath, name);
    const exists = fs.existsSync(full);
    let count = 0, size = 0;
    if (exists) {
      const r = countFiles(full);
      count = r.count;
      size = r.size;
    }
    let status = 'missing';
    if (exists) status = count > 0 ? 'ok' : 'empty';
    return { name, path: full, exists, count, size, sizeLabel: formatSize(size), status };
  });
}

/* 卡片只需要「存在 / 缺失」：按设计稿「结构 8/8」统计标准目录是否齐全，
   只做 8 次 stat，不做递归计数，避免每次列表刷新重复扫盘。 */
function scanStructureStatus(projectPath, rules) {
  return topLevelDirs(rules).map(name => {
    try { return fs.statSync(path.join(projectPath, name)).isDirectory() ? 'ok' : 'missing'; }
    catch (e) { return 'missing'; }
  });
}

/* ------------------------------------------------------------------ */
/* RC39 P0：详情页结构统计异步化                                        */
/* ------------------------------------------------------------------ */
/* 详情首屏不再同步递归统计 8 个标准目录（P043 的 CG 目录 2.7 万文件时单次
   countFiles 会占住主进程约 1.2s，页签点击 / 输入 / IPC 全部排队）。
   首屏只做 8 次 stat：缺失 / 非目录立即有结果；目录计数用 fs.promises 在后台
   计算，完成后经 IPC（detail:structure）推给渲染层更新当前结构视图。
   缓存与失效：
   - 以标准目录绝对路径（小写）为键，签名 = 目录自身 mtime / ctime / size；
     签名变化（顶层增删子项）→ 首屏先显示“统计中”，异步重算后补齐；
   - 仅子目录内文件变化时顶层目录签名可能不变：TTL 过期后先展示缓存值，
     同时后台复核，计数 / 大小有变化才推送更新（stale-while-revalidate）；
   - 主进程自身改动项目文件后（如工程改名）主动失效对应项目缓存。 */
const STRUCTURE_COUNT_TTL_MS = 10000;
const structureCountCache = new Map(); // 标准目录绝对路径(小写) → { sig, count, size, at }
const structureJobs = new Map();       // 项目路径(小写) → 正在执行的统计 Promise（同项目合并）
const structureRerun = new Set();       // 任务在飞期间又收到新请求的项目（结束后补跑一次，避免漏掉新 pending 目录）
const structureRetryCounts = new Map(); // 项目路径(小写) → 已重试次数（仅兜底统计期间目录才出现的情况）
let structureUpdateSeq = 0;            // 推送序号：渲染层据此避免旧详情响应覆盖更新的结构

function structureStatSig(st) {
  return Math.round(st.mtimeMs) + ':' + Math.round(st.ctimeMs) + ':' + st.size;
}

function structureCountEntry(name, full, count, size) {
  return { name, path: full, exists: true, count, size, sizeLabel: formatSize(size), status: count > 0 ? 'ok' : 'empty' };
}

function structureMissingEntry(name, full) {
  return { name, path: full, exists: false, count: 0, size: 0, sizeLabel: formatSize(0), status: 'missing' };
}

function structurePendingEntry(name, full) {
  // count / size 尚未知：不用 0 冒充结果，渲染层据此显示“统计中”
  return { name, path: full, exists: true, count: null, size: null, sizeLabel: '', status: 'pending', pending: true };
}

/* 轻量快照：只 stat 标准目录本身，不递归。返回首屏结构 + 需要异步统计 / 复核的目录。 */
function buildStructureSnapshot(projectPath, rules) {
  const now = Date.now();
  const structure = [];
  const tasks = [];
  for (const name of topLevelDirs(rules)) {
    const full = path.join(projectPath, name);
    let st = null;
    try { st = fs.statSync(full); } catch (e) { st = null; }
    if (!st) { structure.push(structureMissingEntry(name, full)); continue; }
    if (!st.isDirectory()) {
      // 与旧 scanStructure 一致：同名文件存在但不是目录 → countFiles 读不到内容 → 空
      structure.push(structureCountEntry(name, full, 0, 0));
      continue;
    }
    const sig = structureStatSig(st);
    const cached = structureCountCache.get(full.toLowerCase());
    if (cached && cached.sig === sig) {
      structure.push(structureCountEntry(name, full, cached.count, cached.size));
      if (now - cached.at >= STRUCTURE_COUNT_TTL_MS) tasks.push({ name, full, sig, revalidate: true });
      continue;
    }
    structure.push(structurePendingEntry(name, full));
    tasks.push({ name, full, sig, revalidate: false });
  }
  return { structure, tasks, pending: structure.some(s => s.pending === true) };
}

/* 异步递归计数：结果口径与 countFiles 完全一致（目录不计；其他条目计 1，stat 失败也计数但不计大小）。 */
async function countFilesAsync(dir) {
  let count = 0, size = 0;
  async function walk(d) {
    let entries;
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return; }
    const subdirs = [];
    const files = [];
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) subdirs.push(full);
      else files.push(full);
    }
    if (files.length) {
      count += files.length;
      // 有界并发：每批最多 64 个 stat，避免一次塞满 libuv 线程池影响其他异步 I/O
      for (let i = 0; i < files.length; i += 64) {
        const batch = files.slice(i, i + 64);
        const sts = await Promise.all(batch.map(f => fs.promises.stat(f).catch(() => null)));
        for (const st of sts) if (st) size += st.size;
      }
    }
    for (const sd of subdirs) await walk(sd);
  }
  await walk(dir);
  return { count, size };
}

function invalidateStructureCounts(projectPath) {
  const root = projectPath ? path.resolve(String(projectPath)).toLowerCase() : '';
  if (!root) return;
  const prefix = root + path.sep;
  for (const k of Array.from(structureCountCache.keys())) {
    if (k.startsWith(prefix)) structureCountCache.delete(k);
  }
}

function pushStructureUpdate(projectPath, structure) {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.webContents || mainWindow.webContents.isDestroyed()) return;
    mainWindow.webContents.send('detail:structure', {
      projectPath,
      seq: ++structureUpdateSeq,
      structure,
      structurePending: structure.some(s => s.pending === true),
      dirsOk: structure.filter(s => s.status === 'ok').length,
      dirsPresent: structure.filter(s => s.exists).length,
      dirsTotal: structure.length,
      dirsMissing: structure.filter(s => s.status === 'missing').length
    });
  } catch (e) {}
}

function ensureStructureRefresh(projectPath, rules, tasks) {
  if (!tasks || !tasks.length) return;
  const key = path.resolve(projectPath).toLowerCase();
  if (structureJobs.has(key)) { structureRerun.add(key); return; }
  const job = (async () => {
    const computed = new Map(); // 标准目录绝对路径(小写) → { count, size }
    let resolvedPending = false;
    let changed = false;
    await Promise.all(tasks.map(async (t) => {
      if (!t.revalidate) resolvedPending = true;
      const cacheKey = t.full.toLowerCase();
      const prev = structureCountCache.get(cacheKey);
      let outcome = null, usedSig = '', lastSig = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        let st1 = null;
        try { st1 = fs.statSync(t.full); } catch (e) { st1 = null; }
        if (!st1 || !st1.isDirectory()) break;
        const sig1 = structureStatSig(st1);
        lastSig = sig1;
        const r = await countFilesAsync(t.full);
        let st2 = null;
        try { st2 = fs.statSync(t.full); } catch (e) { st2 = null; }
        outcome = r;
        if (st2 && st2.isDirectory() && structureStatSig(st2) === sig1) { usedSig = sig1; break; }
        // 扫描期间目录仍在变化：重试，避免把混合结果当作稳定缓存
      }
      if (!outcome) return;
      structureCountCache.set(cacheKey, { sig: usedSig || lastSig, count: outcome.count, size: outcome.size, at: Date.now() });
      computed.set(cacheKey, outcome);
      if (t.revalidate && (!prev || prev.count !== outcome.count || prev.size !== outcome.size)) changed = true;
    }));
    if (!resolvedPending && !changed) return;
    // 以当前目录状态 + 本次结果 / 缓存 重组最终结构（字段与旧 scanStructure 完全一致）
    const finalStructure = topLevelDirs(rules).map(name => {
      const full = path.join(projectPath, name);
      let st = null;
      try { st = fs.statSync(full); } catch (e) { st = null; }
      if (!st) return structureMissingEntry(name, full);
      if (!st.isDirectory()) return structureCountEntry(name, full, 0, 0);
      const ck = full.toLowerCase();
      const c = structureCountCache.get(ck);
      if (c && c.sig === structureStatSig(st)) return structureCountEntry(name, full, c.count, c.size);
      const r = computed.get(ck);
      if (r) return structureCountEntry(name, full, r.count, r.size);
      return structurePendingEntry(name, full);
    });
    pushStructureUpdate(projectPath, finalStructure);
    if (finalStructure.some(s => s.pending === true)) {
      // 统计期间该目录才被创建 / 改动导致本次未覆盖：有限次延迟补算，避免一只停在“统计中”
      const retries = structureRetryCounts.get(key) || 0;
      if (retries < 2) {
        structureRetryCounts.set(key, retries + 1);
        setTimeout(() => {
          try {
            const snap = buildStructureSnapshot(projectPath, rules);
            if (snap.tasks.length) ensureStructureRefresh(projectPath, rules, snap.tasks);
          } catch (e) {}
        }, 250);
      }
    } else {
      structureRetryCounts.delete(key);
    }
  })();
  structureJobs.set(key, job);
  job.catch(() => {}).then(() => {
    if (structureJobs.get(key) !== job) return;
    structureJobs.delete(key);
    if (!structureRerun.delete(key)) return;
    try {
      const snap = buildStructureSnapshot(projectPath, rules);
      if (snap.tasks && snap.tasks.length) ensureStructureRefresh(projectPath, rules, snap.tasks);
    } catch (e) {}
  });
}

/* ------------------------------------------------------------------ */
/* 时间分组                                                            */
/* ------------------------------------------------------------------ */

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfWeek(d) {
  const x = startOfDay(d);
  const day = (x.getDay() + 6) % 7; // 周一=0
  x.setDate(x.getDate() - day);
  return x;
}

function groupKey(mtimeMs, now) {
  const today = startOfDay(now).getTime();
  const m = new Date(mtimeMs);
  const mday = startOfDay(m).getTime();
  if (mday >= today) return 'today';
  if (mday >= today - 86400000) return 'yesterday';
  if (mday >= startOfWeek(now).getTime()) return 'week';
  return 'older';
}

/* 相对时间：今天 / 昨天附具体时分（今天 14:32 / 昨天 09:18）；超过两天显示具体日期
   （同年 月-日 时:分，跨年 年-月-日）。今天/昨天按本地自然日判定，与 groupKey 分组
   同一判定基准。无效时间（0 / 非有限值）统一显示 —。 */
function fmtRelative(mtimeMs, now) {
  const n = now == null ? Date.now() : now;
  const t = Number(mtimeMs);
  if (!isFinite(t) || t <= 0) return '—';
  const d = new Date(t);
  const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const today = startOfDay(n).getTime();
  const mday = startOfDay(d).getTime();
  if (mday >= today) return '今天 ' + hm;
  if (mday >= today - 86400000) return '昨天 ' + hm;
  if (d.getFullYear() === new Date(n).getFullYear()) {
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
  }
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function fmtFull(mtimeMs) {
  const d = new Date(mtimeMs);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/* ------------------------------------------------------------------ */
/* 组装完整状态                                                        */
/* ------------------------------------------------------------------ */

const GROUP_META = [
  { key: 'today', title: '今天' },
  { key: 'yesterday', title: '昨天' },
  { key: 'week', title: '本周' },
  { key: 'older', title: '更早' }
];

function buildState() {
  const config = loadConfig();
  const rules = loadRules();
  const now = Date.now();

  const projects = scanProjects(config.projectsRoot);

  // 每个项目扫描工程文件
  const projectIdToInfo = new Map();
  const recentItems = [];
  for (const p of projects) {
    if (!isTestMode() || (testWriteRoot() && isInsideOrEqual(testWriteRoot(), p.path))) notesGuard.observe(p.path);
    const notes = readNotes(p.path);
    const eng = scanEngineering(p.path, rules, notes.map);
    // 记录产出与结构统计
    p.count = eng.length;
    // 空项目没有工程文件时，用项目文件夹自身的 mtime 参与分组与显示，
    // 否则新建项目会被归到「更早」并显示「—」。
    p.modified = eng.length ? Math.max(...eng.map(e => e.mtime)) : (p.dirMtimeMs || 0);
    p.mtimeLabel = p.modified ? fmtFull(p.modified) : '';
    p.mtimeRel = p.modified ? fmtRelative(p.modified, now) : '';
    projectIdToInfo.set(p.id, { project: p, notes, eng });
    for (const e of eng) {
      recentItems.push({
        key: e.key,
        name: e.name,
        fullPath: e.fullPath,
        relPath: e.relPath,
        dir: e.dir,
        kind: e.kind,
        mark: e.mark,
        note: e.note,
        size: e.size,
        sizeLabel: e.sizeLabel,
        mtime: e.mtime,
        projId: p.id,
        projName: p.name,
        projClient: p.client,
        projFullName: p.fullName,
        projPath: p.path
      });
    }
  }

  // 按修改时间倒序（RC25：恢复纯修改时间排序，重要度不再参与）。
  recentItems.sort((a, b) => b.mtime - a.mtime);

  // 分组
  const groups = [];
  for (const gm of GROUP_META) groups.push({ key: gm.key, title: gm.title, count: 0, items: [] });
  for (const it of recentItems) {
    const gk = groupKey(it.mtime, now);
    it.time = fmtRelative(it.mtime, now);
    it.modified = fmtFull(it.mtime);
    const g = groups.find(x => x.key === gk);
    g.items.push(it);
    g.count++;
  }
  const recent = groups.filter(g => g.items.length > 0);

  // 项目统计（按最后改动倒序）
  const projectList = projects.map(p => {
    const info = projectIdToInfo.get(p.id);
    const eng = info ? info.eng : [];
    const mainCount = eng.filter(e => e.mark === 'main').length;
    const keyCount = eng.filter(e => e.mark === 'key').length;
    // 卡片需要结构三态与占用；三态用浅层扫描，工程占用直接复用已扫描的 eng。
    const structure = scanStructureStatus(p.path, rules);
    return {
      id: p.id,
      date: p.date,
      client: p.client,
      name: p.name,
      fullName: p.fullName,
      path: p.path,
      count: eng.length,
      mainCount,
      keyCount,
      outputs: 0, // 产出数量在详情中计算，列表用工程数为主
      dirs: topLevelDirs(rules).length,
      dirsTotal: structure.length,
      // 卡片「结构 X/8」按标准目录是否存在统计（与详情 tab 的 dirsPresent 同口径）。
      dirsPresent: structure.filter(s => s === 'ok').length,
      dirsMissing: structure.filter(s => s === 'missing').length,
      engSize: formatSize(eng.reduce((s, e) => s + (e.size || 0), 0)),
      modified: p.modified,
      mtimeLabel: p.mtimeLabel,
      mtimeRel: p.mtimeRel,
      hasNotes: p.hasNotes,
      notesCount: p.notesCount
    };
  });
  projectList.sort((a, b) => b.modified - a.modified);

  // RC39 Step 4：最近产出首屏快路径复用本次扫描的项目清单（10 秒内有效），避免切换视图时再次同步扫根目录。
  latestProjectsSnapshot = {
    root: config.projectsRoot || '',
    at: Date.now(),
    projects: projectList.map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }))
  };

  // 当前激活项目：优先 config.lastProjectPath，否则最近改动
  let activeId = '';
  if (config.lastProjectPath) {
    const m = projectList.find(pr => path.resolve(pr.path) === path.resolve(config.lastProjectPath));
    if (m) activeId = m.id;
  }
  if (!activeId && !config.noActiveProject && projectList.length) activeId = projectList[0].id;

  const activeProject = projectList.find(pr => pr.id === activeId) || null;

  /* RC39 反馈 G：桌面端「聚焦当前项目」口径 —— 当前聚焦打开工程所属项目优先（悬浮球快照 focusProject），
     否则回退配置/主进程当前激活项目。只读已有快照，不在 buildState 内触发 refresh。 */
  let focusProject = null;
  try {
    const qbBase = quicknoteBall && typeof quicknoteBall.getBaseSnapshot === 'function' ? quicknoteBall.getBaseSnapshot() : null;
    if (qbBase && qbBase.focusProject && qbBase.focusProject.id) {
      const fp = qbBase.focusProject;
      const owner = projectList.find(pr => pr.id === fp.id) || null;
      focusProject = owner
        ? { id: owner.id, name: owner.name, path: owner.path }
        : { id: fp.id, name: fp.name || '', path: fp.path || '' };
    }
  } catch (e) { focusProject = null; }

  const stats = {
    totalProjects: projectList.length,
    totalEng: recentItems.length,
    totalMain: recentItems.filter(e => e.mark === 'main').length,
    totalKey: recentItems.filter(e => e.mark === 'key').length,
    totalTest: recentItems.filter(e => e.mark === 'test').length,
    totalSize: formatSize(recentItems.reduce((s, e) => s + e.size, 0))
  };

  return {
    version: APP_VERSION,
    rootExists: !!config.projectsRoot && fs.existsSync(config.projectsRoot),
    root: config.projectsRoot,
    configSource: config.source,
    configSeededFrom: config.seededFrom || '',
    configError: configErrorInfo(),
    demoMigrationError,
    notesGuard: config.projectsRoot ? notesGuard.list().filter(a => isInsideOrEqual(config.projectsRoot, a.projectPath)) : [],
    configPath: config.configPath,
    onboardingCompleted: !!config.onboardingCompleted,
    firstRunCompleted: !!config.onboardingCompleted,
    config: {
      projectsRoot: config.projectsRoot,
      defaultAuthor: config.defaultAuthor,
      lastProjectPath: config.lastProjectPath,
      noActiveProject: !!config.noActiveProject,
      defaultResolution: config.defaultResolution,
      onboardingCompleted: !!config.onboardingCompleted,
      firstRunCompleted: !!config.onboardingCompleted,
      inspectorWidth: config.inspectorWidth,
      wallGroupMode: config.wallGroupMode,
      wallCollapsedMonths: config.wallCollapsedMonths,
      settingsSection: config.settingsSection,
      wallMode: config.wallMode,
      recentView: config.recentView,
      fontScale: config.fontScale,
      density: config.density,
      closeToTray: config.closeToTray,
      globalShortcut: config.globalShortcut,
      trayHintShown: config.trayHintShown,
      quickOpenShortcut: config.quickOpenShortcut,
      namingModeEngineering: config.namingModeEngineering,
      namingModeOutput: config.namingModeOutput,
      updateSource: config.updateSource,
      updateCustomUrl: config.updateCustomUrl,
      ui: config.ui
    },
    desktop: trayController.getState(),
    ui: Object.assign({}, config.ui, {
      inspectorWidth: config.inspectorWidth,
      wallGroupMode: config.wallGroupMode,
      wallCollapsedMonths: config.wallCollapsedMonths,
      settingsSection: config.settingsSection,
      wallMode: config.wallMode,
      recentView: config.recentView,
      // 兼容旧字段名，同时以 ui.fontSize / ui.density 为准。
      fontScale: config.fontScale,
      density: config.density
    }),
    rulesSchemeName: rules.schemeName,
    rules: {
      sourcePath: rules.sourcePath,
      sourceLabel: app.isPackaged ? '安装包内置 rules.json（只读）' : '仓库 app/rules.json（开发模式）',
      schemeName: rules.schemeName,
      version: rules.version,
      folderTemplate: (rules.project && rules.project.folderTemplate) || '{ID}_{DATE}_{CLIENT}_{PROJECT}',
      idPrefix: (rules.project && rules.project.idPrefix) || 'P',
      idDigits: (rules.project && rules.project.idDigits) || 3,
      defaultProjectTypes: (rules.project && rules.project.defaultProjectTypes) || [],
      defaultResolutions: (rules.project && rules.project.defaultResolutions) || ['1080p', '4K', '1080x1920', '2K'],
      folders: rules.folders,
      scanRoots: rules.scanRoots,
      draftFolderName: rules.draftFolderName,
      namingRules: rules.namingRules
    },
    demo: sampleProjects.getDemoInfo(),
    activeId,
    activeProject,
    focusProject,
    projects: projectList,
    recent,
    stats,
    plugins: pluginDeploy.getPluginState(),
    update: updater.getState()
  };
}

/* ------------------------------------------------------------------ */
/* 产出关联 / 台账 2A（<项目根>/.project_ledger.ndjson）                 */
/* 仅在项目详情读取折叠；列表 / 最近改动 / 速记 / 托盘不读台账。            */
/* ------------------------------------------------------------------ */

const LEDGER_ENGINEERING_EXTS = ['.aep', '.aepx', '.c4d', '.blend', '.prproj'];
const ledgerFoldCache = new Map();

function isStandardProjectDir(projectPath) {
  try {
    if (!projectPath) return false;
    if (fs.existsSync(path.join(projectPath, '.project_spec.json'))) return true;
    return /^P\d+_\d{8}_/.test(path.basename(projectPath));
  } catch (e) { return false; }
}

function invalidateLedgerCache(projectPath) {
  try {
    const prefix = path.resolve(ledgerFilePath(projectPath)).toLowerCase() + '|';
    for (const k of Array.from(ledgerFoldCache.keys())) {
      if (k.indexOf(prefix) === 0) ledgerFoldCache.delete(k);
    }
  } catch (e) {}
  scheduleRecentOutputsInvalidate();
}

/* 主进程缓存：按 (台账路径, mtimeMs, size) 缓存折叠结果。 */
function readLedgerFoldCached(projectPath) {
  let p = '';
  let st = null;
  try {
    p = ledgerFilePath(projectPath);
    st = fs.statSync(p);
  } catch (e) { st = null; }
  if (!st || !st.isFile()) return ledgerCore.readLedger(projectPath);
  const key = ledgerCore.ledgerCacheKey(p, { mtimeMs: st.mtimeMs, size: st.size });
  const hit = ledgerFoldCache.get(key);
  if (hit) return hit;
  const res = ledgerCore.readLedger(projectPath);
  const prefix = path.resolve(p).toLowerCase() + '|';
  for (const k of Array.from(ledgerFoldCache.keys())) {
    if (k.indexOf(prefix) === 0) ledgerFoldCache.delete(k);
  }
  ledgerFoldCache.set(key, res);
  if (ledgerFoldCache.size > 64) {
    const oldest = ledgerFoldCache.keys().next().value;
    if (oldest !== undefined) ledgerFoldCache.delete(oldest);
  }
  return res;
}

/* 读取折叠后的台账；同时把已落盘的 pending 输出确认一次（append update，幂等）。
 * 不可写项目根：写盘失败保持 pending（不显示、不猜测），不影响详情加载。 */
function loadProjectLedgerForDetail(projectPath) {
  let fold = readLedgerFoldCached(projectPath);
  const pending = (fold.items || []).filter(it => it.type === 'output' && it.state === 'pending');
  if (!pending.length) return fold;
  const updates = [];
  const now = Date.now();
  for (const ev of pending) {
    let matched = null;
    try { matched = ledgerCore.matchPendingOutput(projectPath, ev); } catch (e) { matched = null; }
    if (!matched) continue;
    try {
      const upd = ledgerCore.buildUpdateEvent({
        host: 'desktop', at: now, targetId: ev.id,
        patch: { state: 'confirmed', produced: matched.produced }
      });
      if (upd) updates.push(upd);
    } catch (e) {}
  }
  if (!updates.length) return fold;
  try {
    ledgerCore.appendEvents(projectPath, updates);
    noteLocalWrite(projectPath);
    invalidateLedgerCache(projectPath);
    fold = readLedgerFoldCached(projectPath);
  } catch (e) {
    // 只读 / 不可写：保持 pending
    logger.warn('ledger', '确认待渲染产出失败', e);
  }
  return fold;
}

function ledgerKindForRelPath(relPath) {
  const ext = path.extname(String(relPath || '')).toLowerCase();
  if (ext === '.aep' || ext === '.aepx') return 'AE';
  if (ext === '.c4d') return 'C4D';
  if (ext === '.blend') return 'BL';
  if (ext === '.prproj') return 'PR';
  return '';
}

/* 从工程相对路径推算 内容名 / 版本标签（与三端插件 parse_version_label 同口径）。 */
function ledgerNamingMeta(relPath, kind, rules) {
  const relWin = String(relPath || '').replace(/\//g, '\\').replace(/^\\+/, '');
  const fileName = relWin.split('\\').pop() || '';
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const k = String(kind || '').trim().toUpperCase();
  let contentName = '';
  if (k === 'AE' || k === 'C4D' || k === 'BL') {
    const tag = k === 'AE' ? 'AE' : 'CG';
    const m = stem.match(new RegExp('^.+?_' + tag + '_(.+?)_(?:VF|V\\d{2}(?:_\\d{2})?)(?:_.*)?$', 'i'));
    if (m && m[1].trim()) contentName = m[1];
  }
  let simpleParsed = null;
  try { simpleParsed = namingCore.parseSimpleName(stem); } catch (e) { simpleParsed = null; }
  if (!contentName && simpleParsed && simpleParsed.content) contentName = simpleParsed.content;
  if (!contentName) contentName = stem.replace(/_V\d+(?:_\d+)?.*$/i, '');
  const draftName = (rules && rules.draftFolderName) || '00_测试草稿';
  let version = '';
  if (draftName && relWin.indexOf(draftName) >= 0) version = '测试草稿';
  else {
    const mv = fileName.match(/_V(\d{2})(?:_(\d{2}))?(?=[_.])/i);
    if (mv) version = 'V' + mv[1] + (mv[2] ? '_' + mv[2] : '');
    else if (/[_\-]VF(?=[_.])/i.test(fileName)) version = 'VF';
    else if (simpleParsed) version = '简洁';
    else version = '已保存';
  }
  return { fileName, contentName: contentName || '', version: version || '', kind: k };
}

/* 台账 source → 界面展示字段（先按项目根重新校验路径，再 stat / realpath 防越界）。 */
function buildSourceDisplay(projectPath, item, rules) {
  const src = item && item.source;
  if (!src) return null;
  const rel = ledgerCore.validateRelPath(src.relPath) || '';
  let exists = false;
  let fullPath = '';
  if (rel) {
    const full = ledgerCore.resolveInsideProject(projectPath, rel);
    if (full) {
      try {
        const st = fs.statSync(full);
        if (st.isFile() && ledgerCore.realpathInside(projectPath, full, false)) {
          exists = true;
          fullPath = full;
        }
      } catch (e) {}
    }
  }
  const kind = src.kind || ledgerKindForRelPath(rel);
  let meta = { contentName: '', version: '' };
  try { meta = ledgerNamingMeta(rel || src.relPath, kind, rules); } catch (e) {}
  const displayName = String(src.contentName || meta.contentName || (rel ? rel.split('/').pop() : '')).slice(0, 200);
  const version = String(src.version || meta.version || '').slice(0, 60);
  return {
    displayName,
    version,
    kind,
    kindLabel: { AE: 'After Effects', PR: 'Premiere Pro', C4D: 'Cinema 4D', BL: 'Blender' }[kind] || kind,
    host: item.host || '',
    hostLabel: ledgerCore.hostLabel(item.host),
    action: item.action || '',
    actionLabel: ledgerCore.actionLabel(item.action),
    relPath: rel || String(src.relPath || ''),
    exists,
    fullPath,
    linkedBy: item.linkedBy || ''
  };
}

/* RC39 反馈 P3-5：序列缺少 first 元数据时，若目录内存在可识别的帧文件则推断首帧（优先匹配 prefix，未给 prefix 时只取图片/视频扩展名）。 */
function inferSequenceFirstFrame(dirFull, prefixRaw) {
  try {
    let dst = null;
    try { dst = fs.statSync(dirFull); } catch (e) { return ''; }
    if (!dst || !dst.isDirectory()) return '';
    const prefixLower = String(prefixRaw || '').trim().toLowerCase();
    let ents = [];
    try { ents = fs.readdirSync(dirFull, { withFileTypes: true }); } catch (e) { return ''; }
    const hits = [];
    for (const ent of ents) {
      if (!ent.name) continue;
      if (prefixLower && ent.name.toLowerCase().indexOf(prefixLower) !== 0) continue;
      if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
      if (!prefixLower) {
        const ext = path.extname(ent.name).toLowerCase();
        if (!IMAGE_EXTS.includes(ext) && !MEDIA_EXTS.includes(ext)) continue;
      }
      hits.push(ent.name);
    }
    if (!hits.length) return '';
    hits.sort((a, b) => ledgerCore.compareFrameNames(a, b));
    return hits[0] || '';
  } catch (e) { return ''; }
}

function applyLedgerOutputFields(o, item, projectPath, rules) {
  o.ledgerId = item.id;
  o.ledgerState = item.state || 'confirmed';
  o.ledgerKind = item.produced && item.produced.kind ? item.produced.kind : 'file';
  o.host = item.host || '';
  o.action = item.action || '';
  o.actionLabel = ledgerCore.actionLabel(item.action);
  o.status = item.status || '';
  o.linkedBy = item.linkedBy || '';
  o.source = buildSourceDisplay(projectPath, item, rules);
  const ledgerNote = String(item.note || '');
  if (ledgerNote) o.note = ledgerNote;
}

/* 从磁盘扫描台账序列的实际帧（存在性 / 帧数 / 总大小 / 首末帧 / 最大 mtime / 统一扩展名）。 */
function scanLedgerSequenceOnDisk(projectPath, produced) {
  const dirRel = ledgerCore.validateRelPath(produced && produced.dir);
  if (!dirRel) return null;
  const dirFull = ledgerCore.resolveInsideProject(projectPath, dirRel);
  if (!dirFull) return null;
  let dst = null;
  try { dst = fs.statSync(dirFull); } catch (e) { return null; }
  if (!dst.isDirectory()) return null;
  if (!ledgerCore.realpathInside(projectPath, dirFull, false)) return null;
  const prefixLower = String((produced && produced.prefix) || '').toLowerCase();
  if (!prefixLower) return null;
  let ents = [];
  try { ents = fs.readdirSync(dirFull, { withFileTypes: true }); } catch (e) { return null; }
  const hits = [];
  for (const ent of ents) {
    if (!ent.name || ent.name.toLowerCase().indexOf(prefixLower) !== 0) continue;
    if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
    const full = path.join(dirFull, ent.name);
    let st = null;
    try { st = fs.statSync(full); } catch (e) { continue; }
    if (!st.isFile()) continue;
    if (!ledgerCore.realpathInside(projectPath, full, false)) continue;
    hits.push({ name: ent.name, size: st.size, mtimeMs: st.mtimeMs });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => ledgerCore.compareFrameNames(a.name, b.name));
  let size = 0;
  let maxMtime = 0;
  const exts = [];
  for (const h of hits) {
    size += h.size;
    if (h.mtimeMs > maxMtime) maxMtime = h.mtimeMs;
    exts.push(ledgerCore.extFromPath(h.name));
  }
  let ext = '';
  if (exts[0] && exts.every(x => x === exts[0])) ext = exts[0];
  return {
    dirRel,
    dirFull,
    frameCount: hits.length,
    size,
    mtimeMs: maxMtime,
    ext,
    first: hits[0].name,
    last: hits[hits.length - 1].name,
    firstMtimeMs: Number(hits[0].mtimeMs) || 0,
    firstSize: Number(hits[0].size) || 0
  };
}

/* 扫描项目外绝对序列目录的实际帧（原生渲染输出在项目外时使用；不做项目内 realpath 限制）。 */
function scanExternalSequenceOnDisk(absDirRaw, prefixRaw) {
  const absDir = ledgerCore.normalizeAbsPath(absDirRaw);
  if (!absDir) return null;
  const dirFull = path.resolve(absDir);
  let dst = null;
  try { dst = fs.statSync(dirFull); } catch (e) { return null; }
  if (!dst.isDirectory()) return null;
  const prefixLower = String(prefixRaw || '').toLowerCase();
  if (!prefixLower) return null;
  let ents = [];
  try { ents = fs.readdirSync(dirFull, { withFileTypes: true }); } catch (e) { return null; }
  const hits = [];
  for (const ent of ents) {
    if (!ent.name || ent.name.toLowerCase().indexOf(prefixLower) !== 0) continue;
    if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
    const full = path.join(dirFull, ent.name);
    let st = null;
    try { st = fs.statSync(full); } catch (e) { continue; }
    if (!st.isFile()) continue;
    hits.push({ name: ent.name, size: st.size, mtimeMs: st.mtimeMs });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => ledgerCore.compareFrameNames(a.name, b.name));
  let size = 0;
  let maxMtime = 0;
  const exts = [];
  for (const h of hits) {
    size += h.size;
    if (h.mtimeMs > maxMtime) maxMtime = h.mtimeMs;
    exts.push(ledgerCore.extFromPath(h.name));
  }
  let ext = '';
  if (exts[0] && exts.every(x => x === exts[0])) ext = exts[0];
  return {
    dirFull,
    frameCount: hits.length,
    size,
    mtimeMs: maxMtime,
    ext,
    first: hits[0].name,
    last: hits[hits.length - 1].name,
    firstMtimeMs: Number(hits[0].mtimeMs) || 0,
    firstSize: Number(hits[0].size) || 0
  };
}

/* 合并扫描产出与台账：已确认的 ledger output 匹配扫描行；序列归并为整行；
 * 台账独有且文件/帧仍在的已确认输出补成 ledger:<id> 行；pending 不显示。 */
function mergeLedgerIntoOutputs(projectPath, scanned, fold, rules, config, now, opts) {
  const includeMissing = !!(opts && opts.includeMissing);
  const outputs = Array.isArray(scanned) ? scanned.slice() : [];
  const notesRoot = config.projectsRoot || '';
  const configNoteMap = new Map();
  for (const k of Object.keys(config.outputNotes || {})) {
    const nk = outputNoteKeyNorm(k);
    if (nk) configNoteMap.set(nk, String(config.outputNotes[k] || '').slice(0, 500));
  }
  const outsideProjectOf = (full) => {
    try { return !isInsideOrEqual(projectPath, full); } catch (e) { return true; }
  };
  for (const o of outputs) {
    o.date = fmtFull(o.mtime);
    const relNoteKey = outputNoteRelKey(notesRoot, o.fullPath);
    o.note = relNoteKey ? (configNoteMap.get(outputNoteKeyNorm(relNoteKey)) || '') : '';
    // RC39 P2-2：扫描阶段折叠出的序列行保留 kind:'sequence'（其余行仍按文件行归一）
    o.kind = String(o.kind || '').toLowerCase() === 'sequence' ? 'sequence' : 'file';
    o.source = null;
    o.status = '';
    o.ledgerId = '';
    o.ledgerState = '';
    o.ledgerKind = 'file';
    o.linkedBy = '';
    o.host = '';
    o.action = '';
    o.actionLabel = '';
    o.external = false;
    o.outsideProject = false;
  }
  if (!fold) return outputs; // 非标准项目 / 不读台账：不显示来源

  const items = fold.items || [];
  const confirmedAll = items.filter(it => it && it.type === 'output' && it.state === 'confirmed');
  // 同一产出身份可能被重复确认（同文件路径或同序列目录+前缀，例如模板覆盖写回同一文件）：
  // 合并前按身份去重，只保留台账折叠顺序中的最后一条，避免扫描行与旧 ledger 行同时出现或来源冲突。
  const latestByIdentity = new Map();
  for (const it of confirmedAll) {
    const p = it.produced;
    if (!p) continue;
    let identity = '';
    if (p.external) {
      if (p.kind === 'file') {
        const abs = ledgerCore.normalizeAbsPath(p.absPath);
        if (!abs) continue;
        identity = 'extfile|' + abs.toLowerCase();
      } else if (p.kind === 'sequence') {
        const absDir = ledgerCore.normalizeAbsPath(p.absDir);
        if (!absDir || !ledgerCore.isSafePrefix(p.prefix)) continue;
        identity = 'extseq|' + absDir.toLowerCase() + '|' + String(p.prefix).toLowerCase();
      } else {
        continue;
      }
    } else if (p.kind === 'file') {
      const rel = ledgerCore.validateRelPath(p.relPath);
      if (!rel) continue;
      identity = 'file|' + rel.toLowerCase();
    } else if (p.kind === 'sequence') {
      const dir = ledgerCore.validateRelPath(p.dir);
      if (!dir || !ledgerCore.isSafePrefix(p.prefix)) continue;
      identity = 'seq|' + dir.toLowerCase() + '|' + String(p.prefix).toLowerCase();
    } else {
      continue;
    }
    if (latestByIdentity.has(identity)) latestByIdentity.delete(identity);
    latestByIdentity.set(identity, it);
  }
  const confirmed = Array.from(latestByIdentity.values());
  const fileItems = new Map();
  const extFileItems = new Map();
  const seqItems = [];
  const extSeqItems = [];
  for (const it of confirmed) {
    const p = it.produced;
    if (!p) continue;
    if (p.external) {
      if (p.kind === 'file') {
        const abs = ledgerCore.normalizeAbsPath(p.absPath);
        if (!abs) continue;
        extFileItems.set(abs.toLowerCase(), { item: it, abs });
      } else if (p.kind === 'sequence') {
        const absDir = ledgerCore.normalizeAbsPath(p.absDir);
        if (!absDir || !ledgerCore.isSafePrefix(p.prefix)) continue;
        extSeqItems.push({ item: it, absDir, prefixLower: String(p.prefix).toLowerCase() });
      }
      continue;
    }
    if (p.kind === 'file') {
      const rel = ledgerCore.validateRelPath(p.relPath);
      if (!rel) continue;
      fileItems.set(rel.toLowerCase(), it);
    } else if (p.kind === 'sequence') {
      const dir = ledgerCore.validateRelPath(p.dir);
      if (!dir || !ledgerCore.isSafePrefix(p.prefix)) continue;
      seqItems.push({ item: it, dirLower: dir.toLowerCase(), prefixLower: String(p.prefix).toLowerCase() });
    }
  }

  const kept = [];
  const matchedIds = new Set();
  for (const o of outputs) {
    const relL = String(o.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    const inSeq = seqItems.some(sq => {
      if (relL.indexOf(sq.dirLower + '/') !== 0) return false;
      const rest = relL.slice(sq.dirLower.length + 1);
      return !!rest && rest.indexOf('/') < 0 && rest.indexOf(sq.prefixLower) === 0;
    });
    if (inSeq) continue; // 属于台账序列：由整行表示
    const it = fileItems.get(relL);
    if (it) {
      applyLedgerOutputFields(o, it, projectPath, rules);
      matchedIds.add(it.id);
    }
    kept.push(o);
  }

  const ledgerRows = [];
  for (const it of confirmed) {
    const p = it.produced;
    if (!p) continue;
    if (p.kind === 'file') {
      if (matchedIds.has(it.id)) continue;
      let rel = '';
      let full = null;
      let external = false;
      if (p.external) {
        const abs = ledgerCore.normalizeAbsPath(p.absPath);
        if (!abs) continue;
        full = path.resolve(abs);
        external = true;
      } else {
        rel = ledgerCore.validateRelPath(p.relPath);
        if (!rel) continue;
        full = ledgerCore.resolveInsideProject(projectPath, rel);
        if (!full) continue;
      }
      const baseName = path.basename(external ? full : rel);
      const relWin = external ? '' : rel.replace(/\//g, '\\');
      let st = null;
      try { st = fs.statSync(full); } catch (e) { st = null; }
      const fileMissing = !st || !st.isFile();
      if (fileMissing && !includeMissing) continue; // 2A：缺失文件不列出（悬浮球最近产出可保留置灰）
      if (!fileMissing && !external && !ledgerCore.realpathInside(projectPath, full, false)) continue;
      const rowMtime = fileMissing ? Math.max(0, Number(p.mtimeMs) || 0) : st.mtimeMs;
      const rowSize = fileMissing ? 0 : st.size;
      const categoryPath = external ? full : rel;
      const row = {
        key: 'ledger:' + it.id,
        name: baseName,
        fullPath: full,
        relPath: external ? full : relWin,
        relDir: external ? path.dirname(full) : path.dirname(relWin),
        ext: String(p.ext || ledgerCore.extFromPath(baseName) || '').toUpperCase(),
        category: categoryForOutput(categoryPath),
        use: useForOutput(categoryPath),
        size: rowSize,
        sizeLabel: formatSize(rowSize),
        mtime: rowMtime,
        date: rowMtime > 0 ? fmtFull(rowMtime) : '',
        kind: 'file',
        note: '',
        external,
        outsideProject: external ? outsideProjectOf(full) : false
      };
      if (!external) {
        const relNoteKey = outputNoteRelKey(notesRoot, full);
        if (relNoteKey) row.note = configNoteMap.get(outputNoteKeyNorm(relNoteKey)) || '';
      }
      applyLedgerOutputFields(row, it, projectPath, rules);
      ledgerRows.push(row);
    } else if (p.kind === 'sequence') {
      const external = !!p.external;
      let info = null;
      let dirFull = null;
      let dirRel = '';
      let absDir = '';
      if (external) {
        absDir = ledgerCore.normalizeAbsPath(p.absDir) || '';
        if (!absDir) continue;
        dirFull = path.resolve(absDir);
        info = scanExternalSequenceOnDisk(absDir, p.prefix);
      } else {
        dirRel = ledgerCore.validateRelPath(p.dir) || '';
        if (!dirRel) continue;
        dirFull = ledgerCore.resolveInsideProject(projectPath, dirRel);
        if (!dirFull) continue;
        info = scanLedgerSequenceOnDisk(projectPath, p);
      }
      const seqName = p.prefix + '<帧号>';
      const seqFullPath = info ? (external ? info.dirFull : info.dirFull) : dirFull;
      const seqMtime = info ? info.mtimeMs : Math.max(0, Number(p.mtimeMs) || 0);
      const seqSize = info ? info.size : Math.max(0, Number(p.size) || 0);
      const seqExt = info && info.ext ? info.ext : (p.ext ? String(p.ext) : '');
      const seqFrameCount = info ? info.frameCount : Math.max(0, Number(p.frameCount) || 0);
      const seqFirst = info ? info.first : String(p.first || '');
      const seqLast = info ? info.last : String(p.last || '');
      let row = null;
      if (info) {
        const dirWin = external ? '' : dirRel.replace(/\//g, '\\');
        row = {
          key: 'ledger:' + it.id,
          name: seqName,
          fullPath: seqFullPath,
          relPath: external ? '' : (dirWin + '\\' + seqName),
          relDir: external ? dirFull : dirWin,
          ext: seqExt ? seqExt.toUpperCase() : '',
          category: 'CG',
          use: external ? '' : useForOutput(dirRel + '/'),
          size: seqSize,
          sizeLabel: formatSize(seqSize),
          mtime: seqMtime,
          date: fmtFull(seqMtime),
          kind: 'sequence',
          frameCount: seqFrameCount,
          first: seqFirst,
          last: seqLast,
          prefix: p.prefix,
          firstMtimeMs: info ? (Number(info.firstMtimeMs) || 0) : 0,
          firstSize: info ? (Number(info.firstSize) || 0) : 0,
          note: '',
          external,
          outsideProject: external ? outsideProjectOf(dirFull) : false
        };
      } else if (includeMissing) {
        row = {
          key: 'ledger:' + it.id,
          name: seqName,
          fullPath: dirFull,
          relPath: external ? '' : (dirRel.replace(/\//g, '\\') + '\\' + seqName),
          relDir: external ? dirFull : dirRel.replace(/\//g, '\\'),
          ext: seqExt ? seqExt.toUpperCase() : '',
          category: 'CG',
          use: external ? '' : useForOutput(dirRel + '/'),
          size: seqSize,
          sizeLabel: formatSize(seqSize),
          mtime: seqMtime,
          date: seqMtime > 0 ? fmtFull(seqMtime) : '',
          kind: 'sequence',
          frameCount: seqFrameCount,
          first: seqFirst,
          last: seqLast,
          prefix: p.prefix,
          firstMtimeMs: 0,
          firstSize: 0,
          note: '',
          external,
          outsideProject: external ? outsideProjectOf(dirFull) : false
        };
      }
      if (!row) continue; // 2A：序列帧缺失不列出（悬浮球最近产出可保留置灰）
      applyLedgerOutputFields(row, it, projectPath, rules);
      ledgerRows.push(row);
    } else if (p.external && p.kind) {
      continue;
    }
  }
  return kept.concat(ledgerRows);
}

/* ------------------------------------------------------------------ */
/* RC39 Step 4：最近改动页「最近产出」跨项目汇总索引                      */
/* ------------------------------------------------------------------ */
/* 首屏快路径只读缓存的项目清单 + 已确认台账（不扫盘），后台用 fs.promises
 * 异步扫描所有项目输出目录并按同口径合并台账，完成后推送 recentOutputs:updated。
 * 缓存按根目录隔离；TTL 过期时先返回旧结果再后台刷新；台账/输出变更主动失效。 */
const RECENT_OUTPUTS_TTL_MS = 15000;
// RC39 P2-2：每项目 Top N + 全局 Top M，避免跨项目汇总行数 / IPC / DOM 无上限
const RECENT_OUTPUTS_PROJECT_LIMIT = recentOutputsCore.RECENT_OUTPUT_PROJECT_LIMIT || 100;
const RECENT_OUTPUTS_GLOBAL_LIMIT = recentOutputsCore.RECENT_OUTPUT_GLOBAL_LIMIT || 300;
const recentOutputsIndex = {
  rootKey: '',
  rows: [],
  stats: { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT },
  partial: false,
  scanning: false,
  generatedAt: 0,
  seq: 0,
  promise: null,
  scanRootKey: '',
  rerun: false,
  error: '',
  active: false,
  dirty: false,
  invalidateSeq: 0,
  scanCount: 0,
  pushCount: 0,
  lastScanMs: 0
};
let recentOutputsRefreshTimer = null;

function recentOutputsRootKey(root) {
  try { return root ? path.resolve(String(root)).toLowerCase() : ''; } catch (e) { return String(root || '').toLowerCase(); }
}

function recentOutputsSnapshotProjects(root) {
  const snap = latestProjectsSnapshot;
  if (snap && recentOutputsRootKey(snap.root) === recentOutputsRootKey(root) && Date.now() - snap.at < 10000) {
    return snap.projects.slice();
  }
  try {
    return scanProjects(root).map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
  } catch (e) {
    return [];
  }
}

function recentOutputPathExistsSync(fullPath, row) {
  if (!fullPath) return false;
  try {
    const st = fs.statSync(fullPath);
    if (row && row.kind === 'sequence') {
      if (!st.isDirectory()) return false;
      if (row.first) {
        try { return fs.statSync(path.join(fullPath, String(row.first))).isFile(); } catch (e) { return false; }
      }
      return true;
    }
    return st.isFile();
  } catch (e) { return false; }
}

async function recentOutputPathExistsAsync(row) {
  if (!row || !row.fullPath) return false;
  try {
    const st = await fs.promises.stat(row.fullPath);
    if (row.kind === 'sequence') {
      if (!st.isDirectory()) return false;
      if (row.first) {
        try { return (await fs.promises.stat(path.join(row.fullPath, String(row.first)))).isFile(); } catch (e) { return false; }
      }
      return true;
    }
    return st.isFile();
  } catch (e) { return false; }
}

/* 项目字段 + 跨项目唯一 key：同项目内仍按 recent-outputs-core 的原路径 / 序列身份去重合并。 */
function decorateRecentOutputRow(row, project) {
  if (!row || !project) return row;
  const originalKey = String(row.key || '');
  row.projId = project.id || '';
  row.projName = project.name || '';
  row.projClient = project.client || '';
  row.projFullName = project.fullName || '';
  row.projPath = project.path || '';
  row.outputKey = originalKey;
  row.key = originalKey;
  row.crossKey = 'proj:' + String(project.id || '').toLowerCase() + '|' + recentOutputsCore.recentOutputRowIdentity(row);
  return row;
}

function buildRecentOutputsFastRows(root, config, rules, nowMs) {
  const projects = recentOutputsSnapshotProjects(root);
  const rows = [];
  for (const p of projects) {
    if (!isStandardProjectDir(p.path)) continue;
    try {
      const fold = readLedgerFoldCached(p.path);
      if (!fold) continue;
      const ledgerRows = mergeLedgerIntoOutputs(p.path, [], fold, rules, config, nowMs, { includeMissing: true });
      for (const row of ledgerRows) {
        decorateRecentOutputRow(row, p);
        rows.push(row);
      }
    } catch (e) {}
  }
  return recentOutputsCore.buildRecentOutputsReport(rows, {
    limit: RECENT_OUTPUTS_GLOBAL_LIMIT,
    projectLimit: RECENT_OUTPUTS_PROJECT_LIMIT,
    nowMs,
    pathExists: recentOutputPathExistsSync
  });
}

async function walkRecentMediaAsync(dir, projectPath, rows) {
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  const subdirs = [];
  const media = [];
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) { subdirs.push(full); continue; }
    const ext = path.extname(ent.name).toLowerCase();
    if (RECENT_OUTPUT_EXTS.indexOf(ext) < 0) continue;
    media.push(full);
  }
  if (media.length) {
    const stats = await Promise.all(media.map(async full => {
      try {
        const st = await fs.promises.stat(full);
        if (!st || !st.isFile()) return null;
        return { full, name: path.basename(full), size: st.size, mtimeMs: st.mtimeMs };
      } catch (e) { return null; }
    }));
    const files = stats.filter(Boolean);
    // RC39 P2-2：同目录同前缀连续帧折叠为一条序列行（240 帧 PNG 不再各占一行）
    const folded = recentOutputsCore.foldRecentMediaEntries(files, { extList: RECENT_OUTPUT_EXTS });
    const dirRel = relPath(projectPath, dir);
    const dirRelWin = dirRel.replace(/\//g, '\\');
    const dirRelSlash = dirRel.replace(/\\/g, '/');
    for (const item of folded) {
      if (item.kind === 'sequence') {
        const seqName = item.prefix + '<帧号>';
        rows.push({
          key: path.join(dir, item.first || ''),
          name: seqName,
          fullPath: dir,
          relPath: dirRelWin ? (dirRelWin + '\\' + seqName) : seqName,
          relDir: dirRelWin,
          ext: String(item.ext || '').toUpperCase(),
          category: categoryForOutput(dirRelSlash ? (dirRelSlash + '/') : ''),
          use: useForOutput(dirRelSlash ? (dirRelSlash + '/') : ''),
          size: item.size,
          sizeLabel: formatSize(item.size),
          mtime: item.mtimeMs,
          kind: 'sequence',
          frameCount: item.frameCount,
          first: item.first,
          last: item.last,
          prefix: item.prefix,
          firstMtimeMs: Number(item.firstMtimeMs) || 0,
          firstSize: Number(item.firstSize) || 0,
          exists: true
        });
      } else {
        const full = path.join(dir, item.name);
        const rel = relPath(projectPath, full);
        rows.push({
          key: full,
          name: item.name,
          fullPath: full,
          relPath: rel,
          relDir: path.dirname(rel),
          ext: String(item.ext || '').toUpperCase(),
          category: categoryForOutput(rel),
          use: useForOutput(rel),
          size: item.size,
          sizeLabel: formatSize(item.size),
          mtime: item.mtimeMs,
          kind: 'file',
          exists: true
        });
      }
    }
  }
  for (const sub of subdirs) await walkRecentMediaAsync(sub, projectPath, rows);
}

async function scanRecentOutputsAsync(projectPath) {
  const roots = [
    path.join(projectPath, '06_EXPORT输出成片'),
    path.join(projectPath, '03_AE合成工程', '06_AE渲染输出')
  ];
  const rows = [];
  for (const r of roots) {
    let st = null;
    try { st = await fs.promises.stat(r); } catch (e) { st = null; }
    if (!st || !st.isDirectory()) continue;
    await walkRecentMediaAsync(r, projectPath, rows);
  }
  return rows;
}

async function scanAllRecentOutputs(root, config, rules) {
  let projects = [];
  try {
    projects = scanProjects(root).map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
  } catch (e) { projects = []; }
  const nowMs = Date.now();
  const allRows = [];
  for (const p of projects) {
    let scanned = [];
    try { scanned = await scanRecentOutputsAsync(p.path); } catch (e) { scanned = []; }
    let fold = null;
    try { if (isStandardProjectDir(p.path)) fold = readLedgerFoldCached(p.path); } catch (e) { fold = null; }
    let merged = [];
    try { merged = mergeLedgerIntoOutputs(p.path, scanned, fold, rules, config, nowMs, { includeMissing: true }); }
    catch (e) { merged = scanned; }
    for (const row of merged) {
      // RC39 P2-2：存在性检查延后到截断之后，只对最终保留的行 stat（最多全局上限条）
      if (row.exists === undefined) row.exists = true;
      decorateRecentOutputRow(row, p);
      allRows.push(row);
    }
    // 逐项目让出主线程，避免大根目录扫描阻塞输入 / 页签切换。
    await new Promise(resolve => setImmediate(resolve));
  }
  return recentOutputsCore.buildRecentOutputsReport(allRows, {
    limit: RECENT_OUTPUTS_GLOBAL_LIMIT,
    projectLimit: RECENT_OUTPUTS_PROJECT_LIMIT,
    nowMs,
    pathExists: recentOutputPathExistsSync
  });
}

function recentOutputsPayload(partial, scanning) {
  const stats = recentOutputsIndex.stats || {};
  return {
    ok: true,
    rows: recentOutputsIndex.rows,
    partial: !!partial,
    scanning: !!scanning,
    generatedAt: recentOutputsIndex.generatedAt,
    seq: recentOutputsIndex.seq,
    root: recentOutputsIndex.rootKey,
    error: recentOutputsIndex.error || '',
    total: Number(stats.total) || recentOutputsIndex.rows.length,
    capped: !!stats.capped,
    projectCapped: !!stats.projectCapped,
    globalCapped: !!stats.globalCapped,
    perProjectLimit: Number(stats.perProjectLimit) || RECENT_OUTPUTS_PROJECT_LIMIT,
    globalLimit: Number(stats.globalLimit) || RECENT_OUTPUTS_GLOBAL_LIMIT,
    active: !!recentOutputsIndex.active,
    dirty: !!recentOutputsIndex.dirty,
    scanCount: recentOutputsIndex.scanCount || 0,
    pushCount: recentOutputsIndex.pushCount || 0,
    lastScanMs: recentOutputsIndex.lastScanMs || 0
  };
}

function emitRecentOutputsUpdated(payload) {
  // RC39 P2-2：仅最近产出视图激活（可见）时才推送行；隐藏/其它页仅保留索引并标 dirty，进入视图时按需刷新
  if (!recentOutputsIndex.active) return;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      recentOutputsIndex.pushCount = (recentOutputsIndex.pushCount || 0) + 1;
      mainWindow.webContents.send('recentOutputs:updated', payload);
    }
  } catch (e) {}
}

function kickRecentOutputsRefresh(root, force) {
  const localRootKey = recentOutputsRootKey(root);
  if (recentOutputsIndex.scanRootKey === localRootKey && recentOutputsIndex.promise) {
    recentOutputsIndex.rerun = true; // 合并期间的新变更：当前扫描结束后再扫一次
    return;
  }
  const config = loadConfig();
  const rules = loadRules();
  const mySeq = ++recentOutputsIndex.seq;
  const startInv = recentOutputsIndex.invalidateSeq || 0;
  const startedAt = Date.now();
  recentOutputsIndex.scanRootKey = localRootKey;
  recentOutputsIndex.scanning = true;
  recentOutputsIndex.scanCount = (recentOutputsIndex.scanCount || 0) + 1;
  const p = (async () => {
    let report = { rows: [], stats: { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT } };
    let error = '';
    try {
      if (root && fs.existsSync(root)) report = await scanAllRecentOutputs(root, config, rules);
    } catch (e) { error = String(e && e.message || e); }
    if (recentOutputsIndex.scanRootKey !== localRootKey || recentOutputsIndex.seq !== mySeq) return;
    recentOutputsIndex.rows = report.rows || [];
    recentOutputsIndex.stats = report.stats || recentOutputsIndex.stats;
    recentOutputsIndex.partial = false;
    recentOutputsIndex.scanning = false;
    recentOutputsIndex.generatedAt = Date.now();
    recentOutputsIndex.lastScanMs = recentOutputsIndex.generatedAt - startedAt;
    recentOutputsIndex.error = error;
    // 扫描期间若又发生备注/台账变更：保留 dirty 供下一次按需刷新
    recentOutputsIndex.dirty = (recentOutputsIndex.invalidateSeq || 0) !== startInv;
    emitRecentOutputsUpdated(recentOutputsPayload(false, false));
  })();
  recentOutputsIndex.promise = p;
  p.catch(() => {}).then(() => {
    if (recentOutputsIndex.promise === p) recentOutputsIndex.promise = null;
    if (recentOutputsIndex.scanRootKey === localRootKey && recentOutputsIndex.rerun) {
      recentOutputsIndex.rerun = false;
      if (recentOutputsIndex.active) kickRecentOutputsRefresh(root, false);
      else recentOutputsIndex.dirty = true;
    }
  });
}

function resetRecentOutputsIndex(root) {
  recentOutputsIndex.rootKey = root == null ? '' : recentOutputsRootKey(root);
  recentOutputsIndex.rows = [];
  recentOutputsIndex.stats = { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT };
  recentOutputsIndex.partial = false;
  recentOutputsIndex.scanning = false;
  recentOutputsIndex.generatedAt = 0;
  recentOutputsIndex.seq = 0;
  recentOutputsIndex.promise = null;
  recentOutputsIndex.scanRootKey = '';
  recentOutputsIndex.rerun = false;
  recentOutputsIndex.error = '';
  recentOutputsIndex.dirty = false;
  recentOutputsIndex.scanCount = 0;
  recentOutputsIndex.pushCount = 0;
  recentOutputsIndex.lastScanMs = 0;
  clearTimeout(recentOutputsRefreshTimer);
  recentOutputsRefreshTimer = null;
}

function scheduleRecentOutputsInvalidate() {
  if (!recentOutputsIndex.rootKey) return;
  recentOutputsIndex.invalidateSeq = (recentOutputsIndex.invalidateSeq || 0) + 1;
  recentOutputsIndex.dirty = true;
  clearTimeout(recentOutputsRefreshTimer);
  recentOutputsRefreshTimer = null;
  // RC39 P2-2：只在最近产出视图激活（窗口可见）时防抖重扫并推送；其它页面只记 dirty，进入视图按需刷新
  if (!recentOutputsIndex.active) return;
  recentOutputsRefreshTimer = setTimeout(() => {
    recentOutputsRefreshTimer = null;
    try {
      if (!recentOutputsIndex.active) return;
      const cfg = loadConfig();
      const root = cfg.projectsRoot || '';
      if (recentOutputsRootKey(root) !== recentOutputsIndex.rootKey) return;
      kickRecentOutputsRefresh(root, false);
    } catch (e) {}
  }, 200);
  if (recentOutputsRefreshTimer && typeof recentOutputsRefreshTimer.unref === 'function') recentOutputsRefreshTimer.unref();
}

function getRecentOutputsPayload(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const force = !!o.force;
  const config = loadConfig();
  const root = config.projectsRoot || '';
  const rootKey = recentOutputsRootKey(root);
  if (recentOutputsIndex.rootKey !== rootKey) resetRecentOutputsIndex(rootKey);
  const now = Date.now();
  let rootExists = false;
  try { rootExists = !!root && fs.statSync(root).isDirectory(); } catch (e) { rootExists = false; }
  if (!rootExists) {
    recentOutputsIndex.rows = [];
    recentOutputsIndex.stats = { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT };
    recentOutputsIndex.partial = false;
    recentOutputsIndex.scanning = false;
    recentOutputsIndex.generatedAt = now;
    recentOutputsIndex.error = '';
    recentOutputsIndex.dirty = false;
    return recentOutputsPayload(false, false);
  }
  if (recentOutputsIndex.generatedAt === 0) {
    try {
      const rules = loadRules();
      const fast = buildRecentOutputsFastRows(root, config, rules, now);
      recentOutputsIndex.rows = fast.rows || [];
      recentOutputsIndex.stats = fast.stats || recentOutputsIndex.stats;
      recentOutputsIndex.generatedAt = now;
      recentOutputsIndex.partial = true;
    } catch (e) {
      recentOutputsIndex.rows = [];
      recentOutputsIndex.partial = true;
      recentOutputsIndex.generatedAt = now;
      recentOutputsIndex.error = String(e && e.message || e);
    }
    kickRecentOutputsRefresh(root, true);
    return recentOutputsPayload(true, true);
  }
  const age = now - recentOutputsIndex.generatedAt;
  if (force || recentOutputsIndex.dirty || age >= RECENT_OUTPUTS_TTL_MS) {
    kickRecentOutputsRefresh(root, force);
    return recentOutputsPayload(recentOutputsIndex.partial, true);
  }
  return recentOutputsPayload(recentOutputsIndex.partial, recentOutputsIndex.scanning || !!recentOutputsIndex.promise);
}

/* ------------------------------------------------------------------ */
/* 台账 IPC 解析辅助（linkOutput / setOutputStatus / saveOutputNote）   */
/* ------------------------------------------------------------------ */

function ledgerOutputItemById(fold, id) {
  if (!fold || !id) return null;
  for (const it of (fold.items || [])) {
    if (it && it.type === 'output' && it.id === id) return it;
  }
  return null;
}

function matchLedgerOutputByRel(fold, relLower) {
  if (!fold || !relLower) return null;
  const items = fold.items || [];
  // 与 mergeLedgerIntoOutputs 展示口径一致：同路径 / 同序列重复确认时取折叠顺序中
  // 最后一条匹配的 confirmed；仅存在 pending 时仍返回 pending，供调用方拒绝未确认记录。
  let pendingMatch = null;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (!it || it.type !== 'output' || !it.produced) continue;
    const p = it.produced;
    let matched = false;
    if (p.kind === 'file') {
      const r = ledgerCore.validateRelPath(p.relPath);
      matched = !!(r && r.toLowerCase() === relLower);
    } else if (p.kind === 'sequence') {
      const dirRel = ledgerCore.validateRelPath(p.dir);
      if (!dirRel) continue;
      const dl = dirRel.toLowerCase();
      if (relLower.indexOf(dl + '/') === 0) {
        const rest = relLower.slice(dl.length + 1);
        const prefixLower = String(p.prefix || '').toLowerCase();
        matched = !!(rest && rest.indexOf('/') < 0 && prefixLower && rest.indexOf(prefixLower) === 0);
      }
    }
    if (!matched) continue;
    if (it.state === 'confirmed') return it;
    if (!pendingMatch) pendingMatch = it;
  }
  return pendingMatch;
}

/* 纯扫描产出（无台账事件）：真实文件、位于项目内。 */
function outputScanProduced(projectPath, full) {
  let st = null;
  try { st = fs.statSync(full); } catch (e) { return null; }
  if (!st.isFile() || st.size <= 0) return null;
  if (!ledgerCore.realpathInside(projectPath, full, false)) return null;
  const relWin = path.relative(path.resolve(projectPath), path.resolve(full));
  if (!relWin || relWin === '..' || relWin.startsWith('..' + path.sep) || path.isAbsolute(relWin)) return null;
  const rel = ledgerCore.validateRelPath(relWin.replace(/\\/g, '/'));
  if (!rel) return null;
  const produced = ledgerCore.buildProducedFile(rel, { size: st.size, mtimeMs: st.mtimeMs });
  if (!produced) return null;
  return { rel, produced };
}

/* 解析 IPC 目标产出：ledgerId / outputKey（ledger:<id> 或绝对路径）/ outputRelPath。
 * 返回 { ok, kind:'ledger', item } 或 { ok, kind:'scan', rel, produced }。 */
function resolveOutputTarget(projectPath, payload, fold) {
  const p = payload || {};
  let ledgerId = typeof p.ledgerId === 'string' ? p.ledgerId.trim() : '';
  if (!ledgerId && typeof p.outputKey === 'string' && p.outputKey.indexOf('ledger:') === 0) {
    ledgerId = p.outputKey.slice('ledger:'.length);
  }
  if (ledgerId) {
    const item = ledgerOutputItemById(fold, ledgerId);
    if (!item) return { ok: false, error: '台账中找不到该产出记录' };
    if (item.state !== 'confirmed') return { ok: false, error: '该产出尚未确认落盘，暂不能操作' };
    return { ok: true, kind: 'ledger', item };
  }
  let rel = '';
  if (typeof p.outputRelPath === 'string' && p.outputRelPath.trim()) {
    const v = ledgerCore.validateRelPath(p.outputRelPath.trim());
    if (!v) return { ok: false, error: '拒绝越界操作：产出路径不在项目目录内' };
    rel = v;
  } else if (typeof p.outputKey === 'string' && p.outputKey.trim()) {
    const full = path.resolve(p.outputKey.trim());
    if (!isInsideOrEqual(projectPath, full) || full.toLowerCase() === path.resolve(projectPath).toLowerCase()) {
      return { ok: false, error: '拒绝越界操作：产出不在项目目录内' };
    }
    const relWin = path.relative(path.resolve(projectPath), full);
    const v = ledgerCore.validateRelPath(relWin.replace(/\\/g, '/'));
    if (!v) return { ok: false, error: '拒绝越界操作：产出路径不在项目目录内' };
    rel = v;
  }
  if (!rel) return { ok: false, error: '缺少产出标识' };
  const item = matchLedgerOutputByRel(fold, rel.toLowerCase());
  if (item) {
    if (item.state !== 'confirmed') return { ok: false, error: '该产出尚未确认落盘，暂不能操作' };
    return { ok: true, kind: 'ledger', item };
  }
  const full = ledgerCore.resolveInsideProject(projectPath, rel);
  if (!full) return { ok: false, error: '拒绝越界操作：产出路径不在项目目录内' };
  const ext = path.extname(full).toLowerCase();
  if (OUTPUT_EXTS.indexOf(ext) < 0) return { ok: false, error: '不是可识别的产出文件' };
  const built = outputScanProduced(projectPath, full);
  if (!built) {
    let exists = false;
    try { exists = fs.existsSync(full); } catch (e) {}
    return { ok: false, error: exists ? '产出文件不可用' : '产出文件不存在' };
  }
  return { ok: true, kind: 'scan', rel: built.rel, produced: built.produced };
}

/* 解析关联来源工程：必须位于项目内、真实存在、是工程文件（realpath 防符号链接越界）。 */
function resolveLinkSource(projectPath, sourceRelPath, rules) {
  const rel = ledgerCore.validateRelPath(typeof sourceRelPath === 'string' ? sourceRelPath.trim() : '');
  if (!rel) return { ok: false, error: '来源工程路径无效' };
  const full = ledgerCore.resolveInsideProject(projectPath, rel);
  if (!full) return { ok: false, error: '拒绝越界操作：来源工程不在项目目录内' };
  let st = null;
  try { st = fs.statSync(full); } catch (e) { return { ok: false, error: '来源工程文件不存在' }; }
  if (!st.isFile()) return { ok: false, error: '来源工程不是文件' };
  if (!ledgerCore.realpathInside(projectPath, full, false)) {
    return { ok: false, error: '拒绝越界操作：来源工程不在项目目录内' };
  }
  const ext = path.extname(full).toLowerCase();
  if (LEDGER_ENGINEERING_EXTS.indexOf(ext) < 0) {
    return { ok: false, error: '来源工程不是可识别的工程文件（支持 .aep / .prproj / .c4d / .blend）' };
  }
  const kind = ext === '.aep' || ext === '.aepx' ? 'AE' : (ext === '.prproj' ? 'PR' : (ext === '.c4d' ? 'C4D' : 'BL'));
  const meta = ledgerNamingMeta(rel, kind, rules);
  const source = ledgerCore.buildSource({ relPath: rel, kind, contentName: meta.contentName, version: meta.version });
  if (!source) return { ok: false, error: '来源工程路径无效' };
  return { ok: true, source };
}

function ledgerNamingModeForConfig(cfg, kind) {
  try {
    return namingCore.normalizeNamingMode(kind === 'engineering' ? cfg.namingModeEngineering : cfg.namingModeOutput);
  } catch (e) { return 'simple'; }
}

/* ------------------------------------------------------------------ */
/* 项目详情                                                            */
/* ------------------------------------------------------------------ */

function buildProjectDetail(projectPath) {
  const config = loadConfig();
  const rules = loadRules();
  const now = Date.now();
  if (!projectPath || !fs.existsSync(projectPath)) return null;

  const dirName = path.basename(projectPath);
  const parsed = parseProjectFolder(dirName) || { id: '', date: '', client: '', name: dirName };
  const meta = readJsonSafe(path.join(projectPath, '.project_spec.json'));
  const notes = readNotes(projectPath);
  const eng = scanEngineering(projectPath, rules, notes.map);
  eng.sort((a, b) => b.mtime - a.mtime);
  for (const e of eng) {
    e.time = fmtRelative(e.mtime, now);
    e.modified = fmtFull(e.mtime);
    e.projId = parsed.id;
    e.projName = parsed.name;
    e.projPath = projectPath;
    try {
      const em = ledgerNamingMeta(e.relPath, e.kind, rules);
      e.displayName = em.contentName || e.name;
      e.contentName = em.contentName || '';
      e.version = em.version || '';
    } catch (err) {
      e.displayName = e.name;
      e.contentName = '';
      e.version = '';
    }
  }
  const standard = isStandardProjectDir(projectPath);
  const fold = standard ? loadProjectLedgerForDetail(projectPath) : null;
  const outputs = mergeLedgerIntoOutputs(projectPath, scanOutputs(projectPath, rules), fold, rules, config, now);
  outputs.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  // RC39 P0：结构统计改为轻量快照（只 stat 标准目录），递归计数异步补算后经 IPC 推送
  const structureSnap = buildStructureSnapshot(projectPath, rules);
  const structure = structureSnap.structure;
  const structurePending = !!structureSnap.pending;

  const outCats = { DRAFT: 0, REVIEW: 0, FINAL: 0, POSTER: 0 };
  for (const o of outputs) {
    if (o.category === 'CG') { outCats.CG = (outCats.CG || 0) + 1; continue; }
    outCats[o.category] = (outCats[o.category] || 0) + 1;
  }
  if (!outCats.CG) delete outCats.CG;

  const ledgerInfo = standard && fold ? {
    standard: true,
    exists: !!fold.exists,
    file: ledgerCore.LEDGER_FILE,
    truncated: !!fold.truncated,
    warning: fold.truncated ? '台账文件过大，仅读取前 5MB / 前 5000 行' : '',
    issues: fold.issues || null,
    events: (fold.events || []).length,
    items: (fold.items || []).length
  } : { standard: false, exists: false, file: ledgerCore.LEDGER_FILE, truncated: false, warning: '', events: 0, items: 0 };

  const stats = {
    eng: eng.length,
    outputs: outputs.length,
    main: eng.filter(e => e.mark === 'main').length,
    key: eng.filter(e => e.mark === 'key').length,
    test: eng.filter(e => e.mark === 'test').length,
    // dirsOk：目录存在且已有内容（结构页「正常 / 空 / 缺失」语义，保持不变）。
    // 结构仍在统计中（structurePending）时未知 → null，避免用半截数字 / 0 冒充结果。
    dirsOk: structurePending ? null : structure.filter(s => s.status === 'ok').length,
    // dirsPresent：目录存在即计数（详情 tab「结构 X/8」与卡片同口径）。
    dirsPresent: structure.filter(s => s.exists).length,
    dirsTotal: structure.length,
    dirsMissing: structure.filter(s => s.status === 'missing').length,
    engSize: formatSize(eng.reduce((s, e) => s + e.size, 0)),
    outCats
  };

  if (structureSnap.tasks.length) {
    try { ensureStructureRefresh(projectPath, rules, structureSnap.tasks); } catch (e) {}
  }

  return {
    id: parsed.id,
    date: parsed.date,
    client: parsed.client,
    name: parsed.name,
    fullName: dirName,
    path: projectPath,
    meta,
    hasNotes: fs.existsSync(path.join(projectPath, '.project_notes.json')),
    stats,
    eng,
    outputs,
    structure,
    structurePending,
    structureSeq: structureUpdateSeq,
    ledger: ledgerInfo
  };
}

/* ------------------------------------------------------------------ */
/* 窗口与 IPC                                                          */
/* ------------------------------------------------------------------ */

let mainWindow = null;
let quicknoteBall = null;
/* RC45：AE 面板心跳失联看门狗（仅正常启动启用；测试模式/任意 PST_* 环境变量不启动） */
let aeReviveWatcher = null;
/* RC44：产出条复用悬浮球同一套产出打开 IPC 实现（不重复校验/记录逻辑） */
let quicknoteOpenOutputImpl = null;
let quicknoteOpenOutputFolderImpl = null;

/* RC39：启动后异步自动同步已部署的旧版插件（测试/覆盖模式一律跳过）。
 * 窗口就绪后延迟触发，不阻塞启动；结果经 plugin:autosync 推送并可由 IPC 拉取。 */
let pluginAutoSyncScheduled = false;
let pluginAutoSyncResult = null;
let pluginAutoSyncErrSeq = 0;

async function runPluginAutoSyncBackground() {
  if (!pluginAutoSync.shouldAutoSyncOnStartup()) return null;
  let result;
  try {
    result = await pluginAutoSync.runStartupAutoSync({ pluginDeploy });
  } catch (e) {
    result = {
      runId: 'as-err-' + Date.now().toString(36) + '-' + (++pluginAutoSyncErrSeq),
      skipped: false,
      ok: false,
      error: String(e && e.message || e),
      notices: [],
      results: [],
      actions: []
    };
  }
  pluginAutoSyncResult = result;
  try {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('plugin:autosync', result);
    }
  } catch (e) {}
  return result;
}

function schedulePluginAutoSync() {
  if (pluginAutoSyncScheduled) return;
  pluginAutoSyncScheduled = true;
  if (!pluginAutoSync.shouldAutoSyncOnStartup()) return;
  setTimeout(() => {
    runPluginAutoSyncBackground().catch(() => {});
  }, 600);
}

/* 后台驻留 / 托盘 / 全局快捷键 / 首次提示。托盘始终只创建一个实例（ensureTray 幂等）。 */
const trayController = trayQuickOpen.createTrayController({
  app,
  Tray,
  Menu,
  globalShortcut,
  nativeImage,
  Notification,
  platform: process.platform,
  appDir: APP_DIR,
  resourcesPath: process.resourcesPath || '',
  // 只返回原始配置；由 trayController 内部统一调用一次 normalizeSettings 规范化，
  // 避免双重规范化把损坏值的 invalid / raw 提示洗掉（配置损坏时仍能提示并恢复默认清理）。
  readSettings: () => readConfigObject(),
  markHintShown: () => {
    try {
      const cfg = readConfigObject();
      cfg.trayHintShown = true;
      saveConfigObject(cfg);
    } catch (e) { logger.warn('config', '保存托盘提示状态失败', e); }
  },
  getWindow: () => mainWindow,
  createWindow: () => createWindow(),
  // 悬浮速记：全局快捷键改为打开 / 收起速记面板（与点击悬浮球共用同一实例），不再切换主窗口。
  onShortcut: () => { if (quicknoteBall) quicknoteBall.togglePanel(); },
  logger: console
});

/* ------------------------------------------------------------------ */
/* 悬浮速记球 + 当前工程速记面板（Item 16）                             */
/* ------------------------------------------------------------------ */

function quicknoteAppearance() {
  const ui = normalUiConfig(readConfigObject());
  return {
    theme: ui.theme,
    accent: ui.accent,
    fontSize: ui.fontSize,
    density: ui.density,
    fontFamily: ui.fontFamily,
    motion: ui.motion,
    ballStyle: ui.ballStyle,
    showBall: ui.showBall !== false
  };
}

function readQuicknoteBallPos() {
  try {
    const p = readConfigObject().quicknoteBallPos;
    if (p && isFinite(Number(p.x)) && isFinite(Number(p.y))) {
      return { x: Math.round(Number(p.x)), y: Math.round(Number(p.y)) };
    }
  } catch (e) {}
  return null;
}

function saveQuicknoteBallPos(pos) {
  try {
    if (!pos || !isFinite(Number(pos.x)) || !isFinite(Number(pos.y))) return;
    const cfg = readConfigObject();
    cfg.quicknoteBallPos = { x: Math.round(Number(pos.x)), y: Math.round(Number(pos.y)) };
    saveConfigObject(cfg);
  } catch (e) { logger.warn('config', '保存悬浮球位置失败', e); }
}

function _qnFirstChar(name) {
  const s = String(name || '');
  let ch = '';
  try { ch = Array.from(s.trim())[0] || ''; } catch (e) { ch = s.charAt(0); }
  return ch || '?';
}

function _qnTruthy(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'TRUE' || v === 'True';
}

function _qnSamePath(a, b) {
  return !!a && !!b && quicknoteCore.normPathKey(a) === quicknoteCore.normPathKey(b);
}

/* RC44：本次运行期间的「新产出 / 未读」追踪（仅内存，应用重启重置）。
 * 首次观察某项目时把当前已有产出作为基线（不提醒、不亮未读）；之后内容项目扫描到新的稳定身份
 * （path/prefix，mtime 变化/重复快照不重复提醒）且非缺失时才记为新产出并累计未读，直到用户打开对应产出
 * 或打开面板「最近产出」页签查看后清除。 */
const quicknoteOutputTracker = {
  seen: new Set(),
  baselined: new Set(),
  unread: []
};
function _qnTrackerPkey(projectPath) {
  return quicknoteCore.normPathKey(path.resolve(String(projectPath || '')));
}
function _qnTrackerRowId(projectPath, row) {
  const pkey = _qnTrackerPkey(projectPath);
  const identity = String((row && (row.identity || row.key || row.outputKey)) || '');
  const fallback = String((row && (row.fullPath || row.relPath || row.fileName || row.name)) || '');
  return pkey + '|' + (identity || fallback);
}
function detectQuicknoteNewOutputs(contentProject, rows) {
  const out = [];
  if (!contentProject || !contentProject.path) return out;
  const pp = path.resolve(String(contentProject.path));
  const pkey = _qnTrackerPkey(pp);
  const list = Array.isArray(rows) ? rows : [];
  const firstTime = !quicknoteOutputTracker.baselined.has(pkey);
  if (firstTime) quicknoteOutputTracker.baselined.add(pkey);
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (!row || row.missing || row.exists === false) continue;
    const id = _qnTrackerRowId(pp, row);
    if (!id || quicknoteOutputTracker.seen.has(id)) continue;
    quicknoteOutputTracker.seen.add(id);
    if (firstTime) continue;
    const entry = {
      id: id,
      pkey: pkey,
      projectPath: pp,
      projectName: contentProject.name || '',
      row: row,
      rowKey: String(row.identity || row.key || row.outputKey || '')
    };
    quicknoteOutputTracker.unread.push(entry);
    out.push(entry);
  }
  return out;
}
function quicknoteUnreadOutputRows() {
  return quicknoteOutputTracker.unread.map(e => Object.assign({}, e.row, {
    unreadId: e.id,
    outputId: e.id,
    projectPath: e.projectPath
  }));
}
function markQuicknoteUnreadRead(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const ids = new Set((Array.isArray(p.ids) ? p.ids : []).map(String));
  const keys = new Set((Array.isArray(p.keys) ? p.keys : []).map(String));
  const projectFilter = p.projectPath ? _qnTrackerPkey(p.projectPath) : '';
  const removed = [];
  for (let i = quicknoteOutputTracker.unread.length - 1; i >= 0; i--) {
    const e = quicknoteOutputTracker.unread[i];
    let hit = false;
    if (p.all === true) hit = true;
    else if (p.allForProject === true && projectFilter && e.pkey === projectFilter) hit = true;
    else if (ids.size && ids.has(e.id)) hit = true;
    else if (keys.size && (keys.has(e.id) || keys.has(e.rowKey) || keys.has(String(e.row.key || '')) || keys.has(String(e.row.identity || '')))) {
      if (!projectFilter || e.pkey === projectFilter) hit = true;
    }
    if (hit) {
      quicknoteOutputTracker.unread.splice(i, 1);
      removed.unshift(e);
    }
  }
  return removed.map(e => ({
    id: e.id,
    projectPath: e.projectPath,
    row: Object.assign({}, e.row, { unreadId: e.id, outputId: e.id })
  }));
}

function buildQuickNoteSnapshot(effectiveStatus, opts) {
  const o = opts || {};
  // 已保存工程携带同一 docId 时，先把未保存新工程的待迁移备注并入工程备注，再构建状态
  try { migratePendingNotesForSavedStatus(effectiveStatus); } catch (e) {}
  const st = buildState();
  const rules = loadRules();
  const config = loadConfig();
  const active = st.activeProject || null;
  const nowMs = Date.now();
  const projectsFull = st.projects || [];
  const projects = projectsFull.map(p => ({ id: p.id, name: p.name, path: p.path }));
  const fileExists = (p) => {
    try { return fs.statSync(p).isFile(); } catch (e) { return false; }
  };
  const pathExists = (p, row) => {
    try {
      const s = fs.statSync(p);
      if (row && row.kind === 'sequence') {
        if (!s.isDirectory()) return false;
        if (row.first) {
          try { return fs.statSync(path.join(p, String(row.first))).isFile(); } catch (e2) { return false; }
        }
        return true;
      }
      return s.isFile();
    } catch (e) { return false; }
  };

  /* ---------- 1) 聚合打开文档（多宿主 / C4D 多文档）+ 真实聚焦 ---------- */
  let rawDocs = [];
  if (Array.isArray(o.openDocs)) rawDocs = o.openDocs.slice();
  else if (effectiveStatus) {
    rawDocs = (Array.isArray(effectiveStatus.docs) && effectiveStatus.docs.length)
      ? effectiveStatus.docs.slice()
      : [Object.assign({}, effectiveStatus, {
        active: true,
        activeAtMs: effectiveStatus.updatedAtMs || nowMs,
        updatedAtMs: effectiveStatus.updatedAtMs || nowMs
      })];
  }
  const docsByKey = new Map();
  for (const raw of rawDocs) {
    if (!raw || typeof raw !== 'object') continue;
    const host = quicknoteCore.normalizeHost(raw.host);
    if (!host) continue;
    const unsaved = _qnTruthy(raw.unsaved);
    const filePath = unsaved ? '' : String(raw.filePath || '').trim();
    if (!unsaved && !filePath) continue;
    if (!unsaved && !fileExists(filePath)) continue;
    const docId = String(raw.docId || '').trim();
    const rawTitle = String(raw.title || '').trim();
    const title = unsaved ? (rawTitle || '无标题项目') : (rawTitle || quicknoteCore.baseName(filePath));
    const repPath = String(raw.projectPath || '').trim();
    let owner = null;
    if (unsaved) {
      owner = repPath ? quicknoteCore.findProjectForPath(projects, repPath) : null;
    } else {
      owner = quicknoteCore.findProjectForPath(projects, filePath);
      if (owner && !quicknoteCore.relativeInProject(owner.path, filePath)) owner = null;
    }
    const doc = {
      docKey: quicknoteCore.openDocKey({
        host, docId, unsaved, title, filePath,
        projectPath: owner ? owner.path : repPath,
        projectName: owner ? owner.name : String(raw.projectName || '')
      }),
      host,
      hostLabel: quicknoteCore.hostLabel(host),
      docId,
      unsaved,
      filePath,
      fileName: filePath ? quicknoteCore.baseName(filePath) : '',
      title,
      active: _qnTruthy(raw.active),
      activeAtMs: Number(raw.activeAtMs) || 0,
      updatedAtMs: Number(raw.updatedAtMs) || 0,
      projectId: owner ? owner.id : '',
      projectName: owner ? owner.name : String(raw.projectName || ''),
      projectPath: owner ? owner.path : (unsaved ? repPath : ''),
      relPath: owner ? quicknoteCore.relativeInProject(owner.path, filePath) : '',
      owned: !!owner,
      outside: !unsaved && !owner,
      projectStatus: owner ? (_qnSamePath(owner.path, active && active.path) ? 'active' : 'other') : 'none',
      kind: '',
      displayName: unsaved ? title : '',
      matchedEngineering: false,
      engRelPath: '',
      pendingNote: '',
      pendingNoteUpdatedAt: ''
    };
    const prev = docsByKey.get(doc.docKey);
    if (!prev) {
      docsByKey.set(doc.docKey, doc);
    } else {
      prev.active = !!(prev.active || doc.active);
      prev.activeAtMs = Math.max(prev.activeAtMs || 0, doc.activeAtMs || 0);
      prev.updatedAtMs = Math.max(prev.updatedAtMs || 0, doc.updatedAtMs || 0);
      if (!prev.owned && doc.owned) {
        prev.owned = true;
        prev.projectId = doc.projectId;
        prev.projectName = doc.projectName;
        prev.projectPath = doc.projectPath;
        prev.relPath = doc.relPath;
        prev.projectStatus = doc.projectStatus;
        prev.outside = false;
      }
    }
  }
  const hostOrder = { ae: 0, c4d: 1, blender: 2 };
  const openDocs = Array.from(docsByKey.values());
  openDocs.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (b.activeAtMs !== a.activeAtMs) return b.activeAtMs - a.activeAtMs;
    // 心跳 updatedAtMs 不参与聚焦/排序 tie-break，避免多宿主交替心跳让胶囊顺序或焦点抖动
    const ha = hostOrder[a.host] == null ? 99 : hostOrder[a.host];
    const hb = hostOrder[b.host] == null ? 99 : hostOrder[b.host];
    if (ha !== hb) return ha - hb;
    return String(a.docKey).localeCompare(String(b.docKey));
  });
  let focusMode = o.focusMode === 'pinned' ? 'pinned' : 'follow';
  let pinnedDocKey = focusMode === 'pinned' ? String(o.pinnedDocKey || '') : '';
  if (pinnedDocKey && !openDocs.some(d => d.docKey === pinnedDocKey)) {
    focusMode = 'follow';
    pinnedDocKey = '';
  }
  const focusedDoc = quicknoteCore.pickFocusedDoc(openDocs, { pinnedDocKey: pinnedDocKey }) || null;
  // 所有打开文档都可以携带同 docId 的保存迁移：聚焦/固定文档优先，其余打开文档也先完成迁移
  for (const doc of openDocs) {
    if (doc.unsaved || !doc.owned) continue;
    try {
      migratePendingNotesForSavedStatus({
        host: doc.host, filePath: doc.filePath, docId: doc.docId,
        projectPath: doc.projectPath, projectName: doc.projectName, unsaved: false
      });
    } catch (e) {}
  }

  const focusProjectOwner = focusedDoc && focusedDoc.owned
    ? (projectsFull.find(p => _qnSamePath(p.path, focusedDoc.projectPath)) || null)
    : null;
  const focusProject = focusProjectOwner ? {
    id: focusProjectOwner.id,
    name: focusProjectOwner.name,
    path: focusProjectOwner.path,
    firstChar: _qnFirstChar(focusProjectOwner.name)
  } : null;
  const contentOwner = focusProjectOwner || active;
  const contentProject = contentOwner ? {
    id: contentOwner.id,
    name: contentOwner.name,
    path: contentOwner.path,
    firstChar: _qnFirstChar(contentOwner.name)
  } : null;
  if (contentProject && contentProject.path) ensureQuicknoteWatchProject(contentProject.path);

  /* ---------- 2) 内容项目（聚焦工程所属项目，无宿主工程回退激活项目）的数据 ---------- */
  let noteItems = [];
  let engRows = [];
  if (contentProject) {
    const notes = readNotes(contentProject.path);
    noteItems = notes.items;
    const noteTimeByRel = new Map();
    for (const it of noteItems) {
      if (!it || !it.relPath) continue;
      const clean = quicknoteCore.cleanRelPath(it.relPath);
      if (!clean) continue;
      const raw = it.noteUpdatedAt ? String(it.noteUpdatedAt) : (it.updatedAt ? String(it.updatedAt) : '');
      const ms = quicknoteCore.parseTimestampMs(raw);
      const label = ms > 0 ? quicknoteCore.formatTimeLabel(ms, nowMs) : raw;
      if (label) noteTimeByRel.set(clean.toLowerCase(), label);
    }
    engRows = scanEngineering(contentProject.path, rules, notes.map).map(e => {
      const fileName = e.name;
      const kind = e.kind;
      const mtimeRaw = Number(e.mtime);
      const mtimeMs = Number.isFinite(mtimeRaw) && mtimeRaw > 0 ? mtimeRaw : 0;
      const cleanRel = quicknoteCore.cleanRelPath(e.relPath);
      return {
        relPath: e.relPath,
        fileName: fileName,
        fullPath: e.fullPath,
        kind: kind,
        mark: e.mark,
        note: e.note,
        displayName: quicknoteCore.engineeringDisplayName(fileName, kind),
        mtimeMs: mtimeMs,
        mtimeLabel: mtimeMs > 0 ? quicknoteCore.formatTimeLabel(mtimeMs, nowMs) : '',
        noteTimeLabel: noteTimeByRel.get(cleanRel.toLowerCase()) || ''
      };
    });
  }

  // 未保存聚焦文档的待迁移备注
  if (focusedDoc && focusedDoc.unsaved) {
    try {
      const pstore = readPendingUnsavedStore();
      const pitem = findPendingNoteItem(pstore, focusedDoc.host, focusedDoc.docId, focusedDoc.projectPath, focusedDoc.title);
      if (pitem) {
        focusedDoc.pendingNote = String(pitem.note || '');
        focusedDoc.pendingNoteUpdatedAt = String(pitem.noteUpdatedAt || pitem.updatedAt || '');
      }
    } catch (e) {}
  }

  // 打开文档补充 Kind/显示名/工程命中（用于胶囊、顶部聚焦信息与快捷操作）
  const focusedHit = (focusedDoc && focusedDoc.owned && !focusedDoc.unsaved && contentProject &&
    _qnSamePath(focusedDoc.projectPath, contentProject.path))
    ? (engRows.find(e => quicknoteCore.sameRelPath(e.relPath, focusedDoc.relPath)) || null)
    : null;
  if (focusedDoc) {
    if (focusedDoc.unsaved) {
      focusedDoc.kind = '';
      focusedDoc.displayName = focusedDoc.title || '无标题项目';
    } else if (focusedHit) {
      focusedDoc.kind = focusedHit.kind;
      focusedDoc.displayName = focusedHit.displayName;
      focusedDoc.matchedEngineering = true;
      focusedDoc.engRelPath = focusedHit.relPath;
    } else {
      focusedDoc.kind = quicknoteKindForFileName(focusedDoc.fileName);
      focusedDoc.displayName = quicknoteCore.engineeringDisplayName(focusedDoc.fileName, focusedDoc.kind);
    }
  }
  for (const doc of openDocs) {
    if (doc.unsaved) {
      doc.kind = '';
      doc.displayName = doc.title || '无标题项目';
    } else if (contentProject && doc.owned && _qnSamePath(doc.projectPath, contentProject.path)) {
      const h = engRows.find(e => quicknoteCore.sameRelPath(e.relPath, doc.relPath)) || null;
      if (h) {
        doc.kind = h.kind;
        doc.displayName = h.displayName;
        doc.matchedEngineering = true;
        doc.engRelPath = h.relPath;
      } else {
        doc.kind = quicknoteKindForFileName(doc.fileName);
        doc.displayName = quicknoteCore.engineeringDisplayName(doc.fileName, doc.kind);
      }
    } else {
      doc.kind = quicknoteKindForFileName(doc.fileName);
      doc.displayName = quicknoteCore.engineeringDisplayName(doc.fileName, doc.kind);
    }
    doc.isFocused = !!(focusedDoc && doc.docKey === focusedDoc.docKey);
  }

  const focusedOpen = focusedDoc ? {
    status: focusedDoc.unsaved ? 'unsaved' : (focusedDoc.outside ? 'outside' : 'open'),
    unsaved: !!focusedDoc.unsaved,
    host: focusedDoc.host,
    hostLabel: focusedDoc.hostLabel,
    docId: focusedDoc.docId,
    title: focusedDoc.unsaved ? focusedDoc.title : focusedDoc.fileName,
    filePath: focusedDoc.filePath,
    fileName: focusedDoc.fileName,
    relPath: focusedDoc.relPath,
    projectId: focusedDoc.projectId,
    projectName: focusedDoc.projectName,
    projectPath: focusedDoc.projectPath,
    projectStatus: focusedDoc.projectStatus,
    owned: focusedDoc.owned,
    outside: focusedDoc.outside,
    active: !!focusedDoc.active,
    kind: focusedDoc.kind || '',
    displayName: focusedDoc.displayName || (focusedDoc.unsaved ? focusedDoc.title : focusedDoc.fileName),
    matchedEngineering: !!focusedDoc.matchedEngineering,
    engRelPath: focusedDoc.engRelPath || '',
    pendingNote: focusedDoc.pendingNote || '',
    pendingNoteUpdatedAt: focusedDoc.pendingNoteUpdatedAt || '',
    docKey: focusedDoc.docKey
  } : { status: 'none' };

  /* ---------- 3) 兼容旧字段 currentOpen（相对配置激活项目）+ 聚焦字段 ---------- */
  const resolved = quicknoteCore.resolveCurrentOpen(effectiveStatus, projects, active, { fileExists });
  let hit = null;
  if (resolved.status === 'unsaved') {
    resolved.kind = '';
    resolved.displayName = resolved.title || '无标题项目';
    resolved.matchedEngineering = false;
    resolved.engRelPath = '';
    resolved.pendingNote = '';
    resolved.pendingNoteUpdatedAt = '';
    try {
      const pstore = readPendingUnsavedStore();
      const pitem = findPendingNoteItem(pstore, resolved.host, resolved.docId, resolved.projectPath, resolved.title);
      if (pitem) {
        resolved.pendingNote = String(pitem.note || '');
        resolved.pendingNoteUpdatedAt = String(pitem.noteUpdatedAt || pitem.updatedAt || '');
      }
    } catch (e) {}
  } else if (resolved.status !== 'none') {
    if (contentProject && _qnSamePath(resolved.projectPath, contentProject.path)) {
      hit = engRows.find(e => quicknoteCore.sameRelPath(e.relPath, resolved.relPath)) || null;
    }
    resolved.kind = hit ? hit.kind : quicknoteKindForFileName(resolved.fileName);
    resolved.displayName = hit ? hit.displayName : quicknoteCore.engineeringDisplayName(resolved.fileName, resolved.kind);
  }
  resolved.matchedEngineering = !!hit;
  resolved.engRelPath = hit ? hit.relPath : '';

  const focusedCurrentRel = (focusedDoc && focusedDoc.owned && !focusedDoc.unsaved && contentProject &&
    _qnSamePath(focusedDoc.projectPath, contentProject.path)) ? focusedDoc.relPath : '';
  const engineering = engRows.map(e => Object.assign({}, e, {
    isCurrent: !!(focusedCurrentRel && quicknoteCore.sameRelPath(focusedCurrentRel, e.relPath))
  }));

  let recentNotes = quicknoteCore.buildRecentNotes(
    noteItems,
    engRows,
    quicknoteCore.RECENT_LIMIT,
    nowMs,
    contentProject ? { projectPath: contentProject.path, fileExists } : null
  );
  if (contentProject && recentNotes.length) {
    recentNotes = recentNotes.map(r => {
      let mtimeMs = Number(r.mtimeMs) || 0;
      let mtimeLabel = r.mtimeLabel || (mtimeMs > 0 ? quicknoteCore.formatTimeLabel(mtimeMs, nowMs) : '');
      if (!mtimeMs && r.relPath) {
        const full = quicknoteCore.resolveProjectRelFull(contentProject.path, r.relPath);
        if (full) {
          try {
            const st = fs.statSync(full);
            if (st.isFile()) {
              const ms = Number(st.mtimeMs);
              if (Number.isFinite(ms) && ms > 0) {
                mtimeMs = ms;
                mtimeLabel = quicknoteCore.formatTimeLabel(ms, nowMs);
              }
            }
          } catch (e) {}
        }
      }
      return Object.assign({}, r, {
        displayName: r.displayName || quicknoteCore.engineeringDisplayName(r.fileName, r.kind),
        mtimeMs: mtimeMs,
        mtimeLabel: mtimeLabel || ''
      });
    });
  }
  const quickOpen = engRows
    .slice()
    .sort((a, b) => {
      const d = (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0);
      if (d) return d;
      return String(a.fileName || '').localeCompare(String(b.fileName || ''), 'zh-CN');
    })
    .map(e => ({
      relPath: e.relPath,
      fileName: e.fileName,
      fullPath: e.fullPath,
      kind: e.kind,
      mark: e.mark,
      displayName: e.displayName,
      mtimeMs: e.mtimeMs,
      mtimeLabel: e.mtimeLabel
    }));

  /* ---------- 4) 最近产出（扫描 + 台账合并，复用 recent-outputs-core） ---------- */
  let recentOutputs = [];
  if (contentProject) {
    try {
      const fold = isStandardProjectDir(contentProject.path) ? loadProjectLedgerForDetail(contentProject.path) : null;
      const scanned = scanOutputs(contentProject.path, rules);
      const merged = mergeLedgerIntoOutputs(contentProject.path, scanned, fold, rules, config, nowMs, { includeMissing: true });
      recentOutputs = recentOutputsCore.buildRecentOutputs(merged, { nowMs, pathExists })
        .map(r => Object.assign({}, r, { projectPath: contentProject ? contentProject.path : '' }));
    } catch (e) { recentOutputs = []; }
  }
  /* RC44：识别本次快照相对基线的新增产出（仅首次观察到的新产出出现在 newOutputs，用于产出条排队；unreadOutputs 为本次运行累计未读） */
  let newOutputs = [];
  let unreadOutputs = [];
  if (contentProject) {
    try {
      const newEntries = detectQuicknoteNewOutputs(contentProject, recentOutputs);
      newOutputs = newEntries.map(e => Object.assign({}, e.row, {
        unreadId: e.id,
        outputId: e.id,
        projectPath: e.projectPath
      }));
    } catch (e) { newOutputs = []; }
  }
  try { unreadOutputs = quicknoteUnreadOutputRows(); } catch (e) { unreadOutputs = []; }

  /* ---------- 5) 已保存到已登记项目之外的非阻塞提示 ---------- */
  let outsideDoc = focusedDoc && focusedDoc.outside ? focusedDoc : null;
  if (!outsideDoc) outsideDoc = openDocs.find(d => d.outside) || null;
  const outsideSave = outsideDoc ? {
    filePath: outsideDoc.filePath,
    dirPath: path.dirname(outsideDoc.filePath),
    fileName: outsideDoc.fileName,
    host: outsideDoc.host,
    hostLabel: outsideDoc.hostLabel,
    docId: outsideDoc.docId,
    focused: !!(focusedDoc && focusedDoc.docKey === outsideDoc.docKey),
    message: '已保存到 ' + outsideDoc.filePath + '（不在已登记项目内）'
  } : null;

  const defaultTargetRelPath = (focusedHit && !(focusedDoc && focusedDoc.unsaved)) ? focusedHit.relPath : '';
  const activeOut = active ? {
    id: active.id,
    name: active.name,
    path: active.path,
    firstChar: _qnFirstChar(active.name || active.id)
  } : null;
  const projectsRoot = config.projectsRoot || '';
  return {
    active: activeOut,
    focusProject,
    contentProject,
    focusMode,
    pinnedDocKey,
    openDocs,
    focusedDoc: focusedDoc ? Object.assign({}, focusedDoc) : null,
    focusedOpen,
    outsideSave,
    projects,
    totalProjects: st.stats ? st.stats.totalProjects : projects.length,
    engineering,
    quickOpen,
    recentNotes,
    recentOutputs,
    newOutputs,
    unreadOutputs,
    unreadCount: unreadOutputs.length,
    currentOpen: resolved,
    defaultTargetRelPath,
    appearance: quicknoteAppearance(),
    path: projectsRoot,
    root: projectsRoot
  };
}

function notifyQuicknoteRefresh(force) {
  try {
    if (quicknoteBall) quicknoteBall.refresh(!!force);
  } catch (e) {}
}

function notifyMainActiveChanged(projectPath) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:activeChanged', { projectPath: String(projectPath || '') });
    }
  } catch (e) {}
}

function sendMainNavigate(payload) {
  const nav = Object.assign({}, payload || {});
  try { trayController.showWindow(); } catch (e) {}
  const win = mainWindow;
  if (!win || win.isDestroyed()) return false;
  const send = () => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:quicknoteNavigate', nav);
    } catch (e) {}
  };
  try {
    if (win.webContents && typeof win.webContents.isLoading === 'function' && win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', () => setTimeout(send, 40));
    } else {
      setTimeout(send, 20);
    }
  } catch (e) { setTimeout(send, 20); }
  return true;
}

function registerQuicknoteIpc() {
  const withFreshState = (extra) => {
    const st = quicknoteBall ? quicknoteBall.refresh(true) : null;
    return Object.assign({ ok: true }, extra || {}, { state: st });
  };

  ipcMain.handle('quicknote:saveNote', (_e, payload) => {
    try {
      const { projectPath, relPath, note, kind } = payload || {};
      if (typeof note !== 'string') return { ok: false, error: '备注内容无效' };
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const full = resolveFileInProject(chk.project, relPath);
      if (!full) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
      if (!fs.existsSync(full)) return { ok: false, error: '工程文件不存在' };
      return queueNotesWrite(() => {
        const r = mutateNotes(chk.project, relPath, kind, { appendNote: note });
        if (!r.ok) return r;
        let memo = null;
        try { memo = syncProjectMemo(chk.project); }
        catch (e) { memo = { ok: false, error: String((e && e.message) || e || '未知错误'), rawError: String((e && e.message) || e || '') }; }
        const memoSyncOk = !!(memo && memo.ok);
        const memoSyncError = memoSyncOk ? '' : ('工程备忘.txt 同步失败：' + String((memo && memo.error) || '未知错误'));
        if (!memoSyncOk) {
          // .project_notes.json 已成功落盘；仅记录备忘录同步失败，不能把备注保存误报为失败
          logger.warn('notes', '备注已保存，但工程备忘同步失败', memoSyncError + (memo && memo.rawError ? '（' + memo.rawError + '）' : ''));
        }
        try { sendNotesChanged(chk.project); } catch (e) {}
        return withFreshState({ item: r.item, memoSyncOk: memoSyncOk, memoSyncError: memoSyncError });
      });
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:savePendingNote', (_e, payload) => {
    try {
      const p = payload || {};
      if (typeof p.note !== 'string') return { ok: false, error: '备注内容无效' };
      return queueNotesWrite(() => {
        const r = appendPendingUnsavedNote(p);
        if (!r.ok) return r;
        return withFreshState({ item: r.item, pending: true, memoSyncOk: true, memoSyncError: '' });
      });
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:setActiveProject', (_e, projectPath) => {
    try {
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const cfg = readConfigObject();
      cfg.lastProjectPath = chk.project;
      cfg.noActiveProject = false;
      saveConfigObject(cfg);
      notifyMainActiveChanged(chk.project);
      return withFreshState({ projectPath: chk.project });
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:openProjectFolder', async (_e, projectPath) => {
    try {
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstQuicknoteLastOpened = { type: 'folder', path: chk.project };
        return { ok: true, suppressed: true };
      }
      const err = await shell.openPath(chk.project);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:copyProjectPath', async (_e, projectPath) => {
    try {
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      await clipboard.writeText(path.resolve(chk.project));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:openEngineering', async (_e, payload) => {
    try {
      const { projectPath, relPath } = payload || {};
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const full = resolveFileInProject(chk.project, relPath);
      if (!full) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
      if (!fs.existsSync(full)) return { ok: false, error: '工程文件不存在' };
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstQuicknoteLastOpened = { type: 'engineering', path: full, projectPath: chk.project, relPath };
        return { ok: true, suppressed: true };
      }
      const err = await shell.openPath(full);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:openEngineeringFolder', async (_e, payload) => {
    try {
      const { projectPath, relPath } = payload || {};
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const full = resolveFileInProject(chk.project, relPath);
      if (!full) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
      try {
        if (!fs.statSync(full).isFile()) return { ok: false, error: '工程文件不存在' };
      } catch (e) {
        return { ok: false, error: '工程文件不存在' };
      }
      const dir = path.dirname(full);
      if (!isInsideOrEqual(chk.project, dir)) return { ok: false, error: '拒绝越界操作：目录不在项目目录内' };
      const cleanRel = path.relative(chk.project, full);
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstQuicknoteLastOpened = { type: 'engineeringFolder', path: dir, fullPath: full, projectPath: chk.project, relPath: cleanRel };
        return { ok: true, suppressed: true };
      }
      const err = await shell.openPath(dir);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:copyEngineeringPath', async (_e, payload) => {
    try {
      const { projectPath, relPath } = payload || {};
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const full = resolveFileInProject(chk.project, relPath);
      if (!full) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
      const resolvedFull = path.resolve(full);
      await clipboard.writeText(resolvedFull);
      return { ok: true, path: resolvedFull };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  /* 最近产出快捷打开：只允许项目目录内的产出路径；序列行可带首帧文件名。
   * 文件缺失交回渲染层置灰提示，此处再次 stat 防竞态并拒绝越界。 */
  /* 项目外原生产出：仅允许打开已在该项目台账中确认登记的外部路径（不信渲染层任意绝对路径）。 */
  const matchExternalLedgerOutput = (projectPath, targetFull, kind, firstRaw) => {
    try {
      if (!isStandardProjectDir(projectPath)) return null;
      // 只读 fold：打开外部产出不得顺带向台账追加 pending 自动确认 update
      const fold = readLedgerFoldCached(projectPath);
      if (!fold) return null;
      const targetNorm = path.resolve(targetFull).toLowerCase();
      const items = fold.items || [];
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (!it || it.type !== 'output' || it.state !== 'confirmed') continue;
        const p = it.produced;
        if (!p || !p.external) continue;
        if (kind === 'sequence') {
          if (p.kind !== 'sequence') continue;
          const absDir = ledgerCore.normalizeAbsPath(p.absDir);
          if (!absDir) continue;
          if (path.resolve(absDir).toLowerCase() !== targetNorm) continue;
          const dirFull = path.resolve(absDir);
          let openPath = dirFull;
          let first = String(firstRaw || '').trim();
          if (!first) first = inferSequenceFirstFrame(dirFull, p.prefix);
          if (first) {
            if (/[\\/:]/.test(first) || first === '.' || first === '..') return null;
            const cand = path.resolve(dirFull, first);
            if (!isInsideOrEqual(dirFull, cand) || cand.toLowerCase() === dirFull.toLowerCase()) return null;
            openPath = cand;
          }
          return { openPath, kind: 'sequence', external: true };
        }
        if (p.kind !== 'file') continue;
        const abs = ledgerCore.normalizeAbsPath(p.absPath);
        if (!abs) continue;
        if (path.resolve(abs).toLowerCase() !== targetNorm) continue;
        return { openPath: path.resolve(abs), kind: 'file', external: true };
      }
      return null;
    } catch (e) {
      return null;
    }
  };

  const resolveOutputOpenTarget = (payload) => {
    const p = payload || {};
    const chk = assertProjectPath(p.projectPath);
    if (!chk.ok) return { ok: false, error: chk.error };
    const fullRaw = String(p.fullPath || '').trim();
    if (!fullRaw) return { ok: false, error: '缺少产出路径' };
    const full = path.resolve(fullRaw);
    const kind = String(p.kind || '').toLowerCase() === 'sequence' ? 'sequence' : 'file';
    if (!isInsideOrEqual(chk.project, full) || _qnSamePath(full, chk.project)) {
      const extHit = matchExternalLedgerOutput(chk.project, full, kind, p.first);
      if (!extHit) return { ok: false, error: '拒绝越界操作：产出不在项目目录内或未登记' };
      return {
        ok: true, project: chk.project, full, openPath: extHit.openPath,
        kind, relPath: String(p.relPath || ''), external: true
      };
    }
    let openPath = full;
    if (kind === 'sequence') {
      let first = String(p.first || '').trim();
      if (!first) first = inferSequenceFirstFrame(full, p.prefix);
      if (first) {
        const candidate = path.resolve(full, first);
        if (!isInsideOrEqual(full, candidate) || candidate.toLowerCase() === full.toLowerCase()) {
          return { ok: false, error: '拒绝越界操作：序列帧不在产出目录内' };
        }
        openPath = candidate;
      }
    }
    return { ok: true, project: chk.project, full, openPath, kind, relPath: String(p.relPath || ''), external: false };
  };

  const openQuicknoteOutput = async (payload) => {
    try {
      const t = resolveOutputOpenTarget(payload);
      if (!t.ok) return { ok: false, error: t.error };
      let st = null;
      try { st = fs.statSync(t.openPath); } catch (e) { st = null; }
      if (!st) return { ok: false, error: '产出文件不存在' };
      if (t.kind === 'sequence' && t.openPath === t.full) {
        if (!st.isDirectory()) return { ok: false, error: '产出文件不存在' };
      } else if (!st.isFile()) {
        return { ok: false, error: '产出文件不存在' };
      }
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstQuicknoteLastOpened = {
          type: 'output', path: t.openPath, fullPath: t.full, dirPath: path.dirname(t.openPath),
          projectPath: t.project, relPath: t.relPath, kind: t.kind
        };
        return { ok: true, suppressed: true };
      }
      const err = await shell.openPath(t.openPath);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  };
  quicknoteOpenOutputImpl = openQuicknoteOutput;
  ipcMain.handle('quicknote:openOutput', (_e, payload) => openQuicknoteOutput(payload));

  /* RC39 反馈 D：针对具体产出文件的「打开文件夹」统一走 shell.showItemInFolder(文件路径)，
   * 由资源管理器打开父目录并自动选中该文件；序列使用首帧代表文件（并在序列目录中选中首帧）。
   * 只有目标文件已缺失时才回退到打开父目录（shell.openPath(dir)）。 */
  const resolveOutputFolderTarget = (payload) => {
    const t = resolveOutputOpenTarget(payload);
    if (!t.ok) return t;
    const dir = t.kind === 'sequence' ? t.full : path.dirname(t.openPath);
    let dst = null;
    try { dst = fs.statSync(dir); } catch (e) { dst = null; }
    if (!dst || !dst.isDirectory()) return { ok: false, error: '产出所在文件夹不存在' };
    if (!t.external && !isInsideOrEqual(t.project, dir)) return { ok: false, error: '拒绝越界操作：目录不在项目目录内' };
    let selectPath = '';
    if (t.kind === 'sequence') {
      if (t.openPath && t.openPath.toLowerCase() !== t.full.toLowerCase()) selectPath = t.openPath;
    } else {
      selectPath = t.openPath;
    }
    let targetOk = false;
    if (selectPath) {
      let fst = null;
      try { fst = fs.statSync(selectPath); } catch (e) { fst = null; }
      targetOk = !!(fst && fst.isFile());
      if (!targetOk) selectPath = '';
    }
    return {
      ok: true, project: t.project, full: t.full, dir: dir, selectPath: selectPath, targetOk: targetOk,
      kind: t.kind, relPath: t.relPath, external: t.external
    };
  };

  const openOutputFolderVia = async (t) => {
    if (t.targetOk && t.selectPath) {
      shell.showItemInFolder(t.selectPath);
      return null;
    }
    return await shell.openPath(t.dir);
  };

  const openQuicknoteOutputFolder = async (payload) => {
    try {
      const t = resolveOutputFolderTarget(payload);
      if (!t.ok) return { ok: false, error: t.error };
      const via = (t.targetOk && t.selectPath) ? 'showItemInFolder' : 'openPath';
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstQuicknoteLastOpened = {
          type: 'outputFolder', path: t.dir, fullPath: t.full, projectPath: t.project, relPath: t.relPath, kind: t.kind,
          selectedPath: t.selectPath, via: via
        };
        return { ok: true, suppressed: true };
      }
      const err = await openOutputFolderVia(t);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  };
  quicknoteOpenOutputFolderImpl = openQuicknoteOutputFolder;
  ipcMain.handle('quicknote:openOutputFolder', (_e, payload) => openQuicknoteOutputFolder(payload));

  /* RC39 Step 4：最近改动页「最近产出」的打开 / 打开文件夹。校验与悬浮球共用：
   * 只允许项目目录内产出，或该项目台账已确认登记的外部路径（不信渲染层任意绝对路径）。 */
  ipcMain.handle('app:openRecentOutput', async (_e, payload) => {
    try {
      const t = resolveOutputOpenTarget(payload);
      if (!t.ok) return { ok: false, error: t.error };
      let st = null;
      try { st = fs.statSync(t.openPath); } catch (e) { st = null; }
      if (!st) return { ok: false, error: '产出文件不存在' };
      if (t.kind === 'sequence' && t.openPath === t.full) {
        if (!st.isDirectory()) return { ok: false, error: '产出文件不存在' };
      } else if (!st.isFile()) {
        return { ok: false, error: '产出文件不存在' };
      }
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstRecentOutputLastOpened = {
          type: 'output', path: t.openPath, fullPath: t.full, dirPath: path.dirname(t.openPath),
          projectPath: t.project, relPath: t.relPath, kind: t.kind, external: t.external
        };
        return { ok: true, suppressed: true };
      }
      const err = await shell.openPath(t.openPath);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('app:openRecentOutputFolder', async (_e, payload) => {
    try {
      const t = resolveOutputFolderTarget(payload);
      if (!t.ok) return { ok: false, error: t.error };
      const via = (t.targetOk && t.selectPath) ? 'showItemInFolder' : 'openPath';
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstRecentOutputLastOpened = {
          type: 'outputFolder', path: t.dir, fullPath: t.full, projectPath: t.project, relPath: t.relPath, kind: t.kind, external: t.external,
          selectedPath: t.selectPath, via: via
        };
        return { ok: true, suppressed: true, via: via, selectedPath: t.selectPath || '', dir: t.dir, fullPath: t.full, kind: t.kind };
      }
      const err = await openOutputFolderVia(t);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  /* 已保存到已登记项目之外：在资源管理器中定位并选中该文件；不移动/不改写用户文件。
   * 自动登记方案涉及项目扫描/配置/测试根校验等多处模型，待主人确认后再实现。 */
  ipcMain.handle('quicknote:openOutsideFolder', async (_e, payload) => {
    try {
      const filePath = String((payload && payload.filePath) || '').trim();
      if (!filePath || !path.isAbsolute(filePath)) return { ok: false, error: '外部保存路径无效' };
      const full = path.resolve(filePath);
      let st = null;
      try { st = fs.statSync(full); } catch (e) { st = null; }
      if (!st || !st.isFile()) return { ok: false, error: '保存的文件不存在' };
      const dir = path.dirname(full);
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstQuicknoteLastOpened = {
          type: 'outsideFolder', path: dir, filePath: full, selectedPath: full, via: 'showItemInFolder'
        };
        return { ok: true, suppressed: true };
      }
      shell.showItemInFolder(full);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  /* 项目详情「产出」列表 / 详情右侧「在文件夹中显示」：
   * 与悬浮球 / 最近产出共用同一套校验与定位逻辑，序列优先选中首帧；首帧缺失时回退打开序列目录本身。 */
  ipcMain.handle('app:openOutputFolder', async (_e, payload) => {
    try {
      const t = resolveOutputFolderTarget(payload);
      if (!t.ok) return { ok: false, error: t.error };
      const via = (t.targetOk && t.selectPath) ? 'showItemInFolder' : 'openPath';
      if (process.env.PST_QUICKNOTE_NO_OPEN === '1') {
        global.__pstProjectOutputLastOpened = {
          type: 'outputFolder', path: t.dir, fullPath: t.full, projectPath: t.project, relPath: t.relPath, kind: t.kind, external: t.external,
          selectedPath: t.selectPath, via: via
        };
        return { ok: true, suppressed: true, via: via, selectedPath: t.selectPath || '', dir: t.dir, fullPath: t.full, kind: t.kind };
      }
      const err = await openOutputFolderVia(t);
      return err ? { ok: false, error: err } : { ok: true, via: via };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  /* RC40 缩略图：最近产出缩略图（桌面端最近产出列表 / 右侧详情预览 / 悬浮球最近产出）。
   * 只允许经 resolveOutputOpenTarget 校验通过的已登记产出文件/序列首帧；缓存只写 userData/thumbnails。
   * 失败/超时返回 { ok:false }，由渲染层回退彩色类型图标，不抛到主流程。 */
  let outputThumbnailCache = null;
  const getOutputThumbnailCache = () => {
    if (!outputThumbnailCache) {
      outputThumbnailCache = thumbnailCacheModule.createThumbnailCache({
        userDataDir: app.getPath('userData'),
        nativeImage,
        resolveOutputTarget: (payload) => resolveOutputOpenTarget(payload)
      });
      try { global.__pstThumbnailCache = outputThumbnailCache; } catch (e) {}
      try { outputThumbnailCache.init().catch(() => {}); } catch (e) {}
    }
    return outputThumbnailCache;
  };
  const handleOutputThumbnail = async (_e, payload) => {
    try {
      return await getOutputThumbnailCache().getForOutput(payload || {});
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  };
  ipcMain.handle('app:getOutputThumbnail', handleOutputThumbnail);
  ipcMain.handle('quicknote:getOutputThumbnail', handleOutputThumbnail);

  /* RC39 反馈 C：快捷打开「全部项目」按需扫描所有项目的工程（不改动既有当前项目快捷打开列表）。
   * 复核 P2-4：异步分片扫描 + 5s 缓存 + 过期先返回旧缓存并后台刷新；备注变化使缓存失效。 */
  ipcMain.handle('quicknote:getAllEngineering', async (_e, payload) => {
    try {
      const force = !!(payload && payload.force);
      const config = loadConfig();
      const root = config.projectsRoot || '';
      const nowMs = Date.now();
      const age = nowMs - allEngineeringCache.at;
      if (!force && allEngineeringCache.rows && allEngineeringCache.root === root) {
        if (age < ALL_ENG_CACHE_TTL_MS) {
          allEngineeringStats.cacheHits += 1;
          refreshAllEngineeringStatsView();
          return {
            ok: true, rows: allEngineeringCache.rows, cached: true, stale: false,
            scanning: !!allEngineeringScan, scannedAt: allEngineeringCache.at,
            scanId: allEngineeringCache.scanId || 0, ageMs: age
          };
        }
        // 过期：立即返回旧缓存保证界面不等待，同时后台重扫并在完成后推送刷新事件。
        allEngineeringStats.staleHits += 1;
        if (!allEngineeringScan) {
          allEngineeringStats.bgRefreshes += 1;
          try { startAllEngineeringScan(root, loadRules()); } catch (e) {}
        }
        refreshAllEngineeringStatsView();
        return {
          ok: true, rows: allEngineeringCache.rows, cached: true, stale: true,
          scanning: true, scannedAt: allEngineeringCache.at,
          scanId: allEngineeringCache.scanId || 0, ageMs: age
        };
      }
      // 首次加载 / 强制刷新：若有在途扫描先等它结束；force 需要保证拿到发起请求后的最新结果，再扫一次。
      if (allEngineeringScan) {
        try { await allEngineeringScan; } catch (e) {}
        if (!force && allEngineeringCache.rows && allEngineeringCache.root === root) {
          allEngineeringStats.cacheHits += 1;
          refreshAllEngineeringStatsView();
          return {
            ok: true, rows: allEngineeringCache.rows, cached: false, stale: false,
            scanning: !!allEngineeringScan, scannedAt: allEngineeringCache.at,
            scanId: allEngineeringCache.scanId || 0, ageMs: Date.now() - allEngineeringCache.at
          };
        }
      }
      const res = await startAllEngineeringScan(root, loadRules());
      if (res && res.error) return { ok: false, rows: [], error: res.error };
      return {
        ok: true, rows: res.rows, cached: false, stale: false,
        scanning: !!allEngineeringScan, scannedAt: res.at,
        scanId: res.scanId, scanMs: res.ms, ageMs: Date.now() - res.at
      };
    } catch (e) {
      return { ok: false, rows: [], error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('quicknote:getSoftwareIcons', async () => {
    try {
      const r = await softwareIcons.getSoftwareIcons();
      const src = (r && r.icons) || {};
      const keys = softwareIcons.APP_KEYS || Object.keys(src);
      const icons = {};
      for (const app of keys) {
        const rec = src[app];
        if (rec && typeof rec.dataUrl === 'string' && rec.dataUrl) icons[app] = rec.dataUrl;
      }
      return { ok: true, icons: icons };
    } catch (e) {
      return { ok: false, icons: {}, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:openRecent', async (_e, payload) => {
    try {
      const { projectPath, relPath } = payload || {};
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const nextState = quicknoteBall ? await quicknoteBall.closePanel() : null;
      sendMainNavigate({ view: 'project', projectPath: chk.project, relPath: String(relPath || '') });
      return { ok: true, state: nextState };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:openHome', async () => {
    try {
      const nextState = quicknoteBall ? await quicknoteBall.closePanel() : null;
      sendMainNavigate({ view: 'home' });
      return { ok: true, state: nextState };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('quicknote:openAll', async () => {
    try {
      const nextState = quicknoteBall ? await quicknoteBall.closePanel() : null;
      sendMainNavigate({ view: 'all' });
      return { ok: true, state: nextState };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });
}

quicknoteBall = quicknoteBallModule.createQuickNoteController({
  app,
  BrowserWindow,
  ipcMain,
  screen,
  powerMonitor,
  readBallPos: readQuicknoteBallPos,
  saveBallPos: saveQuicknoteBallPos,
  buildSnapshot: buildQuickNoteSnapshot,
  markOutputsRead: markQuicknoteUnreadRead,
  openOutput: (payload) => (quicknoteOpenOutputImpl ? quicknoteOpenOutputImpl(payload) : Promise.resolve({ ok: false, error: '打开产出暂不可用' })),
  openOutputFolder: (payload) => (quicknoteOpenOutputFolderImpl ? quicknoteOpenOutputFolderImpl(payload) : Promise.resolve({ ok: false, error: '打开产出文件夹暂不可用' })),
  stripHtmlPath: path.join(__dirname, 'renderer', 'quicknote-strip.html'),
  stripPreloadPath: path.join(__dirname, 'quicknote-strip-preload.js'),
  stripDurationMs: process.env.PST_QUICKNOTE_STRIP_MS ? Number(process.env.PST_QUICKNOTE_STRIP_MS) : undefined,
  logger: console
});

// 界面缩放：用 Chromium 的页面缩放因子，整窗等比缩放并重新排版，
// 不裁切、不错位；持久化在 config.ui.zoomScale，重启后恢复。
function applyUiZoom(scale) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const z = normalZoomScale(scale) / 100;
  try { mainWindow.webContents.setZoomFactor(z); } catch (e) {}
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    frame: false,
    backgroundColor: '#F6F6F7',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.webContents.on('console-message', ({ level, message, lineNumber: line, sourceId }) => {
    if (process.env.PST_CAPTURE_DIR) console.log('[renderer:' + level + '] ' + message + ' (' + sourceId + ':' + line + ')');
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.webContents.on('did-finish-load', () => {
    try { applyUiZoom(loadConfig().ui.zoomScale); } catch (e) {}
  });
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    try { applyUiZoom(loadConfig().ui.zoomScale); } catch (e) {}
    // 启动后静默检查一次更新：失败不弹窗，不打断当前工作。
    if (!process.env.PST_RC5_CAPTURE && !process.env.PST_RC6_CAPTURE && !process.env.PST_RC7_CAPTURE && !process.env.PST_RC8_CAPTURE && !process.env.PST_RC9_CAPTURE && !process.env.PST_RC10_CAPTURE && !process.env.PST_RC11_CAPTURE && !process.env.PST_RC12_CAPTURE && !process.env.PST_RC13_CAPTURE && !process.env.PST_RC14_CAPTURE && !process.env.PST_RC15_CAPTURE && !process.env.PST_RC16_CAPTURE && !process.env.PST_RC17_CAPTURE && !process.env.PST_RC18_CAPTURE && !process.env.PST_RC21_CAPTURE && !process.env.PST_RC22_CAPTURE && !process.env.PST_RC23_CAPTURE) updater.scheduleStartupCheck();
    // RC39：窗口就绪后异步检测/同步旧版插件（测试覆盖模式内部自动跳过）。
    schedulePluginAutoSync();
    if (process.env.PST_CAPTURE_DIR) {
      setTimeout(() => runCapture(mainWindow, process.env.PST_CAPTURE_DIR), 400);
    }
  });

  mainWindow.on('maximize', () => mainWindow.webContents.send('win:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('win:maximized', false));

  mainWindow.on('closed', () => {
    mainWindow = null;
    // 常驻悬浮球存在时 window-all-closed 不会再触发：主窗口真正关闭（未隐藏到托盘 / 托盘不可用）时在这里退出。
    if (!trayController.isQuitting()) {
      let desktop = { closeToTray: true };
      try { desktop = trayQuickOpen.normalizeSettings(readConfigObject()); } catch (e) {}
      if (!desktop.closeToTray || !trayController.getState().trayCreated) {
        try { app.quit(); } catch (e) {}
      }
    }
  });
  // 关闭（X）默认隐藏到托盘；托盘菜单「退出」/ before-quit / 更新重启等真正退出时放行。
  trayController.attachWindow(mainWindow);
  // 录制快捷键期间若窗口失焦、关闭、刷新或渲染进程异常，立即结束录制并恢复原快捷键，
  // 绝不让全局快捷键停留在未注册状态。
  const cancelShortcutCapture = () => {
    try { trayController.cancelShortcutCapture(); } catch (e) {}
  };
  mainWindow.on('blur', () => { if (trayController.isShortcutCaptureActive()) cancelShortcutCapture(); });
  mainWindow.on('closed', cancelShortcutCapture);
  try {
    mainWindow.webContents.on('render-process-gone', cancelShortcutCapture);
    mainWindow.webContents.on('did-start-navigation', (_e, _url, _isInPlace, isMainFrame) => {
      if (isMainFrame) cancelShortcutCapture();
    });
  } catch (e) {}
  return mainWindow;
}

/* 回归脚本收尾退出：app.exit() 会直接拆除主进程；若渲染层启动时发起的软件图标读取
 * （app.getFileIcon 走系统 Shell 原生调用）尚未返回，原生调用可能落在已拆除的进程上，
 * 偶发 0xC0000005。退出前等进行中的图标扫描自然结束（最多 3 秒），超时仍照常退出。 */
async function exitRegression(code) {
  try {
    if (typeof softwareIcons.whenIdle === 'function') {
      let timer = null;
      try {
        await Promise.race([
          softwareIcons.whenIdle(),
          new Promise(resolve => {
            timer = setTimeout(resolve, 3000);
            if (timer && typeof timer.unref === 'function') timer.unref();
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  } catch (e) {}
  app.exit(code);
}

/* 截图自动化：依次驱动渲染进程到 5 个目标视图并截取 PNG */
async function runCapture(win, dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const st = buildState();
    const firstProj = st.projects[0];
    const firstRecent = st.recent.length && st.recent[0].items.length ? st.recent[0].items[0] : null;

    // 等待渲染进程就绪
    for (let i = 0; i < 50; i++) {
      const ready = await win.webContents.executeJavaScript('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())');
      if (ready) break;
      await new Promise(r => setTimeout(r, 200));
    }

    // 最近改动 / 项目详情按工程标记筛选 + 全部项目激活项目强调回归（临时 userData，见 scripts/run-quicklocate-regression.js）
    if (process.env.PST_QUICKLOCATE_REG) {
      const { runRegression } = require('./regression-quicklocate');
      const r = await runRegression({
        win, dir,
        readConfig: readConfigObject,
        userConfigPath
      });
      console.log('[capture] quicklocate regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // 全部项目「卡片模式 + 分组调整」回归（只使用临时 userData，见 scripts/run-cards-group-regression.js）
    if (process.env.PST_CARDS_GROUP_REG) {
      const { runRegression } = require('./regression-all-cards-group');
      const r = await runRegression({
        win, dir,
        readConfig: readConfigObject,
        userConfigPath
      });
      console.log('[capture] cards-group regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // 托盘 / 关闭驻留 / 单实例 / 全局快捷键回归（只使用临时 userData，见 scripts/run-tray-regression.js）
    if (process.env.PST_TRAY_REG) {
      const { runRegression } = require('./regression-tray');
      const r = await runRegression({
        win, dir,
        app,
        tray: trayController,
        quicknote: quicknoteBall,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] tray regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // 悬浮球 + 当前工程速记面板回归（只使用临时 userData / 临时状态目录，见 scripts/run-quicknote-regression.js）
    if (process.env.PST_QUICKNOTE_REG) {
      const { runRegression } = require('./regression-quicknote');
      const r = await runRegression({
        win, dir,
        app,
        tray: trayController,
        quicknote: quicknoteBall,
        quicknoteCore,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] quicknote regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC23 回归：搜索右置 / 无表头 / 深浅色开关 / 主重点强化 / 软件图标 / 设置导航 / 新建项目
    if (process.env.PST_RC23_REG) {
      const { runRegression } = require('./regression-rc23');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC23_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc23 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC23 交付截图
    if (process.env.PST_RC23_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc23');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC23_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC22 回归：软件图标 / 精简页头 / 28px 字母牌 / 工具条重排 / 去阴影 / 对比度
    if (process.env.PST_RC22_REG) {
      const { runRegression } = require('./regression-rc22');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC22_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc22 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC22 交付截图：真实软件图标 / 精简详情头 / 字母牌 / 工具条 / 无阴影
    if (process.env.PST_RC22_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc22');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC22_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC21 回归：顶栏 56 + 居中胶囊 / 侧栏切换 / 新中性配色 / 全功能回归
    if (process.env.PST_RC21_REG) {
      const { runRegression } = require('./regression-rc21');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC21_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc21 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC21 交付截图：新顶栏 / 侧栏模式 / 全站新配色 / 全功能页面
    if (process.env.PST_RC21_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc21');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC21_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC18 回归：标题栏 / 圆角 / 分组 / 默认值弹窗 / 标记 / 插件纵向
    if (process.env.PST_RC18_REG) {
      const { runRegression } = require('./regression-rc18');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC18_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc18 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC18 交付截图：标题栏拖动 / 无竖条 / 圆角 / 分段居中 / 时间分组 / 标记图标 / 插件纵向 / 默认值弹窗
    if (process.env.PST_RC18_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc18');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC18_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC17 回归：写操作 / 设置全窗 / 9 项外观 / 引导 / 空目录 / 老用户
    if (process.env.PST_RC17_REG) {
      const { runRegression } = require('./regression-rc17');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC17_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc17 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC17 交付截图：设置全窗（浅/深）+ 9 项外观 + 深色主界面 + 缩放 / 强调色 / 侧栏 / 时间
    if (process.env.PST_RC17_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc17');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC17_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC16 回归：写操作 / 引导 / 空目录 / 老用户（外观 / 月份折叠 / 产出检查器）
    if (process.env.PST_RC16_REG) {
      const { runRegression } = require('./regression-rc16');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC16_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc16 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC16 交付截图：rc16 的 16 页 + 外观 / 月份折叠 / hover / 检查器 / 标记等新增证据
    if (process.env.PST_RC16_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc16');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC16_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC15 回归：写操作 / 引导 / 空目录 / 老用户（v4 版式）
    if (process.env.PST_RC15_REG) {
      const { runRegression } = require('./regression-rc15');
      const r = await runRegression({
        win, dir,
        mode: String(process.env.PST_RC15_REG),
        computeRenamePlan,
        readConfig: readConfigObject,
        userConfigPath,
        dialog
      });
      console.log('[capture] rc15 regression ->', r.pass ? 'PASS' : 'FAIL');
      await exitRegression(r.pass ? 0 : 1);
      return;
    }

    // RC15 交付截图：v4 版式（240px 侧栏 / 44px 标题栏 / 360px 检查器 / 引导覆盖层）
    if (process.env.PST_RC15_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc15');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC15_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC14 交付截图：分组标题 + 行 Box / 月份折叠 / 详情两行固定 / 产出图标 / 侧栏底部设置
    if (process.env.PST_RC14_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc14');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC14_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC13 交付截图：字号阶 / 单行工具栏 / 36px 表头 / 设置单标题 / 激活行 / 卡片 hover / 单套引导进度
    if (process.env.PST_RC13_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc13');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC13_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC12 交付截图：左侧栏 + 顶部标题栏 / 字重 / 最近改动 / 全部项目 / 项目详情 / 设置页内菜单 / 引导
    if (process.env.PST_RC12_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc12');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC12_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC11 交付截图：标题栏 / 相对时间 / 检查器顺序 / 详情头部 / 卡片（见 shot-capture-rc11.js / run-rc11-shots.js）
    if (process.env.PST_RC11_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc11');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC11_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC10 交付截图：详情头部 / 页头 / 设置版式 / 数字列 / 字号（见 shot-capture-rc10.js / run-rc10-shots.js）
    if (process.env.PST_RC10_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc10');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC10_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC9 交付截图：设置入口收进主侧栏（见 shot-capture-rc9.js / run-rc9-shots.js）
    if (process.env.PST_RC9_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc9');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC9_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC8 交付截图：字重 / 行距 / 全部项目分组 / 详情头部（见 shot-capture-rc8.js / run-rc8-shots.js）
    if (process.env.PST_RC8_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc8');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC8_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC7 交付截图：slate + jade 视觉体系（见 shot-capture-rc7.js / run-rc7-shots.js）
    if (process.env.PST_RC7_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc7');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC7_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC6 交付截图：正常模式 + 纯示例数据（见 shot-capture-rc6.js / run-rc6-shots.js）
    if (process.env.PST_RC6_CAPTURE) {
      const { runShotCapture } = require('./shot-capture-rc6');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC6_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC5 交付截图：正常模式 + 纯示例数据（见 shot-capture.js / run-rc5-shots.js）
    if (process.env.PST_RC5_CAPTURE) {
      const { runShotCapture } = require('./shot-capture');
      await runShotCapture({ win, dir, mode: String(process.env.PST_RC5_CAPTURE), state: st });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // 首次启动引导 / 空目录首次启动 E2E：只跑引导相关场景
    if (process.env.PST_ONBOARD_E2E) {
      await runOnboardingScenarios(win, dir, String(process.env.PST_ONBOARD_E2E));
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // 更新四态证据截图：注入状态，不发真实网络请求
    if (process.env.PST_UPDATE_STATES_CAPTURE) {
      const { runUpdateStateCapture } = require('./update-states-capture');
      await runUpdateStateCapture({ win, dir });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // 自动更新 E2E：更新源不可达 / 已是最新 / 发现新版本
    if (process.env.PST_UPDATE_E2E) {
      const { runUpdateScenarios } = require('./update-e2e');
      await runUpdateScenarios({ win, dir, updater });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    // RC37 更新源 E2E：默认国内源 / 切换 GitHub / 自定义 / 校验 / 重启保持 / PST_UPDATE_FEED_URL 覆盖
    if (process.env.PST_UPDATE_SOURCE_E2E) {
      const { runUpdateSourceScenarios } = require('./update-source-e2e');
      await runUpdateSourceScenarios({ win, dir, updater });
      console.log('[capture] done ->', dir);
      app.quit();
      return;
    }

    const shots = [
      ['1-recent.png', { page: 'recent' }],
      ['2-inspector.png', firstRecent ? { page: 'recent', select: firstRecent.key } : { page: 'recent' }],
      ['3-detail-eng.png', firstProj ? { page: 'detail', detailPath: firstProj.path, detailView: 'proj' } : { page: 'detail' }],
      ['4-all-cards.png', { page: 'all', wallMode: 'cards' }],
      ['5-settings.png', { page: 'settings' }]
    ];

    for (const [name, spec] of shots) {
      await win.webContents.executeJavaScript('window.__pst.apply(' + JSON.stringify(spec) + ')');
      await new Promise(r => setTimeout(r, 300));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(dir, name), img.toPNG());
      console.log('[capture]', name);
    }
    if (process.env.PST_E2E === '1') {
      await runWriteScenarios(win, dir);
    }
    if (process.env.PST_PLUGIN_E2E === '1') {
      const { runPluginScenarios } = require('./plugin-e2e');
      await runPluginScenarios({ win, dir, pluginDeploy });
    }
    console.log('[capture] done ->', dir);
    app.quit();
  } catch (e) {
    console.error('[capture] failed:', e);
    app.quit();
  }
}

/* 首次启动引导 / 空目录首次启动 E2E。
 * mode = 'full'：完整走完 4 步引导并加载示例项目；
 * mode = 'empty'：空目录首次启动，验证不会自动写真实项目/插件目录后跳过。 */
async function runOnboardingScenarios(win, dir, mode) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[onboard-e2e] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const shot = async name => {
    await sleep(300);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const js = code => win.webContents.executeJavaScript(code);
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 12000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;e.click();return true;})()');
  const textOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?e.textContent:"";})()');
  const stateRoot = () => js('window.__pst ? window.__pst.stateRoot() : ""');
  const stats = () => js('window.__pst ? window.__pst.stateStats() : null');

  const tempRoot = process.env.PST_E2E_ROOT;
  const tempRoot2 = process.env.PST_E2E_ROOT2;
  let origDialog = null;

  // 老用户升级：配置里已有项目根目录、甚至 firstRunCompleted=true（RC1–RC4 用户），
  // 只要没有 onboardingCompleted，升级后第一次也必须看到引导；根目录预填当前值。
  if (mode === 'olduser') {
    try {
      const loaded = await waitJs('!!window.__pst && window.__pst.hasState()', 15000);
      check(loaded, '老用户配置加载完成');
      const shown = await waitJs('!!document.querySelector(\'[data-ob-step]\')', 8000);
      check(shown, '老用户带配置首次升级会弹引导');
      check((await js('window.__pst.onboardingCompleted()')) === false, '升级前 onboardingCompleted 为未完成');
      await click('[data-act="ob-next"]');
      await waitJs('!!document.querySelector(".ob-root-path")', 5000);
      const prefill = await textOf('.ob-root-path');
      check(!!prefill && !!tempRoot && prefill.toLowerCase().indexOf(String(tempRoot).toLowerCase()) >= 0,
        '升级引导预填当前项目根目录', prefill);
      await shot('olduser-upgrade-onboarding.png');
      await click('[data-act="ob-skip"]');
      const left = await waitJs('document.querySelector(".ob-overlay").hidden && !!document.querySelector(".page-recent")', 8000);
      check(left, '老用户跳过引导后进入最近改动');
      const cfg = readConfigObject();
      check(cfg.onboardingCompleted === true, '跳过引导写入 onboardingCompleted', cfg.onboardingCompleted);
      check(!!(await js('window.__pst.stateRoot()')), '跳过引导保留原项目根目录', await js('window.__pst.stateRoot()'));
      await shot('olduser-upgrade-recent.png');
    } catch (e) {
      check(false, '老用户升级 E2E 执行异常', e && e.message || e);
    }
    const failedOld = checks.filter(c => !c.pass);
    console.log('[onboard-e2e] RESULT ' + (failedOld.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failedOld.length) + '/' + checks.length + ')');
    try {
      fs.writeFileSync(path.join(dir, 'e2e-olduser-report.json'), JSON.stringify({
        pass: failedOld.length === 0,
        mode,
        checks,
        finishedAt: new Date().toISOString()
      }, null, 2));
    } catch (e) {}
    return;
  }

  try {
    if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置，拒绝运行首次启动引导 E2E');
    const expectedDemoDir = sampleProjects.demoDestDir();

    // ---------- 第 1 步 ----------
    const sawStep1 = await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 15000);
    check(sawStep1, '首次启动显示引导第 1 步（欢迎）');
    const welcomeText = await textOf('.ob-body');
    check(/项目/.test(welcomeText) && /AE|After Effects|C4D|Blender/i.test(welcomeText),
      '欢迎页说明软件用途', welcomeText.slice(0, 60));
    check(await js('!!document.querySelector(".ob-overlay:not([hidden]) .ob-card")'), '引导以全窗口遮罩 + 居中卡片展示');
    check(await js('!!document.getElementById("main").inert'), '引导期间主界面不可操作');
    check(await js('(function(){var e=document.querySelector(".sidebar");return !e||getComputedStyle(e).display==="none";})()'), '引导期间隐藏左侧导航');
    check(await js('document.querySelectorAll(".ob-progress").length === 1 && document.querySelectorAll(".ob-dot,.ob-dots").length === 0'),
      '引导进度只保留顶部一套（无底部圆点）');
    await shot(mode === 'empty' ? 'firstrun-empty-1-welcome.png' : 'onboarding-1-welcome.png');

    // ---------- 第 2 步：选择项目根目录 ----------
    await click('[data-act="ob-next"]');
    check(await waitJs('!!document.querySelector(\'[data-ob-step="2"]\')', 8000), '进入引导第 2 步（选择项目根目录）');
    const ruleText = await textOf('.ob-body');
    check(/P001_20261201_客户_项目名|P\d{3}_\d{8}_/.test(ruleText) && /命名/.test(ruleText),
      '第 2 步说明项目命名规则', ruleText.slice(0, 80));
    await shot(mode === 'empty' ? 'firstrun-empty-2-root.png' : 'onboarding-2-root.png');

    origDialog = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [tempRoot] });
    await click('[data-act="ob-choose-root"]');
    const rootPicked = await waitJs('window.__pst.stateRoot() && window.__pst.stateRoot().toLowerCase()===' +
      JSON.stringify(path.resolve(tempRoot).toLowerCase()), 15000);
    check(rootPicked, '文件夹选择器能设置项目根目录', await stateRoot());
    await shot(mode === 'empty' ? 'firstrun-empty-2b-root-picked.png' : 'onboarding-2b-root-picked.png');

    // ---------- 第 3 步 ----------
    await click('[data-act="ob-next"]');
    check(await waitJs('!!document.querySelector(\'[data-ob-step="3"]\')', 8000), '进入引导第 3 步（示例 / 自有目录二选一）');
    const choiceText = await textOf('.ob-body');
    check(/示例项目/.test(choiceText) && /自己的项目/.test(choiceText), '第 3 步提供加载示例与自有目录两种选择');
    await shot(mode === 'empty' ? 'firstrun-empty-3-choice.png' : 'onboarding-3-choice.png');

    if (mode === 'full') {
      // ---------- 加载示例项目 ----------
      await click('[data-act="ob-load-demo"]');
      const loaded = await waitJs('(function(){var s=window.__pst.stateStats();var r=window.__pst.stateRoot()||"";return !!s&&s.totalProjects===8&&/demo-projects/i.test(r);})()', 40000);
      const demoStats = await stats();
      const rootNow = await stateRoot();
      check(loaded, '加载示例项目后扫描出 8 个项目', demoStats && demoStats.totalProjects);
      check(path.resolve(rootNow).toLowerCase() === path.resolve(expectedDemoDir).toLowerCase(),
        '项目根目录已指向示例项目规则目录', rootNow);
      check(!/program files|\\windows\\/i.test(rootNow), '示例目标不在 Program Files / Windows', rootNow);
      await sleep(2300);
      await shot('onboarding-3-demo-loaded.png');

      // 项目与目录结构
      const projects = await js('window.__pst.stateProjects()');
      const ids = (projects || []).map(p => p.id).sort();
      check(JSON.stringify(ids) === JSON.stringify(['P001', 'P002', 'P003', 'P004', 'P005', 'P006', 'P007', 'P008']),
        '示例项目编号为 P001–P008', ids.join(','));
      const rules = loadRules();
      let foldersOk = 0;
      for (const p of projects || []) {
        const missing = rules.folders.filter(f => {
          try { return !fs.statSync(path.join(p.path, f.replace(/\\/g, path.sep))).isDirectory(); } catch (e) { return true; }
        });
        if (missing.length === 0) foldersOk++;
      }
      check(foldersOk === 8, '每个示例项目都包含完整标准目录树', foldersOk + '/8');

      // 工程与产出文件大小 / 扩展名 / 标记
      const det = buildProjectDetail(projects[0].path);
      const allSizes = [];
      let extOk = true;
      for (const p of projects || []) {
        const d = buildProjectDetail(p.path);
        for (const e of d.eng) {
          allSizes.push(e.size);
          if (!/\.(aep|c4d|prproj|blend)$/i.test(e.name)) extOk = false;
        }
        for (const o of d.outputs) allSizes.push(o.size);
      }
      const minSize = Math.min.apply(null, allSizes);
      const maxSize = Math.max.apply(null, allSizes);
      check(allSizes.length > 0 && minSize >= 20 * 1024 && maxSize <= 200 * 1024,
        '工程/成片文件大小均在 20–200KB', allSizes.length + ' 个，' + (minSize / 1024).toFixed(1) + '–' + (maxSize / 1024).toFixed(1) + 'KB');
      check(extOk, '工程文件扩展名使用 .aep/.c4d/.prproj/.blend');

      let totalSize = 0;
      (function walk(d) {
        let entries = [];
        try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
        for (const ent of entries) {
          const full = path.join(d, ent.name);
          if (ent.isDirectory()) walk(full);
          else { try { totalSize += fs.statSync(full).size; } catch (e) {} }
        }
      })(expectedDemoDir);
      check(totalSize <= 20 * 1024 * 1024, '示例项目总体积不超过 20MB', (totalSize / 1024 / 1024).toFixed(2) + 'MB');

      const stars = new Set();
      for (const p of projects || []) {
        const notes = readNotes(p.path);
        for (const it of notes.items) stars.add(it.star === undefined ? '' : it.star);
      }
      const validStars = Array.from(stars).every(s => s === '' || s === 'main' || s === 'key' || s === 'test');
      check(validStars && stars.has('main') && stars.has('key') && stars.has('test'),
        '示例标记仅使用 main / key / test', Array.from(stars).join(','));
      check(!!det && det.stats.eng >= 3 && det.stats.outputs >= 3, '示例项目含工程与 DRAFT/REVIEW/FINAL 产出', det && (det.stats.eng + ' 工程 / ' + det.stats.outputs + ' 产出'));

      // 第 4 步 + 完成
      await click('[data-act="ob-next"]');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="4"]\')', 8000), '进入引导第 4 步（完成）');
      await shot('onboarding-4-done.png');
      await click('[data-act="ob-finish"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\') && !!document.querySelector(".page-recent")', 10000),
        '完成引导后进入主界面');

      const cfgAfter = readConfigObject();
      check(cfgAfter.onboardingCompleted === true, '完成引导后持久化 onboardingCompleted', cfgAfter.onboardingCompleted);
      await sleep(2300);
      await shot('after-load-recent.png');
      await js('window.__pst.apply({ page: "all", wallMode: "cards" })');
      await shot('after-load-all-cards.png');
      const cardCount = await js('document.querySelectorAll(".wcard").length');
      check(cardCount === 8, '全部项目页面渲染 8 张项目卡片', cardCount);

      // ================= RC4 界面整改验收（RC14 调整为三项导航 + 底部设置） =================
      // 1) 主导航 3 项且都可达；设置入口在侧栏最底部
      const navItems = await js('window.__pst.navItems()');
      const navKeys = (navItems || []).map(s => s.split(':')[0]);
      check(navKeys.length === 3 && ['recent', 'all', 'detail'].every(k => navKeys.indexOf(k) >= 0),
        '主导航为 3 项（最近动态 / 全部项目 / 项目详情）', (navItems || []).join(' | '));
      let navAllOk = true;
      const navTargets = [
        ['recent', '.page-recent'],
        ['all', '.page-wall'],
        ['detail', '.page-detail']
      ];
      for (const [key, sel] of navTargets) {
        const clicked = await click('[data-page="' + key + '"]');
        const shown = await waitJs('!!document.querySelector(' + JSON.stringify(sel) + ')', 12000);
        if (!(clicked && shown)) navAllOk = false;
      }
      check(navAllOk, '左侧 3 个主菜单均可切换并显示对应页面');
      check(await js('window.__pst.hasSidebar()'), '保留 240px 左侧导航栏');
      check((await js('window.__pst.sidebarNavCount()')) === 3, '左侧导航垂直排列 3 项', (await js('window.__pst.sidebarNavLabels()')).join(' | '));
      check(await js('window.__pst.sidebarSettingsEntry()') && await js('window.__pst.sidebarSettingsBottom()'),
        '设置入口位于侧栏最底部（导航下方、版本信息上方）');
      check(!(await js('window.__pst.titlebarHasNav()')) && !(await js('window.__pst.titlebarHasSearch()')),
        '标题栏没有导航与搜索框');
      await click('#side-settings');
      const settingsShown = await waitJs('!!document.querySelector(".page-settings")', 10000);
      check(settingsShown && await js('window.__pst.sidebarSettingsSelected()'),
        '点击侧栏底部设置可进入独立设置页并高亮入口');
      check(await js('window.__pst.settingsIsStandalone()'), '设置保持页内菜单 + 独立页面');
      await click('[data-act="back-from-settings"]');
      await waitJs('!!document.querySelector(".page-detail")', 8000);

      // 2) 项目详情是顶级入口：进入后显示当前激活项目，并可切换项目
      await click('[data-page="detail"]');
      const detailShown = await waitJs('!!document.querySelector(".page-detail .phead-name")', 12000);
      const detailTitle = await textOf('.page-detail .phead-name');
      const activeNow = await js('window.__pst.stateActive()');
      check(detailShown && !!detailTitle && (!activeNow || detailTitle.indexOf(activeNow.name) >= 0),
        '「项目详情」顶级入口显示当前激活项目', detailTitle);
      const headerNums = await js('(function(){var ns=document.querySelectorAll(".phead-nums .pnum");' +
        'return Array.prototype.map.call(ns,function(n){return {v:(n.querySelector("b")||{}).textContent||"",l:(n.querySelector("span")||{}).textContent||""};});})()');
      check(Array.isArray(headerNums) && headerNums.length === 3 &&
        headerNums[0].l === '工程' && headerNums[1].l === '产出' && headerNums[2].l === '标准目录',
        '项目详情头部右侧显示工程 / 产出 / 标准目录三个数字', JSON.stringify(headerNums));
      check(await js('!!document.querySelector(".phead-idblock .pavatar")'), '项目详情头部左侧有项目标识色块');
      check((await js('document.querySelectorAll("#detail-proj-switch option").length')) === 8,
        '项目详情右上提供「切换项目」下拉（8 个项目）');
      check(await js('!!document.querySelector(\'.phead-actions [data-act="open-folder"]\')'), '项目详情右上提供「打开项目目录」');
      check(await js('!!document.querySelector(".page-detail .badge-active")'), '项目详情页显示当前激活标识');
      check(await js('!!document.querySelector(".phead-path") && !!document.querySelector(\'[data-act="open-folder"]\')'),
        '项目详情页显示路径与打开项目目录入口');
      const pheadGeom = await js('(function(){' +
        'function r(s){var e=document.querySelector(s);return e?e.getBoundingClientRect():null;}' +
        'var h=r(".phead"),r1=r(".phead-row1"),tabs=r(".phead-tabs .segseg"),row=r(".phead-tools");' +
        'var search=r(".phead-tools .searchbox"),filters=r(".phead-tools .phead-filters");' +
        'if(!h||!r1||!tabs||!row||!search)return null;' +
        'return {height:h.height,gap:tabs.top-r1.bottom,rowGap:row.top-tabs.bottom,' +
        'tabsCenter:Math.abs((tabs.left+tabs.width/2)-(h.left+h.width/2)),' +
        'searchW:search.width,searchLeft:search.left-row.left,' +
        'filterRightGap:filters?Math.round(row.right-filters.right):null};})()');
      check(!!pheadGeom && pheadGeom.height <= 200, '项目详情头部高度 ≤ 200px', pheadGeom && Math.round(pheadGeom.height));
      check(!!pheadGeom && pheadGeom.gap >= 7.5 && pheadGeom.rowGap >= 7.5, '详情头部两行之间留白 ≥ 8px',
        pheadGeom && (Math.round(pheadGeom.gap) + ' / ' + Math.round(pheadGeom.rowGap)));
      check(!!pheadGeom && pheadGeom.tabsCenter <= 4, '工程 / 产出 / 结构 分段居中', pheadGeom && ('Δ ' + pheadGeom.tabsCenter));
      check(!!pheadGeom && pheadGeom.searchW >= 320 && pheadGeom.searchW <= 360 && pheadGeom.searchLeft <= 1,
        '第二行搜索框固定 320–360px 且靠左', pheadGeom && pheadGeom.searchW);
      check(!!pheadGeom && pheadGeom.filterRightGap != null && pheadGeom.filterRightGap <= 2,
        '第二行右侧筛选与内容区右对齐', pheadGeom && pheadGeom.filterRightGap);
      const engRowH = await js('(function(){var e=document.querySelector(".page-detail .erow");return e?e.getBoundingClientRect().height:0;})()');
      check(engRowH >= 56, '项目详情工程行高 ≥ 56px', Math.round(engRowH));

      // 3) 工程类型筛选（带数量）
      const engChipCount = await js('window.__pst.engTypeCount()');
      check(engChipCount >= 2, '工程区提供类型筛选按钮', '按钮数 ' + engChipCount);
      const aeChip = await js('!!document.querySelector(\'[data-ekind="AE"]\')');
      if (aeChip) {
        await click('[data-ekind="AE"]');
        await sleep(250);
        const kinds = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(".page-detail .erow-detail"),function(r){return r.getAttribute("data-kind");});})()');
        check(kinds.length > 0 && kinds.every(k => k === 'AE'), '点击 AE 筛选后只显示 AE 工程', kinds.length + ' 行');
      }
      await shot('detail-eng-filter.png');

      // 4) 产出分类：DRAFT / REVIEW / FINAL / POSTER 可点选筛选
      await js('window.__pst.apply({ page: "detail", detailView: "out", detailOutCat: "all" })');
      await waitJs('!!document.querySelector(".page-detail .ocat-tab")', 8000);
      check((await js('window.__pst.outputCatCount()')) === 5, '产出区包含「全部 + 4 个分类」标签');
      const draftTab = await js('!!document.querySelector(\'[data-ocat="DRAFT"]\')');
      let draftOk = false;
      if (draftTab) {
        await click('[data-ocat="DRAFT"]');
        await sleep(250);
        const cats = await js('window.__pst.outputRowCats()');
        draftOk = cats.length > 0 && cats.every(c => c === 'DRAFT');
        check(draftOk, '点击 DRAFT 分类后只显示草稿产出', cats.length + ' 行');
      } else {
        check(false, '点击 DRAFT 分类后只显示草稿产出', '未找到 DRAFT 标签');
      }
      check(await js('!!document.querySelector(".orow .othumb") && !!document.querySelector(\'.orow [data-act="open-file"]\') && !!document.querySelector(\'.orow [data-act="show-in-folder"]\')'),
        '产出行含类型图标、打开与在文件夹中显示入口');
      const outActs = await js('(function(){var row=document.querySelector(".orow");var bs=row?row.querySelectorAll(".oacts button"):[];if(bs.length<2)return null;' +
        'return {count:bs.length,text:Array.prototype.map.call(bs,function(b){return b.textContent.trim();}).join(""),' +
        'titles:Array.prototype.map.call(bs,function(b){return b.getAttribute("title")||"";}),svg:row.querySelectorAll(".oacts button svg").length};})()');
      check(!!outActs && outActs.count === 2 && outActs.text === '' && outActs.svg === 2 &&
        outActs.titles.join('/') === '打开/在文件夹中显示',
        '产出操作为图标按钮，文字保留在 title 提示', outActs && JSON.stringify(outActs));
      const outRowH = await js('(function(){var e=document.querySelector(".page-detail .orow");return e?e.getBoundingClientRect().height:0;})()');
      check(outRowH >= 56, '项目详情产出行高 ≥ 56px', Math.round(outRowH));
      await shot('detail-outputs.png');

      // 5) 最近改动四个时间分组
      await js('window.__pst.apply({ page: "recent" })');
      await sleep(300);
      const recentGroups = await js('window.__pst.recentGroupTitles()');
      check(recentGroups.length === 4 && ['今天', '昨天', '本周', '更早'].every(t => recentGroups.indexOf(t) >= 0),
        '最近改动按今天 / 昨天 / 本周 / 更早分成 4 组', recentGroups.join(','));
      const recentRowGeom = await js('(function(){var e=document.querySelector(".page-recent .erow");if(!e)return null;var s=getComputedStyle(e);var n=e.querySelector(".row-name");return {h:e.getBoundingClientRect().height,pad:s.paddingTop+" / "+s.paddingBottom,weight:n?getComputedStyle(n).fontWeight:null,color:n?getComputedStyle(n).color:null};})()');
      check(!!recentRowGeom && recentRowGeom.h >= 56, '最近改动工程行高 ≥ 56px', recentRowGeom && Math.round(recentRowGeom.h));
      check(!!recentRowGeom && recentRowGeom.weight === '400' && recentRowGeom.color === 'rgb(23, 24, 28)',
        '工程名字重 400、颜色为 Ink', recentRowGeom && (recentRowGeom.weight + ' / ' + recentRowGeom.color));
      const recentBox = await js('(function(){var rows=document.querySelectorAll(".page-recent .grp-body .erow");if(rows.length<2)return null;' +
        'var a=rows[0],b=rows[1],cs=getComputedStyle(a),gs=getComputedStyle(a.parentNode);' +
        'var gh=a.parentNode.previousElementSibling;' +
        'return {bg:cs.backgroundColor,bw:cs.borderTopWidth,radius:cs.borderTopLeftRadius,' +
        'rowGap:Math.round(b.getBoundingClientRect().top-a.getBoundingClientRect().bottom),' +
        'bodyGap:gs.rowGap,titleGap:gh?Math.round(a.getBoundingClientRect().top-gh.getBoundingClientRect().bottom):null};})()');
      check(!!recentBox && recentBox.bg === 'rgb(255, 255, 255)' && recentBox.bw === '1px' &&
        parseFloat(recentBox.radius) >= 10 && parseFloat(recentBox.radius) <= 12 && recentBox.rowGap === 8,
        '最近改动每行是白底 Box（1px 线 / 10–12px 圆角 / 行间 8px）',
        recentBox && JSON.stringify(recentBox));
      const groupGap = await js('(function(){var gs=document.querySelectorAll(".page-recent .grp");if(gs.length<2)return null;' +
        'var rows=gs[0].querySelectorAll(".erow");if(!rows.length)return null;' +
        'return Math.round(gs[1].querySelector(".gh-t").getBoundingClientRect().top-rows[rows.length-1].getBoundingClientRect().bottom);})()');
      check(groupGap != null && groupGap >= 20 && groupGap <= 28, '最近改动组与组之间 20–24px', groupGap);
      check(!!recentBox && recentBox.titleGap === 8, '最近改动分组标题与第一行之间 8px', recentBox && recentBox.titleGap);
      const relTimes = await js('window.__pst.recentTimes()');
      const relRe = /^(刚刚|\d+ 分钟前|\d+ 小时前|今天 \d{2}:\d{2}|昨天 \d{2}:\d{2}|周[一二三四五六日]|\d+ 天前|\d{2}-\d{2} \d{2}:\d{2}|\d{4}-\d{2}-\d{2})$/;
      check(Array.isArray(relTimes) && relTimes.length > 0 && relTimes.every(t => relRe.test(t)),
        '最近改动显示相对时间', (relTimes || []).slice(0, 4).join(' | '));
      const rowTitleSize = await js('(function(){var e=document.querySelector(".page-recent .erow .row-name");return e?getComputedStyle(e).fontSize:null;})()');
      check(rowTitleSize === '14px', '最近改动行标题 14px', rowTitleSize);
      check(await js('window.__pst.maxFontWeight() <= 500'), '界面无 600/700 字重', await js('window.__pst.maxFontWeight()'));
      // 滚动到第一、二组交界，截图里同时能看到两个时间分组标题
      await js('(function(){var gs=document.querySelectorAll(".page-recent .grp");var sc=document.querySelector(".page-recent .scrollarea");if(gs[1]&&sc){sc.scrollTop += gs[1].getBoundingClientRect().top - sc.getBoundingClientRect().top - 50;}return true;})()');
      await sleep(250);
      await shot('recent-time-groups.png');

      // 6) 全部项目：默认平铺；可切换按月份分组并记忆
      await js('window.__pst.apply({ page: "all", wallMode: "cards", wallGroup: "none" })');
      await sleep(300);
      check((await js('window.__pst.wallGroupMode()')) === 'none', '全部项目默认不分组');
      check((await js('window.__pst.wallGroupCount()')) === 0, '默认平铺时没有时间分组标题');
      check((await js('document.querySelectorAll(".wcard").length')) === 8, '平铺卡片视图显示 8 个项目');
      check((await js('window.__pst.activeBadges()')) >= 1, '全部项目卡片显示「当前激活」角标');
      await shot('all-cards-flat.png');
      await click('.ph-groupseg [data-key="month"]');
      await sleep(400);
      const monthTitles = await js('window.__pst.wallGroupTitles()');
      const monthOk = monthTitles.length > 0 && monthTitles.every(t => /年 \d+ 月/.test(t) || t === '更早');
      check(monthOk, '切换「按月份」后按「YYYY 年 M 月 / 更早」分组', monthTitles.join(','));
      check(await js('document.querySelectorAll(".wall-cards-wrap .gh-n").length === ' + monthTitles.length), '按月份每组显示数量');
      check(readConfigObject().wallGroupMode === 'month', '按月份分组选择写入配置');
      const foldInit = await js('(function(){var h=document.querySelector(".wall-cards-wrap .gh-fold");if(!h)return null;' +
        'return {key:h.dataset.foldMonth,expanded:h.getAttribute("aria-expanded"),arrow:(h.querySelector(".gh-arrow")||{}).textContent||"",count:!!h.querySelector(".gh-n")};})()');
      check(!!foldInit && foldInit.expanded === 'true' && foldInit.arrow === '▾' && foldInit.count && !!foldInit.key,
        '月份分组标题可折叠，默认展开并显示 ▾ 与数量', foldInit && JSON.stringify(foldInit));
      await shot('all-cards-month-expanded.png');
      await click('.wall-cards-wrap .gh-fold');
      await sleep(300);
      const foldAfter = await js('(function(){var h=document.querySelector(".wall-cards-wrap .gh-fold");if(!h)return null;' +
        'var sec=h.closest(".wall-group");return {expanded:h.getAttribute("aria-expanded"),arrow:(h.querySelector(".gh-arrow")||{}).textContent||"",' +
        'collapsed:sec.classList.contains("is-collapsed"),cards:sec.querySelectorAll(".wcard").length};})()');
      check(!!foldAfter && foldAfter.expanded === 'false' && foldAfter.arrow === '▸' && foldAfter.collapsed && foldAfter.cards === 0,
        '点击月份标题折叠该组（▸、不渲染卡片）', foldAfter && JSON.stringify(foldAfter));
      const collapsedKey = foldInit && foldInit.key;
      check((readConfigObject().wallCollapsedMonths || []).indexOf(collapsedKey) >= 0, '折叠状态写入用户配置', collapsedKey);
      await shot('all-cards-month-collapsed.png');
      await js('window.__pst.reloadState()');
      await sleep(500);
      const foldReload = await js('(function(){var h=document.querySelector(".wall-cards-wrap .gh-fold");if(!h)return null;' +
        'return {expanded:h.getAttribute("aria-expanded"),collapsed:h.closest(".wall-group").classList.contains("is-collapsed")};})()');
      check((await js('window.__pst.wallGroupMode()')) === 'month' && !!foldReload &&
        foldReload.expanded === 'false' && foldReload.collapsed,
        '重新加载后保持按月份分组与折叠状态', foldReload && JSON.stringify(foldReload));
      await click('.wall-cards-wrap .gh-fold');
      await sleep(300);
      check((await js('document.querySelector(".wall-cards-wrap .gh-fold").getAttribute("aria-expanded")')) === 'true',
        '再次点击月份标题可展开');
      await js('window.__pst.apply({ page: "all", wallMode: "list" })');
      await sleep(300);
      const listGroups = await js('window.__pst.wallGroupTitles()');
      check(listGroups.length > 0 && listGroups.every(t => /年 \d+ 月/.test(t) || t === '更早'), '列表视图同样按月份分组', listGroups.join(','));
      await shot('all-list-month-expanded.png');
      await click('.wall-scroll .gh-fold');
      await sleep(300);
      const listFold = await js('(function(){var h=document.querySelector(".wall-scroll .gh-fold");var sec=h&&h.closest(".wall-group");' +
        'return h?{expanded:h.getAttribute("aria-expanded"),rows:sec.querySelectorAll(".wrow").length}:null;})()');
      check(!!listFold && listFold.expanded === 'false' && listFold.rows === 0, '列表视图月份同样可折叠', listFold && JSON.stringify(listFold));
      await shot('all-list-month-collapsed.png');
      await click('.wall-scroll .gh-fold');
      await sleep(250);
      await click('.ph-groupseg [data-key="none"]');
      await sleep(300);
      check(readConfigObject().wallGroupMode === 'none', '切回「不分组」同样写入配置');
      check((await js('document.querySelectorAll(".gh-fold").length')) === 0, '不分组视图没有折叠标题');

      // 7) 检查器：标记选中态 + 拖拽分栏并记忆 + 双击恢复默认
      const markedKey = await js('window.__pst.markedRecentKey()');
      if (markedKey) {
        await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: markedKey }) + ')');
        await waitJs('!!document.querySelector(\'#inspector .mark.is-pick.is-on\')', 8000);
        const solid = await js('(function(){var e=document.querySelector("#inspector .mark.is-pick.is-on");if(!e)return "";return getComputedStyle(e).backgroundColor;})()');
        check(!!solid && solid !== 'rgba(0, 0, 0, 0)' && solid !== 'transparent', '检查器标记选中项为实心色块', solid);
        await shot('inspector-marks.png');

        const beforeW = await js('document.getElementById("inspector").getBoundingClientRect().width');
        await js('(function(){var s=document.getElementById("insp-split");var r=s.getBoundingClientRect();var x=r.left+3;function ev(t,cx){s.dispatchEvent(new PointerEvent(t,{bubbles:true,clientX:cx,pointerId:1}));}ev("pointerdown",x);ev("pointermove",x-110);ev("pointerup",x-110);return true;})()');
        await sleep(700);
        const afterW = await js('document.getElementById("inspector").getBoundingClientRect().width');
        check(afterW > beforeW + 60, '拖动分隔条可加宽检查器', Math.round(beforeW) + ' -> ' + Math.round(afterW));
        const cfgW = readConfigObject().inspectorWidth;
        check(Number(cfgW) === Math.round(afterW), '检查器宽度写入用户配置', cfgW);
        await js('window.__pst.reloadState()');
        await sleep(600);
        const reloadedW = await js('(function(){var e=document.getElementById("inspector");return e?e.getBoundingClientRect().width:0;})()');
        check(Math.round(reloadedW) === Math.round(afterW), '重新加载后检查器宽度保持', Math.round(reloadedW));
        await shot('inspector-resized.png');
        await js('(function(){var s=document.getElementById("insp-split");s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
        await sleep(500);
        check(Math.round(await js('document.getElementById("inspector").getBoundingClientRect().width')) === 380,
          '双击分隔条恢复默认宽度 380px');
      } else {
        check(false, '检查器标记选中项为实心色块', '示例数据中没有带标记的工程');
      }
      // =====================================================
    }

    // ---------- 空目录首次启动：跳过并确认没有自动写入 ----------
    if (mode === 'empty') {
      check((await stats()).totalProjects === 0, '空目录首次启动项目数为 0', (await stats()).totalProjects);
      check(path.resolve(await stateRoot()).toLowerCase() === path.resolve(tempRoot).toLowerCase(),
        '空目录根目录为临时目录', await stateRoot());
      check(path.resolve(await stateRoot()).toLowerCase() !== path.resolve('D:\\Project\\2026').toLowerCase(),
        '没有自动指向真实项目目录 D:\\Project\\2026');
      check(!fs.existsSync(expectedDemoDir), '未点击加载示例前不复制示例项目', expectedDemoDir);
      check((await js('window.__pst.stateProjects()')).length === 0, '空目录下没有项目卡片数据');

      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\')', 8000), '空目录首次启动可跳过引导');
      check(readConfigObject().onboardingCompleted === true, '空目录跳过引导已持久化 onboardingCompleted');
      const emptyShown = await waitJs('!!document.querySelector(".empty-title")', 8000);
      check(emptyShown, '主界面显示根目录/项目为空的引导状态', await textOf('.empty-title'));
      await shot('firstrun-empty-skip.png');

      // 空根目录没有被自动写入任何标准目录
      let rootEntries = [];
      try { rootEntries = fs.readdirSync(tempRoot); } catch (e) {}
      check(rootEntries.length === 0, '空项目根目录未被自动写入', rootEntries.join(',') || '0 项');
      if (tempRoot2) {
        let entries2 = [];
        try { entries2 = fs.readdirSync(tempRoot2); } catch (e) {}
        check(entries2.length === 0, '备用空目录同样未被写入', entries2.join(',') || '0 项');
      }
    }

    // ---------- 设置页 5 个分项（RC4 删除「当前激活项目」；RC14 入口移到侧栏底部） ----------
    await js('window.__pst.apply({ page: "recent" })');
    await click('#side-settings');
    await waitJs('!!document.querySelector(\'.page-settings [data-set-panel="root"]\')', 8000);
    check(await js('(function(){var p=document.querySelector(".page-settings");if(!p)return false;'
      + 'return p.querySelectorAll(".ph-title,.setnav-title,.setpanel-title").length===1&&!!p.querySelector(".setpanel-title");})()'),
      '设置页只保留内容区一个标题');
    check(await js('!!document.querySelector(\'[data-act="back-from-settings"]\')'), '设置页提供返回按钮');
    await click('[data-act="back-from-settings"]');
    check(await waitJs('!!document.querySelector(".page-recent")', 8000), '设置页返回按钮回到上次页面');
    await click('#side-settings');
    await waitJs('!!document.querySelector(\'.page-settings [data-set-panel="root"]\')', 8000);
    const sections = [
      { key: 'root', name: '项目根目录', shot: 'settings-1-root.png' },
      { key: 'defaults', name: '默认值', shot: 'settings-2-defaults.png' },
      { key: 'plugins', name: '软件与插件', shot: 'settings-3-plugins.png' },
      { key: 'rules', name: '规则模板', shot: 'settings-4-rules.png' },
      { key: 'about', name: '关于', shot: 'settings-5-about.png' }
    ];
    for (const sec of sections) {
      const opened = await click('[data-setnav="' + sec.key + '"]');
      const shown = await waitJs('!!document.querySelector(\'[data-set-panel="' + sec.key + '"]\')', 8000);
      const panelText = shown ? await textOf('[data-set-panel="' + sec.key + '"]') : '';
      check(opened && shown && panelText.length > 20, '设置分项「' + sec.name + '」可打开', panelText.slice(0, 50));
      await shot((mode === 'empty' ? 'firstrun-empty-' : '') + sec.shot);
    }
    check(await js('window.__pst.settingsMenuCount() === 5'), '设置页内菜单为 5 个分项');
    check(await js('window.__pst.settingsMenuWidth() >= 200 && window.__pst.settingsMenuWidth() <= 220'),
      '设置页内菜单宽 200–220px', await js('window.__pst.settingsMenuWidth()'));
    check(await js('window.__pst.settingsMenuSelected() === "about"'), '设置页内菜单记住上次分项');
    check(await js('window.__pst.settingsMenuHasBar()'), '设置页内菜单选中态带左侧 3px 条');
    check(await js('window.__pst.settingsIsStandalone()'), '设置是独立页面（页头 + 页内菜单）');
    check(await js('window.__pst.settingsMainWidth() <= 760'), '设置内容区宽度受限', await js('window.__pst.settingsMainWidth()'));
    check(await js('window.__pst.maxFontWeight() <= 500'), '全站最大字重 500（无 600/700）', await js('window.__pst.maxFontWeight()'));
    check((readConfigObject().settingsSection || '') === 'about', '设置分项选择写入用户配置');
    check(!(await js('!!document.querySelector(\'[data-setnav="active"]\')')), '设置页不再包含「当前激活项目」分项');

    // 根目录页要素
    await click('[data-setnav="root"]');
    await waitJs('!!document.querySelector(\'[data-set-panel="root"]\')', 5000);
    const rootPanel = await textOf('[data-set-panel="root"]');
    check(/命名规则/.test(rootPanel) && /P\d{3}_\d{8}_/.test(rootPanel), '根目录页展示命名规则说明');
    check(await js('!!document.querySelector(\'[data-key="load-demo"]\')'), '根目录页提供「加载示例项目」按钮');
    check(await js('!!document.querySelector(\'[data-key="choose-root"]\')'), '根目录页提供「更改项目根目录」按钮');
    check(await js('!!document.querySelector(\'[data-act="rescan"]\')'), '根目录页提供「重新扫描」按钮');
    check(/配置文件/.test(rootPanel), '根目录页显示配置文件位置');

    // 设置页加载示例：目标已存在时先询问是否覆盖
    if (mode === 'full') {
      await click('[data-key="load-demo"]');
      const demoPrompt = await waitJs('!!document.querySelector(\'[data-act="demo-overwrite"]\')', 10000);
      check(demoPrompt, '设置页加载示例时已存在先提示覆盖');
      if (demoPrompt) {
        await click('[data-act="demo-overwrite"]');
        const reloaded = await waitJs('(function(){var s=window.__pst.stateStats();return !!s&&s.totalProjects===8;})()', 30000);
        check(reloaded, '确认覆盖后示例项目仍为 8 个');
      }
    }

    // 默认值保存
    const beforeAuthor = readConfigObject().defaultAuthor || '';
    await click('[data-setnav="defaults"]');
    await waitJs('!!document.getElementById("set-author")', 5000);
    await js('(function(){var a=document.getElementById("set-author");a.value="E2E制作人";a.dispatchEvent(new Event("input",{bubbles:true}));var r=document.getElementById("set-resolution");if(r){r.value="4K";r.dispatchEvent(new Event("change",{bubbles:true}));}return true;})()');
    await click('[data-act="save-defaults"]');
    const defSaved = await waitJs('(function(){var s=window.__pst.stateDefaults();return !!s&&s.defaultAuthor==="E2E制作人"&&s.defaultResolution==="4K";})()', 8000);
    check(defSaved, '默认制作人与默认分辨率可保存', JSON.stringify(await js('window.__pst.stateDefaults()')));
    await shot((mode === 'empty' ? 'firstrun-empty-' : '') + 'settings-2b-defaults-saved.png');

    // 根目录页：示例项目实际位置 + 打开所在文件夹
    await click('[data-setnav="root"]');
    await waitJs('!!document.querySelector(\'[data-set-panel="root"]\')', 5000);
    const demoLocText = await textOf('[data-demo-loc]');
    const demoDirNow = sampleProjects.demoDestDir();
    check(demoLocText.indexOf(demoDirNow) >= 0, '根目录页显示示例项目实际位置', demoDirNow);
    check(await js('!!document.querySelector(\'[data-demo-loc] [data-act="open-folder"]\')'), '示例项目位置提供「打开所在文件夹」');
    if (mode === 'full') {
      check(sampleProjects.getDemoInfo().targetCount === 8, '示例项目按新路径规则存放 8 个项目', sampleProjects.getDemoInfo().targetDir);
    }

    // 软件与插件：每个软件独立分块
    await click('[data-setnav="plugins"]');
    await waitJs('!!document.querySelector(\'[data-set-panel="plugins"]\')', 5000);
    check(await js('document.querySelectorAll("[data-plugin-group]").length') === 3,
      '软件与插件按 AE / C4D / Blender 分块显示');

    // 规则模板来源
    await click('[data-setnav="rules"]');
    await waitJs('!!document.querySelector(\'[data-set-panel="rules"]\')', 5000);
    const rulesPanel = await textOf('[data-set-panel="rules"]');
    check(/rules\.json/.test(rulesPanel) && (await js('window.__pst.stateRules().folders.length')) > 10,
      '规则模板页展示来源与标准目录', rulesPanel.slice(0, 60));

    // 关于：版本 / 配置路径 / 重新查看引导
    await click('[data-setnav="about"]');
    await waitJs('!!document.querySelector(\'[data-set-panel="about"]\')', 5000);
    const aboutPanel = await textOf('[data-set-panel="about"]');
    const ver = await js('window.__pst.stateVersion()');
    check(aboutPanel.includes(ver), '关于页显示版本号', ver);
    check(aboutPanel.includes(userConfigPath()), '关于页显示配置文件完整路径', userConfigPath());
    check(/用户设置|不是程序文件/.test(aboutPanel), '关于页说明配置文件是用户设置');

    // 重新查看引导：不覆盖已有配置
    const rootBeforeReopen = await stateRoot();
    await click('[data-act="ob-reopen"]');
    check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 8000), '「重新查看引导」可再次打开引导');
    check((await stateRoot()) === rootBeforeReopen, '重新查看引导不覆盖已有配置', await stateRoot());
    await shot((mode === 'empty' ? 'firstrun-empty-' : '') + 'onboarding-reopen.png');
    await click('[data-act="ob-skip"]');
    check(await waitJs('!document.querySelector(\'[data-ob-step]\')', 8000), '重新查看引导可跳过返回');
    check((await stateRoot()) === rootBeforeReopen, '跳过重新引导不改变项目根目录');

    // 跳过流程：重置完成标记后跳过，应持久化且不再自动弹出
    if (mode === 'full') {
      const cfg = readConfigObject();
      // 只重置 onboardingCompleted，firstRunCompleted 保持 true，验证引导只认新标记
      cfg.onboardingCompleted = false;
      cfg.firstRunCompleted = true;
      saveConfigObject(cfg);
      await js('window.__pst.reloadState()');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 10000), '完成标记重置后再次显示引导');
      await shot('onboarding-skip.png');
      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\')', 8000), '跳过引导后进入主界面');
      check(readConfigObject().onboardingCompleted === true, '跳过引导也持久化 onboardingCompleted');
      await js('window.__pst.reloadState()');
      await sleep(600);
      check(!(await js('!!document.querySelector(\'[data-ob-step]\')')), '跳过之后刷新不再弹出引导');
    }
  } catch (e) {
    check(false, '首次启动引导 E2E 执行异常', e && e.message || e);
  } finally {
    if (origDialog) dialog.showOpenDialog = origDialog;
  }

  const failed = checks.filter(c => !c.pass);
  const reportName = mode === 'empty' ? 'e2e-firstrun-report.json' : 'e2e-onboarding-report.json';
  console.log('[onboard-e2e] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify({
      pass: failed.length === 0,
      mode,
      checks,
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
}

/* 写入功能自动化验收：只允许在 PST_E2E_ROOT 指定的临时项目根目录上运行。 */
async function runWriteScenarios(win, dir) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[e2e] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const shot = async (name) => {
    await sleep(260);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const js = code => win.webContents.executeJavaScript(code);
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 8000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };

  try {
    const tempRoot = process.env.PST_E2E_ROOT;
    const root2 = process.env.PST_E2E_ROOT2;
    const st0 = buildState();
    check(tempRoot && st0.root && path.resolve(st0.root).toLowerCase() === path.resolve(tempRoot).toLowerCase(),
      'E2E 初始根目录为临时目录', st0.root);
    if (!tempRoot || path.resolve(st0.root).toLowerCase() !== path.resolve(tempRoot).toLowerCase()) {
      throw new Error('拒绝在非临时根目录执行写入测试');
    }

    const all = [];
    for (const g of st0.recent) for (const it of g.items) all.push(it);
    // 详情页用例固定用 P018，主改名用例避开它；草稿文件留给独立的草稿命名用例。
    const ae = all.find(it => it.kind === 'AE' && it.mark !== 'key' && it.projId !== 'P018'
        && !/(^|[\\/])00_测试草稿([\\/]|$)/.test(it.relPath))
      || all.find(it => it.kind === 'AE' && it.mark !== 'key' && it.projId !== 'P018')
      || all.find(it => it.kind === 'AE' && it.mark !== 'key');
    check(!!ae, '找到可测试的 AE 工程', ae && ae.relPath);
    if (!ae) throw new Error('没有可测试的 AE 工程');

    await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: ae.key }) + ')');
    await sleep(300);

    // 1) 标记可写
    await js('document.querySelector(\'.mark.is-pick[data-mark="key"]\').click(); true');
    let marked = false;
    const notesPath = path.join(ae.projPath, '.project_notes.json');
    for (let i = 0; i < 50; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.star === 'key') { marked = true; break; }
      await sleep(100);
    }
    const markedObj = readJsonSafe(notesPath);
    const markedItem = markedObj && markedObj.items && markedObj.items.find(x => sameRelPath(x.relPath, ae.relPath));
    check(marked, '标记写入 .project_notes.json', markedItem && markedItem.star);
    check(markedObj && markedObj.customTop && markedObj.customTop.keep === true, '保留顶层未知字段', 'customTop.keep');
    check(markedItem && markedItem.extraFlag === 'keep-me', '保留条目未知字段', markedItem && markedItem.extraFlag);

    // 1b) 再点一次同一标记 = 取消，并且空标记也持久化
    await waitJs('!!document.querySelector(\'.mark.is-pick[data-mark="key"].is-on\')', 5000);
    await js('document.querySelector(\'.mark.is-pick[data-mark="key"]\').click(); true');
    let cleared = false;
    for (let i = 0; i < 50; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.star === '') { cleared = true; break; }
      await sleep(100);
    }
    check(cleared, '标记再次点击可取消并持久化');
    // 恢复为 key，后续改名用例继续校验标记跟随
    await waitJs('!document.querySelector(\'.mark.is-pick[data-mark="key"].is-on\')', 5000);
    await js('document.querySelector(\'.mark.is-pick[data-mark="key"]\').click(); true');
    let remark = false;
    for (let i = 0; i < 50; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.star === 'key') { remark = true; break; }
      await sleep(100);
    }
    check(remark, '标记可再次切回并持久化');
    await waitJs('!!document.querySelector(\'.mark.is-pick[data-mark="key"].is-on\')', 5000);

    // 1c) 快速连点两次：从空标记开始第一次选中、第二次立即取消，最终应回到空标记
    await js('document.querySelector(\'.mark.is-pick[data-mark="key"]\').click(); true');
    let clearedForRapid = false;
    for (let i = 0; i < 60; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.star === '') { clearedForRapid = true; break; }
      await sleep(100);
    }
    check(clearedForRapid, '快速连点测试前已清空标记');
    await waitJs('!document.querySelector(\'.mark.is-pick[data-mark="key"].is-on\')', 5000);
    await sleep(400);
    await js('(function(){var b=document.querySelector(\'.mark.is-pick[data-mark="key"]\');b.click();var b2=document.querySelector(\'.mark.is-pick[data-mark="key"]\');if(b2)b2.click();return true;})()');
    await sleep(1200);
    const rapidObj = readJsonSafe(notesPath);
    const rapidItem = rapidObj && rapidObj.items && rapidObj.items.find(x => sameRelPath(x.relPath, ae.relPath));
    check(rapidItem && rapidItem.star === '', '快速连点两次标记可正确取消', rapidItem && rapidItem.star);
    await js('document.querySelector(\'.mark.is-pick[data-mark="key"]\').click(); true');
    let remark2 = false;
    for (let i = 0; i < 60; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.star === 'key') { remark2 = true; break; }
      await sleep(100);
    }
    check(remark2, '快速连点取消后可重新标记');
    await waitJs('!!document.querySelector(\'.mark.is-pick[data-mark="key"].is-on\')', 5000);

    // 2) 备注可写（失焦保存）
    const noteText = 'E2E 备注 ' + Date.now() + '\n第二行：含特殊字符 <>&"';
    await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(noteText) +
      ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new FocusEvent("focusout",{bubbles:true}));t.blur();return true;})()');
    let noteOk = false;
    for (let i = 0; i < 50; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.note === noteText) { noteOk = true; break; }
      await sleep(100);
    }
    check(noteOk, '备注失焦保存到项目文件', noteOk ? 'ok' : 'timeout');
    const afterNote = readJsonSafe(notesPath);
    check(afterNote && afterNote.customTop && afterNote.customTop.keep === true, '备注写入后仍保留未知字段');
    const afterNoteItem = afterNote && afterNote.items && afterNote.items.find(x => sameRelPath(x.relPath, ae.relPath));
    check(afterNoteItem && afterNoteItem.extraFlag === 'keep-me', '备注写入后仍保留条目未知字段');
    await shot('6-inspector-write.png');

    // 2b) Ctrl+Enter 保存
    const noteText2 = 'E2E CtrlEnter ' + Date.now();
    await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(noteText2) +
      ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",keyCode:13,ctrlKey:true,bubbles:true}));return true;})()');
    let ctrlOk = false;
    for (let i = 0; i < 40; i++) {
      const obj = readJsonSafe(notesPath);
      const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, ae.relPath));
      if (item && item.note === noteText2) { ctrlOk = true; break; }
      await sleep(100);
    }
    check(ctrlOk, 'Ctrl+Enter 保存备注');
    const noteFinal = noteText2;

    // 3) 改名预览 + 校验 + 执行
    const newContent = 'E2E改名' + (Date.now() % 1000);
    const plan = computeRenamePlan(ae.projPath, ae.relPath, newContent);
    check(plan.ok, '改名预览通过校验', plan.ok ? plan.previewName : plan.error);
    const cgItem = all.find(it => it.kind === 'C4D' && it.projId === 'P014');
    if (cgItem) {
      const cgPlan = computeRenamePlan(cgItem.projPath, cgItem.relPath, 'CG改名');
      check(cgPlan.ok && cgPlan.previewName === '星河汽车_CG_CG改名_V02_凯文.c4d',
        'C4D 命名规则与 v2.2 一致', cgPlan.previewName || cgPlan.error);
    }
    const prItem = all.find(it => it.kind === 'PR' && it.projId === 'P014');
    if (prItem) {
      const prPlan = computeRenamePlan(prItem.projPath, prItem.relPath, 'PR改名');
      check(prPlan.ok && prPlan.previewName === '星河汽车_PR改名_V03_20261203_凯文.prproj',
        'PR 命名规则与 v2.2 一致', prPlan.previewName || prPlan.error);
    }
    const draftItem = all.find(it => /(^|[\\/])00_测试草稿([\\/]|$)/.test(it.relPath) && it.kind === 'AE');
    if (draftItem) {
      const draftPlan = computeRenamePlan(draftItem.projPath, draftItem.relPath, '草稿改名');
      check(draftPlan.ok && /^草稿改名_\d{8}_\d{2,3}\.aep$/.test(draftPlan.previewName),
        '草稿目录改名规则与 v2.2 一致', draftPlan.previewName || draftPlan.error);
    }
    // 只读 / 占用：Windows 下 r+ 打开只读文件会报 EACCES，应给出明确提示
    let lockError = '';
    try {
      fs.chmodSync(ae.fullPath, 0o444);
      const lockedPlan = computeRenamePlan(ae.projPath, ae.relPath, '占用测试');
      lockError = lockedPlan.ok ? '' : (lockedPlan.error || '');
      check(!lockedPlan.ok && /占用|权限/.test(lockError), '只读/占用文件给出明确错误', lockError);
    } finally {
      try { fs.chmodSync(ae.fullPath, 0o666); } catch (e) {}
    }
    const badChar = computeRenamePlan(ae.projPath, ae.relPath, 'bad/name');
    check(!badChar.ok, '拒绝非法字符', badChar.error);
    const badEmpty = computeRenamePlan(ae.projPath, ae.relPath, '   ');
    check(!badEmpty.ok, '拒绝空工程名', badEmpty.error);
    const siblingPlan = computeRenamePlan(ae.projPath, ae.relPath, '冲突测试');
    check(siblingPlan.ok, '冲突测试准备', siblingPlan.ok ? siblingPlan.previewName : siblingPlan.error);
    if (siblingPlan.ok) {
      fs.copyFileSync(ae.fullPath, siblingPlan.previewPath);
      try {
        const conflict = computeRenamePlan(ae.projPath, ae.relPath, '冲突测试');
        check(!conflict.ok && conflict.conflict, '拒绝同名冲突', conflict.error);
      } finally {
        try { fs.unlinkSync(siblingPlan.previewPath); } catch (e) {}
      }
    }
    await js('document.querySelector(\'[data-act="rename-open"]\').click(); true');
    await waitJs('!!document.getElementById("rename-input")', 5000);

    // 3a) 界面校验：非法字符 -> 明确红字 + 确认按钮禁用
    await js('(function(){var i=document.getElementById("rename-input");i.focus();i.value="bad/name";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(600);
    const uiBadErr = await js('document.getElementById("rename-err").textContent');
    const uiBadDisabled = await js('document.getElementById("rename-confirm").disabled');
    check(/非法字符/.test(uiBadErr), '界面提示非法字符', uiBadErr);
    check(uiBadDisabled === true, '非法名称时确认按钮禁用');

    // 3b) 界面校验：同名冲突 -> 明确红字 + 不执行
    if (siblingPlan.ok) {
      fs.copyFileSync(ae.fullPath, siblingPlan.previewPath);
      try {
        await js('(function(){var i=document.getElementById("rename-input");i.value="冲突测试";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
        await sleep(600);
        const uiConflictErr = await js('document.getElementById("rename-err").textContent');
        const uiConflictDisabled = await js('document.getElementById("rename-confirm").disabled');
        check(/同名文件已存在/.test(uiConflictErr), '界面提示同名冲突', uiConflictErr);
        check(uiConflictDisabled === true, '同名冲突时确认按钮禁用');
      } finally {
        try { fs.unlinkSync(siblingPlan.previewPath); } catch (e) {}
      }
    }

    await js('(function(){var i=document.getElementById("rename-input");i.focus();i.value=' + JSON.stringify(newContent) +
      ';i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(700);
    const prevName = await js('document.getElementById("rename-prev-name").textContent');
    check(prevName === plan.previewName, '实时文件名预览正确', prevName);
    await shot('7-rename-preview.png');

    const newPath = plan.previewPath;
    await js('document.getElementById("rename-confirm").click(); true');
    let renamed = false;
    for (let i = 0; i < 60; i++) {
      if (fs.existsSync(newPath) && !fs.existsSync(ae.fullPath)) { renamed = true; break; }
      await sleep(100);
    }
    check(renamed, '工程文件已重命名', path.basename(newPath));
    const selOk = await waitJs('window.__pst.selectedKey() && window.__pst.selectedKey().toLowerCase()===' + JSON.stringify(newPath.toLowerCase()), 5000);
    check(selOk, '改名后列表刷新并保持选中');
    const afterRename = readJsonSafe(notesPath);
    const newRel = path.relative(ae.projPath, newPath);
    const renamedItem = afterRename && afterRename.items && afterRename.items.find(x => sameRelPath(x.relPath, newRel));
    check(!!renamedItem, '备注相对路径随改名更新', renamedItem && renamedItem.relPath);
    check(renamedItem && renamedItem.star === 'key' && renamedItem.note === noteFinal, '改名后标记与备注保留');
    await shot('8-renamed.png');

    // 3b) 项目详情页也使用同一检查器：标记切换 + 备注
    const stAfter = buildState();
    const proj18 = stAfter.projects.find(p => p.id === 'P018');
    if (proj18) {
      const det18 = buildProjectDetail(proj18.path);
      const e18 = det18.eng.find(e => e.kind === 'AE');
      if (e18) {
        await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj18.path, detailView: 'proj' }) + ')');
        await sleep(300);
        await js('(function(){var k=' + JSON.stringify(e18.key) + ';var rows=document.querySelectorAll(".trow-proj");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key===k){rows[i].click();return true;}}return false;})()');
        await sleep(300);
        await js('document.querySelector(\'.mark.is-pick[data-mark="key"]\').click(); true');
        let detailMarked = false;
        const p18notes = path.join(proj18.path, '.project_notes.json');
        for (let i = 0; i < 40; i++) {
          const obj = readJsonSafe(p18notes);
          const item = obj && obj.items && obj.items.find(x => sameRelPath(x.relPath, e18.relPath));
          if (item && item.star === 'key') { detailMarked = true; break; }
          await sleep(100);
        }
        check(detailMarked, '详情页检查器标记写入', e18.relPath);
        await shot('8b-detail-mark.png');
      }
    }

    // 3c) 备注写入失败：损坏的 .project_notes.json 不应被覆盖，且界面有失败提示
    const p17Item = all.find(it => it.projId === 'P017' && it.kind === 'C4D');
    if (p17Item) {
      const p17Notes = path.join(p17Item.projPath, '.project_notes.json');
      const notesBackup = fs.readFileSync(p17Notes);
      const brokenText = '{ this is not json';
      try {
        fs.writeFileSync(p17Notes, brokenText);
        await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: p17Item.key }) + ')');
        await sleep(300);
        await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value="失败测试备注";t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new FocusEvent("focusout",{bubbles:true}));t.blur();return true;})()');
        let failShown = false;
        for (let i = 0; i < 40; i++) {
          const statusText = await js('(function(){var e=document.getElementById("note-status");return e?e.textContent:"";})()');
          if (/保存失败/.test(statusText)) { failShown = true; break; }
          await sleep(120);
        }
        check(failShown, '备注写入失败有明确界面提示');
        check(fs.readFileSync(p17Notes, 'utf8') === brokenText, '备注写入失败不破坏原文件');
        await shot('13-note-error.png');
      } finally {
        try { fs.writeFileSync(p17Notes, notesBackup); } catch (e) {}
      }
      await js('document.querySelector(\'[data-act="rescan"]\').click(); true');
      await sleep(600);
    }

    // 4) 路径越界防护
    const outsideProject = path.join(path.dirname(tempRoot), 'outside-project');
    const r1 = await js('window.api.setMark(' + JSON.stringify({ projectPath: outsideProject, relPath: 'x.aep', mark: 'main' }) + ')');
    check(r1 && r1.ok === false, '拒绝根目录外的项目路径', r1 && r1.error);
    const r2 = await js('window.api.saveNote(' + JSON.stringify({ projectPath: ae.projPath, relPath: '..\\\\..\\\\escape.json', note: 'x' }) + ')');
    check(r2 && r2.ok === false, '拒绝 .. 越界相对路径', r2 && r2.error);
    const r3 = await js('window.api.setMark(' + JSON.stringify({ projectPath: ae.projPath, relPath: newRel, mark: 'hacked' }) + ')');
    check(r3 && r3.ok === false, '拒绝非法标记值', r3 && r3.error);

    // 5) 设置页：配置路径 + 更改根目录
    await js('window.__pst.apply(' + JSON.stringify({ page: 'settings' }) + ')');
    await sleep(400);
    const cfgPathText = await js('(function(){var a=document.querySelectorAll(".formrow");for(var i=0;i<a.length;i++){if(/配置文件/.test(a[i].textContent))return a[i].textContent;}return "";})()');
    check(cfgPathText.includes('config.json'), '设置页显示配置文件位置', cfgPathText.slice(0, 80));
    await shot('9-settings-config.png');

    if (root2 && fs.existsSync(root2)) {
      const origOpen = dialog.showOpenDialog;
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root2] });
      try {
        await js('document.querySelector(\'[data-key="choose-root"]\').click(); true');
        const changed = await waitJs('window.__pst.stateRoot() && window.__pst.stateRoot().toLowerCase()===' +
          JSON.stringify(path.resolve(root2).toLowerCase()), 15000);
        check(changed, '更改根目录后立即重扫并刷新', await js('window.__pst.stateRoot()'));
        const stats = await js('window.__pst.stateStats()');
        check(stats && stats.totalProjects === 1, '新根目录项目数正确', stats && stats.totalProjects);
        await shot('10-settings-root-changed.png');
      } finally {
        dialog.showOpenDialog = origOpen;
      }
    }

    // 6) 根目录不存在时不崩溃，给出空状态
    const cfg = readConfigObject();
    const prevRoot = cfg.projectsRoot;
    cfg.projectsRoot = path.join(root2 || tempRoot, '__missing__');
    saveConfigObject(cfg);
    await js('window.__pst.apply({ page: "recent" })');
    await sleep(200);
    await js('document.querySelector(\'[data-act="rescan"]\').click(); true');
    const emptyOk = await waitJs('(function(){var e=document.querySelector(".empty-title");return !!(e&&/根目录不存在/.test(e.textContent));})()', 8000);
    check(emptyOk, '根目录缺失显示明确空状态');
    await shot('11-root-missing.png');
    cfg.projectsRoot = prevRoot;
    saveConfigObject(cfg);

    // 7) 旧配置迁移（仅真实运行且开发目录存在 config.json 时）
    // 测试模式已禁止迁移开发机配置（可能指向真实项目根），此处相应跳过。
    if (!isTestMode() && fs.existsSync(LEGACY_CONFIG_PATH)) {
      const cfgFile = userConfigPath();
      const backup = fs.existsSync(cfgFile) ? fs.readFileSync(cfgFile) : null;
      try {
        try { fs.unlinkSync(cfgFile); } catch (e) {}
        await js('document.querySelector(\'[data-act="rescan"]\').click(); true');
        await waitJs('window.__pst.stateStats() && true', 1000);
        await sleep(600);
        const legacyCfg = readJsonSafe(LEGACY_CONFIG_PATH) || {};
        const legacyRoot = String(legacyCfg.projectsRoot || '').replace(/\//g, path.sep);
        const migrated = fs.existsSync(cfgFile)
          && (!legacyRoot || path.resolve(readConfigObject().projectsRoot).toLowerCase() === path.resolve(legacyRoot).toLowerCase());
        check(migrated, '旧 app/config.json 自动迁移到 userData', legacyRoot);
        await js('window.__pst.apply({ page: "settings" })');
        await sleep(400);
        await shot('12-config-migrated.png');
      } finally {
        if (backup) writeFileAtomic(cfgFile, backup);
        else { try { fs.unlinkSync(cfgFile); } catch (e) {} }
      }
    }
  } catch (e) {
    check(false, 'E2E 执行异常', e && e.message || e);
  }

  const failed = checks.filter(c => !c.pass);
  console.log('[e2e] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'e2e-report.json'), JSON.stringify({ pass: failed.length === 0, checks }, null, 2));
  } catch (e) {}
}

function registerIpc() {
  registerQuicknoteIpc();
  // Electron 44 起渲染进程不能直接访问 clipboard
  ipcMain.handle('app:writeClipboard', async (_e, text) => {
    try {
      await clipboard.writeText(String(text == null ? '' : text));
      return { ok: true };
    } catch (e) {
      logger.error('clipboard', '写入剪贴板失败', e);
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('app:getState', () => {
    try { return { ok: true, state: buildState() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  /* RC39 反馈 G：桌面端点击「聚焦当前项目」前即时读取悬浮球最新聚焦项目（只读已有快照） */
  ipcMain.handle('app:getFocusProject', () => {
    try {
      const qbBase = quicknoteBall && typeof quicknoteBall.getBaseSnapshot === 'function' ? quicknoteBall.getBaseSnapshot() : null;
      const fp = qbBase && qbBase.focusProject ? qbBase.focusProject : null;
      if (fp && fp.id) return { ok: true, focusProject: { id: fp.id, name: fp.name || '', path: fp.path || '' } };
      return { ok: true, focusProject: null };
    } catch (e) {
      return { ok: false, focusProject: null, error: String(e && e.message || e) };
    }
  });

  // RC39 Step 4：最近产出跨项目汇总（缓存 + 后台异步扫描；首屏快路径先返回已有 / 台账数据）
  ipcMain.handle('app:getRecentOutputs', (_e, opts) => {
    try { return getRecentOutputsPayload(opts || {}); }
    catch (e) { return { ok: false, error: String(e && e.message || e), rows: [] }; }
  });
  // RC39 P2-2：渲染端最近产出视图激活/可见状态（仅激活时自动重扫并推送）
  ipcMain.on('recentOutputs:setActive', (e, active) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed() || e.sender !== mainWindow.webContents) return;
      recentOutputsIndex.active = !!active;
    } catch (err) {}
  });

  // 监听指定项目的 .project_notes.json 变化（只读，最多 6 个项目；路径先经项目根校验）
  ipcMain.handle('app:watchNotesProjects', (_e, projectPaths) => {
    try {
      const all = setWatchedNoteProjects(projectPaths);
      const wanted = new Set((Array.isArray(projectPaths) ? projectPaths : []).map(x => {
        try { return path.resolve(String(x)).toLowerCase(); } catch (e) { return String(x).toLowerCase(); }
      }));
      return { ok: true, projects: all.filter(x => wanted.has(path.resolve(x).toLowerCase())) };
    }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  ipcMain.handle('app:getProjectDetail', (_e, projectPath) => {
    try {
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) {
        if (!loadConfig().projectsRoot) return { ok: true, detail: null };
        return { ok: false, error: chk.error };
      }
      return { ok: true, detail: buildProjectDetail(chk.project) };
    }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  ipcMain.handle('app:openFile', async (_e, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: '文件不存在' };
    const err = await shell.openPath(filePath);
    return { ok: !err, error: err || '' };
  });

  ipcMain.handle('app:openFolder', async (_e, folderPath) => {
    if (!folderPath || !fs.existsSync(folderPath)) return { ok: false, error: '目录不存在' };
    const err = await shell.openPath(folderPath);
    return { ok: !err, error: err || '' };
  });

  ipcMain.handle('app:showInFolder', (_e, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: '文件不存在' };
    shell.showItemInFolder(filePath);
    return { ok: true, error: '' };
  });

  ipcMain.handle('app:restoreConfigBackup', (_e, backupId) => {
    try {
      const info = (readConfigObject(), configErrorInfo());
      if (!info) return { ok: false, error: '配置文件已恢复正常，无需从备份恢复' };
      const res = jsonStore.restoreBackup(userConfigPath(), backupId || info.backupId, CONFIG_STORE_OPTS);
      if (!res.ok) return res;
      readConfigObject();
      try { trayController.applySettings(); } catch (e) { logger.warn('config', '恢复后应用托盘设置失败', e); }
      notifyQuicknoteRefresh(true);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('app:resolveNotesGuard', (_e, projectPath, action) => {
    try {
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return chk;
      if (action === 'dismiss') return notesGuard.dismiss(chk.project);
      if (action !== 'restore') return { ok: false, error: '未知操作' };
      const res = notesGuard.restore(chk.project);
      if (res.ok) { noteLocalWrite(chk.project); sendNotesChanged(chk.project); }
      return res;
    } catch (e) {
      logger.error('guard', '处理备注保护提示失败', e);
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('app:revealConfig', () => {
    try {
      ensureConfigSeeded();
      const p = userConfigPath();
      if (!fs.existsSync(p)) writeJsonAtomic(p, {});
      shell.showItemInFolder(p);
      return { ok: true, path: p };
    }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // 选择并保存新的项目根目录，立即重扫
  ipcMain.handle('app:chooseProjectsRoot', async () => {
    try {
      const cur = loadConfig();
      const res = await dialog.showOpenDialog(mainWindow, {
        title: '选择项目根目录',
        defaultPath: cur.projectsRoot && fs.existsSync(cur.projectsRoot) ? cur.projectsRoot : app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory']
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
      const picked = res.filePaths[0];
      let st = null;
      try { st = fs.statSync(picked); } catch (e) { return { ok: false, error: '所选目录不存在或无法访问' }; }
      if (!st.isDirectory()) return { ok: false, error: '所选路径不是文件夹' };

      const cfg = readConfigObject();
      cfg.projectsRoot = picked;
      // 旧激活项目不在新根目录下时清空，避免读取越界
      if (cfg.lastProjectPath && !isInsideOrEqual(picked, cfg.lastProjectPath)) cfg.lastProjectPath = '';
      cfg.noActiveProject = false;
      saveConfigObject(cfg);
      notifyQuicknoteRefresh(true);
      return { ok: true, state: buildState() };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 完成 / 跳过首次引导：记 onboardingCompleted；可选同时保存项目根目录
  ipcMain.handle('app:completeOnboarding', (_e, payload) => {
    try {
      const cfg = readConfigObject();
      const root = payload && typeof payload.projectsRoot === 'string' ? payload.projectsRoot.trim() : '';
      if (root) {
        let st = null;
        try { st = fs.statSync(root); } catch (e) { return { ok: false, error: '所选目录不存在或无法访问' }; }
        if (!st.isDirectory()) return { ok: false, error: '所选路径不是文件夹' };
        cfg.projectsRoot = root;
        cfg.noActiveProject = false;
        if (cfg.lastProjectPath && !isInsideOrEqual(root, cfg.lastProjectPath)) cfg.lastProjectPath = '';
      }
      cfg.onboardingCompleted = true;
      cfg.firstRunCompleted = true;
      saveConfigObject(cfg);
      notifyQuicknoteRefresh(true);
      return { ok: true, state: buildState() };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 内置示例项目信息（只读）
  ipcMain.handle('app:getDemoInfo', () => {
    try { return { ok: true, info: sampleProjects.getDemoInfo() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // 一键加载示例项目：复制到 userData/demo-projects 并切换根目录
  ipcMain.handle('app:loadSampleProjects', (_e, payload) => {
    try {
      readConfigObject();
      if (configProblem) return { ok: false, error: configErrorInfo().message };
      const res = sampleProjects.loadSampleProjects({ overwrite: !!(payload && payload.overwrite) });
      if (!res.ok) return res;
      try { notesGuard.forgetUnder(res.targetDir); } catch (e) { logger.warn('guard', '清理示例快照失败', e); }
      const cfg = readConfigObject();
      cfg.projectsRoot = res.targetDir;
      cfg.noActiveProject = false;
      if (cfg.lastProjectPath && !isInsideOrEqual(res.targetDir, cfg.lastProjectPath)) cfg.lastProjectPath = '';
      saveConfigObject(cfg);
      notifyQuicknoteRefresh(true);
      return { ok: true, info: res, state: buildState() };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 保存默认值（默认制作人 / 默认分辨率）
  ipcMain.handle('app:saveDefaults', (_e, payload) => {
    try {
      const author = payload && typeof payload.defaultAuthor === 'string' ? payload.defaultAuthor.trim() : null;
      const resolution = payload && typeof payload.defaultResolution === 'string' ? payload.defaultResolution.trim() : null;
      if (author != null && author.length > 40) return { ok: false, error: '默认制作人最多 40 个字符' };
      if (resolution != null && (resolution.length > 20 || /[\\/:*?"<>|\u0000-\u001f]/.test(resolution))) {
        return { ok: false, error: '默认分辨率包含非法字符' };
      }
      const cfg = readConfigObject();
      if (author != null) cfg.defaultAuthor = author;
      if (resolution != null) cfg.defaultResolution = resolution;
      saveConfigObject(cfg);
      return { ok: true, state: buildState() };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 清除当前激活项目（保留根目录与其它设置）
  ipcMain.handle('app:clearActiveProject', () => {
    try {
      const cfg = readConfigObject();
      cfg.lastProjectPath = '';
      cfg.noActiveProject = true;
      saveConfigObject(cfg);
      notifyQuicknoteRefresh(true);
      return { ok: true, state: buildState() };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 记住当前选中/激活项目（项目详情页切换项目时调用）
  ipcMain.handle('app:setActiveProject', (_e, projectPath) => {
    try {
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const cfg = readConfigObject();
      cfg.lastProjectPath = chk.project;
      cfg.noActiveProject = false;
      saveConfigObject(cfg);
      notifyQuicknoteRefresh(true);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  /* RC23：按模板新建项目（入口在 全部项目）。读信息 / 预览 / 创建。 */
  ipcMain.handle('app:getCreateProjectInfo', () => {
    try {
      const config = loadConfig();
      const rules = loadRules();
      const rc = projectCreateRules(rules);
      const root = String(config.projectsRoot || '');
      let rootExists = false;
      try { rootExists = !!root && fs.statSync(root).isDirectory(); } catch (e) {}
      const existing = rootExists ? scanProjects(root) : [];
      return {
        ok: true,
        root,
        rootExists,
        suggestedId: nextProjectId(rules, existing),
        date: todayStamp(new Date()),
        template: rc.template,
        idPrefix: rc.prefix,
        idDigits: rc.digits,
        topDirs: topLevelDirs(rules),
        leafCount: rules.folders.length
      };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.handle('app:previewProjectCreate', (_e, payload) => {
    try { return planProjectCreate(payload); }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  ipcMain.handle('app:createProject', (_e, payload) => {
    try {
      const r = createProjectFromTemplate(payload);
      if (r && r.ok) notifyQuicknoteRefresh(true);
      return r;
    }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // 右侧检查器宽度：拖动分栏后持久化到用户配置，下次启动还原
  ipcMain.handle('app:setInspectorWidth', (_e, width) => {
    try {
      const cfg = readConfigObject();
      cfg.inspectorWidth = normalInspectorWidth(width);
      saveConfigObject(cfg);
      return { ok: true, width: cfg.inspectorWidth };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 全部项目分组方式：time（默认时间分组）/ month（按月份），写入用户配置，下次启动保持
  ipcMain.handle('app:setWallGroupMode', (_e, mode) => {
    try {
      const cfg = readConfigObject();
      cfg.wallGroupMode = normalWallGroupMode(mode);
      saveConfigObject(cfg);
      return { ok: true, mode: cfg.wallGroupMode };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // RC39：全部项目视图（默认卡片；用户手动切回列表后记忆）
  ipcMain.handle('app:setWallMode', (_e, mode) => {
    try {
      const cfg = readConfigObject();
      cfg.wallMode = normalWallMode(mode);
      saveConfigObject(cfg);
      return { ok: true, mode: cfg.wallMode };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // RC39：最近改动页内视图（最近改动 / 最近产出）写入配置，下次启动保持
  ipcMain.handle('app:setRecentView', (_e, view) => {
    try {
      const cfg = readConfigObject();
      cfg.recentView = normalRecentView(view);
      saveConfigObject(cfg);
      return { ok: true, view: cfg.recentView };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 按月份分组时折叠的月份：写入用户配置，下次进入保持
  ipcMain.handle('app:setWallCollapsedMonths', (_e, months) => {
    try {
      const cfg = readConfigObject();
      cfg.wallCollapsedMonths = normalWallCollapsedMonths(months);
      saveConfigObject(cfg);
      return { ok: true, months: cfg.wallCollapsedMonths };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 设置上次查看的分项：写入用户配置，下次进入设置时展开到该分项
  ipcMain.handle('app:setSettingsSection', (_e, section) => {
    try {
      const cfg = readConfigObject();
      cfg.settingsSection = normalSettingsSection(section);
      saveConfigObject(cfg);
      return { ok: true, section: cfg.settingsSection };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 外观：字号档位与间距档位，写入用户配置，重启保持（旧接口，内部走 config.ui）
  ipcMain.handle('app:setAppearance', (_e, payload) => {
    try {
      const cfg = readConfigObject();
      const p = payload || {};
      const ui = normalUiConfig(cfg);
      if ('fontScale' in p) ui.fontSize = normalFontSize(p.fontScale);
      if ('density' in p) ui.density = normalDensity(p.density);
      if ('fontSize' in p) ui.fontSize = normalFontSize(p.fontSize);
      cfg.ui = ui;
      saveConfigObject(cfg);
      notifyQuicknoteRefresh(true);
      return { ok: true, appearance: { fontScale: ui.fontSize, density: ui.density }, ui };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 界面设置（9 项）：只接受白名单键，逐项校验后写入 config.ui；缩放立即应用。
  ipcMain.handle('app:setUiSettings', (_e, payload) => {
    try {
      const cfg = readConfigObject();
      const p = payload && typeof payload === 'object' ? payload : {};
      const ui = normalUiConfig(cfg);
      for (const key of Object.keys(UI_NORMALIZERS)) {
        if (Object.prototype.hasOwnProperty.call(p, key)) ui[key] = UI_NORMALIZERS[key](p[key]);
      }
      // RC19：用户在界面上改过分组方式后标记为显式选择，重启后不再回正。
      if (Object.prototype.hasOwnProperty.call(p, 'timeGroup')) ui.timeGroupExplicit = true;
      cfg.ui = ui;
      saveConfigObject(cfg);
      if (Object.prototype.hasOwnProperty.call(p, 'zoomScale')) applyUiZoom(ui.zoomScale);
      notifyQuicknoteRefresh(true);
      return { ok: true, ui };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 命名模式（工程 / 产出独立）：simple（默认，内容名_MMDD[_序号]）/ standard（按 rules.json 模板）；
  // 立即写入 config.json 的 namingModeEngineering / namingModeOutput，后续保存/输出生效。
  ipcMain.handle('app:setNamingMode', (_e, kind, mode) => {
    try {
      const key = kind === 'engineering' ? 'namingModeEngineering' : (kind === 'output' ? 'namingModeOutput' : '');
      if (!key) return { ok: false, error: '未知命名开关：' + String(kind) };
      const nextMode = namingCore.normalizeNamingMode(mode);
      const cfg = readConfigObject();
      cfg[key] = nextMode;
      saveConfigObject(cfg);
      return { ok: true, kind, namingMode: nextMode, key };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 产出备注：写回用户 config.json 的 outputNotes（key 相对 projectsRoot），不走项目目录；
  // 若该产出有已确认的台账事件，额外追加 update {note}（台账序列目录只写台账，不写 config）。
  ipcMain.handle('app:saveOutputNote', (_e, payload) => {
    try {
      const p = payload && typeof payload === 'object' ? payload : {};
      const { projectPath, filePath, note } = p;
      if (typeof note !== 'string') return { ok: false, error: '备注内容无效' };
      if (note.length > 500) return { ok: false, error: '产出备注最多 500 字' };
      const chk = assertProjectPath(projectPath);
      if (!chk.ok) return { ok: false, error: chk.error };
      const project = chk.project;
      let ledgerId = typeof p.ledgerId === 'string' ? p.ledgerId.trim() : '';
      if (!ledgerId && typeof filePath === 'string' && filePath.indexOf('ledger:') === 0) {
        ledgerId = filePath.slice('ledger:'.length);
      }
      const fold = isStandardProjectDir(project) ? loadProjectLedgerForDetail(project) : null;

      // 1) 显式台账记录（含序列目录 / 台账独有文件）
      let ledgerItem = null;
      if (ledgerId) {
        ledgerItem = ledgerOutputItemById(fold, ledgerId);
        if (!ledgerItem || ledgerItem.type !== 'output') return { ok: false, error: '台账中找不到该产出记录' };
        if (ledgerItem.state !== 'confirmed') return { ok: false, error: '该产出尚未确认落盘，暂不能保存备注' };
        if (ledgerItem.produced && ledgerItem.produced.kind === 'sequence') {
          const curNote = String(ledgerItem.note || '');
          if (curNote === note) return { ok: true, note: note, key: 'ledger:' + ledgerItem.id, ledgerUpdated: false };
          const upd = ledgerCore.buildUpdateEvent({ host: 'desktop', targetId: ledgerItem.id, patch: { note: note } });
          if (!upd) return { ok: false, error: '台账事件构造失败' };
          try { ledgerCore.appendEvents(project, [upd]); }
          catch (e2) { logger.error('ledger', '写入项目台账失败', e2); return { ok: false, error: '写入项目台账失败：' + String(e2 && e2.message || e2) }; }
          noteLocalWrite(project); invalidateLedgerCache(project);
          scheduleRecentOutputsInvalidate();
          return { ok: true, note: note, key: 'ledger:' + ledgerItem.id, ledgerUpdated: true };
        }
      }

      // 2) 原有校验 + config.outputNotes 写入（保持回归不变）
      const full = filePath ? path.resolve(filePath) : '';
      if (!full || !isInsideOrEqual(project, full)) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
      if (!fs.existsSync(full)) return { ok: false, error: '产出文件不存在' };
      const ext = path.extname(full).toLowerCase();
      if (OUTPUT_EXTS.indexOf(ext) < 0) return { ok: false, error: '不是可识别的产出文件' };
      const cfg = readConfigObject();
      const relKey = outputNoteRelKey(cfg.projectsRoot, full);
      if (!relKey) return { ok: false, error: '产出不在当前项目根目录内' };

      if (!ledgerItem && fold) {
        const relWin = path.relative(project, full);
        const rel = ledgerCore.validateRelPath(relWin.replace(/\\/g, '/'));
        if (rel) {
          const cand = matchLedgerOutputByRel(fold, rel.toLowerCase());
          if (cand && cand.state === 'confirmed' && cand.produced && cand.produced.kind === 'file') ledgerItem = cand;
        }
      }

      // 有台账事件：先追加 update {note}（失败显式报错，不写 config 以免半写）
      let ledgerUpdated = false;
      if (ledgerItem) {
        const curNote = String(ledgerItem.note || '');
        if (curNote !== note) {
          const upd = ledgerCore.buildUpdateEvent({ host: 'desktop', targetId: ledgerItem.id, patch: { note: note } });
          if (!upd) return { ok: false, error: '台账事件构造失败' };
          try { ledgerCore.appendEvents(project, [upd]); }
          catch (e2) { logger.error('ledger', '写入项目台账失败', e2); return { ok: false, error: '写入项目台账失败：' + String(e2 && e2.message || e2) }; }
          noteLocalWrite(project); invalidateLedgerCache(project);
          ledgerUpdated = true;
        }
      }

      const map = normalOutputNotes(cfg.outputNotes);
      // 同一文件（相对路径大小写不同，或旧版绝对路径键）只保留一条
      for (const k of Object.keys(map)) {
        if (outputNoteKeyNorm(k) === outputNoteKeyNorm(relKey)) { delete map[k]; continue; }
        if (path.isAbsolute(k) && path.resolve(k).toLowerCase() === full.toLowerCase()) delete map[k];
      }
      if (note) map[relKey] = note; else delete map[relKey];
      cfg.outputNotes = map;
      saveConfigObject(cfg);
      scheduleRecentOutputsInvalidate();
      return { ok: true, note: note, key: relKey, ledgerUpdated: ledgerUpdated };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 产出关联来源工程（2A）：已有已确认台账事件 → append update {source, linkedBy:'manual'}；
  // 纯扫描产出（无台账事件）→ append 新 output confirmed（host desktop / action manual / linkedBy manual）。
  ipcMain.handle('app:linkOutput', (_e, payload) => {
    try {
      const p = payload && typeof payload === 'object' ? payload : {};
      const chk = assertProjectPath(p.projectPath || p.projectRoot);
      if (!chk.ok) return { ok: false, error: chk.error };
      const project = chk.project;
      if (!isStandardProjectDir(project)) return { ok: false, error: '该项目不是标准项目，不支持台账关联' };
      const cfg = readConfigObject();
      const rules = loadRules();
      const fold = loadProjectLedgerForDetail(project);
      const target = resolveOutputTarget(project, p, fold);
      if (!target.ok) return { ok: false, error: target.error };
      const srcRes = resolveLinkSource(project, p.sourceRelPath, rules);
      if (!srcRes.ok) return { ok: false, error: srcRes.error };
      const source = srcRes.source;

      if (target.kind === 'ledger') {
        const item = target.item;
        const sameSrc = !!(item.source && item.source.relPath && item.source.relPath.toLowerCase() === source.relPath.toLowerCase());
        if (sameSrc && item.linkedBy === 'manual') {
          return { ok: true, ledgerId: item.id, ledgerUpdated: false, detail: buildProjectDetail(project) };
        }
        const upd = ledgerCore.buildUpdateEvent({ host: 'desktop', targetId: item.id, patch: { source: source, linkedBy: 'manual' } });
        if (!upd) return { ok: false, error: '台账事件构造失败' };
        try { ledgerCore.appendEvents(project, [upd]); }
        catch (e2) { logger.error('ledger', '写入项目台账失败', e2); return { ok: false, error: '写入项目台账失败：' + String(e2 && e2.message || e2) }; }
        noteLocalWrite(project); invalidateLedgerCache(project);
        scheduleRecentOutputsInvalidate();
        return { ok: true, ledgerId: item.id, ledgerUpdated: true, detail: buildProjectDetail(project) };
      }

      const ev = ledgerCore.buildOutputEvent({
        host: 'desktop',
        action: 'manual',
        state: 'confirmed',
        namingMode: ledgerNamingModeForConfig(cfg, 'output'),
        source: source,
        produced: target.produced,
        status: '',
        note: '',
        linkedBy: 'manual'
      });
      if (!ev) return { ok: false, error: '台账事件构造失败' };
      try { ledgerCore.appendEvents(project, [ev]); }
      catch (e2) { logger.error('ledger', '写入项目台账失败', e2); return { ok: false, error: '写入项目台账失败：' + String(e2 && e2.message || e2) }; }
      noteLocalWrite(project); invalidateLedgerCache(project);
      scheduleRecentOutputsInvalidate();
      return { ok: true, ledgerId: ev.id, ledgerUpdated: true, detail: buildProjectDetail(project) };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 产出交付状态（2A）：手动标记（'' / in_progress / final / delivered），与目录推断 category 独立。
  // 已有已确认台账事件 → append update {status}；纯扫描无台账 → 先补 output confirmed（source null, linkedBy ''）。
  ipcMain.handle('app:setOutputStatus', (_e, payload) => {
    try {
      const p = payload && typeof payload === 'object' ? payload : {};
      if (typeof p.status !== 'string' || ledgerCore.OUTPUT_STATUSES.indexOf(p.status) < 0) {
        return { ok: false, error: '无效的产出状态' };
      }
      const chk = assertProjectPath(p.projectPath || p.projectRoot);
      if (!chk.ok) return { ok: false, error: chk.error };
      const project = chk.project;
      if (!isStandardProjectDir(project)) return { ok: false, error: '该项目不是标准项目，不支持台账写入' };
      const cfg = readConfigObject();
      const fold = loadProjectLedgerForDetail(project);
      const target = resolveOutputTarget(project, p, fold);
      if (!target.ok) return { ok: false, error: target.error };

      if (target.kind === 'ledger') {
        const item = target.item;
        if ((item.status || '') === p.status) {
          return { ok: true, ledgerId: item.id, ledgerUpdated: false, detail: buildProjectDetail(project) };
        }
        const upd = ledgerCore.buildUpdateEvent({ host: 'desktop', targetId: item.id, patch: { status: p.status } });
        if (!upd) return { ok: false, error: '台账事件构造失败' };
        try { ledgerCore.appendEvents(project, [upd]); }
        catch (e2) { logger.error('ledger', '写入项目台账失败', e2); return { ok: false, error: '写入项目台账失败：' + String(e2 && e2.message || e2) }; }
        noteLocalWrite(project); invalidateLedgerCache(project);
        scheduleRecentOutputsInvalidate();
        return { ok: true, ledgerId: item.id, ledgerUpdated: true, detail: buildProjectDetail(project) };
      }

      const ev = ledgerCore.buildOutputEvent({
        host: 'desktop',
        action: 'manual',
        state: 'confirmed',
        namingMode: ledgerNamingModeForConfig(cfg, 'output'),
        source: null,
        produced: target.produced,
        status: p.status,
        note: '',
        linkedBy: ''
      });
      if (!ev) return { ok: false, error: '台账事件构造失败' };
      try { ledgerCore.appendEvents(project, [ev]); }
      catch (e2) { logger.error('ledger', '写入项目台账失败', e2); return { ok: false, error: '写入项目台账失败：' + String(e2 && e2.message || e2) }; }
      noteLocalWrite(project); invalidateLedgerCache(project);
      scheduleRecentOutputsInvalidate();
      return { ok: true, ledgerId: ev.id, ledgerUpdated: true, detail: buildProjectDetail(project) };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  // 切换标记（main / key / test / 空）：带 baseMark 时防覆盖别处刚改的标记
  ipcMain.handle('app:setMark', (_e, payload) => {
    const { projectPath, relPath, mark, kind, baseMark } = payload || {};
    const chk = assertProjectPath(projectPath);
    if (!chk.ok) return { ok: false, error: chk.error };
    const full = resolveFileInProject(chk.project, relPath);
    if (!full) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
    if (!fs.existsSync(full)) return { ok: false, error: '工程文件不存在' };
    if (!['', 'main', 'key', 'test'].includes(mark)) return { ok: false, error: '无效的标记值' };
    return queueNotesWrite(() => mutateNotes(chk.project, relPath, kind, {
      star: mark,
      baseStar: typeof baseMark === 'string' ? baseMark : undefined
    })).then((r) => {
      if (r && r.ok) notifyQuicknoteRefresh(true);
      return r;
    });
  });

  // 保存备注：带 baseNote 时若别处已改过同一条备注则返回 conflict，不静默覆盖
  ipcMain.handle('app:saveNote', (_e, payload) => {
    const { projectPath, relPath, note, kind, baseNote, force } = payload || {};
    if (typeof note !== 'string') return { ok: false, error: '备注内容无效' };
    const chk = assertProjectPath(projectPath);
    if (!chk.ok) return { ok: false, error: chk.error };
    const full = resolveFileInProject(chk.project, relPath);
    if (!full) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
    if (!fs.existsSync(full)) return { ok: false, error: '工程文件不存在' };
    return queueNotesWrite(() => mutateNotes(chk.project, relPath, kind, {
      note: note,
      baseNote: typeof baseNote === 'string' ? baseNote : undefined,
      force: force === true
    })).then((r) => {
      if (r && r.ok) notifyQuicknoteRefresh(true);
      return r;
    });
  });

  // 改名预览 / 校验
  ipcMain.handle('app:previewRename', (_e, payload) => {
    const { projectPath, relPath, newContent } = payload || {};
    try { return computeRenamePlan(projectPath, relPath, newContent); }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // 执行改名
  ipcMain.handle('app:renameProjectFile', async (_e, payload) => {
    const { projectPath, relPath, newContent } = payload || {};
    return queueNotesWrite(() => {
      try {
        const plan = computeRenamePlan(projectPath, relPath, newContent);
        if (!plan.ok) return plan;
        const chk = assertProjectPath(projectPath);
        if (!chk.ok) return chk;
        const project = chk.project;
        const oldPath = resolveFileInProject(project, relPath);
        const newPath = plan.previewPath;
        if (!oldPath || !newPath) return { ok: false, error: '路径校验失败' };

        try {
          fs.renameSync(oldPath, newPath);
        } catch (e) {
          const code = e && e.code;
          let msg = '重命名失败：' + (e && e.message || e);
          if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') msg = '重命名失败：工程文件可能正被其他程序占用（' + code + '），请关闭软件后重试';
          else if (code === 'EEXIST' || code === 'ENOTEMPTY') msg = '重命名失败：目标文件已存在';
          return { ok: false, error: msg };
        }

        // 同步备注里的相对路径，保持标记与备注跟随文件
        const newRel = path.relative(project, newPath);
        let warn = '';
        try {
          const upd = updateNotes(project, (obj) => {
            const item = obj.items.find(it => it && sameRelPath(it.relPath, relPath));
            if (!item) return { ok: true, skip: true };
            item.relPath = newRel.replace(/\//g, '\\');
            item.kind = item.kind || kindForRelPath(newRel);
            backfillNoteUpdatedAt(item);
            item.updatedAt = formatNow();
            return { ok: true };
          });
          if (!upd.ok) warn = upd.writeFailed ? '文件已改名，但同步备注路径失败：' + upd.error : upd.error;
        } catch (e) {
          logger.error('notes', '改名后同步备注路径失败', e);
          warn = '文件已改名，但同步备注路径失败：' + (e && e.message || e);
        }
        return {
          ok: true,
          oldPath,
          newPath,
          newRelPath: newRel,
          fileName: path.basename(newPath),
          warnings: plan.warnings || [],
          warning: warn
        };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    }).then((r) => {
      if (r && r.ok) {
        try { invalidateStructureCounts(projectPath); } catch (e) {}
        notifyQuicknoteRefresh(true);
      }
      return r;
    });
  });

  // 插件状态（只读检测；force=true 跳过缓存）
  ipcMain.handle('app:getPluginStatus', (_e, force) => {
    try { return { ok: true, state: pluginDeploy.getPluginState(!!force) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // RC39 启动自动同步结果（渲染层可主动拉取，避免竞态漏收 plugin:autosync 事件）
  ipcMain.handle('app:getPluginAutoSync', () => {
    try { return { ok: true, result: pluginAutoSyncResult }; }
    catch (e) { return { ok: false, error: String(e && e.message || e), result: null }; }
  });

  // 本机软件图标（只读）：按安装路径用 app.getFileIcon 取真实图标，缓存为 data URL。
  ipcMain.handle('app:getSoftwareIcons', async (_e, opts) => {
    try { return await softwareIcons.getSoftwareIcons(opts || {}); }
    catch (e) { return { ok: false, error: String(e && e.message || e), icons: {}, fallbacks: [] }; }
  });

  // 部署插件：payload.ids 为 'all' 或目标 id 数组
  ipcMain.handle('app:deployPlugins', async (e, payload) => {
    try {
      const ids = payload && payload.ids;
      const sender = e && e.sender;
      const result = await Promise.resolve(pluginDeploy.deployPlugins({
        ids,
        onProgress: (p) => {
          try { if (sender && !sender.isDestroyed()) sender.send('plugin:progress', p); } catch (err) {}
        }
      }));
      // 手动部署 AE 成功 / 已是最新：清除自动同步的拒绝 / 失败记录，允许后续启动重新自动同步
      try {
        if (result && result.ok && Array.isArray(result.results) &&
          result.results.some(r => r && r.app === 'AE' && (r.status === 'ok' || r.status === 'skipped'))) {
          pluginAutoSync.clearAeRejectedState();
        }
      } catch (e) {}
      return result;
    } catch (err) {
      return {
        ok: false,
        error: '部署失败：' + String(err && err.message || err),
        results: [],
        state: pluginDeploy.getPluginState(true)
      };
    }
  });

  // 路径白名单自检（仅在 PST_PLUGIN_TARGET_OVERRIDE 测试模式下可用）
  ipcMain.handle('app:pluginSelfTest', (_e, payload) => {
    try { return pluginDeploy.selfTest(payload); }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  /* ---------------- 自动更新 ---------------- */
  ipcMain.handle('app:getUpdateState', () => {
    try { return { ok: true, state: updater.getState() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // 手动检查：与启动静默检查共用同一实现；结果通过返回值 + update:state 事件同步
  ipcMain.handle('app:checkForUpdates', async () => {
    try {
      const state = await updater.checkForUpdates({ manual: true });
      return { ok: true, state };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e), state: updater.getState() };
    }
  });

  // 下载并安装：下载完成后 updater 会自动退出并静默安装
  ipcMain.handle('app:downloadUpdate', async () => {
    try {
      const state = await updater.downloadUpdate();
      return { ok: true, state };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e), state: updater.getState() };
    }
  });

  // RC37 更新源：国内源（默认）/ GitHub / 自定义 https 地址。
  // 校验通过才写 config.json（updateSource / updateCustomUrl）并立即应用到 updater；
  // 非法值或正在检查 / 下载 / 已下载待安装时返回可读错误（code 区分类别）、不写入。
  ipcMain.handle('app:setUpdateSource', (_e, payload) => {
    try {
      const p = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
      const cfg = readConfigObject();
      const probe = Object.assign({}, p);
      // 仅「自定义地址」会覆盖 updateCustomUrl；未带地址时沿用已保存的合法地址。
      if (String(probe.source == null ? '' : probe.source).trim().toLowerCase() === 'custom' && probe.customUrl == null) {
        probe.customUrl = cfg.updateCustomUrl;
      }
      const chk = updater.validateUpdateChoice(probe);
      if (!chk.ok) return { ok: false, code: 'invalid', error: chk.error, state: updater.getState() };
      const cur = updater.getState();
      if (cur.status === 'checking' || cur.status === 'downloading') {
        return { ok: false, code: 'busy', error: '正在检查或下载更新，请稍候再切换更新源', state: cur };
      }
      if (cur.status === 'downloaded') {
        return { ok: false, code: 'busy', error: '更新已下载完成，请先重启并安装后再切换更新源', state: cur };
      }
      const prev = updater.normalizeUpdateSettings({ source: cfg.updateSource, customUrl: cfg.updateCustomUrl });
      const nextCustomUrl = chk.source === 'custom' ? chk.customUrl : prev.customUrl;
      const prevRaw = {
        hadSource: Object.prototype.hasOwnProperty.call(cfg, 'updateSource'),
        source: cfg.updateSource,
        hadCustom: Object.prototype.hasOwnProperty.call(cfg, 'updateCustomUrl'),
        customUrl: cfg.updateCustomUrl
      };
      cfg.updateSource = chk.source;
      // 仅 custom 写新地址；切到国内源 / GitHub 时保留已保存的「合法」自定义地址，
      // 没有合法地址则删除该键（清除手改残留的非法值）。
      if (chk.source === 'custom') cfg.updateCustomUrl = chk.customUrl;
      else if (prev.customUrl) cfg.updateCustomUrl = prev.customUrl;
      else delete cfg.updateCustomUrl;
      saveConfigObject(cfg);
      const applied = updater.applyUpdateSettings({ source: chk.source, customUrl: nextCustomUrl });
      if (!applied.ok) {
        // setFeedURL 失败：回滚 config.json，保持旧源与旧 state。
        if (prevRaw.hadSource) cfg.updateSource = prevRaw.source; else delete cfg.updateSource;
        if (prevRaw.hadCustom) cfg.updateCustomUrl = prevRaw.customUrl; else delete cfg.updateCustomUrl;
        try { saveConfigObject(cfg); } catch (e2) {}
        return { ok: false, code: 'apply', error: applied.error || '应用更新源失败', state: applied.state || updater.getState() };
      }
      return { ok: true, state: applied.state, updateSource: chk.source, updateCustomUrl: nextCustomUrl };
    } catch (e) {
      return { ok: false, code: 'error', error: String(e && e.message || e), state: updater.getState() };
    }
  });

  // 后台驻留与快速打开状态（托盘是否可用、快捷键是否已注册等）
  ipcMain.handle('app:getDesktopState', () => {
    try { return { ok: true, desktop: trayController.getState() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // 快捷键录制开始：临时注销当前全局快捷键，避免录制时按到旧组合把主窗口切走 / 触发快速打开。
  ipcMain.handle('app:beginShortcutCapture', () => {
    try { return { ok: true, desktop: trayController.beginShortcutCapture() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e), desktop: trayController.getState() }; }
  });

  // 快捷键录制取消：恢复注册原快捷键。
  ipcMain.handle('app:endShortcutCapture', () => {
    try { return { ok: true, desktop: trayController.endShortcutCapture() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e), desktop: trayController.getState() }; }
  });

  // 保存「关闭按钮最小化到托盘」「全局快捷键」开关与自定义快捷键：写 config.json 并立即应用。
  ipcMain.handle('app:setDesktopSettings', (_e, payload) => {
    try {
      const p = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
      const cfg = readConfigObject();
      const next = trayQuickOpen.normalizeSettings(cfg);
      const hasShortcut = Object.prototype.hasOwnProperty.call(p, 'quickOpenShortcut');
      const hasClose = Object.prototype.hasOwnProperty.call(p, 'closeToTray');
      const hasGlobal = Object.prototype.hasOwnProperty.call(p, 'globalShortcut');
      let appliedShortcut = '';
      if (hasShortcut) {
        // 先尝试应用新快捷键：被占用 / 无效时保持旧值，不把坏值写入 config.json。
        const r = trayController.setShortcut(p.quickOpenShortcut);
        if (!r || !r.ok) {
          return {
            ok: false,
            code: (r && r.code) || 'error',
            error: (r && r.error) || '快捷键设置失败',
            desktop: trayController.getState()
          };
        }
        appliedShortcut = r.accelerator || '';
      }
      if (hasClose) next.closeToTray = trayQuickOpen.parseBool(p.closeToTray, next.closeToTray);
      if (hasGlobal) next.globalShortcut = trayQuickOpen.parseBool(p.globalShortcut, next.globalShortcut);
      if (hasClose) cfg.closeToTray = next.closeToTray;
      if (hasGlobal) cfg.globalShortcut = next.globalShortcut;
      if (hasShortcut && appliedShortcut) cfg.quickOpenShortcut = appliedShortcut;
      if (hasClose || hasGlobal || hasShortcut) saveConfigObject(cfg);
      trayController.applySettings();
      return { ok: true, accelerator: appliedShortcut || undefined, desktop: trayController.getState() };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  ipcMain.on('win:control', (_e, action) => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });
}

if (hasSingleInstanceLock) {
  // 再次启动（桌面 / 开始菜单快捷方式 / 直接运行 exe）：不创建第二份，只把已有窗口显示并聚焦。
  app.on('second-instance', () => {
    trayController.handleSecondInstance();
  });
  // 任何真正的退出（更新重启 / app.quit 等）都先放行关闭，避免被托盘隐藏逻辑拦截卡死。
  app.on('before-quit', () => { trayController.handleBeforeQuit(); });
  app.on('will-quit', () => {
    trayController.handleWillQuit();
    try { if (quicknoteBall) quicknoteBall.destroy(); } catch (e) {}
    try { if (aeReviveWatcher) aeReviveWatcher.stop(); } catch (e) {}
    logger.flush();
  });

  app.whenReady().then(() => {
    // RC37：updater 在 init / 每次检查前通过该回调读取 config.json 的更新源设置（默认国内源）。
    updater.setConfigProvider(() => {
      try {
        const c = loadConfig();
        return { source: c.updateSource, customUrl: c.updateCustomUrl };
      } catch (e) {
        return {};
      }
    });
    runDemoMigration();
    updater.init();
    if (typeof updater.setBeforeInstall === 'function') {
      updater.setBeforeInstall(() => {
        const mig = runDemoMigration();
        if (!mig.ok) {
          const error = mig.error + '。为保护数据已取消安装更新，请手动备份安装目录下的 DemoProjects 后重试。';
          try { dialog.showErrorBox('已取消安装更新', error); } catch (e) { logger.warn('update', '显示提示失败', e); }
          return { ok: false, error };
        }
        trayController.handleBeforeQuit();
        return { ok: true };
      });
    }
    if (process.env.PST_PLUGIN_E2E === '1') {
      try {
        require('./plugin-e2e').prepareFixture(process.env.PST_PLUGIN_TARGET_OVERRIDE);
        pluginDeploy.invalidate();
      } catch (e) {
        console.error('[plugin-e2e] prepareFixture failed:', e);
      }
    }
    logger.info('app', '启动', { detail: APP_VERSION });
    registerIpc();
    createWindow();
    trayController.init();
    try { quicknoteBall.init(); } catch (e) { logger.error('quicknote', '初始化失败', e); console.error('[quicknote] 初始化失败：', e); }
    // RC45：AE 面板心跳失联时由桌面端经 AfterFX.exe -r 外部唤醒；测试模式/任意 PST_* 环境变量一律不启动
    if (!isTestMode() && aeRevive.shouldAutoStart(process.env)) {
      try {
        aeReviveWatcher = aeRevive.createAeReviveWatcher({ app });
        aeReviveWatcher.start();
      } catch (e) {
        logger.error('ae-revive', '初始化失败', e);
        console.error('[ae-revive] 初始化失败：', e);
      }
    }
    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
      else trayController.showWindow();
    });
  });

  app.on('window-all-closed', () => {
    closeAllNotesWatchers();
    if (process.platform !== 'darwin') app.quit();
  });
}
