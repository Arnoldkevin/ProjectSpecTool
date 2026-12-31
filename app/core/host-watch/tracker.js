'use strict';
/* 按 AE 进程跟踪当前工程，并把结果与插件上报合并成状态条目。 */
const fs = require('fs');
const crypto = require('crypto');
const qc = require('../../quicknote-core');
const { parseTitle, matchTitle, matcherFor, key, baseName } = require('./title');

const BUSY_MS = 30000;
const STALE_MS = 20000;
const BARE_MS = 5000;
const SKEW_MS = 5000;
const LOADING_RE = /打开项目|開啟專案|open(ing)? project|プロジェクトを開|프로젝트 열기/i;

const newDocId = (t) => 'aew-' + t.toString(36) + '-' + crypto.randomBytes(4).toString('hex');
const sigOf = (r) => r.state + '|' + key(r.filePath) + '|' + (r.candidates || []).map(key).join('|');

function createTracker(opts) {
  const o = opts || {};
  const now = o.now || Date.now;
  const stat = o.stat || ((f) => { try { const s = fs.statSync(f); return s.isFile() ? { birthMs: s.birthtimeMs } : null; } catch (e) { return null; } });
  const exists = (f) => !!stat(f);
  const listFiles = o.listFiles || (() => []);
  const projectOf = o.projectOf || (() => null);
  const hasPending = o.hasPending || (() => false);

  const procs = new Map();
  const reports = new Map(); // instanceId → 最近一次上报（实例文件过期删除后仍保留）
  const owner = new Map();   // instanceId → 进程键
  const links = new Map();   // 插件 docId → {docId, procKey}
  let lastSample = 0, fgKey = '', saved = load();

  function load() {
    if (!o.stateFile) return {};
    try { return JSON.parse(fs.readFileSync(o.stateFile, 'utf8')).procs || {}; } catch (e) { return {}; }
  }
  function persist() {
    if (!o.stateFile) return;
    const out = {};
    for (const [k, p] of procs) {
      if (p.cur && p.cur.state !== 'unknown') out[k] = { docId: p.docId, state: p.cur.state, filePath: p.cur.filePath || '', since: p.since, aliases: p.aliases };
    }
    try { fs.writeFileSync(o.stateFile, JSON.stringify({ procs: out })); } catch (e) { /* 只影响重启后的自动关联 */ }
  }
  const alive = (t) => lastSample > 0 && t - lastSample <= STALE_MS;

  /* ---------- 上报归属 ---------- */
  function agrees(p, r) {
    if (!p.parsed) return false;
    if (r.unsaved) return p.parsed.kind === 'unsaved' || (p.cur && p.cur.state === 'unsaved') || (p.next && p.next.r.state === 'unsaved');
    if (p.parsed.kind === 'path' && key(p.parsed.path) === key(r.filePath)) return true;
    const hit = matcherFor(p.parsed);
    return !!hit && hit(r.filePath);
  }
  function reportFor(p) {
    let best = null;
    for (const [id, r] of reports) {
      if (r.updatedAtMs < p.startMs - SKEW_MS) continue;
      let mine = owner.get(id) === p.key;
      if (procs.size === 1) { owner.set(id, p.key); mine = true; }
      else if (!owner.has(id) && agrees(p, r)) {
        const rivals = Array.from(procs.values()).filter((q) => agrees(q, r));
        if (rivals.length === 1) { owner.set(id, p.key); mine = true; }
      }
      if (mine && (!best || r.updatedAtMs > best.updatedAtMs)) best = r;
    }
    return best;
  }
  function link(p, alias) {
    if (!alias || alias === p.docId) return;
    links.set(alias, { docId: p.docId, procKey: p.key });
    if (!p.aliases.includes(alias)) { p.aliases.push(alias); persist(); }
  }
  function absorb(p) {
    const r = reportFor(p);
    if (!r || !p.cur) return;
    if (p.cur.state === 'unsaved' && r.unsaved) {
      const l = links.get(r.docId);
      if (l && l.docId !== p.docId) return; // 上一个文档留下的上报
      // 探测就绪前以插件 docId 记下的暂存备注
      if (r.docId && !links.has(r.docId) && !hasPending(p.docId) && hasPending(r.docId)) { p.docId = r.docId; persist(); }
      link(p, r.docId);
      if (r.projectPath) { p.projectPath = r.projectPath; p.projectName = r.projectName || ''; }
    } else if (p.cur.state === 'ok' && !r.unsaved && key(r.filePath) === key(p.cur.filePath)) {
      const l = links.get(r.docId);
      if (l && l.procKey === p.key && l.docId !== p.docId && p.fromUnsaved === l.docId) { p.docId = l.docId; persist(); }
      if (!l) link(p, r.docId);
    }
  }

  /* ---------- 状态推进 ---------- */
  function commit(p, r, firstSeen, t) {
    const prev = p.cur;
    const sameDoc = prev && prev.state === r.state && key(prev.filePath) === key(r.filePath);
    p.cur = r;
    if (sameDoc) return;
    const rep = reportFor(p);
    let keep = false;
    p.fromUnsaved = '';
    if (prev && prev.state === 'unsaved' && r.state === 'ok') {
      const s = stat(r.filePath);
      const l = rep && !rep.unsaved && key(rep.filePath) === key(r.filePath) ? links.get(rep.docId) : null;
      keep = (s && s.birthMs > p.since) || (l && l.docId === p.docId) || p.savedTo === key(r.filePath);
      if (!keep) p.fromUnsaved = p.docId;
    }
    p.savedTo = '';
    p.unsavedTitle = '';
    if (!keep) {
      p.docId = newDocId(t);
      p.since = firstSeen;
      p.aliases = [];
      p.projectPath = ''; p.projectName = '';
      const old = !prev && saved[p.key];
      if (old && old.docId && old.state === r.state && key(old.filePath) === key(r.filePath)) {
        p.docId = old.docId; p.since = old.since || firstSeen;
        p.aliases = (old.aliases || []).slice();
        for (const a of p.aliases) links.set(a, { docId: p.docId, procKey: p.key });
      }
    }
    delete saved[p.key];
    if (prev || p.foreground) p.activeAt = bump(t);
    else p.activeAt = (rep && rep.activeAtMs) || p.startMs || t;
    persist();
  }
  let lastBump = 0;
  function bump(t) { lastBump = Math.max(t, lastBump + 1); return lastBump; }

  function evaluate(p) {
    const rep = reportFor(p);
    const r = matchTitle(p.title, { exists, listFiles, reported: rep && !rep.unsaved ? rep.filePath : '' });
    if (r.state === 'unknown' && !r.candidates.length && o.fallbackFiles) r.candidates = o.fallbackFiles();
    if (p.choice && p.choice.text !== key(p.parsed.text)) p.choice = null;
    if (p.choice && r.state === 'unknown' && exists(p.choice.filePath)) return { state: 'ok', filePath: p.choice.filePath, confidence: 'manual' };
    return r;
  }

  function step(p, s, t) {
    p.title = String(s.title || '');
    p.foreground = !!s.foreground;
    const parsed = parseTitle(p.title);
    const disabled = s.enabled === false;
    const loading = s.responding === false || (disabled && ((s.dialogs || []).some((d) => LOADING_RE.test(d)) || parsed.kind === 'none'));
    if (loading) { if (!p.busySince) p.busySince = t; p.next = null; return; }
    p.busySince = 0;
    if (parsed.kind === 'none') {
      if (!p.bareSince) p.bareSince = t;
      if (t - p.bareSince >= BARE_MS && p.cur) { p.cur = null; p.next = null; p.parsed = parsed; persist(); }
      return;
    }
    p.bareSince = 0;
    p.parsed = parsed;
    const r = evaluate(p);
    const sig = sigOf(r);
    if (p.cur && sigOf(p.cur) === sig) { p.next = null; p.cur = r; absorb(p); return; }
    if (p.next && p.next.sig === sig) { const at = p.next.at; p.next = null; commit(p, r, at, t); absorb(p); return; }
    p.next = { sig, r, at: t };
  }

  function sample(s) {
    const t = now();
    lastSample = t;
    const seen = new Set();
    const list = (s.procs || []).filter((x) => x && x.pid && !x.noWindow && (x.visible !== false || procs.has(x.pid + ':' + (x.startMs || 0))));
    for (const x of list) {
      const k = x.pid + ':' + (x.startMs || 0);
      seen.add(k);
      if (!procs.has(k)) procs.set(k, { key: k, pid: x.pid, startMs: x.startMs || 0, cur: null, next: null, parsed: null, docId: '', aliases: [], activeAt: 0, busySince: 0, bareSince: 0, projectPath: '', projectName: '' });
    }
    let gone = false;
    for (const k of Array.from(procs.keys())) {
      if (seen.has(k)) continue;
      procs.delete(k); gone = true;
      for (const [id, v] of owner) if (v === k) { owner.delete(id); reports.delete(id); }
    }
    for (const x of list) step(procs.get(x.pid + ':' + (x.startMs || 0)), x, t);
    const fg = Array.from(procs.values()).find((p) => p.foreground);
    if (fg && fg.key !== fgKey) { fgKey = fg.key; if (fg.cur) fg.activeAt = bump(t); }
    if (gone) persist();
  }

  function entryOf(p, t) {
    const r = p.cur;
    let body;
    if (r.state === 'unsaved') {
      const name = p.parsed ? baseName(p.parsed.text).replace(/\.aepx?$/i, '') : '';
      if (!p.unsavedTitle) p.unsavedTitle = name || '无标题项目';
      body = { host: 'ae', filePath: '', unsaved: true, title: p.unsavedTitle, projectPath: p.projectPath, projectName: p.projectName };
    } else {
      const f = r.filePath || 'unresolved'; // 占位，解析后清空
      const proj = (r.filePath && projectOf(r.filePath)) || {};
      body = { host: 'ae', filePath: f, unsaved: false, projectPath: proj.path || '', projectName: proj.name || '' };
    }
    Object.assign(body, { docId: p.docId, instanceId: 'w' + p.pid, activeDocId: p.docId, activeAtMs: p.activeAt, updatedAtMs: t });
    body.docs = [{ docId: p.docId, filePath: body.filePath, unsaved: body.unsaved, title: body.title, projectPath: body.projectPath, projectName: body.projectName, active: true, updatedAtMs: t, activeAtMs: p.activeAt }];
    const e = qc.parseStatusRaw(JSON.stringify(body), 'ae');
    if (r.state === 'unknown') {
      for (const x of [e, e.docs[0]]) { x.filePath = ''; x.unresolved = true; }
      e.docs[0].title = '未能识别当前 AE 工程';
    }
    return e;
  }

  function merge(entries, nowMs) {
    const t = nowMs == null ? now() : nowMs;
    for (const e of entries) {
      if (!e || e.host !== 'ae') continue;
      const id = e.instanceId || '';
      const prev = reports.get(id);
      if (!prev || e.updatedAtMs >= prev.updatedAtMs) reports.set(id, e);
    }
    if (!alive(t)) return entries;
    const out = entries.filter((e) => !e || e.host !== 'ae');
    for (const p of procs.values()) {
      if (!p.cur) continue;
      absorb(p);
      out.push(entryOf(p, t));
    }
    return out;
  }

  function focused() {
    let best = null;
    for (const p of procs.values()) if ((p.cur || p.busySince) && (!best || p.activeAt > best.activeAt)) best = p;
    const fg = procs.get(fgKey);
    if (fg && !fg.cur && fg.busySince) return fg;
    return best;
  }
  function info() {
    const t = now();
    const p = alive(t) ? focused() : null;
    if (!p) return { busy: false, unknown: null, docId: '' };
    const busy = !!p.busySince && t - p.busySince > BUSY_MS;
    const unknown = p.cur && p.cur.state === 'unknown' ? { key: p.key, title: p.parsed.text, candidates: p.cur.candidates.slice() } : null;
    return { busy, unknown, docId: p.cur ? p.docId : '' };
  }
  function choose(k, filePath) {
    const p = procs.get(k);
    if (!p || !p.cur || p.cur.state !== 'unknown') return { ok: false, error: 'AE 当前工程已变化' };
    const f = p.cur.candidates.find((c) => key(c) === key(filePath));
    if (!f || !exists(f)) return { ok: false, error: '所选工程不在候选中' };
    p.choice = { text: key(p.parsed.text), filePath: f };
    p.next = null;
    commit(p, { state: 'ok', filePath: f, confidence: 'manual' }, now(), now());
    return { ok: true };
  }

  /* save.commit：把插件的 docId 换成跟踪中的 docId。 */
  function resolveSave(x) {
    const docId = x.docId || '';
    let l = links.get(docId);
    if (!l && !x.sourcePath) {
      // 插件没来得及上报：只有一个处于未保存状态的进程时才关联
      const bound = owner.get(x.instanceId);
      const pool = Array.from(procs.values()).filter((p) => p.cur && (!bound || p.key === bound) &&
        (p.cur.state === 'unsaved' ? x.plannedAt >= p.since - SKEW_MS : (key(p.cur.filePath) === key(x.filePath) && p.fromUnsaved)));
      if (pool.length === 1 && (bound || procs.size === 1)) l = { docId: pool[0].fromUnsaved || pool[0].docId, procKey: pool[0].key };
    }
    if (!l) return docId;
    const p = procs.get(l.procKey);
    if (p && p.cur) {
      if (p.cur.state === 'unsaved' && p.docId === l.docId) p.savedTo = key(x.filePath);
      else if (p.fromUnsaved === l.docId && key(p.cur.filePath) === key(x.filePath)) { p.docId = l.docId; p.fromUnsaved = ''; persist(); }
    }
    return l.docId;
  }

  return { sample, merge, info, choose, resolveSave, isAlive: () => alive(now()) };
}

module.exports = { createTracker, BUSY_MS, STALE_MS };
