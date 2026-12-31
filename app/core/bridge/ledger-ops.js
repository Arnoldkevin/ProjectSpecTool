'use strict';
/* 插件上报的台账事件：校验、去重、按历史基线挑选新帧。 */
const fs = require('fs');
const path = require('path');
const ledgerCore = require('../../ledger-core');
const { fileFingerprint } = require('../scan-core');
const { fail, isObj } = require('./errors');
const { keyOf, sourceOf } = require('./ae-rules');

const MAX_EVENTS = 200;

function producedKey(p) {
  if (p.kind === 'file') return p.external ? 'extfile|' + String(p.absPath || '').toLowerCase() : 'file|' + String(p.relPath || '').toLowerCase();
  const pre = String(p.prefix || '').toLowerCase();
  return p.external ? 'extseq|' + String(p.absDir || '').toLowerCase() + '|' + pre : 'seq|' + String(p.dir || '').toLowerCase() + '|' + pre;
}
const sigOf = (p) => [producedKey(p), Math.round(Number(p.mtimeMs) || 0), Math.round(Number(p.size) || 0), Math.round(Number(p.frameCount) || 0), String(p.first || '')].join('|');

function createLedgerOps(core) {
  const cache = new Map();

  /* 与旧插件一样按原始事件去重，不受读取时 60 秒合并的影响。 */
  function index(project) {
    const file = core.ledgerFilePath(project);
    const k = keyOf(project), fp = fileFingerprint(file);
    const hit = cache.get(k);
    if (hit && hit.fp === fp) return hit;
    let events = [];
    if (fp !== 'none') events = ledgerCore.readLedger(project, { dedupWindowMs: 0 }).events;
    const ix = { fp, ids: new Set(), sigs: new Set(), base: new Map() };
    for (const ev of events) add(ix, ev);
    // 时间完全相同的事件仍会被合并，按原文补齐 id
    ix.file = file;
    cache.delete(k); cache.set(k, ix);
    if (cache.size > 16) cache.delete(cache.keys().next().value);
    return ix;
  }
  function add(ix, ev) {
    ix.ids.add(ev.id);
    if (ev.type !== 'output' || !ev.produced) return;
    ix.sigs.add(sigOf(ev.produced));
    if (ev.produced.kind === 'sequence') {
      const k = producedKey(ev.produced), mt = Math.round(Number(ev.produced.mtimeMs) || 0);
      if (!(ix.base.get(k) >= mt)) ix.base.set(k, mt);
    }
  }
  function hasId(project, id) {
    const ix = index(project);
    if (ix.ids.has(id)) return true;
    if (ix.fp === 'none') return false;
    try { return fs.readFileSync(ix.file, 'utf8').includes('"id":' + JSON.stringify(id)); } catch (e) { return false; }
  }
  function write(project, events) {
    ledgerCore.appendEvents(project, events);
    const e = core.store.entry(project);
    core.noteLocalWrite(project);
    if (!e) core.events.emit('ledger', project, core.writeOrigin || 'desktop');
    core.invalidateLedgerCache(project);
  }
  function insideRel(project, rel) {
    const r = ledgerCore.validateRelPath(rel);
    if (!r || !core.resolveFileInProject(project, r)) fail('FORBIDDEN_PATH', '拒绝越界操作：台账路径不在项目目录内');
    return r;
  }

  /* 帧数很多时插件用紧凑格式：rows 为 "序号,大小,相对 t0 的毫秒;..." */
  function framesOf(raw) {
    if (raw.framePack === undefined) return raw.frames;
    const k = raw.framePack;
    if (!isObj(k) || typeof k.pre !== 'string' || typeof k.suf !== 'string' || !Number.isFinite(k.t0) || typeof k.rows !== 'string') fail('BAD_REQUEST', '序列帧数据无效');
    return k.rows.split(';').map((row) => {
      const m = /^(\d+),(\d+),(-?\d+)$/.exec(row);
      if (!m) fail('BAD_REQUEST', '序列帧数据无效');
      return [k.pre + m[1] + k.suf, Number(m[2]), k.t0 + Number(m[3])];
    });
  }

  function freshSequence(raw, produced, ix) {
    const frames = framesOf(raw);
    if (produced.kind !== 'sequence' || !Array.isArray(frames)) fail('BAD_REQUEST', '序列帧数据无效');
    const base = ix.base.get(producedKey(produced)) || 0;
    const min = Number(raw.fallbackMinMtime) || 0;
    const picked = [];
    for (const f of frames) {
      if (!Array.isArray(f) || typeof f[0] !== 'string' || !Number.isFinite(f[1]) || !Number.isFinite(f[2])) fail('BAD_REQUEST', '序列帧数据无效');
      const mt = Math.round(f[2]);
      if (base > 0 ? mt > base : mt >= min) picked.push({ name: f[0], size: Math.max(0, Math.floor(f[1])), mt });
    }
    if (!picked.length) return null;
    const exts = new Set(picked.map((f) => ledgerCore.extFromPath(f.name)).filter(Boolean));
    const size = picked.reduce((s, f) => s + f.size, 0);
    const mtimeMs = picked.reduce((m, f) => Math.max(m, f.mt), 0) || Math.round(Number(raw.at)) || Date.now();
    const out = Object.assign({}, produced, { frameCount: picked.length, size, first: picked[0].name, last: picked[picked.length - 1].name, mtimeMs, fp: { size, mtimeMs } });
    if (exts.size === 1) out.ext = Array.from(exts)[0]; else delete out.ext;
    return out;
  }

  function append(project, host, events, draftName, namingMode) {
    if (!Array.isArray(events) || events.length > MAX_EVENTS) fail('BAD_REQUEST', '台账事件列表无效');
    const prepared = events.map((raw) => {
      if (!isObj(raw) || raw.type !== 'output' || raw.action !== 'ae_render' || raw.state !== 'confirmed') fail('BAD_REQUEST', '只接受原生渲染完成的台账事件');
      if (!isObj(raw.produced)) fail('BAD_REQUEST', '台账事件缺少产出信息');
      if (raw.produced.external !== true) insideRel(project, raw.produced.kind === 'sequence' ? raw.produced.dir : raw.produced.relPath);
      let source = null;
      if (raw.sourcePath) {
        if (typeof raw.sourcePath !== 'string' || !path.isAbsolute(raw.sourcePath)) fail('BAD_REQUEST', '来源工程路径无效');
        const full = path.resolve(raw.sourcePath);
        if (core.isInsideOrEqual(project, full) && keyOf(full) !== keyOf(project)) source = sourceOf(path.relative(project, full), draftName);
      } else if (isObj(raw.source)) source = sourceOf(insideRel(project, raw.source.relPath), draftName);
      const ev = ledgerCore.normalizeEvent(Object.assign({}, raw, { host, source, namingMode: raw.namingMode || namingMode, status: '', note: '', linkedBy: 'auto' }));
      if (!ev) fail('BAD_REQUEST', '台账事件格式无效');
      return { raw, ev };
    });
    if (!core.isStandardProjectDir(project)) return { appended: 0, skipped: events.length };
    const ix = index(project);
    // 同一批内只按签名去重，序列基线取本批之前的值
    const out = [];
    const seen = new Set();
    for (const { raw, ev } of prepared) {
      if (ix.ids.has(ev.id) || seen.has('id:' + ev.id)) continue;
      let e = ev;
      if (raw.frames !== undefined || raw.framePack !== undefined) {
        const produced = freshSequence(raw, ev.produced, ix);
        if (!produced) continue;
        e = ledgerCore.normalizeEvent(Object.assign({}, ev, { produced }));
        if (!e) fail('BAD_REQUEST', '序列帧数据无效');
      }
      const sig = sigOf(e.produced);
      if (ix.sigs.has(sig) || seen.has(sig)) continue;
      seen.add(sig); seen.add('id:' + e.id);
      out.push(e);
    }
    if (out.length) write(project, out);
    return { appended: out.length, skipped: events.length - out.length };
  }
  return { append, write, hasId };
}

module.exports = { createLedgerOps };
