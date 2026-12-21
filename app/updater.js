'use strict';

/* 自动更新（electron-updater）
 *
 * 策略（与 README 中的发版流程一致）：
 *  - RC37 起默认更新源为国内静态源（generic）：https://www.notionreminder.fun/projectspectool-updates/
 *    目录下放置 latest.yml + 安装包 + .blockmap（该目录由发版流程上传三件套）。
 *  - 设置 → 关于 可切换更新源：国内源（默认）/ GitHub Releases（Arnoldkevin/ProjectSpecTool，官方备用公开源）/
 *    自定义 https 地址（generic）。选项持久化在 config.updateSource / config.updateCustomUrl；
 *    缺失或非法值回落 domestic（不自动回退 GitHub，保持用户所选源）。
 *  - 每次 checkForUpdates 前按当前配置重新应用 feed（切源后立即生效）。
 *  - 自动化测试用 PST_UPDATE_FEED_URL 指定本地 generic 源：最高优先，覆盖用户设置。
 *  - RC 版本也按「正式 release」发布（gh release create 不加 --prerelease）；
 *    应用显式设置 allowPrerelease = false，只认 GitHub 的 latest release。
 *    这样 RC 与后续正式版走同一条升级路径，不会出现「预发布被忽略」的问题。
 *  - 启动后静默检查一次，失败只记录状态，不弹窗、不打断用户。
 *  - 检查到新版本只展示；用户点「下载并安装」后才下载，下载完成自动退出并静默安装。
 *  - 更新只替换程序文件；userData 配置与任何项目目录都不会被写入。 */

const { app, BrowserWindow } = require('electron');

let autoUpdater = null;
let loadError = '';
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (e) {
  loadError = String(e && e.message || e);
}

const UPDATE_SOURCE_VALUES = ['domestic', 'github', 'custom'];
const DOMESTIC_FEED_URL = 'https://www.notionreminder.fun/projectspectool-updates/';
const DOMESTIC_FEED_LABEL = '国内源 · notionreminder.fun';
const GITHUB_FEED_OPTIONS = { provider: 'github', owner: 'Arnoldkevin', repo: 'ProjectSpecTool', releaseType: 'release' };
const GITHUB_FEED_LABEL = 'GitHub · Arnoldkevin/ProjectSpecTool';
const TEST_FEED_LABEL = '本地测试更新源';
const CUSTOM_URL_MAX_LEN = 2048;

const state = {
  currentVersion: app.getVersion(),
  status: 'idle',            // idle | checking | up-to-date | available | downloading | downloaded | error | unsupported
  latestVersion: '',
  lastCheckedAt: '',         // ISO
  lastCheckedMs: 0,          // epoch ms，供界面按相对/绝对时间显示
  lastCheckedLabel: '',      // 本地时间 YYYY-MM-DD HH:mm:ss
  error: '',
  progress: 0,
  releaseNotes: '',
  feed: 'domestic',          // 实际生效的更新源：domestic | github | custom | test（PST_UPDATE_FEED_URL 覆盖）
  feedLabel: DOMESTIC_FEED_LABEL,
  updateSource: 'domestic',  // 用户配置的更新源：domestic | github | custom
  updateCustomUrl: '',       // 仅 updateSource=custom 时生效（已校验的 https 地址）
  canCheck: !!autoUpdater,
  canDownload: false
};

let inited = false;
let checkPromise = null;
let startupTimer = null;
let installTimer = null;
let beforeInstallHook = null;
let configProvider = null;   // 主进程注入：() => ({ updateSource, updateCustomUrl }) 或 ({ source, customUrl })
let explicitSetting = null;  // 无配置提供者 / 提供者异常时的内存设置
let appliedFeedKey = '';     // 最近一次真正传给 autoUpdater.setFeedURL 的目标键
let appliedFeed = null;      // 最近一次 setFeedURL 的参数记录（诊断 / 回归用）

