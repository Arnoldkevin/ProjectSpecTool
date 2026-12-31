'use strict';
/* 以窗口标题为主、插件上报为辅的 AE 工程识别。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const qc = require('../../quicknote-core');
const title = require('./title');
const { createTracker } = require('./tracker');
const { createProbe, backoffDelay } = require('./probe');

function shouldStart(env, platform) {
  const e = env || process.env;
  if ((platform || process.platform) !== 'win32') return false;
  return !Object.keys(e).some((k) => k.startsWith('PST_')) || e.PST_HOST_WATCH === '1';
}

function createHostWatch(core, opts) {
  const o = opts || {};
  let cache = null, listener = null, lastSig = '';
  const unsub = core.events.subscribe((ev) => { if (ev.type === 'files' || ev.type === 'projects' || ev.type === 'config') cache = null; });
  const listFiles = () => {
    if (!cache || Date.now() - cache.at > 10000) {
      cache = { at: Date.now(), files: core.store.engineeringPaths().filter((f) => /\.aepx?$/i.test(f || '')) };
    }
    return cache.files;
  };
  const tracker = createTracker({
    now: o.now, stat: o.stat, listFiles,
    // 没有任何匹配时，给出当前项目里最近修改的几个工程供手动选择
    fallbackFiles: () => {
      const cur = core.loadConfig().lastProjectPath;
      if (!cur) return [];
      return listFiles().filter((f) => qc.isInsideOrEqual(cur, f)).slice(-200)
        .map((f) => { try { return [f, fs.statSync(f).mtimeMs]; } catch (e) { return null; } })
        .filter(Boolean).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
    },
    stateFile: path.join(core.userDataDir, 'host-watch.json'),
    projectOf: (f) => qc.findProjectForPath(core.store.projects(), f),
    hasPending: (docId) => !!core.findPendingNoteItem(core.readPendingUnsavedStore(), 'ae', docId)
  });
  function sample(s) {
    tracker.sample(s);
    const sig = JSON.stringify([tracker.info(), tracker.merge([]).map((e) => [e.docId, e.filePath, e.unsaved, e.activeAtMs, e.projectPath])]);
    if (sig !== lastSig) { lastSig = sig; if (listener) listener(); }
  }
  const probe = o.probe === false ? null : createProbe({ onSample: sample, log: (m) => core.logger.warn('host-watch', m) });
  return {
    sample,
    start() { if (probe) probe.start(); },
    stop() { if (probe) probe.stop(); unsub(); listener = null; },
    onChange(fn) { listener = fn; },
    merge: tracker.merge,
    info: tracker.info,
    choose(k, f) { const r = tracker.choose(k, f); if (r.ok && listener) listener(); return r; },
    resolveSave: tracker.resolveSave,
    isAlive: tracker.isAlive
  };
}

/* ---------- 无法自动关联的暂存备注 ---------- */
const keyOfItem = (core, it) => core.pendingNoteStoreKey(it.host, it.docId, it.projectPath, it.title);
const isAe = (it) => it && qc.normalizeHost(it.host) === 'ae';

function orphanNotes(core, openDocs) {
  const live = new Set((openDocs || []).filter((d) => d && d.host === 'ae' && d.docId).map((d) => d.docId));
  return core.readPendingUnsavedStore().items
    .filter((it) => isAe(it) && String(it.note || '').trim() && !live.has(String(it.docId || '').trim()))
    .map((it) => ({ key: keyOfItem(core, it), note: String(it.note), title: it.title || '', projectName: it.projectName || '', updatedAt: it.noteUpdatedAt || it.updatedAt || '' }));
}

function moveOrphanNote(core, k, filePath) {
  const find = (s) => s.items.find((it) => isAe(it) && keyOfItem(core, it) === k);
  const it = find(core.readPendingUnsavedStore());
  if (!it) return { ok: false, error: '这条暂存备注已不存在' };
  let docId = String(it.docId || '').trim();
  if (!docId) {
    docId = 'aew-m-' + crypto.randomBytes(4).toString('hex');
    const w = core.updatePendingUnsavedStore((s) => { const x = find(s); if (!x) return { ok: false, error: '这条暂存备注已不存在' }; x.docId = docId; });
    if (!w.ok) return w;
  }
  const m = core.migratePendingNotesForSavedStatus({ host: 'ae', docId, filePath, unsaved: false });
  if (m && m.migrated) return { ok: true, projectPath: m.projectPath, relPath: m.relPath };
  return { ok: false, error: (m && m.error) || '当前工程不在已登记项目内，无法移入' };
}

module.exports = Object.assign({ shouldStart, createHostWatch, createTracker, createProbe, backoffDelay, orphanNotes, moveOrphanNote }, title);
