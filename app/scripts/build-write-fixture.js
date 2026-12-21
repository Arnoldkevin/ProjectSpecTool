'use strict';

/* build-write-fixture.js — 构造写入功能 E2E 使用的临时项目根目录。
 *
 *   node scripts/build-write-fixture.js <目标目录> [--mini | --ledger]
 *
 * 普通模式生成 P014 / P017 / P018 三个项目，覆盖 AE / C4D / PR / 草稿改名、
 * 标记、备注、未知字段保留、损坏备注等既有用例。
 * --mini 生成只含一个项目的迷你根目录（用于「更改根目录」用例）。
 * --ledger 生成输出关联 / 台账 2A 专用根目录（标准项目 + 非标准项目 + 含容错/待确认/序列/手动补记事件的台账）。
 *
 * 只在传入的临时目录内写入，不触碰真实项目目录。
 */

const fs = require('fs');
const path = require('path');

const dest = process.argv[2] ? path.resolve(process.argv[2]) : '';
const mini = process.argv.includes('--mini');
const ledger = process.argv.includes('--ledger');
if (!dest) {
  console.error('用法：node scripts/build-write-fixture.js <目标目录> [--mini | --ledger]');
  process.exit(1);
}

function write(rel, text) {
  const full = path.join(dest, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, 'utf8');
}

function rel(p) { return p.split('/').join('\\'); }

function notes(items, extraTop) {
  return Object.assign({ version: 1 }, extraTop || {}, { items });
}

function project(id, date, client, name, author) {
  return `${id}_${date}_${client}_${name}`;
}

function buildFull() {
  const p014 = project('P014', '20261203', '星河汽车', '品牌TVC');
  const aeRel = '03_AE合成工程/01_主工程文件/星河汽车_AE_品牌TVC_主合成_V04_凯文.aep';
  const cgRel = '04_CG三维工程/01_三维源工程/星河汽车_CG_车漆灯光_V02_凯文.c4d';
  const prRel = '02_PRO剪辑工程/01_主工程文件/星河汽车_品牌TVC_V03_20261203_凯文.prproj';
  const draftRel = '03_AE合成工程/01_主工程文件/00_测试草稿/片头动画_20261203_01.aep';

  write(`${p014}/.project_spec.json`, JSON.stringify({
    projectId: 'P014', startDate: '20261203', clientName: '星河汽车', projectName: '品牌TVC',
    filePrefix: '星河汽车', defaultAuthor: '凯文'
  }, null, 2));
  write(`${p014}/${aeRel}`, 'PST WRITE FIXTURE AE\n');
  write(`${p014}/${cgRel}`, 'PST WRITE FIXTURE C4D\n');
  write(`${p014}/${prRel}`, 'PST WRITE FIXTURE PR\n');
  write(`${p014}/${draftRel}`, 'PST WRITE FIXTURE AE DRAFT\n');
  const finalOut = `${p014}/06_EXPORT输出成片/03_FINAL最终交付版/星河汽车_VF_1080p.mp4`;
  const draftOut = `${p014}/06_EXPORT输出成片/01_DRAFT草稿版/星河汽车_草稿_1080p.mp4`;
  write(finalOut, 'PST WRITE FIXTURE FINAL\n');
  write(draftOut, 'PST WRITE FIXTURE DRAFT\n');
  /* 产出时间显示回归：FINAL 固定为今天（当前时刻），DRAFT 固定为昨天 09:18（本地自然日），
     确保今天 / 昨天两种具体时间（今天 HH:MM / 昨天 HH:MM）在任意运行时刻都同时出现。 */
  const nowMs = Date.now();
  const yesterday = new Date(nowMs);
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(9, 18, 0, 0);
  fs.utimesSync(path.join(dest, finalOut), new Date(nowMs), new Date(nowMs));
  fs.utimesSync(path.join(dest, draftOut), yesterday, yesterday);
  write(`${p014}/.project_notes.json`, JSON.stringify(notes([
    { relPath: rel(aeRel), kind: 'AE', star: '', note: '', updatedAt: '2026-12-10 09:00', extraFlag: 'keep-me' },
    { relPath: rel(cgRel), kind: 'CG', star: '', note: '车漆高光别动', updatedAt: '2026-12-10 09:10', extraFlag: 'keep-me' },
    { relPath: rel(prRel), kind: 'PR', star: '', note: '', updatedAt: '2026-12-10 09:20', extraFlag: 'keep-me' }
  ], { customTop: { keep: true } }), null, 2));

  const p018 = project('P018', '20261201', '品牌片头', '春季战役');
  const ae18Rel = '03_AE合成工程/01_主工程文件/片头_AE_标题动画_V04_凯文.aep';
  write(`${p018}/.project_spec.json`, JSON.stringify({
    projectId: 'P018', startDate: '20261201', clientName: '品牌片头', projectName: '春季战役',
    filePrefix: '片头', defaultAuthor: '凯文'
  }, null, 2));
  write(`${p018}/${ae18Rel}`, 'PST WRITE FIXTURE P018 AE\n');
  write(`${p018}/.project_notes.json`, JSON.stringify(notes([
    { relPath: rel(ae18Rel), kind: 'AE', star: '', note: '', updatedAt: '2026-12-10 09:00', extraFlag: 'keep-me' }
  ]), null, 2));

  const p017 = project('P017', '20261205', '电商大促', '主视觉KV');
  const cg17Rel = '04_CG三维工程/01_三维源工程/大促_CG_主视觉_V01_凯文.c4d';
  write(`${p017}/.project_spec.json`, JSON.stringify({
    projectId: 'P017', startDate: '20261205', clientName: '电商大促', projectName: '主视觉KV',
    filePrefix: '大促', defaultAuthor: '凯文'
  }, null, 2));
  write(`${p017}/${cg17Rel}`, 'PST WRITE FIXTURE P017 C4D\n');
  write(`${p017}/.project_notes.json`, JSON.stringify(notes([
    { relPath: rel(cg17Rel), kind: 'CG', star: '', note: '', updatedAt: '2026-12-10 09:00', extraFlag: 'keep-me' }
  ]), null, 2));

  /* RC22：同一客户（星河汽车）的第二个 / 第三个项目，用于断言字母牌按客户定色。
     不写工程文件，避免影响现有写入 / 产出 / 最近改动用例。 */
  const p015 = project('P015', '20261204', '星河汽车', '商品短片');
  write(`${p015}/.project_spec.json`, JSON.stringify({
    projectId: 'P015', startDate: '20261204', clientName: '星河汽车', projectName: '商品短片',
    filePrefix: '星河汽车', defaultAuthor: '凯文'
  }, null, 2));
  const p016 = project('P016', '20261202', '星河汽车', '年度混剪');
  write(`${p016}/.project_spec.json`, JSON.stringify({
    projectId: 'P016', startDate: '20261202', clientName: '星河汽车', projectName: '年度混剪',
    filePrefix: '星河汽车', defaultAuthor: '凯文'
  }, null, 2));
}