/* 安装前钩子：让主进程明确标记「正在真正退出」，关闭窗口时不走托盘隐藏逻辑。 */
function setBeforeInstall(fn) {
  beforeInstallHook = typeof fn === 'function' ? fn : null;
}

function pad2(n) { return String(n).padStart(2, '0'); }

function fmtDateTime(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function getState() {
  return Object.assign({}, state);
}

function emit() {
  let wins = [];
  try { wins = BrowserWindow.getAllWindows(); } catch (e) { wins = []; }
  for (const win of wins) {
    try {
      if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send('update:state', getState());
      }
    } catch (e) {}
  }
}

function friendlyError(err) {
  const raw = String(err && err.message || err || '');
  const code = err && (err.code || err.errno);
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|net::|network|socket hang up/i.test(raw) ||
      ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].indexOf(code) >= 0) {
    return '无法连接更新源，请检查网络后重试';
  }
  if (/ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|status code 404/i.test(raw)) {
    return '更新源上还没有可用的发布版本（缺少 latest.yml）';
  }
  if (/ERR_UPDATER_NO_PUBLISHED_VERSIONS/.test(raw)) return '更新源上还没有发布版本';
  if (/ERR_UPDATER_INVALID_VERSION/.test(raw)) return '当前版本号不是合法的语义化版本';
  const oneLine = raw.replace(/\s+/g, ' ').trim();
  return oneLine ? oneLine.slice(0, 200) : '检查更新失败';
}

function noteChecked() {
  const now = new Date();
  state.lastCheckedAt = now.toISOString();
  state.lastCheckedMs = now.getTime();
  state.lastCheckedLabel = fmtDateTime(now);
}

function setStatus(status, patch) {
  state.status = status;
  if (patch) Object.assign(state, patch);
  state.canDownload = status === 'available';
  emit();
}

/* ------------------------------------------------------------------ */
/* RC37 更新源设置：国内源（默认）/ GitHub / 自定义 https 地址          */
/* ------------------------------------------------------------------ */

function isValidUpdateSource(v) {
  return UPDATE_SOURCE_VALUES.indexOf(v) >= 0;
}

function normalizeUpdateSource(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  return isValidUpdateSource(s) ? s : 'domestic';
}

