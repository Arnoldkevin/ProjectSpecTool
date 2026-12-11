'use strict';

/* ProjectSpecTool v3.0 桌面版 · 骨架对照版（只读）
 * 主进程：文件系统扫描 + 打开文件/文件夹 + 窗口控制 + 截图自动化。
 * 不写任何文件，不修改项目内容。 */

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_DIR = __dirname;

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    try {
      return JSON.parse(text);
    } catch (e) {
      const repaired = text.replace(/\\([^"\\/bfnrtu])/g, '\\\\$1');
      return JSON.parse(repaired);
    }
  } catch (e) {
    return null;
  }
}

function formatSize(bytes) {
  if (bytes == null || isNaN(bytes)) return '—';
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = -1;
  do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
}

function pad2(n) { return String(n).padStart(2, '0'); }

function relPath(root, full) {
  const r = path.resolve(root);
  const f = path.resolve(full);
  if (f === r) return '';
  if (f.startsWith(r + path.sep)) return f.slice(r.length + 1);
  return f;
}

/* ------------------------------------------------------------------ */
/* 配置与规则                                                          */
/* ------------------------------------------------------------------ */

function loadConfig() {
  const cfgPath = path.join(APP_DIR, 'config.json');
  const exPath = path.join(APP_DIR, 'config.example.json');
  let cfg = readJsonSafe(cfgPath);
  let source = 'config';
  if (!cfg || !cfg.projectsRoot) {
    cfg = readJsonSafe(exPath) || {};
    source = 'example';
  }
  const projectsRoot = (cfg.projectsRoot || '').replace(/\\/g, path.sep).replace(/\//g, path.sep);
  return {
    source,
    projectsRoot,
    defaultAuthor: cfg.defaultAuthor || '',
    lastProjectPath: cfg.lastProjectPath || '',
    defaultResolution: cfg.defaultResolution || '1080p',
    configPath: cfgPath
  };
}

function loadRules() {
  const rules = readJsonSafe(path.join(APP_DIR, 'rules.json')) || {};
  const sr = rules.scanRoots || {};
  return {
    schemeName: rules.schemeName || '',
    project: rules.project || {},
    scanRoots: {
      PR: { dir: (sr.PR && sr.PR.dir) || '02_PRO剪辑工程', exts: [(sr.PR && sr.PR.ext) || '.prproj'] },
      AE: { dir: (sr.AE && sr.AE.dir) || '03_AE合成工程', exts: [(sr.AE && sr.AE.ext) || '.aep'] },
      CG: {
        dir: (sr.CG && sr.CG.dir) || '04_CG三维工程',
        exts: normalizeExts(sr.CG && sr.CG.exts, (sr.CG && sr.CG.ext) || '.c4d', ['.c4d', '.blend'])
      }
    },
    draftFolderName: sr.draftFolderName || '00_测试草稿',
    folders: (rules.folders || []).map(s => String(s).trim()).filter(Boolean)
  };
}

function normalizeExts(exts, single, fallback) {
  let list = [];
  if (Array.isArray(exts)) list = exts.map(s => String(s).trim().toLowerCase()).filter(Boolean);
  if (list.length === 0 && single) list.push(String(single).trim().toLowerCase());
  if (list.length === 0) list = fallback.slice();
  return list;
}

/* ------------------------------------------------------------------ */
/* 项目扫描                                                            */
/* ------------------------------------------------------------------ */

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

function scanProjects(root) {
  const out = [];
  if (!root || !fs.existsSync(root)) return out;
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return out; }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const parsed = parseProjectFolder(ent.name);
    if (!parsed) continue;
    const full = path.join(root, ent.name);
    let meta = readJsonSafe(path.join(full, '.project_spec.json'));
    const notes = readNotes(full);
    out.push({
      id: parsed.id,
      date: parsed.date,
      client: parsed.client,
      name: parsed.name,
      fullName: parsed.fullName,
      path: full,
      meta,
      notesCount: notes.items.length,
      hasNotes: fs.existsSync(path.join(full, '.project_notes.json'))
    });
  }
  out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return out;
}

/* ------------------------------------------------------------------ */
/* 标记与备注                                                          */
/* ------------------------------------------------------------------ */

