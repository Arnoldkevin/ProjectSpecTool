'use strict';
/* 外部修改检测：重点项目用 fs.watch，其余项目定时比对备注和台账的 mtime+size。
 * 监听出错或目录被移走后保留登记，目录恢复时自动重建。 */
const fs = require('fs');
const path = require('path');
const ledgerCore = require('../ledger-core');
const { fileFingerprint } = require('./scan-core');

const keyOf = (p) => path.resolve(String(p)).toLowerCase();

function fingerprints(p) {
  return {
    notes: fileFingerprint(path.join(p, '.project_notes.json')),
    ledger: fileFingerprint(path.join(p, ledgerCore.LEDGER_FILE))
  };
}
function dirIdentity(p) {
  try { const s = fs.statSync(p, { bigint: true }); return s.isDirectory() ? s.dev + ':' + s.ino : ''; } catch (e) { return ''; }
}

function createWatcher(opts) {
  const o = opts || {};
  const logger = o.logger;
  const pollMs = o.pollMs || 15000;
  const healthMs = o.healthMs || 2000;
  const debounceMs = o.debounceMs != null ? o.debounceMs : 120;
  const known = new Map();   // key -> {path, fp}
  const watched = new Map(); // key -> {path, watcher, id, timer}
  let pollTimer = null, healthTimer = null;

  function track(p) {
    const k = keyOf(p);
    let t = known.get(k);
    if (!t) { t = { path: p, fp: fingerprints(p) }; known.set(k, t); }
    return t;
  }
  function acknowledge(p) { track(p).fp = fingerprints(p); }
  function check(t) {
    if (!dirIdentity(t.path)) return; // 目录暂时不在，不当作备注被清空
    const fp = fingerprints(t.path);
    const prev = t.fp;
    t.fp = fp;
    for (const type of ['notes', 'ledger']) {
      if (fp[type] === prev[type]) continue;
      try { o.onChange(type, t.path); } catch (e) { if (logger) logger.error('watch', '处理外部变更失败', e); }
    }
  }
  function closeOne(w) {
    clearTimeout(w.timer);
    if (w.watcher) { try { w.watcher.close(); } catch (e) { /* 已关闭 */ } }
    w.watcher = null;
  }
  function open(w) {
    const id = dirIdentity(w.path);
    if (!id) return false;
    try {
      const watcher = fs.watch(w.path, { persistent: false }, (_ev, filename) => {
        const nm = filename ? path.basename(String(filename)).toLowerCase() : '';
        if (nm && nm !== '.project_notes.json' && nm !== ledgerCore.LEDGER_FILE) return;
        clearTimeout(w.timer);
        w.timer = setTimeout(() => { if (watched.get(keyOf(w.path)) === w) check(track(w.path)); }, debounceMs);
      });
      watcher.on('error', (err) => {
        if (logger) logger.warn('watch', '项目监听中断，稍后重建', err);
        if (w.watcher === watcher) closeOne(w);
      });
      w.watcher = watcher;
      w.id = id;
      return true;
    } catch (e) {
      if (logger) logger.warn('watch', '创建项目监听失败，稍后重试', e);
      return false;
    }
  }
  function health() {
    for (const w of watched.values()) {
      const id = dirIdentity(w.path);
      if (w.watcher && id !== w.id) closeOne(w);
      if (!w.watcher && id && open(w)) check(track(w.path));
    }
  }
  function poll() {
    health();
    const list = o.projects ? o.projects() : [];
    const keep = new Set(watched.keys());
    for (const p of list) {
      const k = keyOf(p);
      keep.add(k);
      const t = known.get(k);
      if (t) check(t); else track(p);
    }
    for (const k of Array.from(known.keys())) if (!keep.has(k)) known.delete(k);
  }
  const every = (fn, ms) => {
    const t = setInterval(() => { try { fn(); } catch (e) { if (logger) logger.error('watch', '检查外部变更失败', e); } }, ms);
    t.unref();
    return t;
  };

  return {
    setWatched(paths) {
      const want = new Map(paths.map((p) => [keyOf(p), p]));
      for (const [k, w] of watched) if (!want.has(k)) { closeOne(w); watched.delete(k); }
      for (const [k, p] of want) {
        let w = watched.get(k);
        if (!w) { w = { path: p, watcher: null, id: '', timer: null }; watched.set(k, w); track(p); }
        if (!w.watcher) open(w);
      }
      if (!healthTimer && watched.size) healthTimer = every(health, healthMs);
      return Array.from(watched.values()).filter((w) => w.watcher).map((w) => w.path);
    },
    active: () => Array.from(watched.values()).filter((w) => w.watcher).map((w) => w.path),
    prime(paths) { for (const p of paths) track(p); },
    acknowledge, poll, health,
    checkNow(p) { check(track(p)); },
    start() { if (!pollTimer) pollTimer = every(poll, pollMs); },
    reset() { for (const w of watched.values()) closeOne(w); watched.clear(); known.clear(); },
    close() {
      clearInterval(pollTimer); clearInterval(healthTimer);
      pollTimer = healthTimer = null;
      this.reset();
    }
  };
}

module.exports = { createWatcher };
