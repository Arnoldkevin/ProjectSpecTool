'use strict';
/* 未保存输入的草稿库：<userData>/drafts.json。键为 项目路径|相对路径|字段。 */
const fs = require('fs');
const path = require('path');
const { readJsonSafe } = require('./util');

const DRAFT_TTL_MS = 30 * 24 * 3600 * 1000;
const MAX_TEXT = 10000;
const MAX_DRAFTS = 500;

function createDrafts(ctx) {
  const file = path.join(ctx.userDataDir, 'drafts.json');
  let map = null;

  function persist() {
    try { ctx.writeJsonAtomic(file, { version: 1, drafts: Object.fromEntries(map) }); return { ok: true }; }
    catch (e) { ctx.logger.warn('drafts', '保存草稿失败', e); return { ok: false, error: String((e && e.message) || e) }; }
  }
  function load() {
    if (!map) {
      map = new Map();
      const raw = fs.existsSync(file) ? readJsonSafe(file) : null;
      const d = raw && raw.drafts && typeof raw.drafts === 'object' ? raw.drafts : {};
      for (const k of Object.keys(d)) {
        const v = d[k];
        if (v && typeof v.text === 'string') map.set(k, { text: v.text, base: typeof v.base === 'string' ? v.base : '', at: Number(v.at) || 0 });
      }
    }
    const limit = Date.now() - DRAFT_TTL_MS;
    let dropped = false;
    for (const [k, v] of map) if (v.at < limit) { map.delete(k); dropped = true; }
    if (dropped) persist();
    return map;
  }
  const validKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 2000 && k.split('|').length >= 3;

  return {
    listDrafts: () => Object.fromEntries(load()),
    setDraft(d) {
      const o = d || {};
      if (!validKey(o.key) || typeof o.text !== 'string' || o.text.length > MAX_TEXT) return { ok: false, error: '草稿内容无效' };
      load();
      map.delete(o.key);
      map.set(o.key, { text: o.text, base: typeof o.base === 'string' ? o.base.slice(0, MAX_TEXT) : '', at: Date.now() });
      while (map.size > MAX_DRAFTS) map.delete(map.keys().next().value);
      return persist();
    },
    deleteDraft(key) {
      if (!validKey(key)) return { ok: false, error: '草稿键无效' };
      return load().delete(key) ? persist() : { ok: true };
    },
    moveDrafts(projectPath, oldRel, newRel) {
      const pre = String(projectPath).replace(/\//g, '\\').toLowerCase() + '|';
      const n = (r) => String(r).replace(/\//g, '\\').toLowerCase();
      let moved = false;
      for (const [k, v] of Array.from(load())) {
        const parts = k.split('|');
        if (parts[0] + '|' === pre && parts[1] === n(oldRel)) {
          map.delete(k);
          map.set(pre + n(newRel) + '|' + parts.slice(2).join('|'), v);
          moved = true;
        }
      }
      if (moved) persist();
    }
  };
}

module.exports = { createDrafts, DRAFT_TTL_MS };
