'use strict';

/* build-write-fixture.js — 构造写入功能 E2E 使用的临时项目根目录。
 *
 *   node scripts/build-write-fixture.js <目标目录> [--mini]
 *
 * 普通模式生成 P014 / P017 / P018 三个项目，覆盖 AE / C4D / PR / 草稿改名、
 * 标记、备注、未知字段保留、损坏备注等既有用例。
 * --mini 生成只含一个项目的迷你根目录（用于「更改根目录」用例）。
 *
 * 只在传入的临时目录内写入，不触碰真实项目目录。
 */

const fs = require('fs');
const path = require('path');

const dest = process.argv[2] ? path.resolve(process.argv[2]) : '';
const mini = process.argv.includes('--mini');
if (!dest) {
  console.error('用法：node scripts/build-write-fixture.js <目标目录> [--mini]');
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

if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
if (mini) buildMini(); else buildFull();
console.log('[write-fixture]', dest, mini ? '(mini)' : '(full)');