function readNotes(projectPath) {
  const data = readJsonSafe(path.join(projectPath, '.project_notes.json'));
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

/* ------------------------------------------------------------------ */
/* 工程扫描                                                            */
/* ------------------------------------------------------------------ */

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
    const star = noteMeta ? noteMeta.star : '';
    const isDraft = rel.split(/[\\/]/).includes(rules.draftFolderName);
    let stat = null;
    try { stat = fs.statSync(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      dir: g.dir,
      kind: kindForExt(ext, g.group),
      mark: star || (isDraft ? 'test' : ''),
      note: noteMeta ? noteMeta.note : '',
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
  }
}

/* ------------------------------------------------------------------ */
/* 产出（视频成片）扫描                                                */
/* ------------------------------------------------------------------ */

const MEDIA_EXTS = ['.mp4', '.mov', '.avi', '.mkv', '.mxf', '.wmv'];

function useForOutput(rel) {
  const lower = rel.toLowerCase();
  if (/渲染输出/.test(rel)) {
    if (/01_测试小样|测试小样|测试/.test(rel)) return 'AE 小样';
    return '交付同事';
  }
  if (/04_POSTER|封面/.test(rel)) return '封面截图';
  if (/02_REVIEW|审片/.test(rel)) return '审片';
  if (/03_FINAL|最终交付/.test(rel)) return '最终交付';
  if (/01_DRAFT|草稿/.test(rel)) return '草稿';
  return '成片';
}

/* 从文件名/相对路径推断分辨率，推断不出给 '—'（只读，不解析媒体头） */
function detectResolution(name, rel) {
  const s = (rel + '_' + name);
  const dim = s.match(/(\d{3,4})\s*[x×]\s*(\d{3,4})/i);
  if (dim) return dim[1] + '×' + dim[2];
  if (/4k|2160/i.test(s)) return '3840×2160';
  if (/2k|1440/i.test(s)) return '2560×1440';
  if (/1080p/i.test(s)) return '1920×1080';
  if (/720p/i.test(s)) return '1280×720';
  return '—';
}

function scanOutputs(projectPath) {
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
    if (!MEDIA_EXTS.includes(ext)) continue;
    const rel = relPath(projectPath, full);
    let stat = null;
    try { stat = fs.statSync(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
    rows.push({
      key: full,
      name: ent.name,
      fullPath: full,
      relPath: rel,
      use: useForOutput(rel),
      res: detectResolution(ent.name, rel),
      size: stat.size,
      sizeLabel: formatSize(stat.size),
      mtime: stat.mtimeMs
    });
  }
}

/* ------------------------------------------------------------------ */
/* 结构（标准目录）扫描                                                */
/* ------------------------------------------------------------------ */

function topLevelDirs(rules) {
  const seen = new Set();
  const out = [];
  for (const f of rules.folders) {
    const top = f.split(/[\\/]/)[0];
    if (!top || seen.has(top)) continue;
    seen.add(top);
    out.push(top);
  }
  return out;
}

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

/* ------------------------------------------------------------------ */
/* 时间分组                                                            */
/* ------------------------------------------------------------------ */

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfWeek(d) {
  const x = startOfDay(d);
  const day = (x.getDay() + 6) % 7; // 周一=0
  x.setDate(x.getDate() - day);
  return x;
}

function groupKey(mtimeMs, now) {
  const today = startOfDay(now).getTime();
  const m = new Date(mtimeMs);
  const mday = startOfDay(m).getTime();
  if (mday >= today) return 'today';
  if (mday >= today - 86400000) return 'yesterday';
  if (mday >= startOfWeek(now).getTime()) return 'week';
  return 'older';
}

function fmtTime(mtimeMs, now) {
  const d = new Date(mtimeMs);
  const today = startOfDay(now).getTime();
  const mday = startOfDay(d).getTime();
  if (mday >= today) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  if (mday >= today - 86400000) return '昨天 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  if (mday >= startOfWeek(now).getTime()) {
    const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return '周' + wd + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate());
}

function fmtFull(mtimeMs) {
  const d = new Date(mtimeMs);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function groupDateRange(mtimeMs, now) {
  const d = new Date(mtimeMs);
  return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate());
}

/* ------------------------------------------------------------------ */
/* 组装完整状态                                                        */
/* ------------------------------------------------------------------ */

const GROUP_META = [
  { key: 'today', title: '今天' },
  { key: 'yesterday', title: '昨天' },
  { key: 'week', title: '本周' },
  { key: 'older', title: '更早' }
];

function buildState() {
  const config = loadConfig();
  const rules = loadRules();
  const now = Date.now();

  const projects = scanProjects(config.projectsRoot);

  const projectIdToInfo = new Map();
  const recentItems = [];
  for (const p of projects) {
    const notes = readNotes(p.path);
    const eng = scanEngineering(p.path, rules, notes.map);
    p.count = eng.length;
    p.modified = eng.length ? Math.max(...eng.map(e => e.mtime)) : 0;
    p.mtimeLabel = p.modified ? fmtFull(p.modified) : '';
    projectIdToInfo.set(p.id, { project: p, notes, eng });
    for (const e of eng) {
      recentItems.push({
        key: e.key,
        name: e.name,
        fullPath: e.fullPath,
        relPath: e.relPath,
        dir: e.dir,
        kind: e.kind,
        mark: e.mark,
        note: e.note,
        size: e.size,
        sizeLabel: e.sizeLabel,
        mtime: e.mtime,
        projId: p.id,
        projName: p.name,
        projClient: p.client,
        projFullName: p.fullName,
        projPath: p.path
      });
    }
  }

  recentItems.sort((a, b) => b.mtime - a.mtime);

  const groups = [];
  for (const gm of GROUP_META) groups.push({ key: gm.key, title: gm.title, count: 0, items: [] });
  for (const it of recentItems) {
    const gk = groupKey(it.mtime, now);
    it.time = fmtTime(it.mtime, now);
    it.modified = fmtFull(it.mtime);
    const g = groups.find(x => x.key === gk);
    g.items.push(it);
    g.count++;
  }
  // 分组头日期范围（今天=当天，昨天=当天，本周=周一~，更早=…）
  const todayDate = groupDateRange(now, now);
  const yDate = groupDateRange(now - 86400000, now);
  const weekStart = new Date(startOfWeek(now).getTime());
  groups.forEach(g => {
    if (g.key === 'today') g.date = todayDate;
    else if (g.key === 'yesterday') g.date = yDate;
    else if (g.key === 'week') g.date = groupDateRange(weekStart, now) + ' 周一';
    else g.date = '';
  });
  const recent = groups.filter(g => g.items.length > 0);

  const projectList = projects.map(p => {
    const info = projectIdToInfo.get(p.id);
    const eng = info ? info.eng : [];
    const mainCount = eng.filter(e => e.mark === 'main').length;
    const keyCount = eng.filter(e => e.mark === 'key').length;
    return {
      id: p.id,
      date: p.date,
      client: p.client,
      name: p.name,
      fullName: p.fullName,
      path: p.path,
      count: eng.length,
      mainCount,
      keyCount,
      outputs: 0,
      dirs: topLevelDirs(rules).length,
      modified: p.modified,
      mtimeLabel: p.mtimeLabel,
      hasNotes: p.hasNotes,
      notesCount: p.notesCount
    };
  });
  projectList.sort((a, b) => b.modified - a.modified);

  let activeId = '';
  if (config.lastProjectPath) {
    const m = projectList.find(pr => path.resolve(pr.path) === path.resolve(config.lastProjectPath));
    if (m) activeId = m.id;
  }
  if (!activeId && projectList.length) activeId = projectList[0].id;

  const activeProject = projectList.find(pr => pr.id === activeId) || projectList[0] || null;

  const stats = {
    totalProjects: projectList.length,
    totalEng: recentItems.length,
    totalMain: recentItems.filter(e => e.mark === 'main').length,
    totalKey: recentItems.filter(e => e.mark === 'key').length,
    totalTest: recentItems.filter(e => e.mark === 'test').length,
    totalSize: formatSize(recentItems.reduce((s, e) => s + e.size, 0))
  };

  return {
    version: '3.0.0',
    rootExists: !!config.projectsRoot && fs.existsSync(config.projectsRoot),
    root: config.projectsRoot,
    configSource: config.source,
    config: {
      projectsRoot: config.projectsRoot,
      defaultAuthor: config.defaultAuthor,
      lastProjectPath: config.lastProjectPath,
      defaultResolution: config.defaultResolution
    },
    rulesSchemeName: rules.schemeName,
    activeId,
    activeProject,
    projects: projectList,
    recent,
    stats,
    plugins: detectPlugins()
  };
}

/* ------------------------------------------------------------------ */
/* 插件检测（只读：是否已装）                                          */
/* ------------------------------------------------------------------ */

function detectPlugins() {
  const res = [];
  const aeRoots = [
    process.env['ProgramFiles'] && path.join(process.env['ProgramFiles'], 'Adobe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Adobe')
  ].filter(Boolean);
  let aeInstalled = false;
  for (const r of aeRoots) {
    if (!fs.existsSync(r)) continue;
    try {
      if (fs.readdirSync(r).some(n => /^Adobe After Effects/.test(n))) { aeInstalled = true; break; }
    } catch (e) {}
  }
  res.push({ app: 'After Effects', ver: '2023 – 2026', installed: aeInstalled });

  const pfDirs = [
    process.env['ProgramFiles'],
    process.env['ProgramFiles(x86)']
  ].filter(Boolean);
  let c4dInstalled = false;
  for (const pf of pfDirs) {
    if (!fs.existsSync(pf)) continue;
    try {
      if (fs.readdirSync(pf).some(n => /^(Maxon )?Cinema 4D/i.test(n))) { c4dInstalled = true; break; }
    } catch (e) {}
    for (const sub of ['Maxon', 'MAXON']) {
      const r = path.join(pf, sub);
      if (!fs.existsSync(r)) continue;
      try {
        if (fs.readdirSync(r).some(n => /^(Maxon )?Cinema 4D/i.test(n))) { c4dInstalled = true; break; }
      } catch (e) {}
    }
    if (c4dInstalled) break;
  }
  res.push({ app: 'Cinema 4D', ver: 'R23 – 2026', installed: c4dInstalled });

  let blenderInstalled = false;
  const blenderRoots = [];
  for (const drive of ['C', 'D', 'E', 'F', 'G']) {
    const base = drive + ':' + path.sep + 'Program Files';
    if (!fs.existsSync(base)) continue;
    try {
      if (fs.readdirSync(base).some(n => /^Blender/i.test(n))) { blenderInstalled = true; break; }
    } catch (e) {}
  }
  if (!blenderInstalled) {
    blenderRoots.push(
      process.env['ProgramFiles'] && path.join(process.env['ProgramFiles'], 'Blender Foundation'),
      process.env['ProgramFiles'] && path.join(process.env['ProgramFiles'], 'Blender'),
      process.env['LOCALAPPDATA'] && path.join(process.env['LOCALAPPDATA'], 'Programs', 'Blender Foundation')
    );
    for (const r of blenderRoots.filter(Boolean)) {
      if (fs.existsSync(r)) { blenderInstalled = true; break; }
    }
  }
  res.push({ app: 'Blender', ver: '2.80 – 5.x', installed: blenderInstalled });

  return res;
}

/* ------------------------------------------------------------------ */
/* 项目详情                                                            */
/* ------------------------------------------------------------------ */

function buildProjectDetail(projectPath) {
  const config = loadConfig();
  const rules = loadRules();
  if (!projectPath || !fs.existsSync(projectPath)) return null;

  const dirName = path.basename(projectPath);
  const parsed = parseProjectFolder(dirName) || { id: '', date: '', client: '', name: dirName };
  const meta = readJsonSafe(path.join(projectPath, '.project_spec.json'));
  const notes = readNotes(projectPath);
  const eng = scanEngineering(projectPath, rules, notes.map);
  eng.sort((a, b) => b.mtime - a.mtime);
  for (const e of eng) {
    e.time = fmtFull(e.mtime);
    e.modified = fmtFull(e.mtime);
    e.projId = parsed.id;
    e.projName = parsed.name;
    e.projPath = projectPath;
  }
  const outputs = scanOutputs(projectPath);
  outputs.sort((a, b) => b.mtime - a.mtime);
  for (const o of outputs) o.date = fmtFull(o.mtime);
  const structure = scanStructure(projectPath, rules);

  const stats = {
    eng: eng.length,
    outputs: outputs.length,
    main: eng.filter(e => e.mark === 'main').length,
    key: eng.filter(e => e.mark === 'key').length,
    test: eng.filter(e => e.mark === 'test').length,
    dirsOk: structure.filter(s => s.status === 'ok').length,
    dirsTotal: structure.length,
    dirsMissing: structure.filter(s => s.status === 'missing').length,
    engSize: formatSize(eng.reduce((s, e) => s + e.size, 0))
  };

  return {
    id: parsed.id,
    date: parsed.date,
    client: parsed.client,
    name: parsed.name,
    fullName: dirName,
    path: projectPath,
    meta,
    hasNotes: fs.existsSync(path.join(projectPath, '.project_notes.json')),
    stats,
    eng,
    outputs,
    structure
  };
}

/* ------------------------------------------------------------------ */
/* 窗口与 IPC                                                          */
/* ------------------------------------------------------------------ */

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    frame: false,
    backgroundColor: '#ffffff',
    title: 'ProjectSpecTool 骨架版',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (process.env.PST_CAPTURE_DIR) {
      setTimeout(() => runCapture(mainWindow, process.env.PST_CAPTURE_DIR), 500);
    }
  });

  mainWindow.on('maximize', () => mainWindow.webContents.send('win:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('win:maximized', false));

  mainWindow.on('closed', () => { mainWindow = null; });
}

/* 截图自动化：驱动渲染进程到 6 个目标视图并截取 PNG */
async function runCapture(win, dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const st = buildState();
    const firstProj = st.projects[0];
    const firstRecent = st.recent.length && st.recent[0].items.length ? st.recent[0].items[0] : null;

    for (let i = 0; i < 60; i++) {
      const ready = await win.webContents.executeJavaScript('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())');
      if (ready) break;
      await new Promise(r => setTimeout(r, 200));
    }

    const shots = [
      ['1-recent.png', { page: 'recent' }],
      ['2-inspector.png', firstRecent ? { page: 'recent', select: firstRecent.key } : { page: 'recent' }],
      ['3-detail-eng.png', firstProj ? { page: 'detail', detailPath: firstProj.path, detailView: 'eng' } : { page: 'detail' }],
      ['4-detail-struct.png', firstProj ? { page: 'detail', detailPath: firstProj.path, detailView: 'struct' } : { page: 'detail' }],
      ['5-all-cards.png', { page: 'all', wallMode: 'cards' }],
      ['6-settings.png', { page: 'settings' }]
    ];

    for (const [name, spec] of shots) {
      await win.webContents.executeJavaScript('window.__pst.apply(' + JSON.stringify(spec) + ')');
      await new Promise(r => setTimeout(r, 350));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(dir, name), img.toPNG());
      console.log('[capture]', name);
    }
    console.log('[capture] done ->', dir);
    app.quit();
  } catch (e) {
    console.error('[capture] failed:', e);
    app.quit();
  }
}

function registerIpc() {
  ipcMain.handle('app:getState', () => {
    try { return { ok: true, state: buildState() }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  ipcMain.handle('app:getProjectDetail', (_e, projectPath) => {
    try { return { ok: true, detail: buildProjectDetail(projectPath) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  ipcMain.handle('app:openFile', async (_e, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: '文件不存在' };
    const err = await shell.openPath(filePath);
    return { ok: !err, error: err || '' };
  });

  ipcMain.handle('app:openFolder', async (_e, folderPath) => {
    if (!folderPath || !fs.existsSync(folderPath)) return { ok: false, error: '目录不存在' };
    const err = await shell.openPath(folderPath);
    return { ok: !err, error: err || '' };
  });

  ipcMain.handle('app:showInFolder', (_e, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: '文件不存在' };
    shell.showItemInFolder(filePath);
    return { ok: true, error: '' };
  });

  ipcMain.handle('app:revealConfig', () => {
    try { shell.showItemInFolder(path.join(APP_DIR, 'config.json')); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  ipcMain.on('win:control', (_e, action) => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