function buildMini() {
  const p = project('P001', '20261201', '迷你客户', '单项目');
  const aeRel = '03_AE合成工程/01_主工程文件/迷你_AE_单项目_V01_凯文.aep';
  write(`${p}/.project_spec.json`, JSON.stringify({
    projectId: 'P001', startDate: '20261201', clientName: '迷你客户', projectName: '单项目',
    filePrefix: '迷你', defaultAuthor: '凯文'
  }, null, 2));
  write(`${p}/${aeRel}`, 'PST WRITE FIXTURE MINI\n');
  write(`${p}/.project_notes.json`, JSON.stringify(notes([
    { relPath: rel(aeRel), kind: 'AE', star: '', note: '', updatedAt: '2026-12-10 09:00', extraFlag: 'keep-me' }
  ]), null, 2));
}

/* ── 输出关联 / 台账 2A 专用 fixture ─────────────────────────────── */
function buildLedger() {
  const now = Date.now();
  function writeBytes(relFromRoot, size, mtimeMs) {
    const full = path.join(dest, relFromRoot);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, Buffer.alloc(size, 0x41));
    if (mtimeMs != null) {
      const d = new Date(mtimeMs);
      fs.utimesSync(full, d, d);
    }
  }
  function fileStat(relFromRoot) {
    const st = fs.statSync(path.join(dest, relFromRoot));
    return { size: st.size, mtimeMs: Math.round(st.mtimeMs) };
  }
  function producedFile(projDir, relWithinProject) {
    const st = fileStat(projDir + '/' + relWithinProject);
    const ext = (relWithinProject.split('.').pop() || '').toLowerCase();
    return { kind: 'file', relPath: relWithinProject, ext, size: st.size, mtimeMs: st.mtimeMs, fp: { size: st.size, mtimeMs: st.mtimeMs } };
  }
  function mkEvent(o) {
    return Object.assign({ v: 1 }, o);
  }
  function ledgerText(lines) {
    return lines.join('\n') + '\n';
  }

  /* ── 项目 1：P101 标准项目（命名模式 standard） ── */
  const p101 = 'P101_20261218_星河汽车_台账标准';
  write(`${p101}/.project_spec.json`, JSON.stringify({
    projectId: 'P101', startDate: '20261218', clientName: '星河汽车', projectName: '台账标准',
    filePrefix: '星河汽车', defaultAuthor: '凯文'
  }, null, 2));
  const aeRel = '03_AE合成工程/01_主工程文件/星河汽车_AE_品牌TVC_V04_凯文.aep';
  const aeDraftRel = '03_AE合成工程/01_主工程文件/00_测试草稿/片头动画_20261220_01.aep';
  const c4dRel = '04_CG三维工程/01_三维源工程/星河汽车_CG_车漆灯光_V02_凯文.c4d';
  const prRel = '02_PRO剪辑工程/01_主工程文件/星河汽车_品牌TVC_V03_20261218_凯文.prproj';
  write(`${p101}/${aeRel}`, 'PST LEDGER FIXTURE AE V04\n');
  write(`${p101}/${aeDraftRel}`, 'PST LEDGER FIXTURE AE DRAFT\n');
  write(`${p101}/${c4dRel}`, 'PST LEDGER FIXTURE C4D V02\n');
  write(`${p101}/${prRel}`, 'PST LEDGER FIXTURE PR V03\n');
  const finalRel = '06_EXPORT输出成片/03_FINAL最终交付版/星河汽车_VF_1080p.mp4';
  const reviewRel = '06_EXPORT输出成片/02_REVIEW审片版/星河汽车_审片_VF.mp4';
  const draftRel = '06_EXPORT输出成片/01_DRAFT草稿版/星河汽车_草稿_1080p.mp4';
  /* RC36：「相关产出」按修改时间从新到旧断言用固定 mtime（与 CG 帧 now-4000 / now-3500 错开） */
  writeBytes(`${p101}/${finalRel}`, 1000, now - 5200);
  writeBytes(`${p101}/${reviewRel}`, 800, now - 5100);
  writeBytes(`${p101}/${draftRel}`, 500);
  /* 已确认 CG 序列（台账独有；不在扫描目录内） */
  const cgDir = '04_CG三维工程/03_CG渲染输出/CG镜头_已确认';
  const cgPrefix = 'CG镜头_已确认_';
  const cgFrames = [
    { name: cgPrefix + '0001.png', size: 100 },
    { name: cgPrefix + '0002.png', size: 200 },
    { name: cgPrefix + '0003.png', size: 300 }
  ];
  for (const fr of cgFrames) writeBytes(`${p101}/${cgDir}/${fr.name}`, fr.size, now - 4000);
  const cgStat = { size: 600, mtimeMs: fileStat(`${p101}/${cgDir}/${cgFrames[2].name}`).mtimeMs };
  /* 手动画外补记（台账独有） */
  const manualRel = '07_其他输出/手动画外小样.mp4';
  writeBytes(`${p101}/${manualRel}`, 400, now - 5000);
  /* 同路径重复确认：同一输出文件被两次 confirmed 输出事件记录（相隔 >60s，不同来源版本） */
  const dupFinalRel = '06_EXPORT输出成片/03_FINAL最终交付版/星河汽车_重复确认_1080p.mp4';
  writeBytes(`${p101}/${dupFinalRel}`, 900, now - 4900);
  /* 同序列目录 + 前缀重复确认：同一组序列帧被两次 confirmed 输出事件记录（相隔 >60s，不同来源版本） */
  const dupSeqDir = '04_CG三维工程/03_CG渲染输出/CG镜头_重复确认';
  const dupSeqPrefix = 'CG镜头_重复确认_';
  const dupSeqFrames = [
    { name: dupSeqPrefix + '0001.png', size: 110 },
    { name: dupSeqPrefix + '0002.png', size: 220 },
    { name: dupSeqPrefix + '0003.png', size: 330 }
  ];
  for (const fr of dupSeqFrames) writeBytes(`${p101}/${dupSeqDir}/${fr.name}`, fr.size, now - 3500);
  const dupSeqStat = { size: 660, mtimeMs: fileStat(`${p101}/${dupSeqDir}/${dupSeqFrames[2].name}`).mtimeMs };
  const dupSeqProduced = {
    kind: 'sequence', dir: dupSeqDir, prefix: dupSeqPrefix, ext: 'png', frameCount: 3,
    size: dupSeqStat.size, first: dupSeqFrames[0].name, last: dupSeqFrames[2].name,
    mtimeMs: dupSeqStat.mtimeMs, fp: { size: dupSeqStat.size, mtimeMs: dupSeqStat.mtimeMs }
  };
  /* 过期 pending（文件早于 at-5s）：保持 pending 不显示 */
  const staleRel = '05_其他输出/旧文件_未确认.mp4';
  writeBytes(`${p101}/${staleRel}`, 120, now - 120000);

  const AE_SRC = { relPath: aeRel, kind: 'AE', contentName: '品牌TVC', version: 'V04' };
  const C4D_SRC = { relPath: c4dRel, kind: 'C4D', contentName: '车漆灯光', version: 'V02' };
  const idOf = (at, host, tag) => at + '-' + host + '-' + tag;
  const oFinalId = idOf(now - 300000, 'ae', 'final01');
  const oReviewId = idOf(now - 280000, 'ae', 'review01');
  const pAeId = idOf(now, 'ae', 'pendfile');
  const pOldId = idOf(now, 'ae', 'pendold');
  const sCg1Id = idOf(now - 250000, 'c4d', 'cgseq01');
  const sCg2Id = idOf(now, 'c4d', 'cgpend01');
  const mManId = idOf(now - 240000, 'desktop', 'manual01');
  const fMissId = idOf(now - 230000, 'desktop', 'missing01');
  const dFileOldId = idOf(now - 260000, 'ae', 'dupfileold');
  const dFileNewId = idOf(now - 170000, 'ae', 'dupfilenew');
  const dSeqOldId = idOf(now - 220000, 'c4d', 'dupseqold');
  const dSeqNewId = idOf(now - 130000, 'c4d', 'dupseqnew');

  const baseFinal = mkEvent({
    id: oFinalId, at: now - 300000, type: 'output', host: 'ae',
    action: 'film_final', state: 'confirmed', namingMode: 'standard',
    source: AE_SRC, produced: producedFile(p101, finalRel),
    status: '', note: '', linkedBy: 'auto'
  });
  const sCg1Event = mkEvent({
    id: sCg1Id, at: now - 250000, type: 'output', host: 'c4d',
    action: 'cg_render', state: 'confirmed', namingMode: 'standard', source: C4D_SRC,
    produced: {
      kind: 'sequence', dir: cgDir, prefix: cgPrefix, ext: 'png', frameCount: 3,
      size: cgStat.size, first: cgFrames[0].name, last: cgFrames[2].name,
      mtimeMs: cgStat.mtimeMs, fp: { size: cgStat.size, mtimeMs: cgStat.mtimeMs }
    },
    status: 'in_progress', note: '', linkedBy: 'auto'
  });
  const lines101 = [
    JSON.stringify(mkEvent({
      id: idOf(now - 310000, 'ae', 'save01'), at: now - 310000, type: 'save', host: 'ae',
      saveMode: 'major', namingMode: 'standard', source: null,
      produced: producedFile(p101, aeRel), note: ''
    })),
    JSON.stringify(baseFinal),
    JSON.stringify(mkEvent({
      id: idOf(now - 299000, 'desktop', 'upd01'), at: now - 299000, type: 'update', host: 'desktop',
      targetId: oFinalId, patch: { status: 'in_progress', note: '台账备注：初稿' }
    })),
    JSON.stringify(mkEvent({
      id: idOf(now - 298000, 'desktop', 'upd02'), at: now - 298000, type: 'update', host: 'desktop',
      targetId: oFinalId, patch: { status: 'final', note: '台账备注：终稿' }
    })),
    /* 语义去重：同 type+host+produced 且 60s 内 → 只保留最早一条 */
    JSON.stringify(mkEvent({
      id: idOf(now - 298500, 'ae', 'finaldup'), at: now - 300000 + 1500, type: 'output', host: 'ae',
      action: 'film_final', state: 'confirmed', namingMode: 'standard', source: null,
      produced: producedFile(p101, finalRel), status: '', note: '', linkedBy: ''
    })),
    /* id 去重：完全重复的一行 */
    JSON.stringify(baseFinal),
    JSON.stringify(mkEvent({
      id: oReviewId, at: now - 280000, type: 'output', host: 'ae',
      action: 'film_review', state: 'confirmed', namingMode: 'standard',
      source: AE_SRC, produced: producedFile(p101, reviewRel),
      status: '', note: '', linkedBy: 'auto'
    })),
    /* 待确认文件：此刻文件尚不存在，由回归脚本创建后确认 */
    JSON.stringify(mkEvent({
      id: pAeId, at: now, type: 'output', host: 'ae',
      action: 'ae_handoff', state: 'pending', namingMode: 'standard',
      source: AE_SRC, produced: { kind: 'file', relPath: '06_EXPORT输出成片/03_FINAL最终交付版/待确认_小样.mp4', ext: 'mp4' },
      status: '', note: '', linkedBy: 'auto'
    })),
    /* 过期 pending：文件已存在但 mtime < at-5s → 保持 pending */
    JSON.stringify(mkEvent({
      id: pOldId, at: now, type: 'output', host: 'ae',
      action: 'film_final', state: 'pending', namingMode: 'standard',
      source: AE_SRC, produced: { kind: 'file', relPath: staleRel, ext: 'mp4' },
      status: '', note: '', linkedBy: 'auto'
    })),
    /* 已确认 CG 序列（C4D 渲染输出，不在桌面扫描目录内） */
    JSON.stringify(sCg1Event),
  ];
  lines101.push(
    /* 待确认 CG 序列：帧文件由回归脚本创建 */
    JSON.stringify(mkEvent({
      id: sCg2Id, at: now, type: 'output', host: 'c4d',
      action: 'cg_render', state: 'pending', namingMode: 'standard', source: C4D_SRC,
      produced: { kind: 'sequence', dir: '04_CG三维工程/03_CG渲染输出/CG镜头_待确认', prefix: 'CG镜头_待确认_' },
      status: '', note: '', linkedBy: 'auto'
    })),
    /* 手动画外补记（桌面 confirmed，source + linkedBy manual） */
    JSON.stringify(mkEvent({
      id: mManId, at: now - 240000, type: 'output', host: 'desktop',
      action: 'manual', state: 'confirmed', namingMode: 'standard', source: AE_SRC,
      produced: producedFile(p101, manualRel), status: '', note: '', linkedBy: 'manual'
    })),
    /* 已确认但文件已删除：2A 不列出（记录保留） */
    JSON.stringify(mkEvent({
      id: fMissId, at: now - 230000, type: 'output', host: 'desktop',
      action: 'manual', state: 'confirmed', namingMode: 'standard', source: null,
      produced: { kind: 'file', relPath: '07_其他输出/已删除产出.mp4', ext: 'mp4' },
      status: '', note: '', linkedBy: ''
    }))
  );
  lines101.push(
    /* 同路径重复确认：旧记录（V04 / 进行中）先写入，新记录（V05 / 定稿）后写入，相隔 90s */
    JSON.stringify(mkEvent({
      id: dFileOldId, at: now - 260000, type: 'output', host: 'ae',
      action: 'film_final', state: 'confirmed', namingMode: 'standard',
      source: { relPath: aeRel, kind: 'AE', contentName: '品牌TVC', version: 'V04' },
      produced: producedFile(p101, dupFinalRel),
      status: 'in_progress', note: '重复确认旧记录', linkedBy: 'auto'
    })),
    JSON.stringify(mkEvent({
      id: dFileNewId, at: now - 170000, type: 'output', host: 'ae',
      action: 'film_final', state: 'confirmed', namingMode: 'standard',
      source: { relPath: aeRel, kind: 'AE', contentName: '品牌TVC', version: 'V05' },
      produced: producedFile(p101, dupFinalRel),
      status: 'final', note: '重复确认新记录', linkedBy: 'auto'
    })),
    /* 同 dir + prefix 序列重复确认：旧记录（V02 / 定稿）先写入，新记录（V03 / 进行中）后写入，相隔 90s */
    JSON.stringify(mkEvent({
      id: dSeqOldId, at: now - 220000, type: 'output', host: 'c4d',
      action: 'cg_render', state: 'confirmed', namingMode: 'standard',
      source: { relPath: c4dRel, kind: 'C4D', contentName: '车漆灯光', version: 'V02' },
      produced: dupSeqProduced, status: 'final', note: '旧序列重复记录', linkedBy: 'auto'
    })),
    JSON.stringify(mkEvent({
      id: dSeqNewId, at: now - 130000, type: 'output', host: 'c4d',
      action: 'cg_render', state: 'confirmed', namingMode: 'standard',
      source: { relPath: c4dRel, kind: 'C4D', contentName: '车漆灯光', version: 'V03' },
      produced: dupSeqProduced, status: 'in_progress', note: '新序列重复记录', linkedBy: 'auto'
    })),
    /* 容错行（应被跳过并计数，不破坏后续行） */
    '',
    '   ',
    'not json at all',
    '{"v":99,"id":"bad-version","at":1,"type":"save","host":"ae"}',
    '{"v":1,"id":"","at":0,"type":"output","host":"ae"}',
    '{"v":1,"id":"orphan-update-1","at":1700000000000,"type":"update","host":"desktop","targetId":"no-such-target","patch":{"status":"final"}}'
  );
  write(`${p101}/.project_ledger.ndjson`, ledgerText(lines101));

  /* ── 项目 2：P102 标准项目（命名模式 simple） ── */
  const p102 = 'P102_20261219_星河汽车_台账简洁';
  write(`${p102}/.project_spec.json`, JSON.stringify({
    projectId: 'P102', startDate: '20261219', clientName: '星河汽车', projectName: '台账简洁',
    filePrefix: '星河汽车', defaultAuthor: '凯文'
  }, null, 2));
  const sAeRel = '03_AE合成工程/01_主工程文件/品牌片头_1220.aep';
  const sOutRel = '06_EXPORT输出成片/03_FINAL最终交付版/品牌片头_1220.mp4';
  write(`${p102}/${sAeRel}`, 'PST LEDGER FIXTURE SIMPLE AE\n');
  writeBytes(`${p102}/${sOutRel}`, 700);
  const sOutId = idOf(now - 180000, 'ae', 'simple01');
  write(`${p102}/.project_ledger.ndjson`, ledgerText([
    JSON.stringify(mkEvent({
      id: sOutId, at: now - 180000, type: 'output', host: 'ae',
      action: 'film_final', state: 'confirmed', namingMode: 'simple',
      source: { relPath: sAeRel, kind: 'AE', contentName: '品牌片头', version: '简洁' },
      produced: producedFile(p102, sOutRel),
      status: 'delivered', note: '', linkedBy: 'auto'
    }))
  ]));

  /* ── 项目 3：非标准项目（无 .project_spec.json 且目录名不匹配 P\\d+_\\d{8}_）──
     即使目录里放了台账文件，本阶段桌面也不读、不写、不显示来源。 */
  const pNon = '杂项项目_非标准';
  const nonAeRel = '03_AE合成工程/01_主工程文件/杂项_AE_测试_V01_凯文.aep';
  const nonOutRel = '06_EXPORT输出成片/03_FINAL最终交付版/杂项输出.mp4';
  write(`${pNon}/${nonAeRel}`, 'PST LEDGER FIXTURE NONSTD AE\n');
  writeBytes(`${pNon}/${nonOutRel}`, 300);
  const nonLedgerId = idOf(now - 100000, 'ae', 'nonstd01');
  const nonLedgerText = ledgerText([
    JSON.stringify(mkEvent({
      id: nonLedgerId, at: now - 100000, type: 'output', host: 'ae',
      action: 'film_final', state: 'confirmed', namingMode: 'standard',
      source: { relPath: nonAeRel, kind: 'AE', contentName: '杂项', version: 'V01' },
      produced: producedFile(pNon, nonOutRel),
      status: 'final', note: '', linkedBy: 'auto'
    }))
  ]);
  write(`${pNon}/.project_ledger.ndjson`, nonLedgerText);

  write('__fixture_meta.json', JSON.stringify({
    builtAt: now,
    p101, p102, pNon,
    ids: { oFinalId, oReviewId, pAeId, pOldId, sCg1Id, sCg2Id, mManId, fMissId, sOutId, nonLedgerId, dFileOldId, dFileNewId, dSeqOldId, dSeqNewId },
    rels: { aeRel, aeDraftRel, c4dRel, prRel, finalRel, reviewRel, draftRel, cgDir, cgPrefix, manualRel, staleRel, sAeRel, sOutRel, nonAeRel, nonOutRel, dupFinalRel, dupSeqDir, dupSeqPrefix },
    pendingCreate: {
      pAeRel: '06_EXPORT输出成片/03_FINAL最终交付版/待确认_小样.mp4',
      pCgDir: '04_CG三维工程/03_CG渲染输出/CG镜头_待确认',
      pCgPrefix: 'CG镜头_待确认_'
    }
  }, null, 2));
}

if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
if (mini) buildMini();
else if (ledger) buildLedger();
else buildFull();
console.log('[write-fixture]', dest, mini ? '(mini)' : (ledger ? '(ledger)' : '(full)'));
