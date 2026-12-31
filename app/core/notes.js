'use strict';
/* 备注读写、备忘与暂存备注（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const quicknoteCore = require('../quicknote-core');
const scanCore = require('./scan-core');
const { formatNow, formatNowSec } = require('./util');

function createNotes(ctx) {
  const { jsonStore, logger, notesGuard, NOTES_STORE_OPTS, PENDING_STORE_OPTS, writeFileAtomic } = ctx;
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    loadConfig, scanProjects, notesFilePath, sendNotesChanged, noteLocalWrite, sameRelPath,
    quicknoteKindForFileName, kindForRelPath,
  } = ctx.lazy;

  const { readNotes } = scanCore;

  function readNotesForWrite(projectPath) {
    const p = notesFilePath(projectPath);
    const r = jsonStore.readJson(p, NOTES_STORE_OPTS);
    if (r.status === 'missing') return { ok: true, obj: { version: 1, items: [] }, exists: false, hadBom: false };
    if (r.status !== 'ok') return jsonStore.refusal(p, r, NOTES_STORE_OPTS);
    if (!Array.isArray(r.data.items)) r.data.items = [];
    return { ok: true, obj: r.data, exists: true, hadBom: r.hadBom };
  }

  /* 在锁内重读备注并修改。fn(obj, exists) 返回 {ok:false,...} 时放弃写入；返回 {skip:true} 时不写盘。 */
  function updateNotes(projectPath, fn) {
    // 先检查尚未处理的外部变化，避免本地写入把它盖过去
    notesGuard.observe(projectPath);
    const res = jsonStore.updateJson(notesFilePath(projectPath), (obj, info) => {
      if (!Array.isArray(obj.items)) obj.items = [];
      const out = fn(obj, info.exists) || { ok: true };
      if (!out.ok || out.skip) return { abort: out };
      return { result: out };
    }, NOTES_STORE_OPTS);
    if (!res.result) return res;
    noteLocalWrite(projectPath);
    return res.result;
  }

  // 仅备注文本变化时更新 noteUpdatedAt；只改星标/主/重点/路径不改它。
  // 旧数据缺 noteUpdatedAt 且有非空备注时，用旧 updatedAt 回填，避免一次星标修改把旧备注顶到最新。
  function backfillNoteUpdatedAt(item) {
    if (!item) return;
    if (String(item.note || '').trim() && !item.noteUpdatedAt && item.updatedAt) {
      item.noteUpdatedAt = String(item.updatedAt);
    }
  }

  // 串行化所有备注写入，避免备注失焦保存与标记切换同时读写同一个文件导致覆盖。
  let notesWriteChain = Promise.resolve();
  function queueNotesWrite(fn) {
    const run = notesWriteChain.then(fn, fn);
    notesWriteChain = run.catch((e) => { logger.error('notes', '备注写入任务异常', e); });
    return run;
  }

  /* 读取-修改-写回：只改目标条目的指定字段，其它字段原样保留。
   * 可选 baseNote / baseStar（桌面端保存时带上打开编辑器时看到的内容）：
   * 若磁盘上该字段已被插件/其他软件改过，则拒绝覆盖并返回 conflict + 最新内容。 */
  function mutateNotes(projectPath, relPath, kindHint, patch) {
    return updateNotes(projectPath, (obj, exists) => mutateNotesIn(obj, exists, relPath, kindHint, patch));
  }

  function mutateNotesIn(obj, exists, relPath, kindHint, patch) {
    let item = null;
    for (const it of obj.items) {
      if (it && sameRelPath(it.relPath, relPath)) { item = it; break; }
    }
    if (patch.note != null && typeof patch.baseNote === 'string' && patch.force !== true) {
      const currentNote = item ? String(item.note || '') : '';
      if (currentNote !== patch.baseNote) {
        return {
          ok: false,
          conflict: true,
          field: 'note',
          error: '这条备注刚在别处被修改过',
          currentNote,
          currentUpdatedAt: item ? String(item.updatedAt || '') : ''
        };
      }
    }
    if (patch.star != null && typeof patch.baseStar === 'string' && patch.force !== true) {
      const currentStar = item ? String(item.star || '') : '';
      if (currentStar !== patch.baseStar) {
        return {
          ok: false,
          conflict: true,
          field: 'star',
          error: '这个工程的标记刚在别处被修改过',
          currentStar,
          currentUpdatedAt: item ? String(item.updatedAt || '') : ''
        };
      }
    }
    if (!item) {
      item = {
        relPath: relPath.replace(/\//g, '\\'),
        kind: kindHint || kindForRelPath(relPath),
        star: '',
        note: '',
        updatedAt: formatNow()
      };
      obj.items.push(item);
    }
    if (patch.relPath != null) item.relPath = String(patch.relPath).replace(/\//g, '\\');
    if (patch.star != null) item.star = patch.star;
    if (patch.appendNote != null) {
      const appended = quicknoteCore.appendQuickNote(item.note || '', patch.appendNote, quicknoteCore.NOTE_LIMIT);
      if (!appended.ok) return { ok: false, code: appended.code, error: appended.error };
      if (String(item.note || '') !== appended.note) {
        item.note = appended.note;
        item.noteUpdatedAt = formatNowSec();
      }
    } else if (patch.note != null) {
      const nextNote = String(patch.note);
      if (String(item.note || '') !== nextNote) {
        item.note = nextNote;
        if (nextNote.trim()) item.noteUpdatedAt = formatNowSec();
        else delete item.noteUpdatedAt;
      }
    }
    if (patch.kind != null) item.kind = String(patch.kind);
    backfillNoteUpdatedAt(item);
    item.updatedAt = formatNow();
    return { ok: true, item, created: !exists };
  }

  /* 带显式选项的备注写入，供插件沿用原有语义；桌面端自身仍走 mutateNotes。
   * opts: {dropEmpty, clearStarOf, uniqueMain, conflictCheck} */
  function mutateNotesEx(projectPath, relPath, kind, patch, opts) {
    const o = opts || {};
    const norm = String(relPath).replace(/\//g, '\\').replace(/^\\+/, '');
    const cleanStar = (s) => (s === 'main' || s === 'key' || s === 'test' ? s : '');
    const cleanNote = (s) => String(s || '').trim();
    const view = (it) => ({ star: it ? cleanStar(it.star) : '', note: it ? cleanNote(it.note) : '', updatedAt: it ? String(it.updatedAt || '') : '' });
    const unstar = (it) => { backfillNoteUpdatedAt(it); it.star = ''; it.updatedAt = formatNow(); };
    return updateNotes(projectPath, (obj) => {
      const items = obj.items;
      let prev = null, first = null;
      for (const it of items) if (it && sameRelPath(it.relPath, norm)) { prev = it; if (!first) first = it; }
      const cur = view(first);
      if (o.conflictCheck && patch.force !== true) {
        const fields = [];
        if (patch.star != null && typeof patch.baseStar === 'string' && cur.star !== cleanStar(patch.baseStar)) fields.push('star');
        if (patch.note != null && typeof patch.baseNote === 'string' && cur.note !== cleanNote(patch.baseNote)) fields.push('note');
        if (fields.length) {
          return { ok: false, conflict: true, error: '这个工程的' + (fields.length > 1 ? '标记和备注' : fields[0] === 'star' ? '标记' : '备注') + '刚在别处被修改过', data: Object.assign({ fields }, cur) };
        }
      }
      const star = patch.star != null ? cleanStar(patch.star) : cur.star;
      const note = patch.note != null ? cleanNote(patch.note) : cur.note;
      let next = items;
      if (o.clearStarOf && !sameRelPath(o.clearStarOf, norm)) {
        next = next.filter((it) => {
          if (!it || !sameRelPath(it.relPath, o.clearStarOf)) return true;
          if (it.star) unstar(it);
          return !!(it.star || cleanNote(it.note));
        });
      }
      if (o.uniqueMain && star === 'main') {
        next = next.filter((it) => {
          if (!it || it.star !== 'main' || sameRelPath(it.relPath, norm)) return true;
          unstar(it);
          return !!cleanNote(it.note);
        });
      }
      next = next.filter((it) => !(it && sameRelPath(it.relPath, norm)));
      let item = null;
      if (star || note || !o.dropEmpty) {
        item = prev || {};
        const prevUpdatedAt = prev ? prev.updatedAt : '';
        const prevNote = prev ? cleanNote(prev.note) : null;
        Object.assign(item, { relPath: norm, kind, star, note, updatedAt: formatNow() });
        if (!note) delete item.noteUpdatedAt;
        else if (prev && prevNote === note) {
          const kept = prev.noteUpdatedAt || prevUpdatedAt;
          if (kept) item.noteUpdatedAt = String(kept);
        } else item.noteUpdatedAt = formatNowSec();
        next.push(item);
      }
      obj.items = next;
      return { ok: true, value: view(item) };
    });
  }

  // 工程备忘.txt 写入失败的简述（面板 toast 用），完整错误由调用方记录日志。
  function memoWriteErrorBrief(e) {
    const code = e && e.code ? String(e.code) : '';
    if (code === 'EISDIR' || code === 'EPERM' || code === 'EACCES' || code === 'EROFS') {
      return '目标文件不可写或被同名目录占用（' + code + '）';
    }
    if (code === 'EBUSY') return '文件正被其他程序占用（EBUSY）';
    if (code === 'ENOSPC') return '磁盘空间不足（ENOSPC）';
    return String((e && e.message) || e || '未知错误');
  }

  // 同步 工程备忘.txt（与三端插件写出的文本格式一致，供现有流程/用户查看）
  function syncProjectMemo(projectPath) {
    try {
      const loaded = readNotesForWrite(projectPath);
      if (!loaded.ok) {
        return { ok: false, error: String(loaded.error || '读取 .project_notes.json 失败'), rawError: String(loaded.error || '') };
      }
      writeFileAtomic(path.join(projectPath, '工程备忘.txt'), quicknoteCore.buildMemoText(loaded.obj.items));
      return { ok: true };
    } catch (e) {
      logger.warn('notes', '写入工程备忘失败', e);
      const brief = memoWriteErrorBrief(e);
      return { ok: false, code: e && e.code ? String(e.code) : '', error: brief, rawError: String((e && e.message) || e || brief) };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 未保存新工程待迁移备注（存桌面端 userData，不写入任何项目目录）        */
  /* ------------------------------------------------------------------ */

  function pendingUnsavedNotesPath() {
    try { return path.join(ctx.userDataDir, 'pending_unsaved_notes.json'); } catch (e) { return ''; }
  }

  // 同一未保存文档以 host + docId 为稳定 key（docId 由插件在一次文档会话内生成并在保存后沿用）；
  // 旧状态缺 docId 时退回 host + projectPath + title，不同未保存文档不会互相覆盖。
  function pendingNoteStoreKey(host, docId, projectPath, title) {
    const h = quicknoteCore.normalizeHost(host) || String(host || '').trim().toLowerCase();
    const did = String(docId || '').trim();
    if (did) return h + '|doc|' + did;
    return h + '|fallback|' + quicknoteCore.normPathKey(projectPath || '') + '|' + String(title || '').trim();
  }

  function readPendingUnsavedStore() {
    const p = pendingUnsavedNotesPath();
    if (!p) return { version: 1, items: [] };
    const r = jsonStore.readJson(p, PENDING_STORE_OPTS);
    if (r.status !== 'ok') {
      if (r.status === 'corrupt') jsonStore.keepCorrupt(p, 'pending');
      return { version: 1, items: [] };
    }
    if (!Array.isArray(r.data.items)) r.data.items = [];
    return r.data;
  }

  /* 在锁内重读暂存备注并修改；fn 返回 {ok:false} 时放弃写入。 */
  function updatePendingUnsavedStore(fn) {
    const p = pendingUnsavedNotesPath();
    if (!p) return { ok: false, error: '无法定位用户数据目录' };
    const res = jsonStore.updateJson(p, (store) => {
      store.version = 1;
      if (!Array.isArray(store.items)) store.items = [];
      const out = fn(store) || { ok: true };
      return out.ok ? { result: out } : { abort: out };
    }, PENDING_STORE_OPTS);
    return res.result || res;
  }

  function findPendingNoteItem(store, host, docId, projectPath, title) {
    if (!store || !Array.isArray(store.items)) return null;
    const h = quicknoteCore.normalizeHost(host);
    const did = String(docId || '').trim();
    if (did) {
      for (const it of store.items) {
        if (it && quicknoteCore.normalizeHost(it.host) === h && String(it.docId || '').trim() === did) return it;
      }
      return null;
    }
    const key = pendingNoteStoreKey(h, '', projectPath, title);
    for (const it of store.items) {
      if (it && pendingNoteStoreKey(it.host, it.docId, it.projectPath, it.title) === key) return it;
    }
    return null;
  }

  function appendPendingUnsavedNote(payload) {
    const p = payload || {};
    const host = quicknoteCore.normalizeHost(p.host);
    if (!host) return { ok: false, error: '宿主信息无效' };
    if (typeof p.note !== 'string') return { ok: false, error: '备注内容无效' };
    const docId = String(p.docId || '').trim();
    const title = String(p.title || '').trim() || '无标题项目';
    const projectPath = String(p.projectPath || '').trim();
    const projectName = String(p.projectName || '').trim();
    return updatePendingUnsavedStore((store) => appendPendingIn(store, p, host, docId, title, projectPath, projectName));
  }

  function appendPendingIn(store, p, host, docId, title, projectPath, projectName) {
    const key = pendingNoteStoreKey(host, docId, projectPath, title);
    let item = null;
    for (const it of store.items) {
      if (it && pendingNoteStoreKey(it.host, it.docId, it.projectPath, it.title) === key) { item = it; break; }
    }
    const existingNote = item ? String(item.note || '') : '';
    const appended = quicknoteCore.appendQuickNote(existingNote, p.note, quicknoteCore.NOTE_LIMIT);
    if (!appended.ok) return { ok: false, code: appended.code, error: appended.error };
    const now = formatNowSec();
    if (!item) {
      item = { host: host, docId: docId, title: title, projectPath: projectPath, projectName: projectName, note: '', updatedAt: formatNow() };
      store.items.push(item);
    }
    item.host = host;
    item.docId = docId;
    item.title = title;
    item.projectPath = projectPath;
    item.projectName = projectName;
    if (String(item.note || '') !== appended.note) {
      item.note = appended.note;
      item.noteUpdatedAt = now;
    }
    item.updatedAt = formatNow();
    return { ok: true, item: item };
  }

  function projectNoteAlreadyContains(projectPath, relPath, text) {
    const norm = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!norm) return true;
    const loaded = readNotesForWrite(projectPath);
    if (!loaded.ok) return false;
    for (const it of loaded.obj.items) {
      if (!it || !sameRelPath(it.relPath, relPath)) continue;
      const cur = String(it.note || '').replace(/\r\n?/g, '\n');
      if (cur === norm || cur.endsWith('\n' + norm)) return true;
    }
    return false;
  }

  let pendingMigrationInProgress = false;

  /* 已保存状态携带同一 docId 时，把该未保存文档的待迁移备注并入对应工程备注（追加合并，保留原备注与星标），
   * 成功后移除待迁移记录；docId 不匹配/缺失时不猜测迁移，待迁移记录保留在 userData。 */
  function migratePendingNotesForSavedStatus(effectiveStatus) {
    if (pendingMigrationInProgress) return null;
    if (!effectiveStatus || effectiveStatus.unsaved || !effectiveStatus.filePath) return null;
    const docId = String(effectiveStatus.docId || '').trim();
    if (!docId) return null;
    const host = quicknoteCore.normalizeHost(effectiveStatus.host);
    if (!host) return null;
    let store;
    try { store = readPendingUnsavedStore(); } catch (e) { logger.error('pending', '读取暂存备注失败', e); return null; }
    const matches = (store.items || []).filter(it => it && quicknoteCore.normalizeHost(it.host) === host && String(it.docId || '').trim() === docId);
    if (!matches.length) return null;
    pendingMigrationInProgress = true;
    try {
      const fileExists = (p) => {
        try { return fs.statSync(p).isFile(); } catch (e) { return false; }
      };
      if (!fileExists(effectiveStatus.filePath)) return null;
      const config = loadConfig();
      const projects = scanProjects(config.projectsRoot).map(p => ({ id: p.id, name: p.name, path: p.path }));
      const owner = quicknoteCore.findProjectForPath(projects, effectiveStatus.filePath);
      if (!owner) return null;
      const rel = quicknoteCore.relativeInProject(owner.path, effectiveStatus.filePath);
      if (!rel) return null;
      const kind = quicknoteKindForFileName(effectiveStatus.filePath) || '';
      let anyNote = false;
      for (const m of matches) {
        const text = String(m.note || '');
        if (!text.trim()) continue;
        if (projectNoteAlreadyContains(owner.path, rel, text)) { anyNote = true; continue; }
        const r = mutateNotes(owner.path, rel, kind, { appendNote: text });
        if (!r.ok) {
          logger.error('pending', '未保存新工程备注迁移失败', String(r.error || '未知错误'));
          return { migrated: false, error: String(r.error || '迁移失败'), projectPath: owner.path, relPath: rel };
        }
        anyNote = true;
      }
      const w = updatePendingUnsavedStore((cur) => {
        cur.items = cur.items.filter(it => !(it && quicknoteCore.normalizeHost(it.host) === host && String(it.docId || '').trim() === docId));
      });
      if (!w.ok) {
        logger.error('pending', '清除待迁移备注记录失败', String(w.error || ''));
      }
      if (anyNote) {
        try { syncProjectMemo(owner.path); } catch (e) { logger.warn('notes', '同步工程备忘失败', e); }
        try { sendNotesChanged(owner.path); } catch (e) { logger.warn('watch', '通知备注变更失败', e); }
        return { migrated: true, projectPath: owner.path, relPath: rel };
      }
      return { migrated: true, clearedOnly: true };
    } finally {
      pendingMigrationInProgress = false;
    }
  }

  return {
    readNotes, readNotesForWrite, updateNotes, backfillNoteUpdatedAt, queueNotesWrite, mutateNotes,
    mutateNotesIn, mutateNotesEx, memoWriteErrorBrief, syncProjectMemo, pendingUnsavedNotesPath, pendingNoteStoreKey,
    readPendingUnsavedStore, updatePendingUnsavedStore, findPendingNoteItem, appendPendingUnsavedNote,
    appendPendingIn, projectNoteAlreadyContains, migratePendingNotesForSavedStatus,
  };
}

module.exports = { createNotes };
