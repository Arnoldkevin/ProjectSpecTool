'use strict';
/* 唯一的一套只读扫描实现。工作线程和主进程回退路径共用，这里不做任何写入。 */
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const recentOutputsCore = require('../recent-outputs-core');
const ledgerCore = require('../ledger-core');
const { createPaths } = require('./paths');
const { createRules } = require('./rules');
const { readJsonSafe, formatSize } = require('./util');

const { relPath } = createPaths({ lazy: {} });
const { topLevelDirs } = createRules({});

function fileFingerprint(p) {
  try { const s = fs.statSync(p); return s.mtimeMs + ':' + s.size; } catch (e) { return 'none'; }
}

function parseNotesData(data) {
  const items = (data && Array.isArray(data.items)) ? data.items : [];
  const map = new Map();
  for (const it of items) {
    if (!it || !it.relPath) continue;
    const key = it.relPath.replace(/\//g, path.sep).replace(/^[\\/]+/, '').toLowerCase();
    map.set(key, {
      star: it.star === 'main' || it.star === 'key' || it.star === 'test' ? it.star : '',
      note: String(it.note || ''),
      kind: it.kind || ''
    });
  }
  return { items, map };
}

function readNotes(projectPath) {
  return parseNotesData(readJsonSafe(path.join(projectPath, '.project_notes.json')));
}

// 项目文件夹：Pxxx_YYYYMMDD_客户_项目名
const PROJ_RE = /^P(\d+)_(\d{8})_(.+)$/;

function parseProjectFolder(name) {
  const m = name.match(PROJ_RE);
  if (!m) return null;
  const id = 'P' + m[1];
  const date = m[2];
  const rest = m[3];
  const idx = rest.indexOf('_');
  const client = idx >= 0 ? rest.slice(0, idx) : rest;
  const pname = idx >= 0 ? rest.slice(idx + 1) : '';
  return { id, date, client, name: pname, fullName: name };
}

/* 分类文件夹穿透（RC24）：项目文件夹允许放在根目录下的分类子文件夹里，
   如 玄策电力/P043_20261105_玄策电力_企业宣传片。最多向下 2 层；
   一旦命中项目文件夹就不再深入，避免把项目内的备份 / 拷贝目录当成新项目。 */
const PROJECT_SCAN_MAX_DEPTH = 2;
const PROJECT_SCAN_SKIP_RE = /^(\.|~|__)|^(node_modules|\$RECYCLE\.BIN|System Volume Information)$|(备份|缓存|Backup|Cache)$/i;

const projectKey = (p) => path.resolve(String(p)).toLowerCase();
const pathHash = (p) => crypto.createHash('sha1').update(projectKey(p)).digest('hex').slice(0, 6);
const specPath = (p) => path.join(p, '.project_spec.json');

/* 老项目：文件夹名不符合标准，但含 .project_spec.json。 */
function legacyIdentity(name, meta) {
  const m = meta && typeof meta === 'object' ? meta : {};
  const str = (v) => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
  const date = str(m.startDate);
  return { code: str(m.projectId), date: /^\d{8}$/.test(date) ? date : '', client: str(m.clientName), name: str(m.projectName) || name, fullName: name, legacy: true };
}
function identifyProject(p, meta) {
  const name = path.basename(p);
  const parsed = parseProjectFolder(name);
  if (parsed) return Object.assign({}, parsed, { code: parsed.id, key: projectKey(p) });
  if (!fs.existsSync(specPath(p))) return null;
  const l = legacyIdentity(name, meta === undefined ? readJsonSafe(specPath(p)) : meta);
  return Object.assign(l, { id: l.code || 'L~' + pathHash(p), key: projectKey(p) });
}

function specContent(p) {
  try { return fs.readFileSync(specPath(p), 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return null; }
}
function engineeringInventory(p, rules) {
  const r = rules || defaultRules();
  return scanEngineering(p, r, new Map()).map((e) => e.relPath.toLowerCase() + ':' + e.size).sort().join('\n');
}
let _defaultRules = null;
function defaultRules() {
  if (!_defaultRules) _defaultRules = createRules({ APP_DIR: path.dirname(__dirname) }).loadRules();
  return _defaultRules;
}

/* 发现项目。返回 {projects, hidden}；hidden 为完全相同的备份副本。 */
function discoverProjects(root, opts) {
  const o = opts || {};
  const found = [];
  if (!root || !fs.existsSync(root)) return { projects: [], hidden: [] };
  const walkDirs = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    const subDirs = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const full = path.join(dir, ent.name);
      let ident = null, meta = null;
      const parsed = parseProjectFolder(ent.name);
      if (parsed) {
        meta = readJsonSafe(specPath(full));
        ident = { code: parsed.id, date: parsed.date, client: parsed.client, name: parsed.name, fullName: parsed.fullName };
      } else {
        if (PROJECT_SCAN_SKIP_RE.test(ent.name)) continue;
        if (fs.existsSync(specPath(full))) {
          meta = readJsonSafe(specPath(full));
          ident = legacyIdentity(ent.name, meta);
        } else {
          if (depth < PROJECT_SCAN_MAX_DEPTH) subDirs.push(full);
          continue;
        }
      }
      const notes = readNotes(full);
      // 空项目没有工程文件，列表时间回退到项目文件夹自身的修改时间（而不是 0）。
      let dirMtimeMs = 0;
      try { dirMtimeMs = fs.statSync(full).mtimeMs; } catch (e) {}
      const rec = {
        id: ident.code, date: ident.date, client: ident.client, name: ident.name, fullName: ident.fullName,
        path: full, meta, dirMtimeMs, notesCount: notes.items.length,
        hasNotes: fs.existsSync(path.join(full, '.project_notes.json')),
        key: projectKey(full), code: ident.code
      };
      if (ident.legacy) rec.legacy = true;
      found.push({ rec, depth });
    }
    for (const sub of subDirs) walkDirs(sub, depth + 1);
  };
  walkDirs(root, 0);

  const groups = new Map();
  const out = [], hidden = [];
  for (const f of found) {
    if (!f.rec.code) { f.rec.id = 'L~' + pathHash(f.rec.path); out.push(f.rec); continue; }
    if (!groups.has(f.rec.code)) groups.set(f.rec.code, []);
    groups.get(f.rec.code).push(f);
  }
  const primaryMap = o.primary && typeof o.primary === 'object' ? o.primary : {};
  for (const [code, g] of groups) {
    if (g.length === 1) { out.push(g[0].rec); continue; }
    const chosen = typeof primaryMap[code] === 'string' && primaryMap[code] ? projectKey(primaryMap[code]) : '';
    g.sort((a, b) => ((b.rec.key === chosen) - (a.rec.key === chosen)) || (a.depth - b.depth) || (a.rec.key < b.rec.key ? -1 : a.rec.key > b.rec.key ? 1 : 0));
    const main = g[0].rec;
    const mainSpec = specContent(main.path);
    let mainInv = null;
    const shown = [main];
    for (const { rec } of g.slice(1)) {
      let same = rec.fullName.toLowerCase() === main.fullName.toLowerCase() && specContent(rec.path) === mainSpec;
      if (same) {
        if (mainInv === null) mainInv = engineeringInventory(main.path, o.rules);
        same = engineeringInventory(rec.path, o.rules) === mainInv;
      }
      if (same) hidden.push({ code, path: rec.path, key: rec.key, fullName: rec.fullName, primaryPath: main.path });
      else shown.push(rec);
    }
    if (shown.length > 1) {
      for (const rec of shown) {
        rec.id = code + '~' + pathHash(rec.path);
        rec.duplicateCode = true;
        rec.duplicatePaths = shown.filter((x) => x !== rec).map((x) => x.path);
      }
    }
    out.push(...shown);
  }
  // 按编号倒序
  out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return { projects: out, hidden };
}

