'use strict';
/* 沿用旧 AE 插件口径的解析、扫描和项目信息。 */
const fs = require('fs');
const path = require('path');
const namingCore = require('../../naming-core');
const ledgerCore = require('../../ledger-core');
const scanCore = require('../scan-core');
const { readJsonSafe, pad2 } = require('../util');

const AE_SKIP_RE = /(Adobe After Effects 自动保存|Adobe After Effects Auto-Save|02_工程素材|03_AE模版|04_工程缓存|05_工程备份|06_AE渲染输出)/i;
const keyOf = (p) => (p ? path.resolve(String(p)).toLowerCase() : '');
const relKey = (r) => String(r || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
const cleanStar = (s) => (s === 'main' || s === 'key' || s === 'test' ? s : '');

function moduleOf(fileName) {
  const nm = String(fileName || '').replace(/\.aep$/i, '');
  const m = nm.match(/^.+?_AE_(.+?)_V\d+/i) || nm.match(/^.+?_AE_(.+?)_VF/i);
  if (m) return m[1];
  const sp = namingCore.parseSimpleName(nm);
  return sp ? sp.content : nm.replace(/_V\d+(_\d+)?.*$/i, '');
}
function contentOf(fileName) {
  const nm = String(fileName || '').replace(/\.aep$/i, '');
  const m = nm.match(/^.+?_AE_(.+?)_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$/i);
  if (m && m[1].trim()) return m[1];
  const sp = namingCore.parseSimpleName(nm);
  return sp ? sp.content : nm.replace(/_V\d+(_\d+)?.*$/i, '');
}
function versionOf(fileName, rel, draftName) {
  const nm = String(fileName || '');
  if (!nm) return '未保存';
  const r = String(rel || '').replace(/\//g, '\\');
  if (r && r.includes(draftName || '00_测试草稿')) return '测试草稿';
  const m = nm.match(/_V(\d{2})(?:_(\d{2}))?(?=[_.])/i);
  if (m) return 'V' + m[1] + (m[2] ? '_' + m[2] : '');
  if (/[_\-]VF(?=[_.])/i.test(nm)) return 'VF';
  const dot = nm.lastIndexOf('.');
  return namingCore.parseSimpleName(dot > 0 ? nm.slice(0, dot) : nm) ? '简洁' : '已保存';
}
function sourceOf(rel, draftName) {
  const fileName = path.basename(rel);
  return ledgerCore.buildSource({ relPath: rel, kind: 'AE', contentName: contentOf(fileName), version: versionOf(fileName, rel, draftName) });
}

function projectInfo(p, meta) {
  const name = path.basename(p);
  let m = meta === undefined ? readJsonSafe(path.join(p, '.project_spec.json')) : meta;
  if (!m) {
    const x = name.match(/^P\d+_\d+_([^_]+)_(.+)$/);
    m = { filePrefix: x ? (x[1].length >= 4 ? x[1].slice(0, 2) : x[1]) + (x[2].startsWith('企业') && x[2].length > 2 ? x[2].slice(2) : x[2]) : name };
  }
  return { name, path: p, prefix: m.filePrefix ? String(m.filePrefix) : name, projectId: m.projectId ? String(m.projectId) : '' };
}

function findOwner(file) {
  let cur = path.dirname(file);
  for (let i = 0; i < 8; i++) {
    if (scanCore.identifyProject(cur, null)) return cur;
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return '';
}

const numberKey = (n) => { const m = String(n || '').match(/^(P\d+)(?:_|$)/i); return m ? m[1].toUpperCase() : ''; };
/* 依次按同名、同 projectId、同编号匹配。某一级有多个候选时不再往下找。 */
function matchProject(src, list) {
  const s = projectInfo(src);
  const id = s.projectId.trim().toUpperCase(), num = numberKey(s.name);
  const tiers = [
    (c) => c.name.toLowerCase() === s.name.toLowerCase(),
    (c) => !!id && c.projectId.trim().toUpperCase() === id,
    (c) => !!num && numberKey(c.name) === num
  ];
  for (const t of tiers) {
    const hits = list.filter(t);
    if (hits.length === 1) return { path: hits[0].path, ambiguous: false };
    if (hits.length > 1) return { path: '', ambiguous: true };
  }
  return { path: '', ambiguous: false };
}

function listAeFiles(project, rules, items) {
  const notes = new Map();
  for (const it of items) if (it) notes.set(relKey(it.relPath), it);
  const draftName = String(rules.draftFolderName || '00_测试草稿');
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 32) return;
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      let isDir = ent.isDirectory(), isFile = ent.isFile();
      if (ent.isSymbolicLink()) { try { const s = fs.statSync(full); isDir = s.isDirectory(); isFile = s.isFile(); } catch (e) { continue; } }
      if (isDir) { if (!AE_SKIP_RE.test(ent.name)) walk(full, depth + 1); continue; }
      if (!isFile || !/\.aep$/i.test(ent.name)) continue;
      const rel = path.relative(project, full);
      const meta = notes.get(rel.toLowerCase());
      const star = meta ? (meta.star || '') : '';
      const isDraft = rel.includes(draftName);
      let mtime = 0;
      try { mtime = fs.statSync(full).mtime.getTime(); } catch (e) { mtime = 0; }
      const d = new Date(mtime);
      const short = mtime ? pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : '';
      out.push({
        relPath: rel, fsName: full, fileName: ent.name, star, note: meta ? (meta.note || '') : '', isDraft,
        rank: star === 'main' ? 0 : star === 'key' ? 1 : (star === 'test' || isDraft) ? 3 : 2,
        mtime, mtimeShort: short, mtimeFull: mtime ? d.getFullYear() + '-' + short : ''
      });
    }
  };
  walk(path.join(project, String(rules.scanRoots.AE.dir).replace(/^[\\/]+/, '')), 0);
  return out.sort((a, b) => (a.rank - b.rank) || (b.mtime - a.mtime));
}

module.exports = { keyOf, relKey, cleanStar, moduleOf, contentOf, versionOf, sourceOf, projectInfo, findOwner, matchProject, listAeFiles };
