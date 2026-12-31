'use strict';

/* plugin-autosync.js — RC39 启动时自动同步已部署的旧版插件。
 *
 * 主人决定（2026-12-22）：
 *   - C4D / Blender（用户目录可写、无需提权）：启动后若检测到已部署旧版且宿主
 *     未运行，静默自动更新；成功轻量提示「插件已更新，重启 C4D / Blender 生效」。
 *     宿主正在运行时跳过并提示，关闭后下次启动再试。
 *   - AE（Program Files，需提权）：宿主未运行且 outdated 时启动后自动尝试一次
 *     提权部署（一次处理所有 outdated AE 目标）。成功后提示「AE 插件已更新，重启 AE
 *     生效」；用户取消 UAC 则提示「AE 插件仍为旧版，可在 设置 → 软件与插件更新」，
 *     并记住该插件源哈希已拒绝（同一新版不再每次启动弹 UAC，源码变化后重新允许尝试）；
 *     提权失败（瞬时原因）也提示，但不记为拒绝，下次启动继续重试（仅记录失败信息）；
 *     AE 正在运行则跳过并提示，不记为拒绝。手动部署成功后清除 AE 拒绝记录。
 *   - 只同步“已安装且哈希 ≠ 新版”的目标；missing 不自动首次安装。
 *   - 测试/覆盖模式（任意 PST_* 环境变量或 PST_PLUGIN_TARGET_OVERRIDE）绝不自动触发；
 *     测试可直接调用 runStartupAutoSync({ force: true, isHostRunning: ... }) 注入桩。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const pluginDeploy = require('./plugin-deploy');

const HOST_INFO = {
  AE: { app: 'AE', label: 'After Effects', image: 'afterfx.exe', short: 'AE' },
  C4D: { app: 'C4D', label: 'Cinema 4D', image: 'cinema 4d.exe', short: 'C4D' },
  Blender: { app: 'Blender', label: 'Blender', image: 'blender.exe', short: 'Blender' }
};

function hasPstTestEnv(env) {
  const e = env || process.env;
  try {
    return Object.keys(e || {}).some(k => /^PST_/i.test(String(k)));
  } catch (err) {
    return true;
  }
}

/* 正常启动才允许自动同步；任何 PST_* 测试环境变量（含 override）一律跳过。 */
function shouldAutoSyncOnStartup(env) {
  const e = env || process.env;
  if (String(e.PST_PLUGIN_TARGET_OVERRIDE || '').trim()) return false;
  return !hasPstTestEnv(e);
}

/* 解析 tasklist /FO CSV /NH 的输出，返回小写进程映像名集合。 */
function parseTasklistCsv(text) {
  const names = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t[0] !== '"') continue;
    const m = /^"([^"]+)"/.exec(t);
    if (m && m[1]) names.add(m[1].toLowerCase());
  }
  return names;
}

/* 可靠的宿主进程检测：一次异步 tasklist 查询，按精确映像名匹配。 */
function detectRunningHosts() {
  return new Promise((resolve) => {
    const result = { AE: false, C4D: false, Blender: false, ok: false };
    if (process.platform !== 'win32') {
      resolve(result);
      return;
    }
    try {
      execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], {
        windowsHide: true,
        timeout: 8000,
        maxBuffer: 8 * 1024 * 1024
      }, (err, stdout) => {
        if (err && !stdout) {
          resolve(result);
          return;
        }
        try {
          const names = parseTasklistCsv(stdout);
          result.AE = names.has(HOST_INFO.AE.image);
          result.C4D = names.has(HOST_INFO.C4D.image);
          result.Blender = names.has(HOST_INFO.Blender.image);
          result.ok = !err;
        } catch (e) {}
        resolve(result);
      });
    } catch (e) {
      resolve(result);
    }
  });
}

/* AE 提权被拒绝后的持久化位置：
 *   - 测试覆盖模式：放 override 临时树内（绝不写真实目录）；
 *   - 正常模式：%LOCALAPPDATA%\ProjectSpecTool\plugin-autosync.json。 */
function autoSyncStatePath() {
  try {
    const override = String(process.env.PST_PLUGIN_TARGET_OVERRIDE || '').trim();
    if (override) return path.join(path.resolve(override), '.pst-autosync-state.json');
    if (hasPstTestEnv()) return '';
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localApp, 'ProjectSpecTool', 'plugin-autosync.json');
  } catch (e) {
    return '';
  }
}