function scanProjects(root, opts) { return discoverProjects(root, opts).projects; }

// 排除自动保存与备份目录
const EXCLUDE_RE = /(Adobe Premiere Pro Auto-Save|Adobe Premiere Pro Audio Previews|Adobe After Effects 自动保存|Adobe After Effects Auto-Save|02_工程缓存|03_工程备份|04_工程缓存|05_工程备份|备份)([\\/]|$)/i;

function kindForExt(ext, group) {
  if (group === 'PR') return 'PR';
  if (group === 'AE') return 'AE';
  return ext === '.blend' ? 'BL' : 'C4D';
}

function scanEngineering(projectPath, rules, notesMap) {
  const rows = [];
  const groups = [
    { group: 'PR', dir: rules.scanRoots.PR.dir, exts: rules.scanRoots.PR.exts },
    { group: 'AE', dir: rules.scanRoots.AE.dir, exts: rules.scanRoots.AE.exts },
    { group: 'CG', dir: rules.scanRoots.CG.dir, exts: rules.scanRoots.CG.exts }
  ];
  if (!PROJ_RE.test(path.basename(projectPath)) && !groups.some((g) => fs.existsSync(path.join(projectPath, g.dir))) && fs.existsSync(specPath(projectPath))) {
    // 老项目没有标准目录：在项目内递归查找
    const byExt = {};
    for (const g of groups) for (const x of g.exts) byExt[x] = g.group;
    walk(projectPath, { group: '', dir: '', exts: Object.keys(byExt), byExt, maxDepth: 4 }, projectPath, rules, notesMap, rows, 0);
    return rows;
  }
  for (const g of groups) {
    const scanDir = path.join(projectPath, g.dir);
    if (!fs.existsSync(scanDir)) continue;
    walk(scanDir, g, projectPath, rules, notesMap, rows);
  }
  return rows;
}

