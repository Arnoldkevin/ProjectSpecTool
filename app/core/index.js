'use strict';
/* 桌面端核心入口：组装各模块，不依赖 Electron。
 * createCore({ userDataDir, appDir, appVersion, isPackaged, env, logger, normalizeUpdateSettings, host }) */
const path = require('path');
const jsonStoreModule = require('./json-store');
const { createLogger } = require('./logger');
const { createNotesGuard } = require('./notes-guard');
const util = require('./util');
const { createEventBus } = require('./events');
const { createScanClient } = require('./scan-client');
const { createWatcher } = require('./watcher');
const { createPaths } = require('./paths');
const { createConfigStore } = require('./config-store');
const { createRules } = require('./rules');
const { createNaming } = require('./naming');
const { createNotes } = require('./notes');
const { createProjects } = require('./projects');
const { createScanner } = require('./scanner');
const { createLedger } = require('./ledger');
const { createStore } = require('./store');
const { createRename } = require('./rename');
const { createDrafts } = require('./drafts');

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

function createCore(options) {
  const o = options || {};
  if (!o.userDataDir) throw new Error('createCore 需要 userDataDir');
  const appDir = o.appDir || path.dirname(__dirname);
  const logger = o.logger || createLogger({ dir: path.join(o.userDataDir, 'logs') });
  const jsonStore = jsonStoreModule.createJsonStore({ backupRoot: path.join(o.userDataDir, 'backups'), logger });
  const notesGuard = createNotesGuard({ store: jsonStore, logger });
  const h = o.host || {};
  const noop = () => {};
  const ctx = {
    userDataDir: o.userDataDir,
    APP_DIR: appDir,
    CONFIG_EXAMPLE_PATH: path.join(appDir, 'config.example.json'),
    LEGACY_CONFIG_PATH: path.join(appDir, 'config.json'),
    APP_VERSION: o.appVersion || '',
    isPackaged: !!o.isPackaged,
    env: o.env || process.env,
    logger, jsonStoreModule, jsonStore, notesGuard, NOTES_STORE_OPTS, PENDING_STORE_OPTS,
    writeFileAtomic: (filePath, data) => { jsonStore.writeFileAtomic(filePath, data); },
    writeJsonAtomic: (filePath, obj) => { jsonStore.writeFileAtomic(filePath, JSON.stringify(obj, null, 2) + '\n'); },
    normalizeUpdateSettings: o.normalizeUpdateSettings || ((r) => ({ source: r && r.source === 'github' ? 'github' : 'domestic', customUrl: '' })),
    storeOptions: o.store || {},
    scanClient: createScanClient({ logger, worker: o.worker, workerFile: o.workerFile }),
    noteLocalWrite: (p) => {
      notesGuard.accept(p);
      ctx.watcher.acknowledge(p);
      const kind = ctx.store.onLocalWrite(p);
      ctx.events.emit(kind, p, ctx.writeOrigin || 'desktop');
    },
    // 迁移暂存备注：通知界面的方式与外部变更相同
    sendNotesChanged: (p) => ctx.events.emit('notes', p, 'external'),
    canPush: () => (h.canPush ? h.canPush() : false),
    push: (channel, payload) => (h.push ? h.push(channel, payload) : noop()),
    pushQuicknote: (channel, payload) => (h.pushQuicknote ? h.pushQuicknote(channel, payload) : noop()),
    host: Object.assign({
      demoMigrationError: () => '', quicknoteSnapshot: () => null, desktopState: () => ({}),
      demoInfo: () => ({}), pluginState: () => ({}), updateState: () => ({})
    }, h)
  };
  ctx.lazy = new Proxy({}, { get: (_, k) => (...args) => ctx[k](...args) });
  Object.assign(ctx, util);
  Object.assign(ctx, createPaths(ctx));
  Object.assign(ctx, createConfigStore(ctx));
  Object.assign(ctx, createRules(ctx));
  Object.assign(ctx, createNaming(ctx));
  Object.assign(ctx, createNotes(ctx));
  Object.assign(ctx, createProjects(ctx));
  Object.assign(ctx, createScanner(ctx));
  Object.assign(ctx, createLedger(ctx));
  Object.assign(ctx, createStore(ctx));
  Object.assign(ctx, createDrafts(ctx));
  Object.assign(ctx, createRename(ctx));
  const events = createEventBus({ logger });
  ctx.events = events;
  ctx.watcher = createWatcher(Object.assign({
    logger,
    projects: () => ctx.store.projects().map((p) => p.path),
    onChange: (type, p) => {
      if (type === 'notes') notesGuard.observe(p);
      ctx.store.onExternalChange(p);
      events.emit(type, p, 'external');
    }
  }, o.watch || {}));
  /* 记住调用方要求监听的项目。根目录暂时失效（如配置损坏）再恢复时，调用方不会重复登记，由这里重新挂上。 */
  let wantedWatches = [];
  function applyWatches() {
    const want = new Map();
    for (const p of wantedWatches) {
      const chk = ctx.assertProjectPath(p);
      if (chk.ok) want.set(chk.project.toLowerCase(), chk.project);
    }
    const before = new Set(ctx.watcher.active());
    const now = ctx.watcher.setWatched(Array.from(want.values()));
    for (const p of now) if (!before.has(p)) notesGuard.observe(p);
    return now;
  }
  ctx.watchProjects = (paths) => {
    ctx.store.syncRoot();
    wantedWatches = paths.slice();
    return applyWatches();
  };
  ctx.onRootSet = () => {
    try { if (wantedWatches.length) applyWatches(); } catch (e) { logger.warn('watch', '恢复监听列表失败', e); }
  };
  ctx.onRootChanged = () => {
    ctx.watcher.reset();
    ctx.store.invalidateAllEngineering();
    ctx.onRootSet();
  };
  events.subscribe((ev) => {
    if (ev.type === 'notes') ctx.store.invalidateAllEngineering();
    if ((ev.type === 'notes' || ev.type === 'ledger' || ev.type === 'files') && ev.origin !== 'desktop') ctx.scheduleRecentOutputsInvalidate();
  });
  const writeConfig = ctx.updateConfig;
  ctx.updateConfig = (mutator) => { const r = writeConfig(mutator); events.emit('config', '', ctx.writeOrigin || 'desktop'); return r; };
  const writeConfigObj = ctx.saveConfigObject;
  ctx.saveConfigObject = (cfg) => { writeConfigObj(cfg); events.emit('config'); };
  ctx.withOrigin = (origin, fn) => {
    const prev = ctx.writeOrigin;
    ctx.writeOrigin = origin;
    try { return fn(); } finally { ctx.writeOrigin = prev; }
  };
  ctx.getState = () => ctx.buildState();
  ctx.getProjectDetail = (projectPath) => ctx.buildProjectDetail(projectPath);

  let filesTimer = null;
  /* 进入后台模式：扫描在工作线程进行，并开始检测外部修改。 */
  ctx.start = () => {
    try { ctx.recoverRenames(); } catch (e) { logger.error('rename', '恢复未完成的改名失败', e); }
    const first = ctx.store.start().then(() => ctx.watcher.prime(ctx.store.projects().map((p) => p.path)));
    ctx.watcher.start();
    if (!filesTimer) {
      filesTimer = setInterval(() => ctx.store.backgroundScan(), (o.store && o.store.filesIntervalMs) || 60000);
      filesTimer.unref();
    }
    return first;
  };
  ctx.dispose = () => {
    clearInterval(filesTimer);
    filesTimer = null;
    ctx.watcher.close();
    events.close();
    return ctx.scanClient.close();
  };
  return ctx;
}

module.exports = { createCore };