function readAutoSyncState(statePath) {
  try {
    if (!statePath) return {};
    const raw = fs.readFileSync(statePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    const obj = JSON.parse(text);
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    return {};
  }
}

function writeAutoSyncState(statePath, obj) {
  if (!statePath) return false;
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const tmp = statePath + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(obj || {}, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, statePath);
    return true;
  } catch (e) {
    return false;
  }
}

function noticeTextFor(code, app) {
  const info = HOST_INFO[app] || { label: app, short: app };
  switch (code) {
    case 'host-running':
      if (app === 'AE') return '检测到 After Effects 正在运行，请先关闭 AE 并在 设置 → 软件与插件 更新插件，完成后重启 AE';
      return '检测到 ' + info.label + ' 正在运行，关闭后重新打开本软件可自动更新插件';
    case 'ae-declined':
      return 'AE 插件仍为旧版，可在 设置 → 软件与插件 更新';
    case 'ae-busy':
      return 'AE 插件文件被占用，请关闭 AE 后在 设置 → 软件与插件 更新，完成后重启 AE';
    case 'ae-updated':
      return 'AE 插件已更新，重启 AE 生效';
    case 'needs-manual':
      return info.label + ' 插件仍为旧版，可在 设置 → 软件与插件 更新';
    case 'update-failed':
      return info.label + ' 插件自动更新失败，可在 设置 → 软件与插件 更新';
    default:
      return '';
  }
}

let runSeq = 0;

/* 启动自动同步主流程。
 * options:
 *   force: true 绕过 PST_* 测试环境跳过（仅供测试直接调用；正常启动不传）
 *   pluginDeploy: 注入部署模块（默认 ./plugin-deploy）
 *   deployFn(ids, extra): 注入部署函数（默认 pluginDeploy.deployPlugins）
 *   isHostRunning(app): 注入宿主检测桩（返回 boolean / Promise<boolean>）
 *   detectRunningHosts(): 注入整体检测桩
 *   statePath: 覆盖拒绝记录文件路径（测试隔离）
 *   onNotice(notice): 每条提示回调
 *   env: 环境变量对象（默认 process.env）
 */