function walk(dir, g, projectPath, rules, notesMap, rows, depth) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const rel = relPath(projectPath, full);
      if (EXCLUDE_RE.test(rel + path.sep)) continue;
      if (g.maxDepth && depth >= g.maxDepth) continue;
      walk(full, g, projectPath, rules, notesMap, rows, (depth || 0) + 1);
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (!g.exts.includes(ext)) continue;
    const rel = relPath(projectPath, full);
    if (EXCLUDE_RE.test(rel)) continue;
    const noteMeta = notesMap.get(rel.toLowerCase());
    const isDraft = rel.split(/[\\/]/).includes(rules.draftFolderName);
    // 有备注条目时以条目为准（空 star 表示用户主动清除标记），没有条目时草稿目录默认“测试”
    const mark = noteMeta ? noteMeta.star : (isDraft ? 'test' : '');
    let stat = null;
    try { stat = fs.statSync(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      dir: g.dir,
      kind: kindForExt(ext, g.byExt ? g.byExt[ext] : g.group),
      mark: mark,
      note: noteMeta ? noteMeta.note : '',
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
  }
}

/* 把备注叠加到已扫描的工程行上（返回新对象）。 */
function applyNotesToEngineering(rows, rules, notesMap) {
  return rows.map((e) => {
    const noteMeta = notesMap.get(e.relPath.toLowerCase());
    const isDraft = e.relPath.split(/[\\/]/).includes(rules.draftFolderName);
    return Object.assign({}, e, { mark: noteMeta ? noteMeta.star : (isDraft ? 'test' : ''), note: noteMeta ? noteMeta.note : '' });
  });
}

/* ------------------------------------------------------------------ */
/* 产出（视频成片）扫描                                                */
/* ------------------------------------------------------------------ */

const MEDIA_EXTS = ['.mp4', '.mov', '.avi', '.mkv', '.mxf', '.wmv'];
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const OUTPUT_EXTS = MEDIA_EXTS.concat(IMAGE_EXTS);
// RC39 Step 4：最近产出汇总额外覆盖音频文件（详情页产出列表口径不变）
const RECENT_OUTPUT_AUDIO_EXTS = ['.wav', '.mp3', '.aac', '.m4a', '.flac', '.ogg', '.aif', '.aiff'];
const RECENT_OUTPUT_EXTS = OUTPUT_EXTS.concat(RECENT_OUTPUT_AUDIO_EXTS);

