'use strict';
/* 唯一的一套只读扫描实现。工作线程和主进程回退路径共用，这里不做任何写入。 */
const fs = require('fs');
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

function scanProjects(root) {
  const out = [];
  if (!root || !fs.existsSync(root)) return out;
  /* 同编号只保留一个（RC24）：分类穿透后根目录 / 分类目录 / 副本目录
     可能出现重复编号，而界面与“当前激活”都按编号索引；浅层优先，
     即根目录的项目胜过分类目录里的同名编号。 */
  const seenIds = new Set();
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    const subDirs = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const full = path.join(dir, ent.name);
      const parsed = parseProjectFolder(ent.name);
      if (!parsed) {
        if (depth < PROJECT_SCAN_MAX_DEPTH && !PROJECT_SCAN_SKIP_RE.test(ent.name)) subDirs.push(full);
        continue;
      }
      if (seenIds.has(parsed.id)) continue;
      seenIds.add(parsed.id);
      let meta = readJsonSafe(path.join(full, '.project_spec.json'));
      const notes = readNotes(full);
      // 空项目没有工程文件，列表时间回退到项目文件夹自身的修改时间（而不是 0）。
      let dirMtimeMs = 0;
      try { dirMtimeMs = fs.statSync(full).mtimeMs; } catch (e) {}
      out.push({
        id: parsed.id,
        date: parsed.date,
        client: parsed.client,
        name: parsed.name,
        fullName: parsed.fullName,
        path: full,
        meta,
        dirMtimeMs,
        notesCount: notes.items.length,
        hasNotes: fs.existsSync(path.join(full, '.project_notes.json'))
      });
    }
    // 先收当前层的项目，再进入分类子目录，保证浅层编号优先。
    for (const sub of subDirs) walk(sub, depth + 1);
  };
  walk(root, 0);
  // 按编号倒序
  out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return out;
}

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
  for (const g of groups) {
    const scanDir = path.join(projectPath, g.dir);
    if (!fs.existsSync(scanDir)) continue;
    walk(scanDir, g, projectPath, rules, notesMap, rows);
  }
  return rows;
}

function walk(dir, g, projectPath, rules, notesMap, rows) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const rel = relPath(projectPath, full);
      if (EXCLUDE_RE.test(rel + path.sep)) continue;
      walk(full, g, projectPath, rules, notesMap, rows);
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
      kind: kindForExt(ext, g.group),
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
  projects: (a) => scanProjects(a.root, a.opts),
  project: (a) => scanProjectFiles(a.path, a.rules, a.what),
  count: (a) => countFiles(a.dir)
};

module.exports = {
  TASKS, fileFingerprint, parseNotesData, readNotes, scanProjectFiles, applyNotesToEngineering,
  PROJ_RE, parseProjectFolder, PROJECT_SCAN_MAX_DEPTH, PROJECT_SCAN_SKIP_RE, scanProjects,
  EXCLUDE_RE, kindForExt, scanEngineering, walk, MEDIA_EXTS, IMAGE_EXTS, OUTPUT_EXTS,
  RECENT_OUTPUT_AUDIO_EXTS, RECENT_OUTPUT_EXTS, useForOutput, categoryForOutput, scanOutputs, walkMedia,
  countFiles, scanStructure, scanStructureStatus, scanRecentOutputs
};