async function runStartupAutoSync(options) {
  const opts = options || {};
  const runId = 'as-' + Date.now().toString(36) + '-' + (++runSeq);
  const env = opts.env || process.env;

  if (!opts.force && !shouldAutoSyncOnStartup(env)) {
    return {
      runId,
      skipped: true,
      reason: 'test-env',
      ok: true,
      notices: [],
      results: [],
      actions: []
    };
  }

  const deploy = opts.pluginDeploy || pluginDeploy;
  const deployFn = typeof opts.deployFn === 'function'
    ? opts.deployFn
    : (ids, extra) => deploy.deployPlugins(Object.assign({ ids }, extra || {}));
  const statePath = opts.statePath != null ? opts.statePath : autoSyncStatePath();
  const notices = [];
  const actions = [];
  const results = [];
  const pushNotice = (notice) => {
    const n = Object.assign({ at: Date.now() }, notice);
    notices.push(n);
    if (typeof opts.onNotice === 'function') {
      try { opts.onNotice(n); } catch (e) {}
    }
  };

  let state;
  try {
    state = deploy.getPluginState(true);
  } catch (e) {
    return {
      runId,
      skipped: false,
      ok: false,
      error: '检测插件状态失败：' + String(e && e.message || e),
      notices,
      results,
      actions
    };
  }

  const outdated = [];
  for (const g of (state.groups || [])) {
    for (const t of (g.targets || [])) {
      if (t && t.installed && t.status === 'outdated') outdated.push(t);
    }
  }
  if (!outdated.length) {
    return { runId, skipped: false, ok: true, notices, results, actions, state, updated: [] };
  }

  let runningMap = null;
  const isRunning = async (app) => {
    if (typeof opts.isHostRunning === 'function') {
      try { return !!(await opts.isHostRunning(app)); } catch (e) { return false; }
    }
    if (!runningMap) {
      if (typeof opts.detectRunningHosts === 'function') {
        try {
          runningMap = Object.assign({ AE: false, C4D: false, Blender: false }, await opts.detectRunningHosts() || {});
        } catch (e) {
          runningMap = { AE: false, C4D: false, Blender: false };
        }
      } else {
        runningMap = await detectRunningHosts();
      }
    }
    return !!runningMap[app];
  };

  /* ---------------- C4D / Blender：可写目标静默直装 ---------------- */
  const directTargets = [];
  for (const app of ['C4D', 'Blender']) {
    const list = outdated.filter(t => t.app === app);
    if (!list.length) continue;
    if (await isRunning(app)) {
      actions.push({ app, action: 'skipped-running', ids: list.map(t => t.id) });
      pushNotice({ code: 'host-running', app, text: noticeTextFor('host-running', app) });
      continue;
    }
    if (list.some(t => t.needsAdmin)) {
      // 需提权的非 AE 目标不在启动时静默弹 UAC：提示去设置页手动更新
      actions.push({ app, action: 'skipped-needs-admin', ids: list.map(t => t.id) });
      pushNotice({ code: 'needs-manual', app, text: noticeTextFor('needs-manual', app) });
      continue;
    }
    for (const t of list) directTargets.push(t);
  }

  if (directTargets.length) {
    let res = null;
    try {
      res = await deployFn(directTargets.map(t => t.id), { forceElevate: false, source: 'autosync' });
    } catch (e) {
      res = { ok: false, error: String(e && e.message || e), results: [] };
    }
    const rmap = new Map(((res && res.results) || []).map(r => [r.id, r]));
    const updatedApps = [];
    const failedApps = [];
    for (const t of directTargets) {
      const r = rmap.get(t.id);
      if (r) results.push(r);
      const okOne = !!(r && (r.status === 'ok' || r.status === 'skipped'));
      actions.push({
        app: t.app,
        action: okOne ? 'updated' : 'failed',
        id: t.id,
        status: r ? r.status : 'error',
        message: r ? (r.message || '') : ((res && res.error) || '')
      });
      if (okOne) {
        if (updatedApps.indexOf(t.app) < 0) updatedApps.push(t.app);
      } else if (failedApps.indexOf(t.app) < 0) {
        failedApps.push(t.app);
      }
    }
    if (updatedApps.length) {
      const hostText = updatedApps.map(a => HOST_INFO[a].short).join(' / ');
      pushNotice({
        code: 'updated',
        apps: updatedApps.slice(),
        text: '插件已更新，重启 ' + hostText + ' 生效'
      });
    }
    for (const app of failedApps) {
      pushNotice({ code: 'update-failed', app, text: noticeTextFor('update-failed', app) });
    }
  }

  /* ---------------- AE：需提权，启动后只自动尝试一次 ---------------- */
  const aeList = outdated.filter(t => t.app === 'AE');
  if (aeList.length) {
    if (await isRunning('AE')) {
      // 宿主运行中：跳过并提示，不记为拒绝，下次启动再试
      actions.push({ app: 'AE', action: 'skipped-running', ids: aeList.map(t => t.id) });
      pushNotice({ code: 'host-running', app: 'AE', text: noticeTextFor('host-running', 'AE') });
    } else {
      const srcHash = aeList[0].sourceHash || '';
      const stateObj = readAutoSyncState(statePath);
      const rejectedHash = stateObj && stateObj.aeRejectedSourceHash ? String(stateObj.aeRejectedSourceHash) : '';
      if (srcHash && rejectedHash && rejectedHash === srcHash) {
        // 同一新版已被用户拒绝 / 提权失败：不重复弹 UAC，也不每次启动打扰
        actions.push({ app: 'AE', action: 'skipped-rejected', ids: aeList.map(t => t.id), sourceHash: srcHash });
      } else if (!srcHash) {
        actions.push({ app: 'AE', action: 'skipped-no-source', ids: aeList.map(t => t.id) });
        pushNotice({ code: 'ae-declined', app: 'AE', text: noticeTextFor('ae-declined', 'AE') });
      } else {
        let res = null;
        try {
          res = await deployFn(aeList.map(t => t.id), { forceElevate: true, source: 'autosync' });
        } catch (e) {
          res = { ok: false, cancelled: false, error: String(e && e.message || e), results: [] };
        }
        const rmap = new Map(((res && res.results) || []).map(r => [r.id, r]));
        const aeResults = aeList.map(t => rmap.get(t.id)).filter(Boolean);
        for (const r of aeResults) results.push(r);
        const cancelled = !!(res && res.cancelled) || aeResults.some(r => r.status === 'cancelled');
        const allOk = !cancelled && !!(res && res.ok) && aeResults.length > 0 &&
          aeResults.every(r => r.status === 'ok' || r.status === 'skipped');
        if (allOk) {
          actions.push({ app: 'AE', action: 'updated', ids: aeList.map(t => t.id), status: 'ok' });
          if (stateObj && (stateObj.aeRejectedSourceHash || stateObj.aeRejectedAt || stateObj.aeLastFailedSourceHash || stateObj.aeLastFailedAt || stateObj.aeLastFailedCount)) {
            delete stateObj.aeRejectedSourceHash;
            delete stateObj.aeRejectedAt;
            delete stateObj.aeLastFailedSourceHash;
            delete stateObj.aeLastFailedAt;
            delete stateObj.aeLastFailedCount;
            writeAutoSyncState(statePath, stateObj);
          }
          pushNotice({ code: 'ae-updated', app: 'AE', text: noticeTextFor('ae-updated', 'AE') });
        } else {
          actions.push({
            app: 'AE',
            action: cancelled ? 'skipped-cancelled' : 'failed',
            ids: aeList.map(t => t.id),
            status: cancelled ? 'cancelled' : 'error',
            message: (res && res.error) || ''
          });
          if (cancelled) {
            // 仅用户主动取消 UAC：记住该源哈希已拒绝，同一新版不再每次启动弹 UAC
            stateObj.aeRejectedSourceHash = srcHash;
            stateObj.aeRejectedAt = new Date().toISOString();
            delete stateObj.aeLastFailedSourceHash;
            delete stateObj.aeLastFailedAt;
            delete stateObj.aeLastFailedCount;
          } else {
            // 提权失败可能是瞬时原因（文件占用 / 杀毒锁定等）：只记录失败信息，不记拒绝，下次启动重试
            const prevFailCount = Number(stateObj.aeLastFailedCount) || 0;
            stateObj.aeLastFailedSourceHash = srcHash;
            stateObj.aeLastFailedAt = new Date().toISOString();
            stateObj.aeLastFailedCount = prevFailCount + 1;
            delete stateObj.aeRejectedSourceHash;
            delete stateObj.aeRejectedAt;
          }
          writeAutoSyncState(statePath, stateObj);
          const code = !cancelled && aeResults.some(r => /文件被占用|创建回滚副本失败/.test(r.message || '')) ? 'ae-busy' : 'ae-declined';
          pushNotice({ code, app: 'AE', text: noticeTextFor(code, 'AE') });
        }
      }
    }
  }

  try { deploy.invalidate(); } catch (e) {}
  let freshState = state;
  if (results.length || actions.some(a => a.action === 'updated')) {
    try { freshState = deploy.getPluginState(true); } catch (e) { freshState = state; }
  }
  return {
    runId,
    skipped: false,
    ok: !actions.some(a => a.action === 'failed'),
    notices,
    results,
    actions,
    state: freshState,
    at: Date.now()
  };
}

/* 手动部署成功 / 用户重新下载插件后清除 AE 拒绝与失败记录，使下次启动可重新自动同步。 */
function clearAeRejectedState(statePath) {
  const sp = statePath != null ? statePath : autoSyncStatePath();
  if (!sp) return false;
  const obj = readAutoSyncState(sp);
  const had = !!(obj && (obj.aeRejectedSourceHash || obj.aeRejectedAt || obj.aeLastFailedSourceHash || obj.aeLastFailedAt || obj.aeLastFailedCount));
  if (!had) return false;
  delete obj.aeRejectedSourceHash;
  delete obj.aeRejectedAt;
  delete obj.aeLastFailedSourceHash;
  delete obj.aeLastFailedAt;
  delete obj.aeLastFailedCount;
  return writeAutoSyncState(sp, obj);
}

module.exports = {
  HOST_INFO,
  hasPstTestEnv,
  shouldAutoSyncOnStartup,
  parseTasklistCsv,
  detectRunningHosts,
  autoSyncStatePath,
  readAutoSyncState,
  writeAutoSyncState,
  clearAeRejectedState,
  runStartupAutoSync
};
