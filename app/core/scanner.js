'use strict';
/* 工程、产出与结构扫描（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const quicknoteCore = require('../quicknote-core');
const { formatSize } = require('./util');

function createScanner(ctx) {
  const { PROJECT_SCAN_MAX_DEPTH, PROJECT_SCAN_SKIP_RE } = ctx;
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    relPath, parseProjectFolder, topLevelDirs,
  } = ctx.lazy;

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

  /* RC39 复核 P2-4：悬浮球「全部项目」快捷打开的异步分片扫描。
   * 与 scanProjects / readNotes / scanEngineering 保持相同口径（分类穿透、浅层编号优先、
   * 排除目录、草稿默认标记、产物字段/排序），但全部走 fs.promises 并在目录/文件之间
   * 让出事件循环，避免大工程或网络盘上的同步 statSync 卡住主进程。 */
  const ALL_ENG_CACHE_TTL_MS = 5000;
  let allEngineeringCache = { at: 0, root: '', rows: null, scanId: 0 };
  let allEngineeringScan = null;
  let allEngineeringScanSeq = 0;
  const allEngineeringStats = {
    scans: 0, cacheHits: 0, staleHits: 0, bgRefreshes: 0, invalidations: 0,
    yields: 0, lastScanMs: 0, lastRows: 0,
    cacheRows: 0, cacheAt: 0, scanId: 0, scanning: false
  };
  try { global.__pstAllEngStats = allEngineeringStats; } catch (e) {}

  function refreshAllEngineeringStatsView() {
    allEngineeringStats.cacheRows = allEngineeringCache.rows ? allEngineeringCache.rows.length : 0;
    allEngineeringStats.cacheAt = allEngineeringCache.at;
    allEngineeringStats.scanId = allEngineeringCache.scanId || 0;
    allEngineeringStats.scanning = !!allEngineeringScan;
  }

  /* 备注变化（桌面端写入笔记 / 星标 / watcher 检测到外部修改）后让缓存失效，
   * 下次打开「全部项目」重新扫描而不是继续用旧标记。 */
  function invalidateAllEngineeringCache() {
    allEngineeringCache.rows = null;
    allEngineeringCache.at = 0;
    allEngineeringCache.root = '';
    allEngineeringStats.invalidations += 1;
    refreshAllEngineeringStatsView();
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

  async function readJsonSafeAsync(filePath) {
    try {
      const raw = await fs.promises.readFile(filePath, 'utf8');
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

  async function readNotesAsync(projectPath, tick) {
    const data = await readJsonSafeAsync(path.join(projectPath, '.project_notes.json'));
    if (tick) await tick();
    return parseNotesData(data);
  }

  async function scanProjectsAsync(root, tick) {
    const out = [];
    if (!root) return out;
    let rootStat = null;
    try { rootStat = await fs.promises.stat(root); } catch (e) { rootStat = null; }
    if (tick) await tick();
    if (!rootStat || !rootStat.isDirectory()) return out;
    const seenIds = new Set();
    const walkAsync = async (dir, depth) => {
      let entries = [];
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { entries = []; }
      if (tick) await tick();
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
        let meta = null;
        try { meta = await readJsonSafeAsync(path.join(full, '.project_spec.json')); } catch (e) { meta = null; }
        const notes = await readNotesAsync(full, tick);
        let dirMtimeMs = 0;
        let hasNotes = false;
        try { const st = await fs.promises.stat(full); dirMtimeMs = st.mtimeMs; } catch (e) {}
        try { const ns = await fs.promises.stat(path.join(full, '.project_notes.json')); hasNotes = !!ns; } catch (e) {}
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
          hasNotes
        });
        if (tick) await tick();
      }
      for (const sub of subDirs) await walkAsync(sub, depth + 1);
    };
    await walkAsync(root, 0);
    out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    return out;
  }

  async function walkEngineeringAsync(dir, g, projectPath, rules, notesMap, rows, state) {
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    state.yieldsLeft = Math.max(0, (state.yieldsLeft || 0) - 1);
    if (state.yieldsLeft <= 0) {
      await state.tick();
      state.yieldsLeft = 24;
    }
    const subDirs = [];
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        const rel = relPath(projectPath, full);
        if (EXCLUDE_RE.test(rel + path.sep)) continue;
        subDirs.push(full);
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!g.exts.includes(ext)) continue;
      const rel = relPath(projectPath, full);
      if (EXCLUDE_RE.test(rel)) continue;
      const noteMeta = notesMap.get(rel.toLowerCase());
      const isDraft = rel.split(/[\\/]/).includes(rules.draftFolderName);
      const mark = noteMeta ? noteMeta.star : (isDraft ? 'test' : '');
      let stat = null;
      try { stat = await fs.promises.stat(full); } catch (e) { stat = { mtimeMs: 0, size: 0 }; }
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
      state.files += 1;
      if (state.files % 24 === 0) {
        await state.tick();
        state.yieldsLeft = 24;
      }
    }
    for (const sub of subDirs) await walkEngineeringAsync(sub, g, projectPath, rules, notesMap, rows, state);
  }

  async function scanEngineeringAsync(projectPath, rules, notesMap, tick) {
    const rows = [];
    const groups = [
      { group: 'PR', dir: rules.scanRoots.PR.dir, exts: rules.scanRoots.PR.exts },
      { group: 'AE', dir: rules.scanRoots.AE.dir, exts: rules.scanRoots.AE.exts },
      { group: 'CG', dir: rules.scanRoots.CG.dir, exts: rules.scanRoots.CG.exts }
    ];
    const state = { files: 0, yieldsLeft: 24, tick };
    for (const g of groups) {
      const scanDir = path.join(projectPath, g.dir);
      let st = null;
      try { st = await fs.promises.stat(scanDir); } catch (e) { st = null; }
      if (!st || !st.isDirectory()) continue;
      await walkEngineeringAsync(scanDir, g, projectPath, rules, notesMap, rows, state);
      await tick();
    }
    return rows;
  }

  async function runAllEngineeringScan(root, rules) {
    const scanId = ++allEngineeringScanSeq;
    const t0 = Date.now();
    const tick = async () => {
      allEngineeringStats.yields += 1;
      await new Promise((resolve) => setImmediate(resolve));
    };
    const projects = await scanProjectsAsync(root, tick);
    const rows = [];
    const nowMs = t0;
    for (const p of projects) {
      try {
        const notes = await readNotesAsync(p.path, tick);
        const eng = await scanEngineeringAsync(p.path, rules, notes.map, tick);
        for (const e of eng) {
          const fileName = e.name;
          const kind = e.kind;
          const mtimeRaw = Number(e.mtime);
          const mtimeMs = Number.isFinite(mtimeRaw) && mtimeRaw > 0 ? mtimeRaw : 0;
          rows.push({
            projectId: p.id,
            projectName: p.name,
            projectFullName: p.fullName || '',
            projectPath: p.path,
            relPath: e.relPath,
            fileName: fileName,
            fullPath: e.fullPath,
            kind: kind,
            mark: e.mark || '',
            displayName: quicknoteCore.engineeringDisplayName(fileName, kind),
            mtimeMs: mtimeMs,
            mtimeLabel: mtimeMs > 0 ? quicknoteCore.formatTimeLabel(mtimeMs, nowMs) : ''
          });
        }
      } catch (e) {}
      await tick();
    }
    rows.sort((a, b) => {
      const d = (b.mtimeMs || 0) - (a.mtimeMs || 0);
      if (d) return d;
      return String(a.fileName || '').localeCompare(String(b.fileName || ''), 'zh-CN');
    });
    const at = Date.now();
    allEngineeringCache = { at: at, root: root, rows: rows, scanId: scanId };
    allEngineeringStats.scans += 1;
    allEngineeringStats.lastScanMs = at - t0;
    allEngineeringStats.lastRows = rows.length;
    refreshAllEngineeringStatsView();
    try {
      /* RC46：球 / 面板拆成两个窗口后，两窗口各自的渲染层都要收到全部工程扫描更新（面板「全部项目」列表重载）。 */
      ctx.pushQuicknote('quicknote:allEngineeringUpdated', { at: at, scanId: scanId, rowsCount: rows.length });
    } catch (e) {}
    return { rows: rows, at: at, scanId: scanId, ms: at - t0 };
  }

  function startAllEngineeringScan(root, rules) {
    const p = runAllEngineeringScan(root, rules).catch((e) => ({ error: String((e && e.message) || e) })).then((r) => {
      if (allEngineeringScan === p) {
        allEngineeringScan = null;
        refreshAllEngineeringStatsView();
      }
      return r;
    });
    allEngineeringScan = p;
    refreshAllEngineeringStatsView();
    return p;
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

  /* ------------------------------------------------------------------ */
  /* RC39 P0：详情页结构统计异步化                                        */
  /* ------------------------------------------------------------------ */
  /* 详情首屏不再同步递归统计 8 个标准目录（P043 的 CG 目录 2.7 万文件时单次
     countFiles 会占住主进程约 1.2s，页签点击 / 输入 / IPC 全部排队）。
     首屏只做 8 次 stat：缺失 / 非目录立即有结果；目录计数用 fs.promises 在后台
     计算，完成后经 IPC（detail:structure）推给渲染层更新当前结构视图。
     缓存与失效：
     - 以标准目录绝对路径（小写）为键，签名 = 目录自身 mtime / ctime / size；
       签名变化（顶层增删子项）→ 首屏先显示“统计中”，异步重算后补齐；
     - 仅子目录内文件变化时顶层目录签名可能不变：TTL 过期后先展示缓存值，
       同时后台复核，计数 / 大小有变化才推送更新（stale-while-revalidate）；
     - 主进程自身改动项目文件后（如工程改名）主动失效对应项目缓存。 */
  const STRUCTURE_COUNT_TTL_MS = 10000;
  const structureCountCache = new Map(); // 标准目录绝对路径(小写) → { sig, count, size, at }
  const structureJobs = new Map();       // 项目路径(小写) → 正在执行的统计 Promise（同项目合并）
  const structureRerun = new Set();       // 任务在飞期间又收到新请求的项目（结束后补跑一次，避免漏掉新 pending 目录）
  const structureRetryCounts = new Map(); // 项目路径(小写) → 已重试次数（仅兜底统计期间目录才出现的情况）
  let structureUpdateSeq = 0;            // 推送序号：渲染层据此避免旧详情响应覆盖更新的结构

  function structureStatSig(st) {
    return Math.round(st.mtimeMs) + ':' + Math.round(st.ctimeMs) + ':' + st.size;
  }

  function structureCountEntry(name, full, count, size) {
    return { name, path: full, exists: true, count, size, sizeLabel: formatSize(size), status: count > 0 ? 'ok' : 'empty' };
  }

  function structureMissingEntry(name, full) {
    return { name, path: full, exists: false, count: 0, size: 0, sizeLabel: formatSize(0), status: 'missing' };
  }

  function structurePendingEntry(name, full) {
    // count / size 尚未知：不用 0 冒充结果，渲染层据此显示“统计中”
    return { name, path: full, exists: true, count: null, size: null, sizeLabel: '', status: 'pending', pending: true };
  }

  /* 轻量快照：只 stat 标准目录本身，不递归。返回首屏结构 + 需要异步统计 / 复核的目录。 */
  function buildStructureSnapshot(projectPath, rules) {
    const now = Date.now();
    const structure = [];
    const tasks = [];
    for (const name of topLevelDirs(rules)) {
      const full = path.join(projectPath, name);
      let st = null;
      try { st = fs.statSync(full); } catch (e) { st = null; }
      if (!st) { structure.push(structureMissingEntry(name, full)); continue; }
      if (!st.isDirectory()) {
        // 与旧 scanStructure 一致：同名文件存在但不是目录 → countFiles 读不到内容 → 空
        structure.push(structureCountEntry(name, full, 0, 0));
        continue;
      }
      const sig = structureStatSig(st);
      const cached = structureCountCache.get(full.toLowerCase());
      if (cached && cached.sig === sig) {
        structure.push(structureCountEntry(name, full, cached.count, cached.size));
        if (now - cached.at >= STRUCTURE_COUNT_TTL_MS) tasks.push({ name, full, sig, revalidate: true });
        continue;
      }
      structure.push(structurePendingEntry(name, full));
      tasks.push({ name, full, sig, revalidate: false });
    }
    return { structure, tasks, pending: structure.some(s => s.pending === true) };
  }

  /* 异步递归计数：结果口径与 countFiles 完全一致（目录不计；其他条目计 1，stat 失败也计数但不计大小）。 */
  async function countFilesAsync(dir) {
    let count = 0, size = 0;
    async function walk(d) {
      let entries;
      try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return; }
      const subdirs = [];
      const files = [];
      for (const ent of entries) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) subdirs.push(full);
        else files.push(full);
      }
      if (files.length) {
        count += files.length;
        // 有界并发：每批最多 64 个 stat，避免一次塞满 libuv 线程池影响其他异步 I/O
        for (let i = 0; i < files.length; i += 64) {
          const batch = files.slice(i, i + 64);
          const sts = await Promise.all(batch.map(f => fs.promises.stat(f).catch(() => null)));
          for (const st of sts) if (st) size += st.size;
        }
      }
      for (const sd of subdirs) await walk(sd);
    }
    await walk(dir);
    return { count, size };
  }

  function invalidateStructureCounts(projectPath) {
    const root = projectPath ? path.resolve(String(projectPath)).toLowerCase() : '';
    if (!root) return;
    const prefix = root + path.sep;
    for (const k of Array.from(structureCountCache.keys())) {
      if (k.startsWith(prefix)) structureCountCache.delete(k);
    }
  }

  function pushStructureUpdate(projectPath, structure) {
    try {
      if (!ctx.canPush()) return;
      ctx.push('detail:structure', {
        projectPath,
        seq: ++structureUpdateSeq,
        structure,
        structurePending: structure.some(s => s.pending === true),
        dirsOk: structure.filter(s => s.status === 'ok').length,
        dirsPresent: structure.filter(s => s.exists).length,
        dirsTotal: structure.length,
        dirsMissing: structure.filter(s => s.status === 'missing').length
      });
    } catch (e) {}
  }

  function ensureStructureRefresh(projectPath, rules, tasks) {
    if (!tasks || !tasks.length) return;
    const key = path.resolve(projectPath).toLowerCase();
    if (structureJobs.has(key)) { structureRerun.add(key); return; }
    const job = (async () => {
      const computed = new Map(); // 标准目录绝对路径(小写) → { count, size }
      let resolvedPending = false;
      let changed = false;
      await Promise.all(tasks.map(async (t) => {
        if (!t.revalidate) resolvedPending = true;
        const cacheKey = t.full.toLowerCase();
        const prev = structureCountCache.get(cacheKey);
        let outcome = null, usedSig = '', lastSig = '';
        for (let attempt = 0; attempt < 3; attempt++) {
          let st1 = null;
          try { st1 = fs.statSync(t.full); } catch (e) { st1 = null; }
          if (!st1 || !st1.isDirectory()) break;
          const sig1 = structureStatSig(st1);
          lastSig = sig1;
          const r = await countFilesAsync(t.full);
          let st2 = null;
          try { st2 = fs.statSync(t.full); } catch (e) { st2 = null; }
          outcome = r;
          if (st2 && st2.isDirectory() && structureStatSig(st2) === sig1) { usedSig = sig1; break; }
          // 扫描期间目录仍在变化：重试，避免把混合结果当作稳定缓存
        }
        if (!outcome) return;
        structureCountCache.set(cacheKey, { sig: usedSig || lastSig, count: outcome.count, size: outcome.size, at: Date.now() });
        computed.set(cacheKey, outcome);
        if (t.revalidate && (!prev || prev.count !== outcome.count || prev.size !== outcome.size)) changed = true;
      }));
      if (!resolvedPending && !changed) return;
      // 以当前目录状态 + 本次结果 / 缓存 重组最终结构（字段与旧 scanStructure 完全一致）
      const finalStructure = topLevelDirs(rules).map(name => {
        const full = path.join(projectPath, name);
        let st = null;
        try { st = fs.statSync(full); } catch (e) { st = null; }
        if (!st) return structureMissingEntry(name, full);
        if (!st.isDirectory()) return structureCountEntry(name, full, 0, 0);
        const ck = full.toLowerCase();
        const c = structureCountCache.get(ck);
        if (c && c.sig === structureStatSig(st)) return structureCountEntry(name, full, c.count, c.size);
        const r = computed.get(ck);
        if (r) return structureCountEntry(name, full, r.count, r.size);
        return structurePendingEntry(name, full);
      });
      pushStructureUpdate(projectPath, finalStructure);
      if (finalStructure.some(s => s.pending === true)) {
        // 统计期间该目录才被创建 / 改动导致本次未覆盖：有限次延迟补算，避免一只停在“统计中”
        const retries = structureRetryCounts.get(key) || 0;
        if (retries < 2) {
          structureRetryCounts.set(key, retries + 1);
          setTimeout(() => {
            try {
              const snap = buildStructureSnapshot(projectPath, rules);
              if (snap.tasks.length) ensureStructureRefresh(projectPath, rules, snap.tasks);
            } catch (e) {}
          }, 250);
        }
      } else {
        structureRetryCounts.delete(key);
      }
    })();
    structureJobs.set(key, job);
    job.catch(() => {}).then(() => {
      if (structureJobs.get(key) !== job) return;
      structureJobs.delete(key);
      if (!structureRerun.delete(key)) return;
      try {
        const snap = buildStructureSnapshot(projectPath, rules);
        if (snap.tasks && snap.tasks.length) ensureStructureRefresh(projectPath, rules, snap.tasks);
      } catch (e) {}
    });
  }

  return {
    EXCLUDE_RE, kindForExt, scanEngineering, walk, ALL_ENG_CACHE_TTL_MS, allEngineeringStats,
    refreshAllEngineeringStatsView, invalidateAllEngineeringCache, parseNotesData, readJsonSafeAsync,
    readNotesAsync, scanProjectsAsync, walkEngineeringAsync, scanEngineeringAsync, runAllEngineeringScan,
    startAllEngineeringScan, MEDIA_EXTS, IMAGE_EXTS, OUTPUT_EXTS, RECENT_OUTPUT_AUDIO_EXTS,
    RECENT_OUTPUT_EXTS, useForOutput, categoryForOutput, scanOutputs, walkMedia, countFiles,
    scanStructure, scanStructureStatus, STRUCTURE_COUNT_TTL_MS, structureCountCache, structureJobs,
    structureRerun, structureRetryCounts, structureStatSig, structureCountEntry, structureMissingEntry,
    structurePendingEntry, buildStructureSnapshot, countFilesAsync, invalidateStructureCounts,
    pushStructureUpdate, ensureStructureRefresh,
    getAllEngineeringCache: () => allEngineeringCache,
    getAllEngineeringScan: () => allEngineeringScan,
    getStructureUpdateSeq: () => structureUpdateSeq,
  };
}

module.exports = { createScanner };
