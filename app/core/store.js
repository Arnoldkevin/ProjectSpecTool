'use strict';
/* 状态组装与对外查询（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const ledgerCore = require('../ledger-core');
const recentOutputsCore = require('../recent-outputs-core');
const quicknoteCore = require('../quicknote-core');
const scanCore = require('./scan-core');
const { readJsonSafe, formatSize, groupKey, fmtRelative, fmtFull } = require('./util');

function createStore(ctx) {
  const { notesGuard, APP_VERSION } = ctx;
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    isTestMode, testWriteRoot, configErrorInfo, loadConfig, loadRules, parseProjectFolder,
    scanProjects, readNotes, isInsideOrEqual,
    topLevelDirs, buildStructureSnapshot, ensureStructureRefresh,
    isStandardProjectDir, readLedgerFoldCached, loadProjectLedgerForDetail, ledgerNamingMeta,
    mergeLedgerIntoOutputs,
  } = ctx.lazy;

  /* ------------------------------------------------------------------ */
  /* 内存状态：项目列表 + 每个项目的工程、产出、备注、台账                  */
  /* ------------------------------------------------------------------ */

  const so = ctx.storeOptions || {};
  const FRESH_BUDGET_MS = so.freshBudgetMs != null ? so.freshBudgetMs : 600;   // 全量扫描不超过此时长时，getState 等待最新结果
  const SYNC_BUDGET_MS = so.syncBudgetMs != null ? so.syncBudgetMs : 150;      // 同步调用方（悬浮球）可就地复核的时长上限
  const ONE_BUDGET_MS = so.oneBudgetMs != null ? so.oneBudgetMs : 100;
  const keyOf = (p) => (p ? path.resolve(String(p)).toLowerCase() : '');
  const clone = (rows) => rows.map((r) => Object.assign({}, r));
  const mem = {
    live: false, root: '', rootKey: '', gen: 0, ready: false, rules: null,
    list: [], hidden: [], entries: new Map(), full: null, fullNext: null, lastFullMs: 0, fullAt: 0, scans: 0
  };

  const emit = (type, p, origin) => { if (ctx.events) ctx.events.emit(type, p, origin); };
  const canObserve = (p) => !isTestMode() || (testWriteRoot() && isInsideOrEqual(testWriteRoot(), p));
  const sigOf = (rows) => (rows || []).map((r) => r.key + '\u0001' + r.mtime + '\u0001' + r.size).join('\u0002');
  const listSig = (list) => list.map((p) => [p.path, p.id, p.name, p.client, p.date, (p.duplicatePaths || []).join(',')].join('\u0001')).join('\u0002');

  function resetMem(root) {
    mem.gen++;
    mem.root = root || '';
    mem.rootKey = keyOf(root);
    mem.ready = false;
    mem.list = [];
    mem.hidden = [];
    mem.entries = new Map();
    mem.full = null;
    mem.fullNext = null;
    mem.lastFullMs = 0;
    mem.fullAt = 0;
  }
  function syncRoot(root) {
    if (keyOf(root) !== mem.rootKey) {
      const had = !!mem.rootKey;
      resetMem(root);
      if (had && ctx.onRootChanged) ctx.onRootChanged(mem.root);
      else if (mem.rootKey && ctx.onRootSet) ctx.onRootSet(mem.root);
    }
    mem.root = root || '';
  }
  function entryFor(p) {
    const k = keyOf(p);
    let e = mem.entries.get(k);
    if (!e) {
      e = { key: k, path: p, eng: null, outputs: null, recent: null, structure: [], notes: { items: [], map: new Map() },
        hasNotes: false, notesFp: '', ledgerFp: '', ledger: null, ms: 0, writes: 0, job: null, next: null, engSig: '', outSig: '' };
      mem.entries.set(k, e);
    }
    return e;
  }
  function setNotes(e, notes, fp) {
    e.notes = notes;
    e.notesFp = fp;
    e.hasNotes = fp !== 'none';
    if (e.eng) e.eng = scanCore.applyNotesToEngineering(e.eng, mem.rules || loadRules(), notes.map);
  }
  /* 写入一次扫描结果。返回文件是否有变化。 */
  function applyScan(e, r, writesAtStart) {
    let changed = false;
    if (r.eng) {
      const sig = sigOf(r.eng) + '|' + r.structure.join(',');
      if (e.eng && sig !== e.engSig) changed = true;
      e.eng = r.eng; e.structure = r.structure; e.engSig = sig;
    }
    if (r.outputs) {
      const sig = sigOf(r.outputs);
      if (e.outputs && sig !== e.outSig) changed = true;
      e.outputs = r.outputs; e.outSig = sig;
    }
    if (r.recent) e.recent = r.recent;
    if (r.eng && r.outputs) e.ms = r.ms;
    if (writesAtStart != null && writesAtStart !== e.writes) {
      // 扫描期间核心写过该项目：备注以磁盘为准
      const fp = scanCore.fileFingerprint(path.join(e.path, '.project_notes.json'));
      setNotes(e, readNotes(e.path), fp);
      e.ledgerFp = scanCore.fileFingerprint(path.join(e.path, ledgerCore.LEDGER_FILE));
    } else {
      setNotes(e, r.notes, r.notesFp);
      e.ledgerFp = r.ledgerFp;
    }
    if (e.guardFp !== e.notesFp) {
      e.guardFp = e.notesFp;
      if (canObserve(e.path)) notesGuard.observe(e.path);
    }
    return changed;
  }
  function setList(d) {
    const list = d.projects;
    const changed = mem.ready && (listSig(list) !== listSig(mem.list) || JSON.stringify(d.hidden) !== JSON.stringify(mem.hidden));
    mem.list = list;
    mem.hidden = d.hidden;
    const keep = new Set(list.map((p) => keyOf(p.path)));
    for (const [k, e] of mem.entries) if (!keep.has(k) && !e.job) mem.entries.delete(k);
    return changed;
  }
  const discoverOpts = () => (ctx.projectDiscoveryOptions ? ctx.projectDiscoveryOptions() : undefined);

  /* 同一项目同时只有一次扫描；期间到来的“要最新”请求合并为结束后的一次补扫。 */
  function scanEntry(e, opts) {
    const o = opts || {};
    if (e.job) {
      if (!o.fresh) return e.job;
      if (!e.next) {
        const gen = mem.gen;
        e.next = e.job.catch(() => {}).then(() => {
          e.next = null;
          if (gen !== mem.gen) return e;
          return scanEntry(e, { notify: o.notify });
        });
      }
      return e.next;
    }
    const gen = mem.gen, w = e.writes, fw = e.fileWrites;
    const rules = mem.rules || (mem.rules = loadRules());
    e.job = ctx.scanClient.run('project', { path: e.path, rules }).then((r) => {
      if (gen !== mem.gen || fw !== e.fileWrites) return e;
      const changed = applyScan(e, r, w);
      if (changed && o.notify) emit('files', e.path, 'external');
      return e;
    }).finally(() => { e.job = null; });
    return e.job;
  }

  function scanAll(opts) {
    const o = opts || {};
    const root = loadConfig().projectsRoot || '';
    syncRoot(root);
    if (mem.full) {
      if (!o.fresh) return mem.full;
      if (!mem.fullNext) {
        const gen = mem.gen;
        mem.fullNext = mem.full.catch(() => {}).then(() => {
          if (gen !== mem.gen) return scanAll(o);
          mem.fullNext = null;
          return scanAll({ notify: o.notify });
        });
      }
      return mem.fullNext;
    }
    const gen = mem.gen;
    const t0 = Date.now();
    const job = (async () => {
      mem.rules = loadRules();
      const found = await ctx.scanClient.run('projects', { root: mem.root, opts: discoverOpts() });
      if (gen !== mem.gen) return false;
      const list = found.projects;
      const wasReady = mem.ready;
      const listChanged = setList(found);
      let i = 0;
      const lane = async () => {
        while (i < list.length && gen === mem.gen) {
          const p = list[i++];
          await scanEntry(entryFor(p.path), { fresh: true, notify: o.notify && wasReady });
        }
      };
      await Promise.all([lane(), lane()]);
      if (gen !== mem.gen) return false;
      mem.ready = true;
      if (!wasReady && mem.live && ctx.watcher) ctx.watcher.prime(list.map((p) => p.path));
      mem.lastFullMs = Date.now() - t0;
      mem.fullAt = Date.now();
      mem.scans++;
      if (listChanged && o.notify) emit('projects', '', 'external');
      return true;
    })().finally(() => { if (mem.full === job) mem.full = null; });
    mem.full = job;
    return job;
  }
  async function ensureReady(opts) {
    for (let n = 0; n < 5; n++) {
      syncRoot(loadConfig().projectsRoot || '');
      if (mem.ready && !(opts && n === 0)) return;
      await scanAll(opts);
      if (mem.ready && keyOf(loadConfig().projectsRoot) === mem.rootKey) return;
    }
  }
  function backgroundScan() {
    return scanAll({ notify: true }).catch((err) => { ctx.logger.warn('scan', '后台扫描失败', err); });
  }

  function scanAllSync(root, notify) {
    syncRoot(root);
    const t0 = Date.now();
    mem.rules = loadRules();
    const found = ctx.discoverProjects(mem.root, discoverOpts());
    const list = found.projects;
    const wasReady = mem.ready;
    const listChanged = setList(found);
    for (const p of list) {
      const e = entryFor(p.path);
      if (applyScan(e, scanCore.scanProjectFiles(p.path, mem.rules, { eng: true })) && notify && wasReady) emit('files', e.path, 'external');
    }
    mem.ready = true;
    mem.fullAt = Date.now();
    if (!mem.live || !mem.lastFullMs) mem.lastFullMs = Date.now() - t0;
    if (listChanged && notify) emit('projects', '', 'external');
  }
  function scanEntrySync(e, what, notify) {
    const rules = mem.rules || (mem.rules = loadRules());
    if (applyScan(e, scanCore.scanProjectFiles(e.path, rules, what)) && notify) emit('files', e.path, 'external');
    return e;
  }

  /* 核心自己的写入：立即更新该项目。 */
  function onLocalWrite(p) {
    const e = mem.entries.get(keyOf(p));
    const ledgerFp = scanCore.fileFingerprint(path.join(p, ledgerCore.LEDGER_FILE));
    const notesFp = scanCore.fileFingerprint(path.join(p, '.project_notes.json'));
    let kind = 'notes';
    if (e) {
      e.writes++;
      if (e.ledgerFp && e.ledgerFp !== ledgerFp && e.notesFp === notesFp) kind = 'ledger';
      setNotes(e, readNotes(p), notesFp);
      e.guardFp = notesFp;
      e.ledgerFp = ledgerFp;
    }
    return kind;
  }
  function onExternalChange(p) {
    const e = mem.entries.get(keyOf(p));
    if (!e) return;
    e.writes++;
    const fp = scanCore.fileFingerprint(path.join(e.path, '.project_notes.json'));
    setNotes(e, readNotes(e.path), fp);
    e.guardFp = fp;
    e.ledgerFp = scanCore.fileFingerprint(path.join(e.path, ledgerCore.LEDGER_FILE));
  }

  /* 对外异步查询 */
  async function queryState(opts) {
    const o = opts || {};
    syncRoot(loadConfig().projectsRoot || '');
    if (!mem.ready) await ensureReady();
    else if (o.force) await ensureReady({ fresh: true });
    else if (!o.cached) {
      if (mem.lastFullMs <= FRESH_BUDGET_MS) await ensureReady({ fresh: true });
      else if (Date.now() - mem.fullAt > 5000) backgroundScan();
    }
    return buildState({ cached: true });
  }
  async function queryDetail(p, opts) {
    if (!p || !fs.existsSync(p)) return null;
    syncRoot(loadConfig().projectsRoot || '');
    const e = entryFor(p);
    if (!(opts && opts.cached && e.eng && e.outputs)) await scanEntry(e, { fresh: true });
    return buildProjectDetail(p, { cached: true });
  }
  /* 核心自己改动工程文件后立即更新该项目，进行中的旧扫描结果作废。 */
  function onLocalFilesChange(p) {
    syncRoot(loadConfig().projectsRoot || '');
    const e = entryFor(p);
    e.fileWrites = (e.fileWrites || 0) + 1;
    e.writes++;
    return scanEntrySync(e, { eng: true }, false);
  }
  async function refreshProject(p) {
    syncRoot(loadConfig().projectsRoot || '');
    if (!mem.ready) return ensureReady();
    return scanEntry(entryFor(p), { fresh: true });
  }

  /* 同步调用方取项目数据：代价低时就地复核，否则读内存并安排后台复核。 */
  function prepareSyncState(root) {
    syncRoot(root);
    if (!mem.live) { scanAllSync(root, false); return; }
    if (!mem.ready) { ensureReady().catch((err) => ctx.logger.warn('scan', '扫描失败', err)); return; }
    if (mem.lastFullMs <= SYNC_BUDGET_MS) scanAllSync(root, true);
    else if (Date.now() - mem.fullAt > 5000) backgroundScan();
  }
  function projectData(p) {
    syncRoot(loadConfig().projectsRoot || '');
    const e = entryFor(p);
    if (!mem.live || !e.eng || !e.outputs || e.ms <= ONE_BUDGET_MS) scanEntrySync(e, { eng: true, outputs: true }, mem.live);
    else scanEntry(e, { notify: true }).catch((err) => ctx.logger.warn('scan', '后台扫描失败', err));
    return {
      notes: e.notes,
      eng: clone(e.eng),
      outputs: clone(e.outputs),
      ledger: () => (e.ledger = isStandardProjectDir(p) ? loadProjectLedgerForDetail(p) : null)
    };
  }
  /* 只取项目列表，不扫描工程文件。代价低时就地复核，否则读内存并后台复核。 */
  let listCache = { key: '', list: [], at: 0, ms: 0 };
  function projectList() {
    const root = loadConfig().projectsRoot || '';
    syncRoot(root);
    const k = keyOf(root);
    if (!k) return [];
    const cached = mem.ready ? mem.list : (listCache.key === k ? listCache.list : null);
    if (mem.live && cached && listCache.key === k && (listCache.ms > SYNC_BUDGET_MS || Date.now() - listCache.at < 1000)) {
      if (listCache.ms > SYNC_BUDGET_MS && Date.now() - listCache.at > 5000) { listCache.at = Date.now(); backgroundScan(); }
      return cached.slice();
    }
    const t0 = Date.now();
    const found = ctx.discoverProjects(root, discoverOpts());
    listCache = { key: k, list: found.projects, at: Date.now(), ms: Date.now() - t0 };
    if (mem.live && mem.ready && listSig(found.projects) !== listSig(mem.list)) backgroundScan();
    return found.projects.slice();
  }
  function storedProjects() {
    return mem.list.map((p) => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
  }

  /* 悬浮球「全部项目」：行由内存状态生成，这里只记录上次复核时间。 */
  const ALL_ENG_TTL_MS = 5000;
  const allEng = { at: 0, gen: -1, scanId: 0, seq: 0, job: null };
  const allEngineeringStats = {
    scans: 0, cacheHits: 0, staleHits: 0, bgRefreshes: 0, invalidations: 0,
    yields: 0, lastScanMs: 0, lastRows: 0, cacheRows: 0, cacheAt: 0, scanId: 0, scanning: false
  };
  global.__pstAllEngStats = allEngineeringStats;
  function invalidateAllEngineering() {
    allEng.at = 0;
    allEngineeringStats.invalidations++;
    allEngineeringStats.cacheAt = 0;
    allEngineeringStats.cacheRows = 0;
  }
  /* 已扫描的工程文件路径，只读内存。 */
  function engineeringPaths() {
    const out = [];
    for (const p of mem.list) {
      const e = mem.entries.get(keyOf(p.path));
      for (const r of (e && e.eng) || []) if (r.fullPath) out.push(r.fullPath);
    }
    return out;
  }
  function allEngineeringRows() {
    const nowMs = allEng.at || Date.now();
    const rows = [];
    for (const p of mem.list) {
      const e = mem.entries.get(keyOf(p.path));
      for (const r of (e && e.eng) || []) {
        const mtimeMs = Number(r.mtime) > 0 ? Number(r.mtime) : 0;
        rows.push({
          projectId: p.id, projectCode: p.code, projectName: p.name, projectFullName: p.fullName || '', projectPath: p.path,
          relPath: r.relPath, fileName: r.name, fullPath: r.fullPath, kind: r.kind, mark: r.mark || '',
          displayName: quicknoteCore.engineeringDisplayName(r.name, r.kind),
          mtimeMs, mtimeLabel: mtimeMs > 0 ? quicknoteCore.formatTimeLabel(mtimeMs, nowMs) : ''
        });
      }
    }
    rows.sort((a, b) => (b.mtimeMs - a.mtimeMs) || String(a.fileName || '').localeCompare(String(b.fileName || ''), 'zh-CN'));
    return rows;
  }
  function refreshAllEngineering() {
    if (allEng.job) return allEng.job;
    const scanId = ++allEng.seq, t0 = Date.now();
    allEngineeringStats.scanning = true;
    allEng.job = (async () => {
      await ensureReady({ fresh: true, notify: true });
      allEngineeringStats.yields += mem.list.length + 1;
      Object.assign(allEng, { at: Date.now(), gen: mem.gen, scanId });
      const rows = allEngineeringRows();
      const ms = Math.max(1, allEng.at - t0);
      Object.assign(allEngineeringStats, { scans: allEngineeringStats.scans + 1, lastScanMs: ms, lastRows: rows.length, cacheRows: rows.length, cacheAt: allEng.at, scanId });
      try { ctx.pushQuicknote('quicknote:allEngineeringUpdated', { at: allEng.at, scanId, rowsCount: rows.length }); }
      catch (err) { ctx.logger.warn('scan', '推送全部工程更新失败', err); }
      return { rows, at: allEng.at, scanId, ms };
    })().finally(() => { allEng.job = null; allEngineeringStats.scanning = false; });
    return allEng.job;
  }
  async function queryAllEngineering(force) {
    syncRoot(loadConfig().projectsRoot || '');
    const valid = () => allEng.at && allEng.gen === mem.gen;
    const view = (cached, stale) => ({ ok: true, rows: allEngineeringRows(), cached, stale, scanning: stale || !!allEng.job, scannedAt: allEng.at, scanId: allEng.scanId, ageMs: Date.now() - allEng.at });
    if (!force && valid()) {
      if (Date.now() - allEng.at < ALL_ENG_TTL_MS) { allEngineeringStats.cacheHits++; return view(true, false); }
      allEngineeringStats.staleHits++;
      if (!allEng.job) { allEngineeringStats.bgRefreshes++; refreshAllEngineering().catch((err) => ctx.logger.warn('scan', '后台扫描失败', err)); }
      return view(true, true);
    }
    if (allEng.job) {
      await allEng.job.catch(() => {});
      if (!force && valid()) { allEngineeringStats.cacheHits++; return view(false, false); }
    }
    const r = await refreshAllEngineering();
    return { ok: true, rows: r.rows, cached: false, stale: false, scanning: !!allEng.job, scannedAt: r.at, scanId: r.scanId, scanMs: r.ms, ageMs: Date.now() - r.at };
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

  function withIdentityFlags(row, p) {
    if (p.legacy) row.legacy = true;
    if (p.duplicateCode) { row.duplicateCode = true; row.duplicatePaths = p.duplicatePaths.slice(); }
    return row;
  }

  function buildState(opts) {
    const config = loadConfig();
    const rules = loadRules();
    const now = Date.now();

    if (opts && opts.cached) syncRoot(config.projectsRoot);
    else prepareSyncState(config.projectsRoot);
    // 只组装已经扫描完成的项目
    const projects = mem.list.filter((p) => { const e = mem.entries.get(keyOf(p.path)); return e && e.eng; }).map((p) => Object.assign({}, p));

    // 每个项目扫描工程文件
    const projectIdToInfo = new Map();
    const recentItems = [];
    for (const p of projects) {
      const entry = mem.entries.get(keyOf(p.path));
      const notes = entry.notes;
      const eng = entry.eng;
      p.hasNotes = entry.hasNotes;
      p.notesCount = notes.items.length;
      // 记录产出与结构统计
      p.count = eng.length;
      // 空项目没有工程文件时，用项目文件夹自身的 mtime 参与分组与显示，
      // 否则新建项目会被归到「更早」并显示「—」。
      p.modified = eng.length ? Math.max(...eng.map(e => e.mtime)) : (p.dirMtimeMs || 0);
      p.mtimeLabel = p.modified ? fmtFull(p.modified) : '';
      p.mtimeRel = p.modified ? fmtRelative(p.modified, now) : '';
      projectIdToInfo.set(p.id, { project: p, notes, eng, entry });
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

    // 按修改时间倒序（RC25：恢复纯修改时间排序，重要度不再参与）。
    recentItems.sort((a, b) => b.mtime - a.mtime);

    // 分组
    const groups = [];
    for (const gm of GROUP_META) groups.push({ key: gm.key, title: gm.title, count: 0, items: [] });
    for (const it of recentItems) {
      const gk = groupKey(it.mtime, now);
      it.time = fmtRelative(it.mtime, now);
      it.modified = fmtFull(it.mtime);
      const g = groups.find(x => x.key === gk);
      g.items.push(it);
      g.count++;
    }
    const recent = groups.filter(g => g.items.length > 0);

    // 项目统计（按最后改动倒序）
    const projectList = projects.map(p => {
      const info = projectIdToInfo.get(p.id);
      const eng = info ? info.eng : [];
      const mainCount = eng.filter(e => e.mark === 'main').length;
      const keyCount = eng.filter(e => e.mark === 'key').length;
      // 卡片需要结构三态与占用；三态用浅层扫描，工程占用直接复用已扫描的 eng。
      const structure = info ? info.entry.structure : [];
      const row = {
        id: p.id,
        key: p.key,
        code: p.code,
        date: p.date,
        client: p.client,
        name: p.name,
        fullName: p.fullName,
        path: p.path,
        count: eng.length,
        mainCount,
        keyCount,
        outputs: 0, // 产出数量在详情中计算，列表用工程数为主
        dirs: topLevelDirs(rules).length,
        dirsTotal: structure.length,
        // 卡片「结构 X/8」按标准目录是否存在统计（与详情 tab 的 dirsPresent 同口径）。
        dirsPresent: structure.filter(s => s === 'ok').length,
        dirsMissing: structure.filter(s => s === 'missing').length,
        engSize: formatSize(eng.reduce((s, e) => s + (e.size || 0), 0)),
        modified: p.modified,
        mtimeLabel: p.mtimeLabel,
        mtimeRel: p.mtimeRel,
        hasNotes: p.hasNotes,
        notesCount: p.notesCount
      };
      return withIdentityFlags(row, p);
    });
    projectList.sort((a, b) => b.modified - a.modified);

    // 当前激活项目：优先 config.lastProjectPath，否则最近改动
    let activeId = '';
    if (config.lastProjectPath) {
      const m = projectList.find(pr => path.resolve(pr.path) === path.resolve(config.lastProjectPath));
      if (m) activeId = m.id;
    }
    if (!activeId && !config.noActiveProject && projectList.length) activeId = projectList[0].id;

    const activeProject = projectList.find(pr => pr.id === activeId) || null;

    /* RC39 反馈 G：桌面端「聚焦当前项目」口径 —— 当前聚焦打开工程所属项目优先（悬浮球快照 focusProject），
       否则回退配置/主进程当前激活项目。只读已有快照，不在 buildState 内触发 refresh。 */
    let focusProject = null;
    try {
      const qbBase = ctx.host.quicknoteSnapshot();
      if (qbBase && qbBase.focusProject && qbBase.focusProject.id) {
        const fp = qbBase.focusProject;
        const owner = (fp.path && projectList.find(pr => keyOf(pr.path) === keyOf(fp.path))) || projectList.find(pr => pr.id === fp.id) || null;
        focusProject = owner
          ? { id: owner.id, name: owner.name, path: owner.path }
          : { id: fp.id, name: fp.name || '', path: fp.path || '' };
      }
    } catch (e) { focusProject = null; }

    const stats = {
      totalProjects: projectList.length,
      totalEng: recentItems.length,
      totalMain: recentItems.filter(e => e.mark === 'main').length,
      totalKey: recentItems.filter(e => e.mark === 'key').length,
      totalTest: recentItems.filter(e => e.mark === 'test').length,
      totalSize: formatSize(recentItems.reduce((s, e) => s + e.size, 0))
    };

    return {
      version: APP_VERSION,
      rootExists: !!config.projectsRoot && fs.existsSync(config.projectsRoot),
      root: config.projectsRoot,
      configSource: config.source,
      configSeededFrom: config.seededFrom || '',
      configError: configErrorInfo(),
      demoMigrationError: ctx.host.demoMigrationError(),
      notesGuard: config.projectsRoot ? notesGuard.list().filter(a => isInsideOrEqual(config.projectsRoot, a.projectPath)) : [],
      configPath: config.configPath,
      onboardingCompleted: !!config.onboardingCompleted,
      firstRunCompleted: !!config.onboardingCompleted,
      config: {
        projectsRoot: config.projectsRoot,
        defaultAuthor: config.defaultAuthor,
        lastProjectPath: config.lastProjectPath,
        noActiveProject: !!config.noActiveProject,
        defaultResolution: config.defaultResolution,
        onboardingCompleted: !!config.onboardingCompleted,
        firstRunCompleted: !!config.onboardingCompleted,
        inspectorWidth: config.inspectorWidth,
        wallGroupMode: config.wallGroupMode,
        wallCollapsedMonths: config.wallCollapsedMonths,
        settingsSection: config.settingsSection,
        wallMode: config.wallMode,
        recentView: config.recentView,
        fontScale: config.fontScale,
        density: config.density,
        closeToTray: config.closeToTray,
        globalShortcut: config.globalShortcut,
        trayHintShown: config.trayHintShown,
        quickOpenShortcut: config.quickOpenShortcut,
        namingModeEngineering: config.namingModeEngineering,
        namingModeOutput: config.namingModeOutput,
        updateSource: config.updateSource,
        updateCustomUrl: config.updateCustomUrl,
        ui: config.ui
      },
      desktop: ctx.host.desktopState(),
      ui: Object.assign({}, config.ui, {
        inspectorWidth: config.inspectorWidth,
        wallGroupMode: config.wallGroupMode,
        wallCollapsedMonths: config.wallCollapsedMonths,
        settingsSection: config.settingsSection,
        wallMode: config.wallMode,
        recentView: config.recentView,
        // 兼容旧字段名，同时以 ui.fontSize / ui.density 为准。
        fontScale: config.fontScale,
        density: config.density
      }),
      rulesSchemeName: rules.schemeName,
      rules: {
        sourcePath: rules.sourcePath,
        sourceLabel: ctx.isPackaged ? '安装包内置 rules.json（只读）' : '仓库 app/rules.json（开发模式）',
        schemeName: rules.schemeName,
        version: rules.version,
        folderTemplate: (rules.project && rules.project.folderTemplate) || '{ID}_{DATE}_{CLIENT}_{PROJECT}',
        idPrefix: (rules.project && rules.project.idPrefix) || 'P',
        idDigits: (rules.project && rules.project.idDigits) || 3,
        defaultProjectTypes: (rules.project && rules.project.defaultProjectTypes) || [],
        defaultResolutions: (rules.project && rules.project.defaultResolutions) || ['1080p', '4K', '1080x1920', '2K'],
        folders: rules.folders,
        scanRoots: rules.scanRoots,
        draftFolderName: rules.draftFolderName,
        namingRules: rules.namingRules
      },
      demo: ctx.host.demoInfo(),
      activeId,
      activeProject,
      focusProject,
      projects: projectList,
      hiddenCopies: mem.hidden.slice(),
      recent,
      stats,
      plugins: ctx.host.pluginState(),
      update: ctx.host.updateState()
    };
  }

  /* ------------------------------------------------------------------ */
  /* RC39 Step 4：最近改动页「最近产出」跨项目汇总索引                      */
  /* ------------------------------------------------------------------ */
  /* 首屏快路径只读缓存的项目清单 + 已确认台账（不扫盘），后台用 fs.promises
   * 异步扫描所有项目输出目录并按同口径合并台账，完成后推送 recentOutputs:updated。
   * 缓存按根目录隔离；TTL 过期时先返回旧结果再后台刷新；台账/输出变更主动失效。 */
  const RECENT_OUTPUTS_TTL_MS = 15000;
  // RC39 P2-2：每项目 Top N + 全局 Top M，避免跨项目汇总行数 / IPC / DOM 无上限
  const RECENT_OUTPUTS_PROJECT_LIMIT = recentOutputsCore.RECENT_OUTPUT_PROJECT_LIMIT || 100;
  const RECENT_OUTPUTS_GLOBAL_LIMIT = recentOutputsCore.RECENT_OUTPUT_GLOBAL_LIMIT || 300;
  const recentOutputsIndex = {
    rootKey: '',
    rows: [],
    stats: { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT },
    partial: false,
    scanning: false,
    generatedAt: 0,
    seq: 0,
    promise: null,
    scanRootKey: '',
    rerun: false,
    error: '',
    active: false,
    dirty: false,
    invalidateSeq: 0,
    scanCount: 0,
    pushCount: 0,
    lastScanMs: 0
  };
  let recentOutputsRefreshTimer = null;

  function recentOutputsRootKey(root) {
    try { return root ? path.resolve(String(root)).toLowerCase() : ''; } catch (e) { return String(root || '').toLowerCase(); }
  }

  function recentOutputsSnapshotProjects(root) {
    if (mem.ready && keyOf(root) === mem.rootKey && (mem.live || Date.now() - mem.fullAt < 10000)) return storedProjects();
    try {
      return scanProjects(root, discoverOpts()).map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
    } catch (e) {
      return [];
    }
  }

  function recentOutputPathExistsSync(fullPath, row) {
    if (!fullPath) return false;
    try {
      const st = fs.statSync(fullPath);
      if (row && row.kind === 'sequence') {
        if (!st.isDirectory()) return false;
        if (row.first) {
          try { return fs.statSync(path.join(fullPath, String(row.first))).isFile(); } catch (e) { return false; }
        }
        return true;
      }
      return st.isFile();
    } catch (e) { return false; }
  }

  /* 项目字段 + 跨项目唯一 key：同项目内仍按 recent-outputs-core 的原路径 / 序列身份去重合并。 */
  function decorateRecentOutputRow(row, project) {
    if (!row || !project) return row;
    const originalKey = String(row.key || '');
    row.projId = project.id || '';
    row.projName = project.name || '';
    row.projClient = project.client || '';
    row.projFullName = project.fullName || '';
    row.projPath = project.path || '';
    row.outputKey = originalKey;
    row.key = originalKey;
    row.crossKey = 'proj:' + String(project.id || '').toLowerCase() + '|' + recentOutputsCore.recentOutputRowIdentity(row);
    return row;
  }

  function buildRecentOutputsFastRows(root, config, rules, nowMs) {
    const projects = recentOutputsSnapshotProjects(root);
    const rows = [];
    for (const p of projects) {
      if (!isStandardProjectDir(p.path)) continue;
      try {
        const fold = readLedgerFoldCached(p.path);
        if (!fold) continue;
        const ledgerRows = mergeLedgerIntoOutputs(p.path, [], fold, rules, config, nowMs, { includeMissing: true });
        for (const row of ledgerRows) {
          decorateRecentOutputRow(row, p);
          rows.push(row);
        }
      } catch (e) {}
    }
    return recentOutputsCore.buildRecentOutputsReport(rows, {
      limit: RECENT_OUTPUTS_GLOBAL_LIMIT,
      projectLimit: RECENT_OUTPUTS_PROJECT_LIMIT,
      nowMs,
      pathExists: recentOutputPathExistsSync
    });
  }

  async function scanAllRecentOutputs(root, config, rules) {
    let projects = [];
    syncRoot(root);
    const gen = mem.gen;
    try {
      if (mem.ready && mem.lastFullMs > FRESH_BUDGET_MS) projects = storedProjects();
      else projects = (await ctx.scanClient.run('projects', { root, opts: discoverOpts() })).projects.map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
    } catch (e) { projects = []; }
    const nowMs = Date.now();
    const allRows = [];
    for (const p of projects) {
      if (gen !== mem.gen) break;
      const entry = entryFor(p.path);
      let scanned = [];
      try {
        if (!(entry.recent && mem.lastFullMs > FRESH_BUDGET_MS)) {
          const r = await ctx.scanClient.run('project', { path: p.path, rules, what: { recent: true } });
          if (gen !== mem.gen) break;
          entry.recent = r.recent;
        }
        scanned = clone(entry.recent);
      } catch (e) { scanned = []; }
      let fold = null;
      try { if (isStandardProjectDir(p.path)) fold = entry.ledger = readLedgerFoldCached(p.path); } catch (e) { fold = null; }
      let merged = [];
      try { merged = mergeLedgerIntoOutputs(p.path, scanned, fold, rules, config, nowMs, { includeMissing: true }); }
      catch (e) { merged = scanned; }
      for (const row of merged) {
        // RC39 P2-2：存在性检查延后到截断之后，只对最终保留的行 stat（最多全局上限条）
        if (row.exists === undefined) row.exists = true;
        decorateRecentOutputRow(row, p);
        allRows.push(row);
      }
      // 逐项目让出主线程，避免大根目录扫描阻塞输入 / 页签切换。
      await new Promise(resolve => setImmediate(resolve));
    }
    return recentOutputsCore.buildRecentOutputsReport(allRows, {
      limit: RECENT_OUTPUTS_GLOBAL_LIMIT,
      projectLimit: RECENT_OUTPUTS_PROJECT_LIMIT,
      nowMs,
      pathExists: recentOutputPathExistsSync
    });
  }

  function recentOutputsPayload(partial, scanning) {
    const stats = recentOutputsIndex.stats || {};
    return {
      ok: true,
      rows: recentOutputsIndex.rows,
      partial: !!partial,
      scanning: !!scanning,
      generatedAt: recentOutputsIndex.generatedAt,
      seq: recentOutputsIndex.seq,
      root: recentOutputsIndex.rootKey,
      error: recentOutputsIndex.error || '',
      total: Number(stats.total) || recentOutputsIndex.rows.length,
      capped: !!stats.capped,
      projectCapped: !!stats.projectCapped,
      globalCapped: !!stats.globalCapped,
      perProjectLimit: Number(stats.perProjectLimit) || RECENT_OUTPUTS_PROJECT_LIMIT,
      globalLimit: Number(stats.globalLimit) || RECENT_OUTPUTS_GLOBAL_LIMIT,
      active: !!recentOutputsIndex.active,
      dirty: !!recentOutputsIndex.dirty,
      scanCount: recentOutputsIndex.scanCount || 0,
      pushCount: recentOutputsIndex.pushCount || 0,
      lastScanMs: recentOutputsIndex.lastScanMs || 0
    };
  }

  function emitRecentOutputsUpdated(payload) {
    // RC39 P2-2：仅最近产出视图激活（可见）时才推送行；隐藏/其它页仅保留索引并标 dirty，进入视图时按需刷新
    if (!recentOutputsIndex.active) return;
    try {
      if (ctx.canPush()) {
        recentOutputsIndex.pushCount = (recentOutputsIndex.pushCount || 0) + 1;
        ctx.push('recentOutputs:updated', payload);
      }
    } catch (e) {}
  }

  function kickRecentOutputsRefresh(root, force) {
    const localRootKey = recentOutputsRootKey(root);
    if (recentOutputsIndex.scanRootKey === localRootKey && recentOutputsIndex.promise) {
      recentOutputsIndex.rerun = true; // 合并期间的新变更：当前扫描结束后再扫一次
      return;
    }
    const config = loadConfig();
    const rules = loadRules();
    const mySeq = ++recentOutputsIndex.seq;
    const startInv = recentOutputsIndex.invalidateSeq || 0;
    const startedAt = Date.now();
    recentOutputsIndex.scanRootKey = localRootKey;
    recentOutputsIndex.scanning = true;
    recentOutputsIndex.scanCount = (recentOutputsIndex.scanCount || 0) + 1;
    const p = (async () => {
      let report = { rows: [], stats: { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT } };
      let error = '';
      try {
        if (root && fs.existsSync(root)) report = await scanAllRecentOutputs(root, config, rules);
      } catch (e) { error = String(e && e.message || e); }
      if (recentOutputsIndex.scanRootKey !== localRootKey || recentOutputsIndex.seq !== mySeq) return;
      recentOutputsIndex.rows = report.rows || [];
      recentOutputsIndex.stats = report.stats || recentOutputsIndex.stats;
      recentOutputsIndex.partial = false;
      recentOutputsIndex.scanning = false;
      recentOutputsIndex.generatedAt = Date.now();
      recentOutputsIndex.lastScanMs = recentOutputsIndex.generatedAt - startedAt;
      recentOutputsIndex.error = error;
      // 扫描期间若又发生备注/台账变更：保留 dirty 供下一次按需刷新
      recentOutputsIndex.dirty = (recentOutputsIndex.invalidateSeq || 0) !== startInv;
      emitRecentOutputsUpdated(recentOutputsPayload(false, false));
    })();
    recentOutputsIndex.promise = p;
    p.catch(() => {}).then(() => {
      if (recentOutputsIndex.promise === p) recentOutputsIndex.promise = null;
      if (recentOutputsIndex.scanRootKey === localRootKey && recentOutputsIndex.rerun) {
        recentOutputsIndex.rerun = false;
        if (recentOutputsIndex.active) kickRecentOutputsRefresh(root, false);
        else recentOutputsIndex.dirty = true;
      }
    });
  }

  function resetRecentOutputsIndex(root) {
    recentOutputsIndex.rootKey = root == null ? '' : recentOutputsRootKey(root);
    recentOutputsIndex.rows = [];
    recentOutputsIndex.stats = { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT };
    recentOutputsIndex.partial = false;
    recentOutputsIndex.scanning = false;
    recentOutputsIndex.generatedAt = 0;
    recentOutputsIndex.seq = 0;
    recentOutputsIndex.promise = null;
    recentOutputsIndex.scanRootKey = '';
    recentOutputsIndex.rerun = false;
    recentOutputsIndex.error = '';
    recentOutputsIndex.dirty = false;
    recentOutputsIndex.scanCount = 0;
    recentOutputsIndex.pushCount = 0;
    recentOutputsIndex.lastScanMs = 0;
    clearTimeout(recentOutputsRefreshTimer);
    recentOutputsRefreshTimer = null;
  }

  function scheduleRecentOutputsInvalidate() {
    if (!recentOutputsIndex.rootKey) return;
    recentOutputsIndex.invalidateSeq = (recentOutputsIndex.invalidateSeq || 0) + 1;
    recentOutputsIndex.dirty = true;
    clearTimeout(recentOutputsRefreshTimer);
    recentOutputsRefreshTimer = null;
    // RC39 P2-2：只在最近产出视图激活（窗口可见）时防抖重扫并推送；其它页面只记 dirty，进入视图按需刷新
    if (!recentOutputsIndex.active) return;
    recentOutputsRefreshTimer = setTimeout(() => {
      recentOutputsRefreshTimer = null;
      try {
        if (!recentOutputsIndex.active) return;
        const cfg = loadConfig();
        const root = cfg.projectsRoot || '';
        if (recentOutputsRootKey(root) !== recentOutputsIndex.rootKey) return;
        kickRecentOutputsRefresh(root, false);
      } catch (e) {}
    }, 200);
    if (recentOutputsRefreshTimer && typeof recentOutputsRefreshTimer.unref === 'function') recentOutputsRefreshTimer.unref();
  }

  function getRecentOutputsPayload(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const force = !!o.force;
    const config = loadConfig();
    const root = config.projectsRoot || '';
    const rootKey = recentOutputsRootKey(root);
    if (recentOutputsIndex.rootKey !== rootKey) resetRecentOutputsIndex(rootKey);
    const now = Date.now();
    let rootExists = false;
    try { rootExists = !!root && fs.statSync(root).isDirectory(); } catch (e) { rootExists = false; }
    if (!rootExists) {
      recentOutputsIndex.rows = [];
      recentOutputsIndex.stats = { total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: RECENT_OUTPUTS_PROJECT_LIMIT, globalLimit: RECENT_OUTPUTS_GLOBAL_LIMIT };
      recentOutputsIndex.partial = false;
      recentOutputsIndex.scanning = false;
      recentOutputsIndex.generatedAt = now;
      recentOutputsIndex.error = '';
      recentOutputsIndex.dirty = false;
      return recentOutputsPayload(false, false);
    }
    if (recentOutputsIndex.generatedAt === 0) {
      try {
        const rules = loadRules();
        const fast = buildRecentOutputsFastRows(root, config, rules, now);
        recentOutputsIndex.rows = fast.rows || [];
        recentOutputsIndex.stats = fast.stats || recentOutputsIndex.stats;
        recentOutputsIndex.generatedAt = now;
        recentOutputsIndex.partial = true;
      } catch (e) {
        recentOutputsIndex.rows = [];
        recentOutputsIndex.partial = true;
        recentOutputsIndex.generatedAt = now;
        recentOutputsIndex.error = String(e && e.message || e);
      }
      kickRecentOutputsRefresh(root, true);
      return recentOutputsPayload(true, true);
    }
    const age = now - recentOutputsIndex.generatedAt;
    if (force || recentOutputsIndex.dirty || age >= RECENT_OUTPUTS_TTL_MS) {
      kickRecentOutputsRefresh(root, force);
      return recentOutputsPayload(recentOutputsIndex.partial, true);
    }
    return recentOutputsPayload(recentOutputsIndex.partial, recentOutputsIndex.scanning || !!recentOutputsIndex.promise);
  }

  /* ------------------------------------------------------------------ */
  /* 项目详情                                                            */
  /* ------------------------------------------------------------------ */

  function buildProjectDetail(projectPath, opts) {
    const config = loadConfig();
    const rules = loadRules();
    const now = Date.now();
    if (!projectPath || !fs.existsSync(projectPath)) return null;
    syncRoot(config.projectsRoot);
    const entry = entryFor(projectPath);
    if (!(opts && opts.cached && entry.eng && entry.outputs)) scanEntrySync(entry, { eng: true, outputs: true });

    const dirName = path.basename(projectPath);
    const meta = readJsonSafe(path.join(projectPath, '.project_spec.json'));
    // 身份以项目列表为准，保证重复编号时与列表的 id 一致
    const parsed = mem.list.find((p) => p.key === keyOf(projectPath)) || ctx.identifyProject(projectPath, meta) || { id: '', code: '', key: keyOf(projectPath), date: '', client: '', name: dirName };
    const eng = clone(entry.eng);
    eng.sort((a, b) => b.mtime - a.mtime);
    for (const e of eng) {
      e.time = fmtRelative(e.mtime, now);
      e.modified = fmtFull(e.mtime);
      e.projId = parsed.id;
      e.projName = parsed.name;
      e.projPath = projectPath;
      try {
        const em = ledgerNamingMeta(e.relPath, e.kind, rules);
        e.displayName = em.contentName || e.name;
        e.contentName = em.contentName || '';
        e.version = em.version || '';
      } catch (err) {
        e.displayName = e.name;
        e.contentName = '';
        e.version = '';
      }
    }
    const standard = isStandardProjectDir(projectPath);
    const fold = entry.ledger = standard ? loadProjectLedgerForDetail(projectPath) : null;
    const outputs = mergeLedgerIntoOutputs(projectPath, clone(entry.outputs), fold, rules, config, now);
    outputs.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    // RC39 P0：结构统计改为轻量快照（只 stat 标准目录），递归计数异步补算后经 IPC 推送
    const structureSnap = buildStructureSnapshot(projectPath, rules);
    const structure = structureSnap.structure;
    const structurePending = !!structureSnap.pending;

    const outCats = { DRAFT: 0, REVIEW: 0, FINAL: 0, POSTER: 0 };
    for (const o of outputs) {
      if (o.category === 'CG') { outCats.CG = (outCats.CG || 0) + 1; continue; }
      outCats[o.category] = (outCats[o.category] || 0) + 1;
    }
    if (!outCats.CG) delete outCats.CG;

    const ledgerInfo = standard && fold ? {
      standard: true,
      exists: !!fold.exists,
      file: ledgerCore.LEDGER_FILE,
      truncated: !!fold.truncated,
      warning: fold.truncated ? '台账文件过大，只显示最近的记录（上限 50MB / 20 万行），更早的来源和状态可能缺失' : '',
      issues: fold.issues || null,
      events: (fold.events || []).length,
      items: (fold.items || []).length
    } : { standard: false, exists: false, file: ledgerCore.LEDGER_FILE, truncated: false, warning: '', events: 0, items: 0 };

    const stats = {
      eng: eng.length,
      outputs: outputs.length,
      main: eng.filter(e => e.mark === 'main').length,
      key: eng.filter(e => e.mark === 'key').length,
      test: eng.filter(e => e.mark === 'test').length,
      // dirsOk：目录存在且已有内容（结构页「正常 / 空 / 缺失」语义，保持不变）。
      // 结构仍在统计中（structurePending）时未知 → null，避免用半截数字 / 0 冒充结果。
      dirsOk: structurePending ? null : structure.filter(s => s.status === 'ok').length,
      // dirsPresent：目录存在即计数（详情 tab「结构 X/8」与卡片同口径）。
      dirsPresent: structure.filter(s => s.exists).length,
      dirsTotal: structure.length,
      dirsMissing: structure.filter(s => s.status === 'missing').length,
      engSize: formatSize(eng.reduce((s, e) => s + e.size, 0)),
      outCats
    };

    if (structureSnap.tasks.length) {
      try { ensureStructureRefresh(projectPath, rules, structureSnap.tasks); } catch (e) {}
    }

    return withIdentityFlags({
      id: parsed.id,
      key: parsed.key,
      code: parsed.code,
      date: parsed.date,
      client: parsed.client,
      name: parsed.name,
      fullName: dirName,
      path: projectPath,
      meta,
      hasNotes: entry.hasNotes,
      stats,
      eng,
      outputs,
      structure,
      structurePending,
      structureSeq: ctx.getStructureUpdateSeq(),
      ledger: ledgerInfo
    }, parsed);
  }

  return {
    GROUP_META, buildState, RECENT_OUTPUTS_TTL_MS, RECENT_OUTPUTS_PROJECT_LIMIT,
    RECENT_OUTPUTS_GLOBAL_LIMIT, recentOutputsIndex, recentOutputsRootKey, recentOutputsSnapshotProjects,
    recentOutputPathExistsSync, decorateRecentOutputRow,
    buildRecentOutputsFastRows, scanAllRecentOutputs,
    store: {
      start() { mem.live = true; return ensureReady(); },
      ready: () => mem.ready,
      syncRoot: () => syncRoot(loadConfig().projectsRoot || ''),
      ensureReady, scanAll, backgroundScan, queryState, queryDetail, refreshProject, projectData,
      onLocalWrite, onLocalFilesChange, onExternalChange, queryAllEngineering, invalidateAllEngineering,
      projects: storedProjects, projectList, engineeringPaths,
      entry: (p) => mem.entries.get(keyOf(p)) || null,
      info: () => ({ root: mem.root, ready: mem.ready, gen: mem.gen, scans: mem.scans, lastFullMs: mem.lastFullMs, scanning: !!mem.full, size: mem.entries.size })
    },
    recentOutputsPayload, emitRecentOutputsUpdated, kickRecentOutputsRefresh, resetRecentOutputsIndex,
    scheduleRecentOutputsInvalidate, getRecentOutputsPayload, buildProjectDetail,
  };
}

module.exports = { createStore };
