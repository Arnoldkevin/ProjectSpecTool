'use strict';

/* 自动更新（electron-updater）
 *
 * 策略（与 README 中的发版流程一致）：
 *  - 更新源为 GitHub Releases：Arnoldkevin/ProjectSpecTool（仓库公开，读取 latest.yml 不需要 token）。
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

const GITHUB_FEED_LABEL = 'GitHub · Arnoldkevin/ProjectSpecTool';
const TEST_FEED_LABEL = '本地测试更新源';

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
  feed: 'github',
  feedLabel: GITHUB_FEED_LABEL,
  canCheck: !!autoUpdater,
  canDownload: false
};

let inited = false;
let checkPromise = null;
let startupTimer = null;
let installTimer = null;
let beforeInstallHook = null;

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

  // 自动化测试：用本地 generic 源代替 GitHub，真实走 electron-updater 的检查流程。
  const feedUrl = process.env.PST_UPDATE_FEED_URL;
  if (feedUrl) {
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl });
    state.feed = 'test';
    state.feedLabel = TEST_FEED_LABEL;
  }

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
    if (process.env.PST_UPDATE_E2E) return; // 自动化测试不执行真实安装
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
  checkForUpdates,
  downloadUpdate,
  scheduleStartupCheck,
  setBeforeInstall,
  friendlyError
};
