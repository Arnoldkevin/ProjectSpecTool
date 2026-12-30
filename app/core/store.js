'use strict';
/* 状态组装与对外查询（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const ledgerCore = require('../ledger-core');
const recentOutputsCore = require('../recent-outputs-core');
const { readJsonSafe, formatSize, groupKey, fmtRelative, fmtFull } = require('./util');

function createStore(ctx) {
  const { notesGuard, APP_VERSION, RECENT_OUTPUT_EXTS } = ctx;
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    relPath, isTestMode, testWriteRoot, configErrorInfo, loadConfig, loadRules, parseProjectFolder,
    scanProjects, readNotes, isInsideOrEqual, scanEngineering, useForOutput, categoryForOutput,
    scanOutputs, topLevelDirs, scanStructureStatus, buildStructureSnapshot, ensureStructureRefresh,
    isStandardProjectDir, readLedgerFoldCached, loadProjectLedgerForDetail, ledgerNamingMeta,
    mergeLedgerIntoOutputs,
  } = ctx.lazy;

  let latestProjectsSnapshot = null;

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

    // 每个项目扫描工程文件
    const projectIdToInfo = new Map();
    const recentItems = [];
    for (const p of projects) {
      if (!isTestMode() || (testWriteRoot() && isInsideOrEqual(testWriteRoot(), p.path))) notesGuard.observe(p.path);
      const notes = readNotes(p.path);
      const eng = scanEngineering(p.path, rules, notes.map);
      // 记录产出与结构统计
      p.count = eng.length;
      // 空项目没有工程文件时，用项目文件夹自身的 mtime 参与分组与显示，
      // 否则新建项目会被归到「更早」并显示「—」。
      p.modified = eng.length ? Math.max(...eng.map(e => e.mtime)) : (p.dirMtimeMs || 0);
      p.mtimeLabel = p.modified ? fmtFull(p.modified) : '';
      p.mtimeRel = p.modified ? fmtRelative(p.modified, now) : '';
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
      const structure = scanStructureStatus(p.path, rules);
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
    });
    projectList.sort((a, b) => b.modified - a.modified);

    // RC39 Step 4：最近产出首屏快路径复用本次扫描的项目清单（10 秒内有效），避免切换视图时再次同步扫根目录。
    latestProjectsSnapshot = {
      root: config.projectsRoot || '',
      at: Date.now(),
      projects: projectList.map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }))
    };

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
        const owner = projectList.find(pr => pr.id === fp.id) || null;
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
    const snap = latestProjectsSnapshot;
    if (snap && recentOutputsRootKey(snap.root) === recentOutputsRootKey(root) && Date.now() - snap.at < 10000) {
      return snap.projects.slice();
    }
    try {
      return scanProjects(root).map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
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

  async function recentOutputPathExistsAsync(row) {
    if (!row || !row.fullPath) return false;
    try {
      const st = await fs.promises.stat(row.fullPath);
      if (row.kind === 'sequence') {
        if (!st.isDirectory()) return false;
        if (row.first) {
          try { return (await fs.promises.stat(path.join(row.fullPath, String(row.first)))).isFile(); } catch (e) { return false; }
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

  async function walkRecentMediaAsync(dir, projectPath, rows) {
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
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
      const stats = await Promise.all(media.map(async full => {
        try {
          const st = await fs.promises.stat(full);
          if (!st || !st.isFile()) return null;
          return { full, name: path.basename(full), size: st.size, mtimeMs: st.mtimeMs };
        } catch (e) { return null; }
      }));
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
    for (const sub of subdirs) await walkRecentMediaAsync(sub, projectPath, rows);
  }

  async function scanRecentOutputsAsync(projectPath) {
    const roots = [
      path.join(projectPath, '06_EXPORT输出成片'),
      path.join(projectPath, '03_AE合成工程', '06_AE渲染输出')
    ];
    const rows = [];
    for (const r of roots) {
      let st = null;
      try { st = await fs.promises.stat(r); } catch (e) { st = null; }
      if (!st || !st.isDirectory()) continue;
      await walkRecentMediaAsync(r, projectPath, rows);
    }
    return rows;
  }

  async function scanAllRecentOutputs(root, config, rules) {
    let projects = [];
    try {
      projects = scanProjects(root).map(p => ({ id: p.id, date: p.date, client: p.client, name: p.name, fullName: p.fullName, path: p.path }));
    } catch (e) { projects = []; }
    const nowMs = Date.now();
    const allRows = [];
    for (const p of projects) {
      let scanned = [];
      try { scanned = await scanRecentOutputsAsync(p.path); } catch (e) { scanned = []; }
      let fold = null;
      try { if (isStandardProjectDir(p.path)) fold = readLedgerFoldCached(p.path); } catch (e) { fold = null; }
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

  function buildProjectDetail(projectPath) {
    const config = loadConfig();
    const rules = loadRules();
    const now = Date.now();
    if (!projectPath || !fs.existsSync(projectPath)) return null;

    const dirName = path.basename(projectPath);
    const parsed = parseProjectFolder(dirName) || { id: '', date: '', client: '', name: dirName };
    const meta = readJsonSafe(path.join(projectPath, '.project_spec.json'));
    const notes = readNotes(projectPath);
    const eng = scanEngineering(projectPath, rules, notes.map);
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
    const fold = standard ? loadProjectLedgerForDetail(projectPath) : null;
    const outputs = mergeLedgerIntoOutputs(projectPath, scanOutputs(projectPath, rules), fold, rules, config, now);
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
      warning: fold.truncated ? '台账文件过大，仅读取前 5MB / 前 5000 行' : '',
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
      structure,
      structurePending,
      structureSeq: ctx.getStructureUpdateSeq(),
      ledger: ledgerInfo
    };
  }

  return {
    GROUP_META, buildState, RECENT_OUTPUTS_TTL_MS, RECENT_OUTPUTS_PROJECT_LIMIT,
    RECENT_OUTPUTS_GLOBAL_LIMIT, recentOutputsIndex, recentOutputsRootKey, recentOutputsSnapshotProjects,
    recentOutputPathExistsSync, recentOutputPathExistsAsync, decorateRecentOutputRow,
    buildRecentOutputsFastRows, walkRecentMediaAsync, scanRecentOutputsAsync, scanAllRecentOutputs,
    recentOutputsPayload, emitRecentOutputsUpdated, kickRecentOutputsRefresh, resetRecentOutputsIndex,
    scheduleRecentOutputsInvalidate, getRecentOutputsPayload, buildProjectDetail,
  };
}

module.exports = { createStore };
