'use strict';
/* 配置读取、规范化与保存（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const trayQuickOpen = require('../tray-quickopen');
const namingCore = require('../naming-core');
const { readJsonSafe } = require('./util');

function createConfigStore(ctx) {
  const { jsonStoreModule, jsonStore, logger, writeFileAtomic, writeJsonAtomic, CONFIG_EXAMPLE_PATH, LEGACY_CONFIG_PATH } = ctx;

  const env = ctx.env;

  function userConfigPath() {
    return path.join(ctx.userDataDir, 'config.json');
  }

  const CONFIG_STORE_OPTS = {
    category: 'config',
    label: 'config.json',
    validate: jsonStoreModule.isPlainObject,
    minBackupIntervalMs: 10 * 60 * 1000,
    forceBackupIf: (a, b) => String(a.projectsRoot || '') !== String(b.projectsRoot || '')
  };

  /* 自动化测试模式：PST_USER_DATA（测试 userData）或任意 PST_* 环境变量。
   * 该模式下配置缺失时严禁迁移开发机的 app/config.json：它通常指向真实项目根目录，
   * 临时 userData 一旦缺配置就会把真实根带进测试，进而可能误写真实目录。 */
  function isTestMode() {
    if (env.PST_USER_DATA) return true;
    return Object.keys(env).some(k => k.indexOf('PST_') === 0);
  }

  /* 测试模式允许写入的根目录：PST_TEST_ROOT 优先，兼容旧测试的 PST_E2E_ROOT。
   * 新建项目必须落在该目录内，否则直接中止；两者都没设置时同样中止。 */
  function testWriteRoot() {
    const v = env.PST_TEST_ROOT || env.PST_E2E_ROOT || '';
    return v ? path.resolve(String(v)) : '';
  }

  /* 测试模式配置缺失时强制播种的根：只认显式的 PST_TEST_ROOT；
   * 旧测试的 PST_E2E_ROOT 在非引导场景（未设 IGNORE_LEGACY_CONFIG）下也接受，
   * 引导类测试会显式忽略旧配置，保持空根以走首次引导。 */
  function forcedTestSeedRoot() {
    if (!isTestMode()) return '';
    if (env.PST_TEST_ROOT) return path.resolve(String(env.PST_TEST_ROOT));
    if (env.PST_E2E_ROOT && env.PST_E2E_IGNORE_LEGACY_CONFIG !== '1') {
      return path.resolve(String(env.PST_E2E_ROOT));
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
      if (!isTestMode() && env.PST_E2E_IGNORE_LEGACY_CONFIG !== '1' && fs.existsSync(LEGACY_CONFIG_PATH)) {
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
    const updateSettings = ctx.normalizeUpdateSettings({ source: cfg.updateSource, customUrl: cfg.updateCustomUrl });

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

  return {
    env, userConfigPath, CONFIG_STORE_OPTS, isTestMode, testWriteRoot, forcedTestSeedRoot,
    ensureConfigSeeded, configSnapshots, readConfigObject, configError, updateConfig, saveConfigObject,
    configErrorInfo, loadConfig, normalWallGroupMode, normalWallMode, normalRecentView, normalFontScale,
    UI_DEFAULTS, normalTheme, normalZoomScale, normalFontFamily, normalFontSize, normalDensity,
    normalAccent, normalMotion, normalSidebarWidth, normalTimeFormat, normalTimeGroup, normalNavLayout,
    normalCardCover, normalBallStyle, normalShowBall, UI_NORMALIZERS, normalUiConfig, normalOutputNotes,
    normalWallCollapsedMonths, normalSettingsSection, normalInspectorWidth,
    getConfigProblem: () => configProblem,
  };
}

module.exports = { createConfigStore };
