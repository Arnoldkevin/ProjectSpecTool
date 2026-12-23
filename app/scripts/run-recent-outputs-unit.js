#!/usr/bin/env node
/*
 * 最近产出折叠 / 上限 / 合并纯 Node 单元测试（app/recent-outputs-core.js）。
 * RC39 P2-2：
 *  - 同目录同前缀连续帧折叠为一条序列行（240 帧 PNG -> 1 行，帧数/首末帧/总大小/最大 mtime 正确）；
 *  - 每项目 Top N + 全局 Top M 上限与统计（total / capped / projectCapped / globalCapped）；
 *  - 扫描序列行与台账序列行按同身份合并，扫描文件行 / 台账行 / 缺失行保留；
 *  - 临时目录实测：大量媒体文件 + 大 PNG 序列的扫描折叠耗时与行数。
 *
 * 不启动 Electron；所有写入在本次临时目录内，结束后清理。
 * Run: node app/scripts/run-recent-outputs-unit.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const R = require(path.join(REPO_ROOT, 'app', 'recent-outputs-core.js'));

const BASE_TMP = process.env.PST_RECENT_OUTS_TMP || os.tmpdir();
fs.mkdirSync(BASE_TMP, { recursive: true });
const RUN_TMP = fs.mkdtempSync(path.join(BASE_TMP, 'pst-recent-outs-'));

let total = 0;
let passed = 0;
const failures = [];
function check(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function test(name, fn) {
  total++;
  try { fn(); passed++; console.log('PASS  ' + name); }
  catch (e) { failures.push({ name, error: e }); console.log('FAIL  ' + name + ' -> ' + (e && e.message ? e.message : e)); }
}
const EXTS = ['.mp4', '.mov', '.avi', '.mkv', '.mxf', '.wmv', '.jpg', '.jpeg', '.png', '.webp', '.wav', '.mp3'];

test('fold：240 帧同目录同前缀 PNG 折为一条序列行', () => {
  const frames = [];
  for (let i = 1; i <= 240; i++) {
    frames.push({ name: 'SC01_shotA_' + String(i).padStart(4, '0') + '.png', size: 1000 + i, mtimeMs: 100000 + i });
  }
  const folded = R.foldRecentMediaEntries(frames, { extList: EXTS });
  check(folded.length === 1, '应折叠为 1 条，实际 ' + folded.length);
  const s = folded[0];
  check(s.kind === 'sequence', 'kind');
  check(s.prefix === 'SC01_shotA_', 'prefix=' + s.prefix);
  check(s.ext === 'png', 'ext=' + s.ext);
  check(s.first === 'SC01_shotA_0001.png' && s.last === 'SC01_shotA_0240.png', 'first/last=' + s.first + '/' + s.last);
  check(s.frameCount === 240, 'frameCount=' + s.frameCount);
  check(s.size === frames.reduce((n, f) => n + f.size, 0), 'size sum');
  check(s.mtimeMs === 100240, 'max mtime=' + s.mtimeMs);
  check(s.firstMtimeMs === 100001 && s.firstSize === 1001, 'first frame mtime/size=' + s.firstMtimeMs + '/' + s.firstSize);
});

test('buildRecentOutputs：序列首帧 mtime/size 归一化保留（供缩略图渲染签名使用）', () => {
  const row = {
    key: 'C:/tmp/proj/seq/shot_0001.png', name: 'shot_<帧号>', fullPath: 'C:/tmp/proj/seq',
    relPath: 'seq/shot_<帧号>', ext: 'PNG', kind: 'sequence', frameCount: 2,
    first: 'shot_0001.png', last: 'shot_0002.png', prefix: 'shot_',
    size: 30, mtimeMs: 5000, firstMtimeMs: 1234, firstSize: 10, exists: true
  };
  const out = R.buildRecentOutputs([row], { limit: 10, nowMs: 6000, pathExists: () => true });
  check(out.length === 1 && out[0].kind === 'sequence' && out[0].firstMtimeMs === 1234 && out[0].firstSize === 10 &&
    out[0].mtimeMs === 5000 && out[0].size === 30,
    'sequence first frame metadata=' + JSON.stringify(out[0] && { fm: out[0].firstMtimeMs, fs: out[0].firstSize, m: out[0].mtimeMs, s: out[0].size }));
});

test('fold：不同前缀 / 不同扩展名分别成组，单帧与音频保持普通文件', () => {
  const entries = [
    { name: 'shotA_0001.png', size: 10, mtimeMs: 1 },
    { name: 'shotA_0002.png', size: 10, mtimeMs: 2 },
    { name: 'shotB_0001.png', size: 10, mtimeMs: 3 },
    { name: 'shotB_0002.png', size: 10, mtimeMs: 4 },
    { name: 'shotA_0001.jpg', size: 10, mtimeMs: 5 },
    { name: 'shotA_0002.jpg', size: 10, mtimeMs: 6 },
    { name: 'single_0001.mp4', size: 70, mtimeMs: 7 },
    { name: 'voice_01.wav', size: 11, mtimeMs: 8 },
    { name: 'voice_02.wav', size: 12, mtimeMs: 9 },
    { name: 'ignore_0001.txt', size: 1, mtimeMs: 10 }
  ];
  const folded = R.foldRecentMediaEntries(entries, { extList: EXTS });
  const seqs = folded.filter(x => x.kind === 'sequence');
  const files = folded.filter(x => x.kind === 'file');
  check(seqs.length === 3, 'seq groups=' + seqs.length);
  check(seqs.some(s => s.prefix === 'shotA_' && s.ext === 'png' && s.frameCount === 2), 'shotA png');
  check(seqs.some(s => s.prefix === 'shotB_' && s.ext === 'png' && s.frameCount === 2), 'shotB png');
  check(seqs.some(s => s.prefix === 'shotA_' && s.ext === 'jpg' && s.frameCount === 2), 'shotA jpg');
  const names = files.map(f => f.name).sort();
  check(names.join(',') === 'single_0001.mp4,voice_01.wav,voice_02.wav', 'singles=' + names.join(','));
  check(!folded.some(x => /ignore/.test(x.name || (x.frames || []).join(','))), 'unsupported ext ignored');
});

test('fold：非连续帧号仍按同前缀归并为一条（保持数值顺序与首末帧）', () => {
  const entries = [
    { name: 'clip_0010.png', size: 1, mtimeMs: 10 },
    { name: 'clip_0002.png', size: 1, mtimeMs: 20 },
    { name: 'clip_0001.png', size: 1, mtimeMs: 30 }
  ];
  const folded = R.foldRecentMediaEntries(entries, { extList: EXTS });
  check(folded.length === 1 && folded[0].frameCount === 3, 'frames=' + folded.length);
  check(folded[0].first === 'clip_0001.png' && folded[0].last === 'clip_0010.png', 'first/last');
  check(folded[0].frames.join(',') === 'clip_0001.png,clip_0002.png,clip_0010.png', 'order=' + folded[0].frames.join(','));
});

test('report：每项目 Top N + 全局 Top M 截断与统计（含折叠后行）', () => {
  const rows = [];
  const projectCap = R.RECENT_OUTPUT_PROJECT_LIMIT;
  const globalCap = R.RECENT_OUTPUT_GLOBAL_LIMIT;
  check(projectCap === 100 && globalCap === 300, 'limits=' + projectCap + '/' + globalCap);
  // 5 个项目，每项目 130 行（> 每项目 100）
  for (let p = 0; p < 5; p++) {
    for (let i = 0; i < 130; i++) {
      rows.push({
        key: 'C:/tmp/proj' + p + '/out_' + i + '.mp4',
        name: 'out_' + i + '.mp4',
        fullPath: 'C:/tmp/proj' + p + '/out_' + i + '.mp4',
        relPath: '06_EXPORT输出成片/out_' + i + '.mp4',
        ext: 'mp4',
        mtimeMs: 1000000 + p * 10000 + i,
        projId: 'P' + p,
        projName: '项目' + p,
        projPath: 'C:/tmp/proj' + p
      });
    }
  }
  const report = R.buildRecentOutputsReport(rows, {
    limit: globalCap,
    projectLimit: projectCap,
    nowMs: 2000000,
    pathExists: () => true
  });
  check(report.rows.length === 300, 'global rows=' + report.rows.length);
  check(report.stats.total === 650, 'total=' + report.stats.total);
  check(report.stats.capped === true && report.stats.projectCapped === true && report.stats.globalCapped === true, 'capped flags');
  check(report.stats.perProjectLimit === 100 && report.stats.globalLimit === 300, 'stats limits');
  const perProj = {};
  for (const r of report.rows) perProj[r.projId] = (perProj[r.projId] || 0) + 1;
  check(Object.keys(perProj).every(k => perProj[k] <= 100), 'per-project <=100: ' + JSON.stringify(perProj));
  check(report.rows.every((r, i, a) => i === 0 || Number(a[i - 1].mtimeMs) >= Number(r.mtimeMs)), 'sorted desc');
});

test('report：扫描序列行与台账序列行同身份合并；缺失行保留置灰；文件行合并保留台账字段', () => {
  const dirFull = 'C:/tmp/proj/06_EXPORT输出成片/seq';
  const scannedSeq = {
    key: dirFull + '/shot_0001.png',
    name: 'shot_<帧号>',
    fullPath: dirFull,
    relPath: '06_EXPORT输出成片\\seq\\shot_<帧号>',
    ext: 'PNG',
    mtime: 5000,
    kind: 'sequence',
    frameCount: 3,
    first: 'shot_0001.png',
    last: 'shot_0003.png',
    prefix: 'shot_',
    size: 300,
    exists: true,
    projId: 'P1',
    projName: '项目一',
    projPath: 'C:/tmp/proj',
    outputKey: dirFull + '/shot_0001.png'
  };
  const ledgerSeq = {
    key: 'ledger:seq-1',
    name: 'shot_<帧号>',
    fullPath: dirFull,
    relPath: '06_EXPORT输出成片\\seq\\shot_<帧号>',
    ext: 'PNG',
    mtime: 5000,
    kind: 'sequence',
    frameCount: 3,
    first: 'shot_0001.png',
    last: 'shot_0003.png',
    prefix: 'shot_',
    size: 300,
    exists: true,
    ledgerId: 'seq-1',
    source: { displayName: '镜头A', version: 'V01', kindLabel: 'AE', hostLabel: 'AE' },
    action: 'ae_render',
    actionLabel: 'AE 渲染',
    status: 'final',
    host: 'AE',
    note: '台账备注',
    projId: 'P1',
    projName: '项目一',
    projPath: 'C:/tmp/proj',
    outputKey: 'ledger:seq-1'
  };
  const scanFile = {
    key: 'C:/tmp/proj/06_EXPORT输出成片/a.mp4', name: 'a.mp4', fullPath: 'C:/tmp/proj/06_EXPORT输出成片/a.mp4',
    relPath: '06_EXPORT输出成片/a.mp4', ext: 'mp4', mtime: 4000, kind: 'file', exists: true,
    projId: 'P1', projName: '项目一', projPath: 'C:/tmp/proj'
  };
  const ledgerFile = Object.assign({}, scanFile, {
    key: 'ledger:file-1', outputKey: 'ledger:file-1', ledgerId: 'file-1', note: '文件备注',
    source: { displayName: '品牌片', version: 'V02', kindLabel: 'C4D', hostLabel: 'C4D' }, status: 'delivered'
  });
  const missing = {
    key: 'ledger:miss-1', outputKey: 'ledger:miss-1', ledgerId: 'miss-1', name: 'missing.mp4',
    fullPath: 'C:/tmp/proj/06_EXPORT输出成片/missing.mp4', relPath: '06_EXPORT输出成片/missing.mp4',
    ext: 'mp4', mtime: 6000, kind: 'file', ledgerId: 'miss-1', projId: 'P1', projName: '项目一', projPath: 'C:/tmp/proj'
  };
  const report = R.buildRecentOutputsReport([scannedSeq, ledgerSeq, scanFile, ledgerFile, missing], {
    limit: 300,
    projectLimit: 100,
    nowMs: 9000,
    pathExists: p => !/missing\.mp4$/.test(String(p))
  });
  check(report.rows.length === 3, 'merged rows=' + report.rows.length + ' ' + report.rows.map(r => r.fileName).join(','));
  const seqRow = report.rows.find(r => r.kind === 'sequence');
  check(!!seqRow && seqRow.ledgerId === 'seq-1' && seqRow.sourceLabel.indexOf('镜头A') >= 0 && seqRow.note === '台账备注', 'seq merged ledger: ' + JSON.stringify(seqRow && { id: seqRow.ledgerId, src: seqRow.sourceLabel, note: seqRow.note }));
  const fileRow = report.rows.find(r => r.kind === 'file' && /a\.mp4$/.test(r.fullPath));
  check(!!fileRow && fileRow.ledgerId === 'file-1' && fileRow.note === '文件备注', 'file merged ledger');
  const missRow = report.rows.find(r => /missing\.mp4$/.test(r.fullPath));
  check(!!missRow && missRow.missing === true && missRow.exists === false, 'missing preserved');
});

test('临时大目录性能：9 项目 x（240 帧序列 + 120 单文件 + 若干散帧），折叠 + 上限合并耗时', () => {
  const root = path.join(RUN_TMP, 'root');
  const projects = [];
  for (let p = 0; p < 9; p++) {
    const proj = path.join(root, 'P10' + p + '_20261219_测试项目');
    const exp = path.join(proj, '06_EXPORT输出成片', '03_FINAL最终交付');
    const seqDir = path.join(proj, '03_AE合成工程', '06_AE渲染输出', 'SC0' + p);
    fs.mkdirSync(exp, { recursive: true });
    fs.mkdirSync(seqDir, { recursive: true });
    for (let i = 0; i < 120; i++) {
      const f = path.join(exp, 'deliver_' + p + '_' + String(i).padStart(4, '0') + '_final.mp4');
      fs.writeFileSync(f, Buffer.alloc(16, 1));
      const tm = new Date(2026, 11, 19, 10, 0, i % 60);
      fs.utimesSync(f, tm, tm);
    }
    for (let i = 1; i <= 240; i++) {
      const f = path.join(seqDir, 'SC0' + p + '_comp_' + String(i).padStart(4, '0') + '.png');
      fs.writeFileSync(f, Buffer.alloc(8, 2));
      const tm = new Date(2026, 11, 19, 11, 0, i % 60);
      fs.utimesSync(f, tm, tm);
    }
    projects.push({ proj, exp, seqDir });
  }
  // 模拟真实 walk：逐目录 readdir + stat，再交给核心折叠
  const t0 = Date.now();
  const walkRows = [];
  const walkSync = (dir, projPath) => {
    const ents = fs.readdirSync(dir, { withFileTypes: true });
    const files = [];
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walkSync(full, projPath); continue; }
      const ext = path.extname(ent.name).toLowerCase();
      if (EXTS.indexOf(ext) < 0) continue;
      const st = fs.statSync(full);
      files.push({ name: ent.name, size: st.size, mtimeMs: st.mtimeMs, full, rel: path.relative(projPath, full) });
    }
    if (!files.length) return;
    const folded = R.foldRecentMediaEntries(files, { extList: EXTS });
    for (const item of folded) {
      if (item.kind === 'sequence') {
        const firstFull = path.join(dir, item.first);
        const relDir = path.relative(projPath, dir);
        walkRows.push({
          key: firstFull, name: item.prefix + '<帧号>', fullPath: dir,
          relPath: path.join(relDir, item.prefix + '<帧号>'), ext: item.ext.toUpperCase(),
          mtime: item.mtimeMs, size: item.size, kind: 'sequence', frameCount: item.frameCount,
          first: item.first, last: item.last, prefix: item.prefix, exists: true,
          projId: projPath, projName: path.basename(projPath), projPath: projPath
        });
      } else {
        const ent = files.find(x => x.name === item.name);
        walkRows.push({
          key: ent.full, name: item.name, fullPath: ent.full, relPath: ent.rel,
          ext: item.ext.toUpperCase(), mtime: item.mtimeMs, size: item.size, kind: 'file', exists: true,
          projId: projPath, projName: path.basename(projPath), projPath: projPath
        });
      }
    }
  };
  for (const p of projects) walkSync(p.proj, p.proj);
  const tScan = Date.now();
  const report = R.buildRecentOutputsReport(walkRows, { limit: 300, projectLimit: 100, nowMs: Date.now(), pathExists: () => true });
  const tReport = Date.now();
  const seqRows = walkRows.filter(r => r.kind === 'sequence');
  console.log('[perf] projects=9 files=3240 foldedRows=' + walkRows.length + ' seqRows=' + seqRows.length + ' reportRows=' + report.rows.length +
    ' scanFoldMs=' + (tScan - t0) + ' reportMs=' + (tReport - tScan));
  check(seqRows.length === 9, '序列行应为 9 条，实际 ' + seqRows.length);
  check(seqRows.every(r => r.frameCount === 240), '每个序列 240 帧');
  check(walkRows.length === 9 * (120 + 1), 'folded rows=' + walkRows.length);
  check(report.rows.length === 300, 'global cap 300 actual ' + report.rows.length);
  check(report.stats.total === 9 * 121, 'total=' + report.stats.total);
  check(report.stats.capped && report.stats.projectCapped && report.stats.globalCapped, 'capped flags');
  const perProj = {};
  report.rows.forEach(r => { perProj[r.projId] = (perProj[r.projId] || 0) + 1; });
  check(Object.keys(perProj).length === 9 && Object.keys(perProj).every(k => perProj[k] <= 100), '所有项目均出现且 <=100: ' + JSON.stringify(Object.values(perProj)));
});

try { fs.rmSync(RUN_TMP, { recursive: true, force: true }); } catch (e) {}

console.log('[recent-outs-unit] RESULT ' + (failures.length ? 'FAIL' : 'PASS') + ' (' + passed + '/' + total + ')');
if (failures.length) {
  failures.forEach(f => console.log('  FAIL ' + f.name + ': ' + (f.error && f.error.stack || f.error)));
  process.exit(1);
}