/* 自定义地址校验：只接受 https:// 开头的合法 URL（先 trim）。返回 { ok, url } 或 { ok:false, error }。 */
function validateCustomUpdateUrl(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return { ok: false, error: '请输入自定义更新源地址（https:// 开头）' };
  if (text.length > CUSTOM_URL_MAX_LEN) return { ok: false, error: '自定义更新源地址过长（最多 ' + CUSTOM_URL_MAX_LEN + ' 个字符）' };
  if (/[\s\u0000-\u001f\u007f]/.test(text)) return { ok: false, error: '自定义更新源地址不能包含空格或控制字符' };
  if (/[<>"'`\\^{}|]/.test(text)) return { ok: false, error: '自定义更新源地址包含非法字符，请检查后重试' };
  if (/%(?![0-9A-Fa-f]{2})/.test(text)) return { ok: false, error: '自定义更新源地址包含无效的 % 转义，请检查后重试' };
  if (!/^https:\/\//i.test(text)) return { ok: false, error: '自定义更新源只支持 https:// 开头的地址（不支持 http）' };
  let parsed = null;
  try { parsed = new URL(text); } catch (e) { return { ok: false, error: '自定义更新源地址格式不正确，请填写完整的 https:// 地址' }; }
  if (parsed.protocol !== 'https:') return { ok: false, error: '自定义更新源只支持 https:// 开头的地址（不支持 http）' };
  if (!parsed.hostname) return { ok: false, error: '自定义更新源地址缺少主机名' };
  return { ok: true, url: text };
}

/* 读取 config.updateSource / config.updateCustomUrl 并规范化：
 * 缺失 / 非法 → domestic；updateSource=custom 但没有合法 https 地址 → domestic（不自动回退 GitHub）。 */
function normalizeUpdateSettings(raw) {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const rawSource = r.source != null ? r.source : r.updateSource;
  const rawUrl = r.customUrl != null ? r.customUrl : r.updateCustomUrl;
  let source = normalizeUpdateSource(rawSource);
  const chk = validateCustomUpdateUrl(rawUrl);
  const customUrl = chk.ok ? chk.url : '';
  if (source === 'custom' && !customUrl) source = 'domestic';
  return { source: source, customUrl: customUrl };
}

/* 校验来自设置页的更新源选择（IPC 用）。非法值返回可读错误，调用方不得写入配置。 */
function validateUpdateChoice(payload) {
  const p = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
  const rawSource = String(p.source == null ? '' : p.source).trim().toLowerCase();
  if (!isValidUpdateSource(rawSource)) {
    return { ok: false, error: '未知的更新源选项，请选择国内源、GitHub 或自定义地址' };
  }
  if (rawSource === 'custom') {
    const chk = validateCustomUpdateUrl(p.customUrl);
    if (!chk.ok) return { ok: false, error: chk.error };
    return { ok: true, source: 'custom', customUrl: chk.url };
  }
  return { ok: true, source: rawSource, customUrl: '' };
}

function feedTargetFor(settings) {
  const s = normalizeUpdateSettings(settings);
  if (s.source === 'github') {
    return {
      feed: 'github',
      label: GITHUB_FEED_LABEL,
      key: 'github',
      options: Object.assign({}, GITHUB_FEED_OPTIONS)
    };
  }
  if (s.source === 'custom' && s.customUrl) {
    return {
      feed: 'custom',
      label: s.customUrl,
      key: 'generic:' + s.customUrl,
      options: { provider: 'generic', url: s.customUrl }
    };
  }
  return {
    feed: 'domestic',
    label: DOMESTIC_FEED_LABEL,
    key: 'generic:' + DOMESTIC_FEED_URL,
    options: { provider: 'generic', url: DOMESTIC_FEED_URL }
  };
}

/* 主进程注入配置读取函数（每次读取 config.json 的规范化结果）。 */
function setConfigProvider(fn) {
  configProvider = typeof fn === 'function' ? fn : null;
}

function configuredUpdateSettings() {
  if (configProvider) {
    try {
      const raw = configProvider();
      if (raw && typeof raw === 'object') return normalizeUpdateSettings(raw);
    } catch (e) {
      console.warn('[update] 读取更新源配置失败：', e && e.message || e);
    }
  }
  return normalizeUpdateSettings(explicitSetting || {});
}

/* 最近一次真正传给 autoUpdater.setFeedURL 的参数（诊断 / 回归用）。 */
function getAppliedFeed() {
  if (!appliedFeed) return null;
  return {
    feed: appliedFeed.feed,
    label: appliedFeed.label,
    key: appliedFeed.key,
    options: Object.assign({}, appliedFeed.options),
    at: appliedFeed.at
  };
}

/* 解析当前应生效的 feed 并应用：
 *  - PST_UPDATE_FEED_URL 存在时最高优先（本地 generic 测试源），行为与之前一致；
 *  - 否则按用户配置（国内源 / GitHub / 自定义）解析，目标变化时才调用 setFeedURL；
 *  - state.feed / state.feedLabel / state.updateSource / state.updateCustomUrl 同步，
 *    有变化时 emit('update:state')，并作废上一次检查结果（正在检查 / 下载 / 待安装时保持）。 */
function applyFeed() {
  const setting = configuredUpdateSettings();
  const envUrl = String(process.env.PST_UPDATE_FEED_URL || '').trim();
  let target;
  if (envUrl) {
    if (autoUpdater) autoUpdater.forceDevUpdateConfig = true;
    target = {
      feed: 'test',
      label: TEST_FEED_LABEL,
      key: 'generic:' + envUrl,
      options: { provider: 'generic', url: envUrl }
    };
  } else {
    target = feedTargetFor(setting);
  }

  const prevFeed = state.feed;
  const prevLabel = state.feedLabel;
  const prevSource = state.updateSource;
  const prevCustom = state.updateCustomUrl;
  state.feed = target.feed;
  state.feedLabel = target.label;
  state.updateSource = setting.source;
  state.updateCustomUrl = setting.customUrl;

  if (autoUpdater && appliedFeedKey !== target.key) {
    autoUpdater.setFeedURL(target.options);
    appliedFeedKey = target.key;
    appliedFeed = {
      feed: target.feed,
      label: target.label,
      key: target.key,
      options: Object.assign({}, target.options),
      at: Date.now()
    };
  }

  const changed = prevFeed !== state.feed || prevLabel !== state.feedLabel ||
    prevSource !== state.updateSource || prevCustom !== state.updateCustomUrl;
  if (changed) {
    if (state.status !== 'checking' && state.status !== 'downloading' && state.status !== 'downloaded') {
      state.status = 'idle';
      state.latestVersion = '';
      state.releaseNotes = '';
      state.error = '';
      state.progress = 0;
      state.canDownload = false;
    }
    emit();
  }
  return getState();
}

/* 应用更新源设置（主进程写入 config.json 之后调用）：立即 setFeedURL 并返回最新 state。 */
function applyUpdateSettings(raw) {
  explicitSetting = normalizeUpdateSettings(raw);
  try {
    return { ok: true, state: applyFeed() };
  } catch (e) {
    state.error = friendlyError(e);
    emit();
    return { ok: false, error: state.error, state: getState() };
  }
}

function configure() {
  if (!autoUpdater) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false; // RC 也按正式 release 发布，见 README
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = {
    info: (m) => console.log('[update] ' + m),
    warn: (m) => console.warn('[update] ' + m),
    error: (m) => console.error('[update] ' + m),
    debug: (m) => console.log('[update:debug] ' + m)
  };

  // 更新源在此处按当前配置应用（RC37：默认国内源；PST_UPDATE_FEED_URL 测试源最高优先，见 applyFeed）。
  autoUpdater.on('checking-for-update', () => {
    if (state.status !== 'checking') setStatus('checking');
  });

  autoUpdater.on('update-available', (info) => {
    setStatus('available', {
      latestVersion: String(info && info.version || ''),
      releaseNotes: String(info && info.releaseNotes || ''),
      error: '',
      progress: 0
    });
  });

  autoUpdater.on('update-not-available', () => {
    setStatus('up-to-date', { latestVersion: state.currentVersion, error: '', progress: 0 });
  });

  autoUpdater.on('download-progress', (p) => {
    const percent = p && isFinite(p.percent) ? Math.max(0, Math.min(100, Math.round(p.percent))) : 0;
    setStatus('downloading', { progress: percent });
  });

  autoUpdater.on('update-downloaded', (info) => {
    setStatus('downloaded', {
      latestVersion: String(info && info.version || state.latestVersion),
      progress: 100
    });
    // 下载完成自动退出并安装（安装器只会替换程序文件，不碰 userData 与项目目录）。
    if (process.env.PST_UPDATE_E2E || process.env.PST_UPDATE_SOURCE_E2E) return; // 自动化测试不执行真实安装
    if (installTimer) clearTimeout(installTimer);
    installTimer = setTimeout(() => {
      installTimer = null;
      // 先标记真正退出，再静默安装并自动重启；NSIS 更新模式只替换程序文件。
      try { if (beforeInstallHook) beforeInstallHook(); } catch (e) {}
      try { autoUpdater.quitAndInstall(true, true); } catch (e) { console.error('[update] 安装失败：', e); }
    }, 1500);
  });

  autoUpdater.on('error', (err) => {
    if (state.status === 'checking' || state.status === 'downloading' || state.status === 'idle') {
      setStatus('error', { error: friendlyError(err) });
    } else {
      console.error('[update] 后台错误：', err && err.message || err);
    }
  });

  // 按当前配置（或 PST_UPDATE_FEED_URL 测试源）应用默认 feed；每次 checkForUpdates 前还会再次应用。
  try {
    applyFeed();
  } catch (e) {
    console.error('[update] 应用更新源失败：', e);
    state.error = friendlyError(e);
  }
}

function init() {
  if (inited) return getState();
  inited = true;
  if (!autoUpdater) state.status = 'unsupported';
  if (loadError) state.error = '更新组件加载失败：' + loadError;
  configure();
  return getState();
}

/* 手动 / 启动检查共用入口。manual=false 时调用方不显示错误弹窗。 */
function checkForUpdates(opts) {
  const manual = !!(opts && opts.manual);
  if (!autoUpdater) {
    state.status = 'unsupported';
    state.error = state.error || '当前环境不支持自动更新';
    emit();
    return Promise.resolve(getState());
  }
  if (checkPromise) return checkPromise;
  if (state.status === 'downloading') return Promise.resolve(getState());

  // 每次检查前按当前配置重新应用更新源（切源后立即生效；PST_UPDATE_FEED_URL 仍最高优先）。
  try {
    applyFeed();
  } catch (e) {
    state.status = 'error';
    state.error = friendlyError(e);
    emit();
    return Promise.resolve(getState());
  }

  noteChecked();
  state.error = '';
  state.progress = 0;
  setStatus('checking');

  checkPromise = (async () => {
    try {
      const result = await autoUpdater.checkForUpdates();
      if (!result) {
        // 开发模式且未配置测试源：isUpdaterActive() 返回 false。
        state.status = 'unsupported';
        state.error = '开发模式下不检查更新；安装版会自动启用';
        emit();
      } else if (state.status === 'checking') {
        // 事件缺失时兜底，保持界面可用。
        const avail = !!result.isUpdateAvailable;
        setStatus(avail ? 'available' : 'up-to-date', {
          latestVersion: String(result.updateInfo && result.updateInfo.version || '')
        });
      }
    } catch (e) {
      state.status = 'error';
      state.error = friendlyError(e);
      emit();
    } finally {
      checkPromise = null;
    }
    if (manual) console.log('[update] 手动检查结果：', state.status, state.latestVersion || '', state.error || '');
    return getState();
  })();

  return checkPromise;
}

function downloadUpdate() {
  if (!autoUpdater) return Promise.resolve(getState());
  if (state.status !== 'available') return Promise.resolve(getState());

  state.error = '';
  state.progress = 0;
  setStatus('downloading');

  return autoUpdater.downloadUpdate()
    .then(() => getState())
    .catch((e) => {
      state.status = 'error';
      state.error = friendlyError(e);
      emit();
      return getState();
    });
}

/* 启动后静默检查一次：只在打包版或测试源模式下启用，失败不打扰用户。 */
function scheduleStartupCheck() {
  if (!autoUpdater) return;
  if (!app.isPackaged && !process.env.PST_UPDATE_FEED_URL) return;
  const raw = Number(process.env.PST_UPDATE_STARTUP_DELAY_MS);
  const delay = isFinite(raw) && raw >= 0 ? raw : 3000;
  if (startupTimer) clearTimeout(startupTimer);
  startupTimer = setTimeout(() => {
    startupTimer = null;
    checkForUpdates({ manual: false }).catch(() => {});
  }, delay);
  if (startupTimer.unref) startupTimer.unref();
}

module.exports = {
  init,
  getState,
  getAppliedFeed,
  setConfigProvider,
  applyUpdateSettings,
  validateUpdateChoice,
  normalizeUpdateSettings,
  validateCustomUpdateUrl,
  normalizeUpdateSource,
  checkForUpdates,
  downloadUpdate,
  scheduleStartupCheck,
  setBeforeInstall,
  friendlyError,
  DOMESTIC_FEED_URL,
  DOMESTIC_FEED_LABEL,
  GITHUB_FEED_LABEL,
  TEST_FEED_LABEL
};
