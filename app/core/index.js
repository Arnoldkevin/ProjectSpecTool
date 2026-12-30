'use strict';
/* 桌面端核心入口：组装各模块，不依赖 Electron。
 * createCore({ userDataDir, appDir, appVersion, isPackaged, env, logger, normalizeUpdateSettings, host }) */
const path = require('path');
const jsonStoreModule = require('./json-store');
const { createLogger } = require('./logger');
const { createNotesGuard } = require('./notes-guard');
const util = require('./util');
const { createEventBus } = require('./events');
const { createPaths } = require('./paths');
const { createConfigStore } = require('./config-store');
const { createRules } = require('./rules');
const { createNaming } = require('./naming');
const { createNotes } = require('./notes');
const { createProjects } = require('./projects');
const { createScanner } = require('./scanner');
const { createLedger } = require('./ledger');
const { createStore } = require('./store');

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
    noteLocalWrite: (p) => (h.noteLocalWrite ? h.noteLocalWrite(p) : notesGuard.accept(p)),
    sendNotesChanged: (p) => (h.sendNotesChanged ? h.sendNotesChanged(p) : noop()),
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
  const events = createEventBus({ logger });
  ctx.events = events;
  const writeNotes = ctx.updateNotes;
  ctx.updateNotes = (projectPath, fn, origin) => {
    const r = writeNotes(projectPath, fn);
    if (r && r.ok && !r.skip) events.emit('notes', projectPath, origin);
    return r;
  };
  const writeConfig = ctx.updateConfig;
  ctx.updateConfig = (mutator) => { const r = writeConfig(mutator); events.emit('config'); return r; };
  const writeConfigObj = ctx.saveConfigObject;
  ctx.saveConfigObject = (cfg) => { writeConfigObj(cfg); events.emit('config'); };
  ctx.getState = () => ctx.buildState();
  ctx.getProjectDetail = (projectPath) => ctx.buildProjectDetail(projectPath);
  ctx.dispose = () => events.close();
  return ctx;
}

module.exports = { createCore };
