'use strict';
/* 外部异常修改保护：发现备注条目骤减时保留旧快照并提示，不自动恢复。
 * 快照和待处理提示存放在该文件的备份目录里，重启后仍有效。 */
const fs = require('fs');
const path = require('path');
const { hasItemsArray } = require('./json-store');

const OPTS = { category: 'notes', label: '.project_notes.json', validate: hasItemsArray };
const noopLog = { info() {}, warn() {}, error() {} };

function isSuspiciousDrop(before, after) {
  if (before >= 3 && after === 0) return true;
  const lost = before - after;
  return lost >= 3 && lost > before / 2;
}
const itemsOf = (data) => (data && Array.isArray(data.items)) ? data.items : [];
const relKey = (it) => String((it && it.relPath) || '').replace(/\//g, '\\').toLowerCase();

function createNotesGuard(options) {
  const store = options.store;
  const log = options.logger || noopLog;
  const seen = new Map();   // key -> {fp, raw, count}
  const alerts = new Map(); // key -> alert

  function ctx(projectPath) {
    const proj = path.resolve(projectPath);
    const file = path.join(proj, '.project_notes.json');
    const dir = store.backupDir(file, 'notes');
    return { proj, file, dir, key: proj.toLowerCase(), snap: path.join(dir, 'snapshot.json'), pending: path.join(dir, 'guard-alert.json') };
  }
  function fingerprint(file) {
    try { const st = fs.statSync(file); return st.mtimeMs + ':' + st.size; } catch (e) { return 'none'; }
  }
  function readSide(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
  }
  function load(c) {
    let s = seen.get(c.key);
    if (s) return s;
    s = { fp: '', raw: '', count: 0 };
    const r = store.readJson(c.snap, { validate: hasItemsArray, noRecover: true });
    if (r.status === 'ok') { s.raw = r.raw; s.count = itemsOf(r.data).length; }
    const a = readSide(c.pending);
    if (a && a.backupId) alerts.set(c.key, Object.assign({}, a, { projectPath: c.proj, name: path.basename(c.proj) }));
    seen.set(c.key, s);
    return s;
  }
  function remember(c, s, r, fp) {
    const count = itemsOf(r.data).length;
    const raw = r.status === 'ok' ? r.raw : '';
    if (raw !== s.raw) {
      if (count > 0) {
        fs.mkdirSync(c.dir, { recursive: true });
        store.writeFileAtomic(c.snap, raw);
      } else {
        fs.rmSync(c.snap, { force: true });
      }
    }
    s.raw = raw; s.count = count; s.fp = fp;
  }
  function clear(c) {
    alerts.delete(c.key);
    fs.rmSync(c.pending, { force: true });
  }

  /* 观察磁盘上的当前内容。返回 true 表示提示有变化。 */
  function observe(projectPath) {
    try {
      const c = ctx(projectPath);
      const s = load(c);
      const fp = fingerprint(c.file);
      if (fp === s.fp) return false;
      const r = store.readJson(c.file, OPTS);
      // 旧插件直接覆盖写入时会短暂出现空文件，损坏或不可读的内容不参与比较
      if (r.status === 'corrupt' || r.status === 'unreadable') return false;
      if (r.status === 'missing' && !fs.existsSync(c.proj)) return false;
      const count = itemsOf(r.data).length;
      let changed = false;
      const cur = alerts.get(c.key);
      if (cur && count >= cur.before) { clear(c); changed = true; }
      else if (!cur && isSuspiciousDrop(s.count, count)) {
        const backupId = store.backup(c.file, s.raw, 'notes', { guarded: true });
        if (!backupId) return false; // 保留旧快照，下次再试
        const a = { backupId, before: s.count, after: count, at: Date.now() };
        store.writeFileAtomic(c.pending, JSON.stringify(a));
        alerts.set(c.key, Object.assign({}, a, { projectPath: c.proj, name: path.basename(c.proj) }));
        log.warn('guard', '备注条目异常减少', { detail: `${c.proj} ${s.count} -> ${count}` });
        changed = true;
      }
      remember(c, s, r, fp);
      return changed;
    } catch (e) { log.warn('guard', '检查备注变化失败', e); return false; }
  }

  /* 桌面端自己写入后直接接受新内容。 */
  function accept(projectPath) {
    try {
      const c = ctx(projectPath);
      const s = load(c);
      const fp = fingerprint(c.file);
      const r = store.readJson(c.file, OPTS);
      if (r.status === 'ok') remember(c, s, r, fp);
    } catch (e) { log.warn('guard', '更新备注快照失败', e); }
  }

  function list() { return Array.from(alerts.values()); }

  function restore(projectPath) {
    const c = ctx(projectPath);
    load(c);
    const a = alerts.get(c.key);
    if (!a) return { ok: false, error: '这条提示已处理' };
    const res = store.withLock(c.file, () => {
      const old = store.readJson(path.join(c.dir, a.backupId), OPTS);
      const cur = store.readJson(c.file, OPTS);
      if (old.status !== 'ok' || cur.status !== 'ok') return store.restoreBackup(c.file, a.backupId, OPTS);
      const known = new Set(itemsOf(old.data).map(relKey));
      const added = itemsOf(cur.data).filter((it) => !known.has(relKey(it)));
      if (!added.length) return store.restoreBackup(c.file, a.backupId, OPTS);
      // 骤减之后新写的条目一并保留
      old.data.items = itemsOf(old.data).concat(added);
      return store.updateJson(c.file, () => ({ data: old.data }), Object.assign({ preserveBom: true }, OPTS));
    });
    if (!res.ok) return res;
    clear(c);
    accept(c.proj);
    return { ok: true };
  }

  function dismiss(projectPath) {
    const c = ctx(projectPath);
    load(c);
    clear(c);
    return { ok: true };
  }

  /* 示例目录被整体替换后丢弃其中项目的快照。 */
  function forgetUnder(root) {
    const prefix = path.resolve(root).toLowerCase() + path.sep;
    for (const key of Array.from(seen.keys())) {
      if (!key.startsWith(prefix)) continue;
      const c = ctx(key);
      clear(c);
      fs.rmSync(c.snap, { force: true });
      seen.delete(key);
    }
  }

  return { observe, accept, list, restore, dismiss, forgetUnder };
}

module.exports = { createNotesGuard, isSuspiciousDrop };
