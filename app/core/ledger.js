'use strict';
/* 台账缓存、确认、合并与关联（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const namingCore = require('../naming-core');
const ledgerCore = require('../ledger-core');
const { formatSize, fmtFull } = require('./util');

function createLedger(ctx) {
  const { logger, MEDIA_EXTS, IMAGE_EXTS, OUTPUT_EXTS } = ctx;
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    outputNoteKeyNorm, outputNoteRelKey, isInsideOrEqual, ledgerFilePath, noteLocalWrite, useForOutput,
    categoryForOutput, scheduleRecentOutputsInvalidate,
  } = ctx.lazy;

  /* ------------------------------------------------------------------ */
  /* 产出关联 / 台账 2A（<项目根>/.project_ledger.ndjson）                 */
  /* 仅在项目详情读取折叠；列表 / 最近改动 / 速记 / 托盘不读台账。            */
  /* ------------------------------------------------------------------ */

  const LEDGER_ENGINEERING_EXTS = ['.aep', '.aepx', '.c4d', '.blend', '.prproj'];
  const ledgerFoldCache = new Map();

  function isStandardProjectDir(projectPath) {
    try {
      if (!projectPath) return false;
      if (fs.existsSync(path.join(projectPath, '.project_spec.json'))) return true;
      return /^P\d+_\d{8}_/.test(path.basename(projectPath));
    } catch (e) { return false; }
  }

  function invalidateLedgerCache(projectPath) {
    try {
      const prefix = path.resolve(ledgerFilePath(projectPath)).toLowerCase() + '|';
      for (const k of Array.from(ledgerFoldCache.keys())) {
        if (k.indexOf(prefix) === 0) ledgerFoldCache.delete(k);
      }
    } catch (e) {}
    scheduleRecentOutputsInvalidate();
  }

  /* 主进程缓存：按 (台账路径, mtimeMs, size) 缓存折叠结果。 */
  function readLedgerFoldCached(projectPath) {
    let p = '';
    let st = null;
    try {
      p = ledgerFilePath(projectPath);
      st = fs.statSync(p);
    } catch (e) { st = null; }
    if (!st || !st.isFile()) return ledgerCore.readLedger(projectPath);
    const key = ledgerCore.ledgerCacheKey(p, { mtimeMs: st.mtimeMs, size: st.size });
    const hit = ledgerFoldCache.get(key);
    if (hit) return hit;
    const res = ledgerCore.readLedger(projectPath);
    const prefix = path.resolve(p).toLowerCase() + '|';
    for (const k of Array.from(ledgerFoldCache.keys())) {
      if (k.indexOf(prefix) === 0) ledgerFoldCache.delete(k);
    }
    ledgerFoldCache.set(key, res);
    if (ledgerFoldCache.size > 64) {
      const oldest = ledgerFoldCache.keys().next().value;
      if (oldest !== undefined) ledgerFoldCache.delete(oldest);
    }
    return res;
  }

  /* 读取折叠后的台账；同时把已落盘的 pending 输出确认一次（append update，幂等）。
   * 不可写项目根：写盘失败保持 pending（不显示、不猜测），不影响详情加载。 */
  function loadProjectLedgerForDetail(projectPath) {
    let fold = readLedgerFoldCached(projectPath);
    const pending = (fold.items || []).filter(it => it.type === 'output' && it.state === 'pending');
    if (!pending.length) return fold;
    const updates = [];
    const now = Date.now();
    for (const ev of pending) {
      let matched = null;
      try { matched = ledgerCore.matchPendingOutput(projectPath, ev); } catch (e) { matched = null; }
      if (!matched) continue;
      try {
        const upd = ledgerCore.buildUpdateEvent({
          host: 'desktop', at: now, targetId: ev.id,
          patch: { state: 'confirmed', produced: matched.produced }
        });
        if (upd) updates.push(upd);
      } catch (e) {}
    }
    if (!updates.length) return fold;
    try {
      ledgerCore.appendEvents(projectPath, updates);
      noteLocalWrite(projectPath);
      invalidateLedgerCache(projectPath);
      fold = readLedgerFoldCached(projectPath);
    } catch (e) {
      // 只读 / 不可写：保持 pending
      logger.warn('ledger', '确认待渲染产出失败', e);
    }
    return fold;
  }

  function ledgerKindForRelPath(relPath) {
    const ext = path.extname(String(relPath || '')).toLowerCase();
    if (ext === '.aep' || ext === '.aepx') return 'AE';
    if (ext === '.c4d') return 'C4D';
    if (ext === '.blend') return 'BL';
    if (ext === '.prproj') return 'PR';
    return '';
  }

  /* 从工程相对路径推算 内容名 / 版本标签（与三端插件 parse_version_label 同口径）。 */
  function ledgerNamingMeta(relPath, kind, rules) {
    const relWin = String(relPath || '').replace(/\//g, '\\').replace(/^\\+/, '');
    const fileName = relWin.split('\\').pop() || '';
    const dot = fileName.lastIndexOf('.');
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
    const k = String(kind || '').trim().toUpperCase();
    let contentName = '';
    if (k === 'AE' || k === 'C4D' || k === 'BL') {
      const tag = k === 'AE' ? 'AE' : 'CG';
      const m = stem.match(new RegExp('^.+?_' + tag + '_(.+?)_(?:VF|V\\d{2}(?:_\\d{2})?)(?:_.*)?$', 'i'));
      if (m && m[1].trim()) contentName = m[1];
    }
    let simpleParsed = null;
    try { simpleParsed = namingCore.parseSimpleName(stem); } catch (e) { simpleParsed = null; }
    if (!contentName && simpleParsed && simpleParsed.content) contentName = simpleParsed.content;
    if (!contentName) contentName = stem.replace(/_V\d+(?:_\d+)?.*$/i, '');
    const draftName = (rules && rules.draftFolderName) || '00_测试草稿';
    let version = '';
    if (draftName && relWin.indexOf(draftName) >= 0) version = '测试草稿';
    else {
      const mv = fileName.match(/_V(\d{2})(?:_(\d{2}))?(?=[_.])/i);
      if (mv) version = 'V' + mv[1] + (mv[2] ? '_' + mv[2] : '');
      else if (/[_\-]VF(?=[_.])/i.test(fileName)) version = 'VF';
      else if (simpleParsed) version = '简洁';
      else version = '已保存';
    }
    return { fileName, contentName: contentName || '', version: version || '', kind: k };
  }

  /* 台账 source → 界面展示字段（先按项目根重新校验路径，再 stat / realpath 防越界）。 */
  function buildSourceDisplay(projectPath, item, rules) {
    const src = item && item.source;
    if (!src) return null;
    const rel = ledgerCore.validateRelPath(src.relPath) || '';
    let exists = false;
    let fullPath = '';
    if (rel) {
      const full = ledgerCore.resolveInsideProject(projectPath, rel);
      if (full) {
        try {
          const st = fs.statSync(full);
          if (st.isFile() && ledgerCore.realpathInside(projectPath, full, false)) {
            exists = true;
            fullPath = full;
          }
        } catch (e) {}
      }
    }
    const kind = src.kind || ledgerKindForRelPath(rel);
    let meta = { contentName: '', version: '' };
    try { meta = ledgerNamingMeta(rel || src.relPath, kind, rules); } catch (e) {}
    const displayName = String(src.contentName || meta.contentName || (rel ? rel.split('/').pop() : '')).slice(0, 200);
    const version = String(src.version || meta.version || '').slice(0, 60);
    return {
      displayName,
      version,
      kind,
      kindLabel: { AE: 'After Effects', PR: 'Premiere Pro', C4D: 'Cinema 4D', BL: 'Blender' }[kind] || kind,
      host: item.host || '',
      hostLabel: ledgerCore.hostLabel(item.host),
      action: item.action || '',
      actionLabel: ledgerCore.actionLabel(item.action),
      relPath: rel || String(src.relPath || ''),
      exists,
      fullPath,
      linkedBy: item.linkedBy || ''
    };
  }

  /* RC39 反馈 P3-5：序列缺少 first 元数据时，若目录内存在可识别的帧文件则推断首帧（优先匹配 prefix，未给 prefix 时只取图片/视频扩展名）。 */
  function inferSequenceFirstFrame(dirFull, prefixRaw) {
    try {
      let dst = null;
      try { dst = fs.statSync(dirFull); } catch (e) { return ''; }
      if (!dst || !dst.isDirectory()) return '';
      const prefixLower = String(prefixRaw || '').trim().toLowerCase();
      let ents = [];
      try { ents = fs.readdirSync(dirFull, { withFileTypes: true }); } catch (e) { return ''; }
      const hits = [];
      for (const ent of ents) {
        if (!ent.name) continue;
        if (prefixLower && ent.name.toLowerCase().indexOf(prefixLower) !== 0) continue;
        if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
        if (!prefixLower) {
          const ext = path.extname(ent.name).toLowerCase();
          if (!IMAGE_EXTS.includes(ext) && !MEDIA_EXTS.includes(ext)) continue;
        }
        hits.push(ent.name);
      }
      if (!hits.length) return '';
      hits.sort((a, b) => ledgerCore.compareFrameNames(a, b));
      return hits[0] || '';
    } catch (e) { return ''; }
  }

  function applyLedgerOutputFields(o, item, projectPath, rules) {
    o.ledgerId = item.id;
    o.ledgerState = item.state || 'confirmed';
    o.ledgerKind = item.produced && item.produced.kind ? item.produced.kind : 'file';
    o.host = item.host || '';
    o.action = item.action || '';
    o.actionLabel = ledgerCore.actionLabel(item.action);
    o.status = item.status || '';
    o.linkedBy = item.linkedBy || '';
    o.source = buildSourceDisplay(projectPath, item, rules);
    const ledgerNote = String(item.note || '');
    if (ledgerNote) o.note = ledgerNote;
  }

  /* 从磁盘扫描台账序列的实际帧（存在性 / 帧数 / 总大小 / 首末帧 / 最大 mtime / 统一扩展名）。 */
  function scanLedgerSequenceOnDisk(projectPath, produced) {
    const dirRel = ledgerCore.validateRelPath(produced && produced.dir);
    if (!dirRel) return null;
    const dirFull = ledgerCore.resolveInsideProject(projectPath, dirRel);
    if (!dirFull) return null;
    let dst = null;
    try { dst = fs.statSync(dirFull); } catch (e) { return null; }
    if (!dst.isDirectory()) return null;
    if (!ledgerCore.realpathInside(projectPath, dirFull, false)) return null;
    const prefixLower = String((produced && produced.prefix) || '').toLowerCase();
    if (!prefixLower) return null;
    let ents = [];
    try { ents = fs.readdirSync(dirFull, { withFileTypes: true }); } catch (e) { return null; }
    const hits = [];
    for (const ent of ents) {
      if (!ent.name || ent.name.toLowerCase().indexOf(prefixLower) !== 0) continue;
      if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
      const full = path.join(dirFull, ent.name);
      let st = null;
      try { st = fs.statSync(full); } catch (e) { continue; }
      if (!st.isFile()) continue;
      if (!ledgerCore.realpathInside(projectPath, full, false)) continue;
      hits.push({ name: ent.name, size: st.size, mtimeMs: st.mtimeMs });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => ledgerCore.compareFrameNames(a.name, b.name));
    let size = 0;
    let maxMtime = 0;
    const exts = [];
    for (const h of hits) {
      size += h.size;
      if (h.mtimeMs > maxMtime) maxMtime = h.mtimeMs;
      exts.push(ledgerCore.extFromPath(h.name));
    }
    let ext = '';
    if (exts[0] && exts.every(x => x === exts[0])) ext = exts[0];
    return {
      dirRel,
      dirFull,
      frameCount: hits.length,
      size,
      mtimeMs: maxMtime,
      ext,
      first: hits[0].name,
      last: hits[hits.length - 1].name,
      firstMtimeMs: Number(hits[0].mtimeMs) || 0,
      firstSize: Number(hits[0].size) || 0
    };
  }

  /* 扫描项目外绝对序列目录的实际帧（原生渲染输出在项目外时使用；不做项目内 realpath 限制）。 */
  function scanExternalSequenceOnDisk(absDirRaw, prefixRaw) {
    const absDir = ledgerCore.normalizeAbsPath(absDirRaw);
    if (!absDir) return null;
    const dirFull = path.resolve(absDir);
    let dst = null;
    try { dst = fs.statSync(dirFull); } catch (e) { return null; }
    if (!dst.isDirectory()) return null;
    const prefixLower = String(prefixRaw || '').toLowerCase();
    if (!prefixLower) return null;
    let ents = [];
    try { ents = fs.readdirSync(dirFull, { withFileTypes: true }); } catch (e) { return null; }
    const hits = [];
    for (const ent of ents) {
      if (!ent.name || ent.name.toLowerCase().indexOf(prefixLower) !== 0) continue;
      if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
      const full = path.join(dirFull, ent.name);
      let st = null;
      try { st = fs.statSync(full); } catch (e) { continue; }
      if (!st.isFile()) continue;
      hits.push({ name: ent.name, size: st.size, mtimeMs: st.mtimeMs });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => ledgerCore.compareFrameNames(a.name, b.name));
    let size = 0;
    let maxMtime = 0;
    const exts = [];
    for (const h of hits) {
      size += h.size;
      if (h.mtimeMs > maxMtime) maxMtime = h.mtimeMs;
      exts.push(ledgerCore.extFromPath(h.name));
    }
    let ext = '';
    if (exts[0] && exts.every(x => x === exts[0])) ext = exts[0];
    return {
      dirFull,
      frameCount: hits.length,
      size,
      mtimeMs: maxMtime,
      ext,
      first: hits[0].name,
      last: hits[hits.length - 1].name,
      firstMtimeMs: Number(hits[0].mtimeMs) || 0,
      firstSize: Number(hits[0].size) || 0
    };
  }

  /* 合并扫描产出与台账：已确认的 ledger output 匹配扫描行；序列归并为整行；
   * 台账独有且文件/帧仍在的已确认输出补成 ledger:<id> 行；pending 不显示。 */
  function mergeLedgerIntoOutputs(projectPath, scanned, fold, rules, config, now, opts) {
    const includeMissing = !!(opts && opts.includeMissing);
    const outputs = Array.isArray(scanned) ? scanned.slice() : [];
    const notesRoot = config.projectsRoot || '';
    const configNoteMap = new Map();
    for (const k of Object.keys(config.outputNotes || {})) {
      const nk = outputNoteKeyNorm(k);
      if (nk) configNoteMap.set(nk, String(config.outputNotes[k] || '').slice(0, 500));
    }
    const outsideProjectOf = (full) => {
      try { return !isInsideOrEqual(projectPath, full); } catch (e) { return true; }
    };
    for (const o of outputs) {
      o.date = fmtFull(o.mtime);
      const relNoteKey = outputNoteRelKey(notesRoot, o.fullPath);
      o.note = relNoteKey ? (configNoteMap.get(outputNoteKeyNorm(relNoteKey)) || '') : '';
      // RC39 P2-2：扫描阶段折叠出的序列行保留 kind:'sequence'（其余行仍按文件行归一）
      o.kind = String(o.kind || '').toLowerCase() === 'sequence' ? 'sequence' : 'file';
      o.source = null;
      o.status = '';
      o.ledgerId = '';
      o.ledgerState = '';
      o.ledgerKind = 'file';
      o.linkedBy = '';
      o.host = '';
      o.action = '';
      o.actionLabel = '';
      o.external = false;
      o.outsideProject = false;
    }
    if (!fold) return outputs; // 非标准项目 / 不读台账：不显示来源

    const items = fold.items || [];
    const confirmedAll = items.filter(it => it && it.type === 'output' && it.state === 'confirmed');
    // 同一产出身份可能被重复确认（同文件路径或同序列目录+前缀，例如模板覆盖写回同一文件）：
    // 合并前按身份去重，只保留台账折叠顺序中的最后一条，避免扫描行与旧 ledger 行同时出现或来源冲突。
    const latestByIdentity = new Map();
    for (const it of confirmedAll) {
      const p = it.produced;
      if (!p) continue;
      let identity = '';
      if (p.external) {
        if (p.kind === 'file') {
          const abs = ledgerCore.normalizeAbsPath(p.absPath);
          if (!abs) continue;
          identity = 'extfile|' + abs.toLowerCase();
        } else if (p.kind === 'sequence') {
          const absDir = ledgerCore.normalizeAbsPath(p.absDir);
          if (!absDir || !ledgerCore.isSafePrefix(p.prefix)) continue;
          identity = 'extseq|' + absDir.toLowerCase() + '|' + String(p.prefix).toLowerCase();
        } else {
          continue;
        }
      } else if (p.kind === 'file') {
        const rel = ledgerCore.validateRelPath(p.relPath);
        if (!rel) continue;
        identity = 'file|' + rel.toLowerCase();
      } else if (p.kind === 'sequence') {
        const dir = ledgerCore.validateRelPath(p.dir);
        if (!dir || !ledgerCore.isSafePrefix(p.prefix)) continue;
        identity = 'seq|' + dir.toLowerCase() + '|' + String(p.prefix).toLowerCase();
      } else {
        continue;
      }
      if (latestByIdentity.has(identity)) latestByIdentity.delete(identity);
      latestByIdentity.set(identity, it);
    }
    const confirmed = Array.from(latestByIdentity.values());
    const fileItems = new Map();
    const extFileItems = new Map();
    const seqItems = [];
    const extSeqItems = [];
    for (const it of confirmed) {
      const p = it.produced;
      if (!p) continue;
      if (p.external) {
        if (p.kind === 'file') {
          const abs = ledgerCore.normalizeAbsPath(p.absPath);
          if (!abs) continue;
          extFileItems.set(abs.toLowerCase(), { item: it, abs });
        } else if (p.kind === 'sequence') {
          const absDir = ledgerCore.normalizeAbsPath(p.absDir);
          if (!absDir || !ledgerCore.isSafePrefix(p.prefix)) continue;
          extSeqItems.push({ item: it, absDir, prefixLower: String(p.prefix).toLowerCase() });
        }
        continue;
      }
      if (p.kind === 'file') {
        const rel = ledgerCore.validateRelPath(p.relPath);
        if (!rel) continue;
        fileItems.set(rel.toLowerCase(), it);
      } else if (p.kind === 'sequence') {
        const dir = ledgerCore.validateRelPath(p.dir);
        if (!dir || !ledgerCore.isSafePrefix(p.prefix)) continue;
        seqItems.push({ item: it, dirLower: dir.toLowerCase(), prefixLower: String(p.prefix).toLowerCase() });
      }
    }

    const kept = [];
    const matchedIds = new Set();
    for (const o of outputs) {
      const relL = String(o.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      const inSeq = seqItems.some(sq => {
        if (relL.indexOf(sq.dirLower + '/') !== 0) return false;
        const rest = relL.slice(sq.dirLower.length + 1);
        return !!rest && rest.indexOf('/') < 0 && rest.indexOf(sq.prefixLower) === 0;
      });
      if (inSeq) continue; // 属于台账序列：由整行表示
      const it = fileItems.get(relL);
      if (it) {
        applyLedgerOutputFields(o, it, projectPath, rules);
        matchedIds.add(it.id);
      }
      kept.push(o);
    }

    const ledgerRows = [];
    for (const it of confirmed) {
      const p = it.produced;
      if (!p) continue;
      if (p.kind === 'file') {
        if (matchedIds.has(it.id)) continue;
        let rel = '';
        let full = null;
        let external = false;
        if (p.external) {
          const abs = ledgerCore.normalizeAbsPath(p.absPath);
          if (!abs) continue;
          full = path.resolve(abs);
          external = true;
        } else {
          rel = ledgerCore.validateRelPath(p.relPath);
          if (!rel) continue;
          full = ledgerCore.resolveInsideProject(projectPath, rel);
          if (!full) continue;
        }
        const baseName = path.basename(external ? full : rel);
        const relWin = external ? '' : rel.replace(/\//g, '\\');
        let st = null;
        try { st = fs.statSync(full); } catch (e) { st = null; }
        const fileMissing = !st || !st.isFile();
        if (fileMissing && !includeMissing) continue; // 2A：缺失文件不列出（悬浮球最近产出可保留置灰）
        if (!fileMissing && !external && !ledgerCore.realpathInside(projectPath, full, false)) continue;
        const rowMtime = fileMissing ? Math.max(0, Number(p.mtimeMs) || 0) : st.mtimeMs;
        const rowSize = fileMissing ? 0 : st.size;
        const categoryPath = external ? full : rel;
        const row = {
          key: 'ledger:' + it.id,
          name: baseName,
          fullPath: full,
          relPath: external ? full : relWin,
          relDir: external ? path.dirname(full) : path.dirname(relWin),
          ext: String(p.ext || ledgerCore.extFromPath(baseName) || '').toUpperCase(),
          category: categoryForOutput(categoryPath),
          use: useForOutput(categoryPath),
          size: rowSize,
          sizeLabel: formatSize(rowSize),
          mtime: rowMtime,
          date: rowMtime > 0 ? fmtFull(rowMtime) : '',
          kind: 'file',
          note: '',
          external,
          outsideProject: external ? outsideProjectOf(full) : false
        };
        if (!external) {
          const relNoteKey = outputNoteRelKey(notesRoot, full);
          if (relNoteKey) row.note = configNoteMap.get(outputNoteKeyNorm(relNoteKey)) || '';
        }
        applyLedgerOutputFields(row, it, projectPath, rules);
        ledgerRows.push(row);
      } else if (p.kind === 'sequence') {
        const external = !!p.external;
        let info = null;
        let dirFull = null;
        let dirRel = '';
        let absDir = '';
        if (external) {
          absDir = ledgerCore.normalizeAbsPath(p.absDir) || '';
          if (!absDir) continue;
          dirFull = path.resolve(absDir);
          info = scanExternalSequenceOnDisk(absDir, p.prefix);
        } else {
          dirRel = ledgerCore.validateRelPath(p.dir) || '';
          if (!dirRel) continue;
          dirFull = ledgerCore.resolveInsideProject(projectPath, dirRel);
          if (!dirFull) continue;
          info = scanLedgerSequenceOnDisk(projectPath, p);
        }
        const seqName = p.prefix + '<帧号>';
        const seqFullPath = info ? (external ? info.dirFull : info.dirFull) : dirFull;
        const seqMtime = info ? info.mtimeMs : Math.max(0, Number(p.mtimeMs) || 0);
        const seqSize = info ? info.size : Math.max(0, Number(p.size) || 0);
        const seqExt = info && info.ext ? info.ext : (p.ext ? String(p.ext) : '');
        const seqFrameCount = info ? info.frameCount : Math.max(0, Number(p.frameCount) || 0);
        const seqFirst = info ? info.first : String(p.first || '');
        const seqLast = info ? info.last : String(p.last || '');
        let row = null;
        if (info) {
          const dirWin = external ? '' : dirRel.replace(/\//g, '\\');
          row = {
            key: 'ledger:' + it.id,
            name: seqName,
            fullPath: seqFullPath,
            relPath: external ? '' : (dirWin + '\\' + seqName),
            relDir: external ? dirFull : dirWin,
            ext: seqExt ? seqExt.toUpperCase() : '',
            category: 'CG',
            use: external ? '' : useForOutput(dirRel + '/'),
            size: seqSize,
            sizeLabel: formatSize(seqSize),
            mtime: seqMtime,
            date: fmtFull(seqMtime),
            kind: 'sequence',
            frameCount: seqFrameCount,
            first: seqFirst,
            last: seqLast,
            prefix: p.prefix,
            firstMtimeMs: info ? (Number(info.firstMtimeMs) || 0) : 0,
            firstSize: info ? (Number(info.firstSize) || 0) : 0,
            note: '',
            external,
            outsideProject: external ? outsideProjectOf(dirFull) : false
          };
        } else if (includeMissing) {
          row = {
            key: 'ledger:' + it.id,
            name: seqName,
            fullPath: dirFull,
            relPath: external ? '' : (dirRel.replace(/\//g, '\\') + '\\' + seqName),
            relDir: external ? dirFull : dirRel.replace(/\//g, '\\'),
            ext: seqExt ? seqExt.toUpperCase() : '',
            category: 'CG',
            use: external ? '' : useForOutput(dirRel + '/'),
            size: seqSize,
            sizeLabel: formatSize(seqSize),
            mtime: seqMtime,
            date: seqMtime > 0 ? fmtFull(seqMtime) : '',
            kind: 'sequence',
            frameCount: seqFrameCount,
            first: seqFirst,
            last: seqLast,
            prefix: p.prefix,
            firstMtimeMs: 0,
            firstSize: 0,
            note: '',
            external,
            outsideProject: external ? outsideProjectOf(dirFull) : false
          };
        }
        if (!row) continue; // 2A：序列帧缺失不列出（悬浮球最近产出可保留置灰）
        applyLedgerOutputFields(row, it, projectPath, rules);
        ledgerRows.push(row);
      } else if (p.external && p.kind) {
        continue;
      }
    }
    return kept.concat(ledgerRows);
  }

  /* ------------------------------------------------------------------ */
  /* 台账 IPC 解析辅助（linkOutput / setOutputStatus / saveOutputNote）   */
  /* ------------------------------------------------------------------ */

  function ledgerOutputItemById(fold, id) {
    if (!fold || !id) return null;
    for (const it of (fold.items || [])) {
      if (it && it.type === 'output' && it.id === id) return it;
    }
    return null;
  }

  function matchLedgerOutputByRel(fold, relLower) {
    if (!fold || !relLower) return null;
    const items = fold.items || [];
    // 与 mergeLedgerIntoOutputs 展示口径一致：同路径 / 同序列重复确认时取折叠顺序中
    // 最后一条匹配的 confirmed；仅存在 pending 时仍返回 pending，供调用方拒绝未确认记录。
    let pendingMatch = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (!it || it.type !== 'output' || !it.produced) continue;
      const p = it.produced;
      let matched = false;
      if (p.kind === 'file') {
        const r = ledgerCore.validateRelPath(p.relPath);
        matched = !!(r && r.toLowerCase() === relLower);
      } else if (p.kind === 'sequence') {
        const dirRel = ledgerCore.validateRelPath(p.dir);
        if (!dirRel) continue;
        const dl = dirRel.toLowerCase();
        if (relLower.indexOf(dl + '/') === 0) {
          const rest = relLower.slice(dl.length + 1);
          const prefixLower = String(p.prefix || '').toLowerCase();
          matched = !!(rest && rest.indexOf('/') < 0 && prefixLower && rest.indexOf(prefixLower) === 0);
        }
      }
      if (!matched) continue;
      if (it.state === 'confirmed') return it;
      if (!pendingMatch) pendingMatch = it;
    }
    return pendingMatch;
  }

  /* 纯扫描产出（无台账事件）：真实文件、位于项目内。 */
  function outputScanProduced(projectPath, full) {
    let st = null;
    try { st = fs.statSync(full); } catch (e) { return null; }
    if (!st.isFile() || st.size <= 0) return null;
    if (!ledgerCore.realpathInside(projectPath, full, false)) return null;
    const relWin = path.relative(path.resolve(projectPath), path.resolve(full));
    if (!relWin || relWin === '..' || relWin.startsWith('..' + path.sep) || path.isAbsolute(relWin)) return null;
    const rel = ledgerCore.validateRelPath(relWin.replace(/\\/g, '/'));
    if (!rel) return null;
    const produced = ledgerCore.buildProducedFile(rel, { size: st.size, mtimeMs: st.mtimeMs });
    if (!produced) return null;
    return { rel, produced };
  }

  /* 解析 IPC 目标产出：ledgerId / outputKey（ledger:<id> 或绝对路径）/ outputRelPath。
   * 返回 { ok, kind:'ledger', item } 或 { ok, kind:'scan', rel, produced }。 */
  function resolveOutputTarget(projectPath, payload, fold) {
    const p = payload || {};
    let ledgerId = typeof p.ledgerId === 'string' ? p.ledgerId.trim() : '';
    if (!ledgerId && typeof p.outputKey === 'string' && p.outputKey.indexOf('ledger:') === 0) {
      ledgerId = p.outputKey.slice('ledger:'.length);
    }
    if (ledgerId) {
      const item = ledgerOutputItemById(fold, ledgerId);
      if (!item) return { ok: false, error: '台账中找不到该产出记录' };
      if (item.state !== 'confirmed') return { ok: false, error: '该产出尚未确认落盘，暂不能操作' };
      return { ok: true, kind: 'ledger', item };
    }
    let rel = '';
    if (typeof p.outputRelPath === 'string' && p.outputRelPath.trim()) {
      const v = ledgerCore.validateRelPath(p.outputRelPath.trim());
      if (!v) return { ok: false, error: '拒绝越界操作：产出路径不在项目目录内' };
      rel = v;
    } else if (typeof p.outputKey === 'string' && p.outputKey.trim()) {
      const full = path.resolve(p.outputKey.trim());
      if (!isInsideOrEqual(projectPath, full) || full.toLowerCase() === path.resolve(projectPath).toLowerCase()) {
        return { ok: false, error: '拒绝越界操作：产出不在项目目录内' };
      }
      const relWin = path.relative(path.resolve(projectPath), full);
      const v = ledgerCore.validateRelPath(relWin.replace(/\\/g, '/'));
      if (!v) return { ok: false, error: '拒绝越界操作：产出路径不在项目目录内' };
      rel = v;
    }
    if (!rel) return { ok: false, error: '缺少产出标识' };
    const item = matchLedgerOutputByRel(fold, rel.toLowerCase());
    if (item) {
      if (item.state !== 'confirmed') return { ok: false, error: '该产出尚未确认落盘，暂不能操作' };
      return { ok: true, kind: 'ledger', item };
    }
    const full = ledgerCore.resolveInsideProject(projectPath, rel);
    if (!full) return { ok: false, error: '拒绝越界操作：产出路径不在项目目录内' };
    const ext = path.extname(full).toLowerCase();
    if (OUTPUT_EXTS.indexOf(ext) < 0) return { ok: false, error: '不是可识别的产出文件' };
    const built = outputScanProduced(projectPath, full);
    if (!built) {
      let exists = false;
      try { exists = fs.existsSync(full); } catch (e) {}
      return { ok: false, error: exists ? '产出文件不可用' : '产出文件不存在' };
    }
    return { ok: true, kind: 'scan', rel: built.rel, produced: built.produced };
  }

  /* 解析关联来源工程：必须位于项目内、真实存在、是工程文件（realpath 防符号链接越界）。 */
  function resolveLinkSource(projectPath, sourceRelPath, rules) {
    const rel = ledgerCore.validateRelPath(typeof sourceRelPath === 'string' ? sourceRelPath.trim() : '');
    if (!rel) return { ok: false, error: '来源工程路径无效' };
    const full = ledgerCore.resolveInsideProject(projectPath, rel);
    if (!full) return { ok: false, error: '拒绝越界操作：来源工程不在项目目录内' };
    let st = null;
    try { st = fs.statSync(full); } catch (e) { return { ok: false, error: '来源工程文件不存在' }; }
    if (!st.isFile()) return { ok: false, error: '来源工程不是文件' };
    if (!ledgerCore.realpathInside(projectPath, full, false)) {
      return { ok: false, error: '拒绝越界操作：来源工程不在项目目录内' };
    }
    const ext = path.extname(full).toLowerCase();
    if (LEDGER_ENGINEERING_EXTS.indexOf(ext) < 0) {
      return { ok: false, error: '来源工程不是可识别的工程文件（支持 .aep / .prproj / .c4d / .blend）' };
    }
    const kind = ext === '.aep' || ext === '.aepx' ? 'AE' : (ext === '.prproj' ? 'PR' : (ext === '.c4d' ? 'C4D' : 'BL'));
    const meta = ledgerNamingMeta(rel, kind, rules);
    const source = ledgerCore.buildSource({ relPath: rel, kind, contentName: meta.contentName, version: meta.version });
    if (!source) return { ok: false, error: '来源工程路径无效' };
    return { ok: true, source };
  }

  function ledgerNamingModeForConfig(cfg, kind) {
    try {
      return namingCore.normalizeNamingMode(kind === 'engineering' ? cfg.namingModeEngineering : cfg.namingModeOutput);
    } catch (e) { return 'simple'; }
  }

  return {
    LEDGER_ENGINEERING_EXTS, ledgerFoldCache, isStandardProjectDir, invalidateLedgerCache,
    readLedgerFoldCached, loadProjectLedgerForDetail, ledgerKindForRelPath, ledgerNamingMeta,
    buildSourceDisplay, inferSequenceFirstFrame, applyLedgerOutputFields, scanLedgerSequenceOnDisk,
    scanExternalSequenceOnDisk, mergeLedgerIntoOutputs, ledgerOutputItemById, matchLedgerOutputByRel,
    outputScanProduced, resolveOutputTarget, resolveLinkSource, ledgerNamingModeForConfig,
  };
}

module.exports = { createLedger };
