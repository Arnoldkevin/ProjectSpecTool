'use strict';
/* 工程改名：文件、备注、台账一起迁移。先落盘操作意图，中断后在下次启动时补做。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ledgerCore = require('../ledger-core');
const { formatNow, readJsonSafe } = require('./util');

const STEPS = ['rename', 'notes', 'ledger'];
const errText = (e) => String((e && e.message) || e);

function createRename(ctx) {
  const { logger } = ctx;
  const opsDir = path.join(ctx.userDataDir, 'ops');
  const opFile = (id) => path.join(opsDir, 'rename-' + id + '.json');
  // 仅供测试：在某一步之后模拟中断或失败
  const hook = (stage, op) => { if (ctx.renameHook) ctx.renameHook(stage, op); };

  function saveOp(op) {
    fs.mkdirSync(opsDir, { recursive: true });
    ctx.writeJsonAtomic(opFile(op.id), op);
  }
  function dropOp(op) {
    try { fs.unlinkSync(opFile(op.id)); }
    catch (e) { if (e.code !== 'ENOENT') logger.warn('rename', '清除改名记录失败', e); }
  }
  function listOps() {
    let names = [];
    try { names = fs.readdirSync(opsDir); } catch (e) { return []; }
    return names.filter((n) => /^rename-[0-9a-f]+\.json$/.test(n)).map((n) => {
      const op = readJsonSafe(path.join(opsDir, n));
      if (op && 'rename-' + op.id + '.json' === n && op.projectPath && op.oldRel && op.newRel && op.steps) return op;
      logger.warn('rename', '忽略无法识别的改名记录', n);
      try { fs.unlinkSync(path.join(opsDir, n)); } catch (e) { /* 下次再试 */ }
      return null;
    }).filter(Boolean).sort((a, b) => a.at - b.at);
  }

  function ledgerUpdates(op) {
    const fold = ctx.readLedgerFoldCached(op.projectPath);
    const rules = ctx.loadRules();
    const newRel = ledgerCore.validateRelPath(op.newRel);
    const out = [];
    for (const it of fold.items || []) {
      const patch = {};
      if (it.source && ctx.sameRelPath(it.source.relPath, op.oldRel)) {
        const kind = it.source.kind || ctx.ledgerKindForRelPath(newRel);
        const meta = ctx.ledgerNamingMeta(newRel, kind, rules);
        patch.source = { relPath: newRel, kind, contentName: meta.contentName, version: meta.version };
      }
      if (it.type === 'save' && it.produced && !it.produced.external && ctx.sameRelPath(it.produced.relPath, op.oldRel)) {
        patch.produced = Object.assign({}, it.produced, { relPath: newRel });
      }
      if (!patch.source && !patch.produced) continue;
      const id = 'rn-' + op.id + '-' + crypto.createHash('sha1').update(it.id).digest('hex').slice(0, 16);
      const ev = ledgerCore.buildUpdateEvent({ id, at: op.at, host: 'desktop', targetId: it.id, patch });
      if (!ev) throw new Error('无法生成台账更新记录');
      out.push(ev);
    }
    return out;
  }

  function preflight(op) {
    const notes = ctx.readNotesForWrite(op.projectPath);
    if (!notes.ok) return '备注文件无法读取，未改名：' + (notes.error || '未知原因');
    const hasNote = notes.obj.items.some((it) => it && ctx.sameRelPath(it.relPath, op.oldRel));
    const probe = (file, label) => {
      try { fs.closeSync(fs.openSync(file, 'r+')); return ''; }
      catch (e) { return label + '不可写，未改名：' + ctx.memoWriteErrorBrief(e); }
    };
    if (hasNote) {
      const err = probe(ctx.notesFilePath(op.projectPath), '备注文件');
      if (err) return err;
    }
    const lf = ctx.ledgerFilePath(op.projectPath);
    if (fs.existsSync(lf)) {
      try { fs.closeSync(fs.openSync(lf, 'r')); }
      catch (e) { return '台账文件无法读取，未改名：' + ctx.memoWriteErrorBrief(e); }
      const err = probe(lf, '台账文件');
      if (err) return err;
      try { ledgerUpdates(op); } catch (e) { return '台账无法更新，未改名：' + errText(e); }
    }
    op.hasNote = hasNote;
    return '';
  }

  /* 以下两步都按“仍指向旧路径”查找，重复执行不会产生重复结果。 */
  function stepNotes(op) {
    hook('before-notes', op);
    const upd = ctx.updateNotes(op.projectPath, (obj) => {
      const hits = obj.items.filter((it) => it && ctx.sameRelPath(it.relPath, op.oldRel));
      if (!hits.length) return { ok: true, skip: true };
      for (const item of hits) {
        item.relPath = op.newRel.replace(/\//g, '\\');
        item.kind = item.kind || ctx.kindForRelPath(op.newRel);
        ctx.backfillNoteUpdatedAt(item);
        item.updatedAt = formatNow();
      }
      return { ok: true };
    });
    if (!upd.ok) throw new Error(upd.error || '写入失败');
    if (op.hasNote || fs.existsSync(path.join(op.projectPath, '工程备忘.txt'))) {
      const memo = ctx.syncProjectMemo(op.projectPath);
      if (!memo.ok) throw new Error('工程备忘.txt 同步失败：' + memo.error);
    }
  }
  function stepLedger(op) {
    hook('before-ledger', op);
    ctx.invalidateLedgerCache(op.projectPath);
    const updates = ledgerUpdates(op);
    if (!updates.length) return;
    ledgerCore.appendEvents(op.projectPath, updates);
    ctx.noteLocalWrite(op.projectPath);
    ctx.invalidateLedgerCache(op.projectPath);
  }

  /* 执行剩余步骤，返回失败说明列表。 */
  function finish(op) {
    const errors = [];
    for (const [name, label, fn] of [['notes', '备注路径', stepNotes], ['ledger', '台账关联', stepLedger]]) {
      if (op.steps[name] === 'done') continue;
      try {
        fn(op);
        hook('after-' + name, op);
        op.steps[name] = 'done';
        saveOp(op);
      } catch (e) {
        if (e && e.simulatedCrash) throw e;
        logger.error('rename', '改名后同步' + label + '失败', e);
        errors.push(label + '（' + errText(e) + '）');
      }
    }
    if (!errors.length) dropOp(op);
    return errors;
  }

  /* 处理遗留意图。项目暂时不可访问时保留，留到下次。 */
  function recoverRenames(onlyProject) {
    const done = [];
    for (const op of listOps()) {
      if (onlyProject && path.resolve(onlyProject).toLowerCase() !== path.resolve(op.projectPath).toLowerCase()) continue;
      const chk = ctx.assertProjectPath(op.projectPath);
      if (!chk.ok || !fs.existsSync(chk.project)) continue;
      const oldPath = ctx.resolveFileInProject(chk.project, op.oldRel);
      const newPath = ctx.resolveFileInProject(chk.project, op.newRel);
      if (!oldPath || !newPath || !fs.existsSync(newPath) || fs.existsSync(oldPath)) {
        logger.info('rename', '丢弃未执行或已失效的改名记录', { detail: op.oldRel });
        dropOp(op);
        continue;
      }
      op.steps.rename = 'done';
      const errors = ctx.withOrigin('external', () => finish(op));
      if (!errors.length) done.push(chk.project);
    }
    return done;
  }

  function renameProjectFile(payload) {
    const { projectPath, relPath, newContent } = payload || {};
    return ctx.queueNotesWrite(() => {
      try {
        const plan = ctx.computeRenamePlan(projectPath, relPath, newContent);
        if (!plan.ok) return plan;
        const chk = ctx.assertProjectPath(projectPath);
        if (!chk.ok) return chk;
        const project = chk.project;
        const oldPath = ctx.resolveFileInProject(project, relPath);
        const newPath = plan.previewPath;
        if (!oldPath || !newPath) return { ok: false, error: '路径校验失败' };
        const newRel = path.relative(project, newPath);

        recoverRenames(project);
        if (listOps().some((o) => path.resolve(o.projectPath).toLowerCase() === project.toLowerCase())) {
          return { ok: false, error: '上一次改名的关联尚未同步完成，请检查备注和台账文件是否可写后重试' };
        }
        const op = {
          id: crypto.randomBytes(8).toString('hex'), at: Date.now(), projectPath: project,
          oldRel: path.relative(project, oldPath), newRel,
          steps: Object.fromEntries(STEPS.map((s) => [s, 'pending']))
        };
        const refused = preflight(op);
        if (refused) return { ok: false, error: refused };
        try { saveOp(op); } catch (e) { return { ok: false, error: '无法记录改名操作，未改名：' + errText(e) }; }
        hook('after-intent', op);

        try {
          fs.renameSync(oldPath, newPath);
        } catch (e) {
          dropOp(op);
          const code = e && e.code;
          let msg = '重命名失败：' + errText(e);
          if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') msg = '重命名失败：工程文件可能正被其他程序占用（' + code + '），请关闭软件后重试';
          else if (code === 'EEXIST' || code === 'ENOTEMPTY') msg = '重命名失败：目标文件已存在';
          return { ok: false, error: msg };
        }
        op.steps.rename = 'done';
        ctx.moveDrafts(project, op.oldRel, op.newRel);
        hook('after-rename', op);
        const errors = finish(op);
        hook('after-clear', op);
        return {
          ok: true, oldPath, newPath, newRelPath: newRel, fileName: path.basename(newPath),
          warnings: plan.warnings || [],
          warning: errors.length ? '文件已改名，但同步' + errors.join('、') + '失败，下次启动时会自动重试' : ''
        };
      } catch (e) {
        if (e && e.simulatedCrash) throw e;
        return { ok: false, error: errText(e) };
      }
    }).then(async (r) => {
      if (!r || !r.ok) return r;
      try { ctx.invalidateStructureCounts(projectPath); } catch (e) { logger.warn('scan', '清除结构计数失败', e); }
      try { ctx.store.onLocalFilesChange(projectPath); } catch (e) { logger.warn('scan', '改名后刷新失败', e); }
      ctx.events.emit('files', projectPath, ctx.writeOrigin || 'desktop');
      return r;
    });
  }

  return { renameProjectFile, recoverRenames };
}

module.exports = { createRename };