function useForOutput(rel) {
  const lower = rel.toLowerCase();
  if (/04_POSTER|封面/.test(rel) || IMAGE_EXTS.includes(path.extname(rel).toLowerCase())) return '封面截图';
  if (/渲染输出/.test(rel)) {
    if (/01_测试小样|测试小样|测试/.test(rel)) return 'AE 小样';
    return '交付同事';
  }
  if (/02_REVIEW|审片/.test(rel)) return '审片';
  if (/03_FINAL|最终交付/.test(rel)) return '最终交付';
  if (/01_DRAFT|草稿/.test(rel)) return '草稿';
  return '成片';
}

/* 产出分类（RC4）：DRAFT 草稿 / REVIEW 审片 / FINAL 最终交付 / POSTER 封面。
 * 无法明确归类的成片按草稿处理，保证四个标签覆盖全部产出。 */
function categoryForOutput(rel) {
  if (/04_POSTER|封面/.test(rel) || IMAGE_EXTS.includes(path.extname(rel).toLowerCase())) return 'POSTER';
  if (/03_FINAL|最终交付/.test(rel)) return 'FINAL';
  if (/02_REVIEW|审片/.test(rel)) return 'REVIEW';
  if (/06_AE渲染输出/.test(rel) && !/01_测试小样|测试小样|测试/.test(rel)) return 'FINAL';
  return 'DRAFT';
}

function scanOutputs(projectPath, rules) {
  const roots = [
    path.join(projectPath, '06_EXPORT输出成片'),
    path.join(projectPath, '03_AE合成工程', '06_AE渲染输出')
  ];
  const rows = [];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    walkMedia(r, projectPath, rows);
  }
  return rows;
}

function walkMedia(dir, projectPath, rows) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) { walkMedia(full, projectPath, rows); continue; }
    const ext = path.extname(ent.name).toLowerCase();
    if (!OUTPUT_EXTS.includes(ext)) continue;
    const rel = relPath(projectPath, full);
    let stat = null;
    try { stat = fs.statSync(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      relDir: path.dirname(rel),
      ext: ext.replace('.', '').toUpperCase(),
      category: categoryForOutput(rel),
      use: useForOutput(rel),
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
  }
}

/* ------------------------------------------------------------------ */
/* 结构（标准目录）扫描                                                */
/* ------------------------------------------------------------------ */

function countFiles(dir) {
  let count = 0, size = 0;
  (function walk(d) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) { walk(full); continue; }
      count++;
      try { size += fs.statSync(full).size; } catch (e) {}
    }
  })(dir);
  return { count, size };
}

function scanStructure(projectPath, rules) {
  const tops = topLevelDirs(rules);
  return tops.map(name => {
    const full = path.join(projectPath, name);
    const exists = fs.existsSync(full);
    let count = 0, size = 0;
    if (exists) {
      const r = countFiles(full);
      count = r.count;
      size = r.size;
    }
    let status = 'missing';
    if (exists) status = count > 0 ? 'ok' : 'empty';
    return { name, path: full, exists, count, size, sizeLabel: formatSize(size), status };
  });
}

/* 卡片只需要「存在 / 缺失」：按设计稿「结构 8/8」统计标准目录是否齐全，
   只做 8 次 stat，不做递归计数，避免每次列表刷新重复扫盘。 */
function scanStructureStatus(projectPath, rules) {
  return topLevelDirs(rules).map(name => {
    try { return fs.statSync(path.join(projectPath, name)).isDirectory() ? 'ok' : 'missing'; }
    catch (e) { return 'missing'; }
  });
}

