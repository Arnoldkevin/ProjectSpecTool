'use strict';
/* 扫描门面与详情页结构统计。扫描实现在 scan-core.js。 */
const fs = require('fs');
const path = require('path');
const scanCore = require('./scan-core');
const { formatSize } = require('./util');

const SHARED = ['EXCLUDE_RE', 'kindForExt', 'scanEngineering', 'walk', 'parseNotesData', 'MEDIA_EXTS', 'IMAGE_EXTS',
  'OUTPUT_EXTS', 'RECENT_OUTPUT_AUDIO_EXTS', 'RECENT_OUTPUT_EXTS', 'useForOutput', 'categoryForOutput', 'scanOutputs',
  'walkMedia', 'countFiles', 'scanStructure', 'scanStructureStatus', 'scanRecentOutputs'];

function createScanner(ctx) {
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const { topLevelDirs } = ctx.lazy;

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

  /* 递归计数交给扫描工作线程，口径与 countFiles 相同。 */
  function countFilesAsync(dir) {
    return ctx.scanClient.run('count', { dir });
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

  const api = {
    STRUCTURE_COUNT_TTL_MS, structureCountCache, structureJobs,
    structureRerun, structureRetryCounts, structureStatSig, structureCountEntry, structureMissingEntry,
    structurePendingEntry, buildStructureSnapshot, countFilesAsync, invalidateStructureCounts,
    pushStructureUpdate, ensureStructureRefresh,
    getStructureUpdateSeq: () => structureUpdateSeq,
  };
  for (const k of SHARED) api[k] = scanCore[k];
  return api;
}

module.exports = { createScanner };