function walkRecentMedia(dir, projectPath, rows) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  const subdirs = [];
  const media = [];
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) { subdirs.push(full); continue; }
    const ext = path.extname(ent.name).toLowerCase();
    if (RECENT_OUTPUT_EXTS.indexOf(ext) < 0) continue;
    media.push(full);
  }
  if (media.length) {
    const stats = media.map(full => {
      try {
        const st = fs.statSync(full);
        if (!st || !st.isFile()) return null;
        return { full, name: path.basename(full), size: st.size, mtimeMs: st.mtimeMs };
      } catch (e) { return null; }
    });
    const files = stats.filter(Boolean);
    // RC39 P2-2：同目录同前缀连续帧折叠为一条序列行（240 帧 PNG 不再各占一行）
    const folded = recentOutputsCore.foldRecentMediaEntries(files, { extList: RECENT_OUTPUT_EXTS });
    const dirRel = relPath(projectPath, dir);
    const dirRelWin = dirRel.replace(/\//g, '\\');
    const dirRelSlash = dirRel.replace(/\\/g, '/');
    for (const item of folded) {
      if (item.kind === 'sequence') {
        const seqName = item.prefix + '<帧号>';
        rows.push({
          key: path.join(dir, item.first || ''),
          name: seqName,
          fullPath: dir,
          relPath: dirRelWin ? (dirRelWin + '\\' + seqName) : seqName,
          relDir: dirRelWin,
          ext: String(item.ext || '').toUpperCase(),
          category: categoryForOutput(dirRelSlash ? (dirRelSlash + '/') : ''),
          use: useForOutput(dirRelSlash ? (dirRelSlash + '/') : ''),
          size: item.size,
          sizeLabel: formatSize(item.size),
          mtime: item.mtimeMs,
          kind: 'sequence',
          frameCount: item.frameCount,
          first: item.first,
          last: item.last,
          prefix: item.prefix,
          firstMtimeMs: Number(item.firstMtimeMs) || 0,
          firstSize: Number(item.firstSize) || 0,
          exists: true
        });
      } else {
        const full = path.join(dir, item.name);
        const rel = relPath(projectPath, full);
        rows.push({
          key: full,
          name: item.name,
          fullPath: full,
          relPath: rel,
          relDir: path.dirname(rel),
          ext: String(item.ext || '').toUpperCase(),
          category: categoryForOutput(rel),
          use: useForOutput(rel),
          size: item.size,
          sizeLabel: formatSize(item.size),
          mtime: item.mtimeMs,
          kind: 'file',
          exists: true
        });
      }
    }
  }
  for (const sub of subdirs) walkRecentMedia(sub, projectPath, rows);
}

function scanRecentOutputs(projectPath) {
  const roots = [
    path.join(projectPath, '06_EXPORT输出成片'),
    path.join(projectPath, '03_AE合成工程', '06_AE渲染输出')
  ];
  const rows = [];
  for (const r of roots) {
    let st = null;
    try { st = fs.statSync(r); } catch (e) { st = null; }
    if (!st || !st.isDirectory()) continue;
    walkRecentMedia(r, projectPath, rows);
  }
  return rows;
}

/* 扫描单个项目。what 选择需要的部分，缺省为全部。 */
function scanProjectFiles(projectPath, rules, what) {
  const w = what || { eng: true, outputs: true, recent: true };
  const t0 = Date.now();
  const r = { path: projectPath };
  r.notesFp = fileFingerprint(path.join(projectPath, '.project_notes.json'));
  r.ledgerFp = fileFingerprint(path.join(projectPath, ledgerCore.LEDGER_FILE));
  r.notes = readNotes(projectPath);
  r.hasNotes = r.notesFp !== 'none';
  if (w.eng) {
    r.eng = scanEngineering(projectPath, rules, r.notes.map);
    r.structure = scanStructureStatus(projectPath, rules);
  }
  if (w.outputs) r.outputs = scanOutputs(projectPath, rules);
  if (w.recent) r.recent = scanRecentOutputs(projectPath);
  r.ms = Date.now() - t0;
  return r;
}

const TASKS = {
  projects: (a) => discoverProjects(a.root, a.opts),
  project: (a) => scanProjectFiles(a.path, a.rules, a.what),
  count: (a) => countFiles(a.dir)
};

module.exports = {
  TASKS, fileFingerprint, parseNotesData, readNotes, scanProjectFiles, applyNotesToEngineering,
  PROJ_RE, parseProjectFolder, PROJECT_SCAN_MAX_DEPTH, PROJECT_SCAN_SKIP_RE, scanProjects, discoverProjects, identifyProject, projectKey,
  EXCLUDE_RE, kindForExt, scanEngineering, walk, MEDIA_EXTS, IMAGE_EXTS, OUTPUT_EXTS,
  RECENT_OUTPUT_AUDIO_EXTS, RECENT_OUTPUT_EXTS, useForOutput, categoryForOutput, scanOutputs, walkMedia,
  countFiles, scanStructure, scanStructureStatus, scanRecentOutputs
};
