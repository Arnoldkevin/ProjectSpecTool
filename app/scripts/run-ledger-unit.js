#!/usr/bin/env node
/*
 * 产出关联 / 台账 2A 纯 Node 单元测试（app/ledger-core.js）。
 *
 * 不启动 Electron / 宿主软件；所有文件写入均在本次临时目录内。
 * 覆盖：事件构造与校验、路径规范化与越界拒绝、追加（UTF-8 无 BOM / LF / 补换行 / 失败抛错）、
 * 读取容错与计数、id 去重、60s 语义去重、update 白名单折叠（最后写入者胜）、
 * 上限截断、fp 预留、pending 单文件/序列确认匹配、缓存键。
 *
 * Run: node app/scripts/run-ledger-unit.js
 * 可用 PST_LEDGER_TEST_TMP 指定临时目录（例如 D 盘）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const L = require(path.join(REPO_ROOT, 'app', 'ledger-core.js'));

const BASE_TMP = process.env.PST_LEDGER_TEST_TMP || os.tmpdir();
fs.mkdirSync(BASE_TMP, { recursive: true });
const RUN_TMP = fs.mkdtempSync(path.join(BASE_TMP, 'pst-ledger-node-'));

let total = 0;
let passed = 0;
const failures = [];

function check(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}
function eq(a, b, msg) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) throw new Error((msg || 'not equal') + ': ' + sa + ' !== ' + sb);
}
function test(name, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log('PASS  ' + name);
  } catch (e) {
    failures.push({ name, error: e });
    console.log('FAIL  ' + name + ' -> ' + (e && e.message ? e.message : e));
  }
}
let dirSeq = 0;
function freshProject(tag) {
  dirSeq++;
  const dir = path.join(RUN_TMP, 'proj-' + dirSeq + '-' + (tag || 'p'));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function writeLedger(project, lines) {
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, L.LEDGER_FILE), lines, 'utf8');
}

const AT = 1766200000000; // 固定时间戳，避免运行时刻影响去重/确认窗口

function src(over) {
  return Object.assign({ relPath: '03_AE合成工程/01_主工程文件/星河汽车_AE_主合成_V04_凯文.aep', kind: 'AE', contentName: '主合成', version: 'V04' }, over || {});
}
function fileProd(over) {
  return Object.assign({ kind: 'file', relPath: '06_EXPORT输出成片/03_FINAL最终交付版/星河汽车_VF_1080p.mp4', ext: 'mp4', size: 2048, mtimeMs: AT }, over || {});
}
function outFields(over) {
  return Object.assign({
    at: AT, host: 'ae', action: 'film_final', namingMode: 'standard',
    source: src(), produced: fileProd(), status: '', note: '', linkedBy: 'auto'
  }, over || {});
}

// ---------------------------------------------------------------------------
// 常量与路径规范化
// ---------------------------------------------------------------------------
test('常量：台账文件名 / 状态 / 动作 / 字段白名单', () => {
  check(L.LEDGER_FILE === '.project_ledger.ndjson', 'ledger filename');
  check(L.SCHEMA_VERSION === 1, 'schema version');
  eq(L.OUTPUT_STATUSES, ['', 'in_progress', 'final', 'delivered'], 'status whitelist');
  eq(L.OUTPUT_ACTIONS, ['ae_draft', 'ae_handoff', 'ae_render', 'film_draft', 'film_review', 'film_final', 'cg_render', 'blender_render', 'manual'], 'action whitelist');
  eq(L.UPDATE_PATCH_FIELDS, ['note', 'status', 'source', 'linkedBy', 'state', 'produced'], 'patch whitelist');
  eq(L.HOSTS, ['ae', 'c4d', 'blender', 'desktop'], 'hosts');
  eq(L.SAVE_MODES, ['major', 'minor', 'vf', 'draft'], 'save modes');
  check(L.MAX_LINE_BYTES === 16 * 1024 && L.MAX_READ_BYTES === 50 * 1024 * 1024 && L.MAX_LINES === 200000, 'limit constants');
  check(L.DEDUP_WINDOW_MS === 60000 && L.PENDING_SLACK_MS === 5000, 'window constants');
});

test('validateRelPath：统一斜杠 / 保留大小写 / 拒绝绝对、盘符、..、空段、冒号', () => {
  check(L.validateRelPath('03_AE合成工程\\01_主工程文件\\A.aep') === '03_AE合成工程/01_主工程文件/A.aep', 'backslash -> slash preserve case');
  check(L.validateRelPath('Foo/Bar_01.mp4') === 'Foo/Bar_01.mp4', 'preserve case');
  const bad = [
    '', '/abs/a.mp4', '\\abs\\a.mp4', 'C:/x/a.mp4', 'c:\\x\\a.mp4', '../a.mp4', 'a/../b.mp4', 'a/./b.mp4',
    'a//b.mp4', './a.mp4', 'a/b/', 'a/b:c.mp4', '.', '..', null, undefined, 123,
    'a/\u0000b', 'a/b.', 'a/b '
  ];
  for (const v of bad) check(L.validateRelPath(v) === null, '应拒绝: ' + JSON.stringify(v));
  check(L.isSafePrefix('场景渲染_1201_') === true, 'prefix ok');
  check(L.isSafePrefix('a/b_') === false && L.isSafePrefix('..') === false && L.isSafePrefix('') === false, 'prefix reject');
});

test('normalizeProduced：单文件 / 序列字段校验与 fp 预留', () => {
  const f = L.normalizeProduced({ kind: 'file', relPath: 'out\\a.MP4', ext: '.MP4', size: 12.9, mtimeMs: 1234.6 });
  eq(f, { kind: 'file', relPath: 'out/a.MP4', ext: 'mp4', size: 12, mtimeMs: 1235 }, 'file normalize');
  check(!f.fp, '2A 未提供 fp 时不凭空写');
  const fp = L.makeFp({ size: 10, mtimeMs: 1000.4 });
  eq(fp, { size: 10, mtimeMs: 1000 }, 'makeFp only size/mtimeMs');
  const seq = L.buildProducedSequence({ dir: '06_EXPORT输出成片/cg', prefix: '动画_1201_', ext: '.exr', frameCount: 3, size: 300, first: '动画_1201_0001.exr', last: '动画_1201_0003.exr', mtimeMs: 5000 });
  eq(seq, { kind: 'sequence', dir: '06_EXPORT输出成片/cg', prefix: '动画_1201_', ext: 'exr', frameCount: 3, size: 300, first: '动画_1201_0001.exr', last: '动画_1201_0003.exr', mtimeMs: 5000, fp: { size: 300, mtimeMs: 5000 } }, 'sequence build');
  check(L.normalizeProduced({ kind: 'sequence', dir: '../x', prefix: 'a_' }) === null, 'seq dir escape rejected');
  check(L.normalizeProduced({ kind: 'sequence', dir: 'out', prefix: 'a/b' }) === null, 'seq prefix slash rejected');
  check(L.normalizeProduced({ kind: 'file', relPath: '../a.mp4' }) === null, 'file escape rejected');
  check(L.normalizeProduced({ kind: 'file', relPath: 'out/a.mp4', size: -1 }) === null, 'negative size rejected');
  // fp 预留 birthMs 字段读取容错（2B 用；2A 写入不产生）
  const withBirth = L.normalizeProduced({ kind: 'file', relPath: 'out/a.mp4', fp: { size: 5, mtimeMs: 100, birthMs: 50 } });
  eq(withBirth.fp, { size: 5, mtimeMs: 100, birthMs: 50 }, 'fp birthMs reserved accepted');
});

// ---------------------------------------------------------------------------
// 事件构造与校验
// ---------------------------------------------------------------------------
test('buildSaveEvent：字段齐全、namingMode/saveMode/source 可为 null、非法返回 null', () => {
  const ev = L.buildSaveEvent({ at: AT, host: 'c4d', saveMode: 'major', namingMode: 'standard', source: null, produced: fileProd({ relPath: '04_CG三维工程/主场景.c4d', ext: 'c4d' }), id: 'x-1' });
  check(ev && ev.v === 1 && ev.type === 'save' && ev.host === 'c4d' && ev.saveMode === 'major' && ev.namingMode === 'standard', 'save base');
  check(ev.source === null && ev.note === '' && ev.produced.kind === 'file', 'save source null note empty');
  check(typeof L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: src(), produced: fileProd(), id: 'x-2' }).id === 'string', 'save id');
  check(L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'bad', namingMode: 'simple', source: null, produced: fileProd() }) === null, 'bad saveMode');
  check(L.buildSaveEvent({ at: AT, host: 'nope', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd() }) === null, 'bad host');
  check(L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'standard', source: { relPath: '../x.aep', kind: 'AE' }, produced: fileProd() }) === null, 'bad source escape');
  check(L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'standard', source: null, produced: { kind: 'sequence', dir: 'x', prefix: 'p_' } }) === null, 'save produced must be file');
});

test('buildOutputEvent：pending 默认值 / namingMode 可选 / 状态与 action 白名单', () => {
  const ev = L.buildOutputEvent(outFields({ note: '  保留\n第二行  ' }));
  check(ev && ev.type === 'output' && ev.state === 'pending' && ev.action === 'film_final' && ev.linkedBy === 'auto' && ev.note === '  保留\n第二行  ', 'output base');
  check(ev.namingMode === 'standard', 'output namingMode kept');
  const manual = L.buildOutputEvent({ at: AT, host: 'desktop', action: 'manual', state: 'confirmed', source: null, produced: fileProd() });
  check(manual && manual.state === 'confirmed' && manual.source === null && manual.note === '' && manual.status === '' && manual.linkedBy === '', 'manual defaults');
  check(!Object.prototype.hasOwnProperty.call(manual, 'namingMode'), 'namingMode optional omitted');
  check(L.buildOutputEvent(outFields({ action: 'bogus' })) === null, 'bad action');
  check(L.buildOutputEvent(outFields({ state: 'weird' })) === null, 'bad state');
  check(L.buildOutputEvent(outFields({ status: 'done' })) === null, 'bad status');
  check(L.buildOutputEvent(outFields({ linkedBy: 'x' })) === null, 'bad linkedBy');
  check(L.buildOutputEvent(outFields({ namingMode: 'x' })) === null, 'bad namingMode');
  const seqOut = L.buildOutputEvent(outFields({ host: 'blender', action: 'blender_render', source: src({ relPath: '04_CG三维工程/动画.blend', kind: 'BL' }), produced: { kind: 'sequence', dir: '06_EXPORT输出成片/渲染', prefix: '动画_1201_' } }));
  check(seqOut && seqOut.produced.kind === 'sequence', 'sequence output ok');
  const long = L.buildOutputEvent(outFields({ note: 'x'.repeat(600) }));
  check(long.note.length === 500, 'note capped 500');
});

test('source.kind：规范值保留；Blender 旧别名兼容折叠为 BL；未知 kind 置空', () => {
  for (const k of ['AE', 'C4D', 'BL', 'PR']) {
    check(L.buildSource({ relPath: '03_AE合成工程/工程', kind: k, contentName: '内容', version: 'V01' }).kind === k, 'canonical ' + k);
  }
  check(L.normalizeSource({ relPath: '04_CG三维工程/动画.blend', kind: 'Blender', contentName: '动画', version: 'V01' }).kind === 'BL', 'Blender 别名 -> BL');
  check(L.normalizeSource({ relPath: '04_CG三维工程/动画.blend', kind: '  blender  ' }).kind === 'BL', 'Blender 别名忽略大小写/空白');
  check(L.buildSource({ relPath: '04_CG三维工程/动画.blend', kind: 'Blender' }).kind === 'BL', 'buildSource 同样走别名');
  check(L.normalizeSource({ relPath: 'x.aep', kind: 'BlenderX' }).kind === '', '未知 kind 置空');
  check(L.normalizeSource({ relPath: 'x.aep', kind: 'constructor' }).kind === '', '原型键不作为别名');
  const p = freshProject('blender-alias');
  writeLedger(p, JSON.stringify({
    v: 1, id: AT + '-blender-old-1', at: AT, type: 'output', host: 'blender',
    action: 'blender_render', state: 'confirmed',
    source: { relPath: '04_CG三维工程/动画.blend', kind: 'Blender', contentName: '动画', version: 'V01' },
    produced: { kind: 'sequence', dir: '06_EXPORT输出成片/bl', prefix: '动画_1201_' },
    status: '', note: '', linkedBy: 'auto'
  }) + '\n');
  const r = L.readLedger(p);
  check(r.events.length === 1 && !!r.events[0].source && r.events[0].source.kind === 'BL', '旧原始行 kind:"Blender" 读取后规范为 BL');
  check(r.items.length === 1 && r.items[0].source && r.items[0].source.kind === 'BL', '折叠后 source.kind 为 BL');
});

test('buildUpdateEvent：仅白名单字段，非法值整条拒绝，额外字段丢弃', () => {
  const u = L.buildUpdateEvent({ at: AT, host: 'desktop', targetId: 'out-1', patch: { note: 'ok', status: 'final', source: src(), linkedBy: 'manual', state: 'confirmed', produced: fileProd(), type: 'save', host: 'ae', id: 'hack', at: 1, junk: 1 } });
  check(u && u.type === 'update' && u.targetId === 'out-1', 'update base');
  eq(Object.keys(u.patch).sort(), ['linkedBy', 'note', 'produced', 'source', 'state', 'status'], 'patch whitelist only');
  check(L.buildUpdateEvent({ at: AT, targetId: 'a', patch: { type: 'save', host: 'ae' } }) === null, 'only prohibited keys -> invalid');
  check(L.buildUpdateEvent({ at: AT, targetId: 'a', patch: { status: 'bad' } }) === null, 'bad status rejects patch');
  check(L.buildUpdateEvent({ at: AT, targetId: 'a', patch: {} }) === null, 'empty patch invalid');
  check(L.buildUpdateEvent({ at: AT, targetId: '', patch: { note: 'x' } }) === null, 'missing target');
  const clear = L.buildUpdateEvent({ at: AT, targetId: 'a', patch: { source: null, note: '', status: '' } });
  eq(clear.patch, { note: '', status: '', source: null }, 'clear fields allowed');
});

test('validateEvent：未知版本 / 缺字段 / 非对象拒绝；额外字段被剥离', () => {
  const good = L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd(), id: 'e1' });
  const raw = Object.assign({}, good, { extraTop: 1, produced: Object.assign({}, good.produced, { extra: true }) });
  const v = L.validateEvent(raw);
  check(v.ok && !Object.prototype.hasOwnProperty.call(v.event, 'extraTop') && !Object.prototype.hasOwnProperty.call(v.event.produced, 'extra'), 'strip extras');
  for (const bad of [
    null, [], 'x', {},
    Object.assign({}, good, { v: 2 }),
    Object.assign({}, good, { v: '1' }),
    Object.assign({}, good, { type: 'nope' }),
    Object.assign({}, good, { id: '' }),
    Object.assign({}, good, { id: 'a b' }),
    Object.assign({}, good, { at: 'not-a-number' }),
    Object.assign({}, good, { at: 0 }),
    Object.assign({}, good, { host: 'unknown' })
  ]) {
    check(L.validateEvent(bad).ok === false, '应拒绝: ' + JSON.stringify(bad).slice(0, 80));
  }
  check(/^[0-9]+-ae-[0-9a-f]{8}$/.test(L.newEventId(AT, 'ae')), 'event id format at-host-random');
});

// ---------------------------------------------------------------------------
// 追加写入
// ---------------------------------------------------------------------------
test('append：UTF-8 无 BOM、LF、紧凑 JSON 一行一条；文件非空缺换行时先补 \\n', () => {
  const p = freshProject('append');
  const e1 = L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd(), id: 'e1' });
  const e2 = L.buildOutputEvent(outFields({ id: 'e2', host: 'c4d', action: 'cg_render', produced: { kind: 'sequence', dir: '06_EXPORT输出成片/cg', prefix: '动画_1201_' } }));
  const n = L.appendEvents(p, [e1, e2]);
  const lp = path.join(p, L.LEDGER_FILE);
  const buf = fs.readFileSync(lp);
  check(n === 2, 'append count');
  check(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), '无 BOM');
  const text = buf.toString('utf8');
  check(text.endsWith('\n') && text.indexOf('\r') < 0, 'LF 结尾且无 CR');
  const lines = text.split('\n').filter(Boolean);
  check(lines.length === 2, 'two lines');
  check(lines.every((ln) => ln.indexOf('": ') < 0 && ln.length < 2048), 'compact single line');
  eq(JSON.parse(lines[0]), e1, 'line1 equals event');
  eq(JSON.parse(lines[1]), e2, 'line2 equals event');

  // 手工去掉结尾换行，再追加一条：应自动补 \n，不把两条粘成非法行
  const cut = text.replace(/\n$/, '');
  fs.writeFileSync(lp, cut, 'utf8');
  const e3 = L.buildUpdateEvent({ at: AT + 1000, host: 'desktop', targetId: 'e1', patch: { note: '补换行' }, id: 'e3' });
  L.appendEvent(p, e3);
  const after = fs.readFileSync(lp, 'utf8');
  check(after.indexOf('\r') < 0, 'no CR');
  const ls = after.split('\n').filter(Boolean);
  check(ls.length === 3, '补换行后 3 行');
  eq(JSON.parse(ls[1]), e2, '中间行未被破坏');
  eq(JSON.parse(ls[2]), e3, '追加的 update');
});

test('append：非法事件或不可写路径抛错，不产生半行', () => {
  const p = freshProject('appendfail');
  let threw = false;
  try { L.appendEvent(p, { v: 1, type: 'save' }); } catch (e) { threw = true; }
  check(threw, 'invalid event throws');
  check(!fs.existsSync(path.join(p, L.LEDGER_FILE)), '非法事件不建文件');
  // 把台账路径变成目录，open('a') 失败 -> 抛错
  const p2 = freshProject('appenddir');
  fs.mkdirSync(path.join(p2, L.LEDGER_FILE));
  const good = L.buildUpdateEvent({ at: AT, targetId: 'x', patch: { note: 'a' } });
  let threw2 = false;
  try { L.appendEvent(p2, good); } catch (e) { threw2 = true; }
  check(threw2, '台账路径为目录时抛错');
});

// ---------------------------------------------------------------------------
// 读取容错 / 去重 / 折叠
// ---------------------------------------------------------------------------
test('readLedger：跳过空行 / 坏 JSON / 缺字段 / 未知版本 / 超长行并计数；BOM 容错', () => {
  const p = freshProject('tolerant');
  const ok = L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd(), id: 'ok-1' });
  const longLine = JSON.stringify(Object.assign({}, ok, { id: 'long', produced: fileProd({ relPath: 'out/' + 'x'.repeat(17000) + '.mp4' }) }));
  const lines = [
    '\ufeff' + JSON.stringify(ok),
    '',
    '   ',
    '{not json',
    JSON.stringify({ v: 1, type: 'save' }),
    JSON.stringify(Object.assign({}, ok, { v: 99, id: 'v99' })),
    JSON.stringify(Object.assign({}, ok, { id: 'no-type', type: 'zzz' })),
    JSON.stringify(Object.assign({}, ok, { id: 'bad-at', at: -5 })),
    JSON.stringify({ v: 1, id: 'upd-orphan', at: AT, type: 'update', host: 'desktop', targetId: 'missing', patch: { note: 'x' } }),
    longLine
  ];
  writeLedger(p, lines.join('\r\n') + '\r\n');
  const r = L.readLedger(p);
  check(r.exists && !r.truncated, 'exists not truncated');
  check(r.items.length === 1 && r.items[0].id === 'ok-1', '仅保留有效事件');
  check(r.issues.badJson === 1, 'badJson=' + r.issues.badJson);
  check(r.issues.tooLong === 1, 'tooLong=' + r.issues.tooLong);
  check(r.issues.invalid >= 4, 'invalid=' + r.issues.invalid);
  check(r.issues.orphanUpdates === 1, 'orphan update ignored count');
  check(r.issues.emptyLines === 2, 'empty lines counted (blank, spaces)');

  const missing = L.readLedger(freshProject('missing'));
  check(missing.exists === false && missing.items.length === 0 && missing.issues.skipped === 0, 'missing ledger empty');
});

test('id 去重：重复 id 只保留第一条', () => {
  const p = freshProject('dedupid');
  const e1 = L.buildOutputEvent(outFields({ id: 'same-id', at: AT }));
  const e2 = L.buildOutputEvent(outFields({ id: 'same-id', at: AT + 500000, note: 'diff' }));
  writeLedger(p, L.serializeEvent(e1) + L.serializeEvent(e2));
  const r = L.readLedger(p);
  check(r.items.length === 1 && r.items[0].note === '', 'duplicate id dropped');
  check(r.issues.duplicates === 1, 'duplicates count');
});

test('语义去重：同 type+host+produced（不区分大小写）60s 内只留最早，超窗口保留；不同 host/type 不合并', () => {
  const p = freshProject('dedup60');
  const mk = (id, at, over) => L.buildOutputEvent(outFields(Object.assign({ id, at }, over || {})));
  const events = [
    mk('a1', AT),
    mk('a2', AT + 1000),                                      // 1s -> drop
    mk('a3', AT + 60000),                                     // 60s -> drop (<=60s)
    mk('a4', AT + 60001),                                     // >60s from earliest kept -> keep
    mk('b1', AT + 2000, { host: 'c4d' }),                     // 不同 host -> keep
    mk('c1', AT + 2000, { produced: fileProd({ relPath: '06_EXPORT输出成片/03_FINAL最终交付版/星河汽车_VF_1080p.MP4' }) }), // 大小写不同 -> drop（同 produced）
    mk('d1', AT + 2000, { produced: fileProd({ relPath: '06_EXPORT输出成片/03_FINAL最终交付版/另一条.mp4' }) }),          // 不同 produced -> keep
    L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd(), id: 's1' }),
    L.buildSaveEvent({ at: AT + 10, host: 'ae', saveMode: 'major', namingMode: 'simple', source: null, produced: fileProd(), id: 's2' }) // 同 save 语义 -> drop
  ];
  writeLedger(p, events.map((e) => L.serializeEvent(e)).join(''));
  const r = L.readLedger(p);
  const ids = r.items.map((x) => x.id).sort();
  eq(ids, ['a1', 'a4', 'b1', 'd1', 's1'], 'kept ids');
  check(r.issues.semanticDuplicates === 4, 'semantic dup count=' + r.issues.semanticDuplicates);
});

test('update 折叠：最后写入者胜；不能改 type/host/id/at；source 可清空；pending->confirmed 带 produced', () => {
  const p = freshProject('fold');
  const o = L.buildOutputEvent(outFields({ id: 'o1', state: 'pending', note: '', status: '' }));
  const u1 = L.buildUpdateEvent({ at: AT + 1, host: 'ae', targetId: 'o1', patch: { note: '第一条', status: 'in_progress' }, id: 'u1' });
  const u2 = L.buildUpdateEvent({ at: AT + 2, host: 'desktop', targetId: 'o1', patch: { note: '第二条', status: 'final', source: src({ relPath: '03_AE合成工程/01_主工程文件/新来源.aep', contentName: '新来源', version: 'V05' }), linkedBy: 'manual', state: 'confirmed', produced: fileProd({ size: 9999, mtimeMs: AT + 2, fp: { size: 9999, mtimeMs: AT + 2 } }), type: 'save', host: 'ae', id: 'hack', at: 1 }, id: 'u2' });
  const u3 = L.buildUpdateEvent({ at: AT + 3, host: 'desktop', targetId: 'o1', patch: { note: '', source: null, linkedBy: '' }, id: 'u3' });
  writeLedger(p, [o, u1, u2, u3].map((e) => L.serializeEvent(e)).join(''));
  const r = L.readLedger(p);
  check(r.items.length === 1, 'one folded item');
  const it = r.items[0];
  check(it.type === 'output' && it.host === 'ae' && it.id === 'o1' && it.at === Math.round(AT), 'type/host/id/at immutable');
  check(it.note === '' && it.status === 'final' && it.linkedBy === '' && it.state === 'confirmed', 'last wins');
  check(it.source === null, 'source cleared by last update');
  check(it.produced.size === 9999 && it.produced.fp.size === 9999, 'produced updated + fp kept');
  check(it.action === 'film_final' && it.namingMode === 'standard', 'other fields untouched');
});

test('update 折叠：非法 update 行被跳过，不影响其他事件；孤儿 update 不计入 items', () => {
  const p = freshProject('foldbad');
  const o = L.buildOutputEvent(outFields({ id: 'o1', note: 'old' }));
  const lines = [
    L.serializeEvent(o),
    JSON.stringify({ v: 1, id: 'bad-u', at: AT + 1, type: 'update', host: 'desktop', targetId: 'o1', patch: { status: 'nope' } }),
    JSON.stringify({ v: 1, id: 'bad-u2', at: AT + 2, type: 'update', host: 'desktop', targetId: 'o1', patch: { type: 'save' } }),
    L.serializeEvent(L.buildUpdateEvent({ at: AT + 3, targetId: 'ghost', patch: { note: 'ghost' }, id: 'ghost-u' })),
    L.serializeEvent(L.buildUpdateEvent({ at: AT + 4, targetId: 'o1', patch: { note: 'new', junk: 1 }, id: 'good-u' }))
  ];
  writeLedger(p, lines.join('\n') + '\n');
  const r = L.readLedger(p);
  check(r.items.length === 1 && r.items[0].note === 'new', 'note updated');
  check(r.issues.invalid === 2, 'invalid update lines counted=' + r.issues.invalid);
  check(r.issues.orphanUpdates === 1, 'orphan counted');
});

test('readLedger 上限：超过 maxBytes 截断并丢半行；超过 maxLines 只读最后 N 行；均标记 truncated', () => {
  // 字节截断：构造两条长事件，maxBytes 正好落在第二条中间
  const p = freshProject('truncbytes');
  const e1 = L.buildSaveEvent({ at: AT, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd({ relPath: 'out/第一条_带中文.mp4' }), id: 'e1' });
  const e2 = L.buildSaveEvent({ at: AT + 5000, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd({ relPath: 'out/第二条_带中文.mp4' }), id: 'e2' });
  writeLedger(p, L.serializeEvent(e1) + L.serializeEvent(e2));
  const fullSize = fs.statSync(path.join(p, L.LEDGER_FILE)).size;
  const r1 = L.readLedger(p, { maxBytes: fullSize - 5 });
  check(r1.truncated === true, 'truncated flag');
  check(r1.items.length === 1 && r1.items[0].id === 'e2', '半行被丢弃');
  check(r1.issues.badJson === 0, '半行不算坏 JSON（直接丢弃）');

  // 行数截断
  const p2 = freshProject('trunclines');
  let bulk = '';
  for (let i = 0; i < 8; i++) {
    bulk += L.serializeEvent(L.buildSaveEvent({ at: AT + i * 100000, host: 'ae', saveMode: 'minor', namingMode: 'simple', source: null, produced: fileProd({ relPath: 'out/f' + i + '.mp4' }), id: 'l' + i }));
  }
  writeLedger(p2, bulk);
  const r2 = L.readLedger(p2, { maxLines: 3 });
  check(r2.truncated === true && r2.lineCount === 3 && r2.items.length === 3, 'maxLines honored');
  check(r2.items.map((x) => x.id).join(',') === 'l5,l6,l7', 'last N lines only');
  check(L.MAX_READ_BYTES === 50 * 1024 * 1024 && L.MAX_LINES === 200000, 'default caps');
});

test('6000 行台账完整读取；截断后孤立 update 计数；增量读取与全量一致', () => {
  const mk = (i) => L.buildOutputEvent(outFields({ id: 'b' + i, at: AT + i * 100000, produced: fileProd({ relPath: 'out/b' + i + '.mp4' }) }));
  const up = (id, t, note) => L.buildUpdateEvent({ id, at: AT, host: 'desktop', targetId: t, patch: { note } });
  const p = freshProject('big');
  let bulk = '';
  for (let i = 0; i < 5999; i++) bulk += L.serializeEvent(mk(i));
  writeLedger(p, bulk + L.serializeEvent(up('last', 'b0', '最后一条')));
  const r = L.readLedger(p);
  check(!r.truncated && r.lineCount === 6000 && r.items[0].note === '最后一条', '6000 行完整读取');
  const t = L.readLedger(p, { maxLines: 10 });
  check(t.truncated && t.issues.orphanUpdates === 1 && t.items[t.items.length - 1].id === 'b5998', '孤立 update 计数');
  const size = fs.statSync(path.join(p, L.LEDGER_FILE)).size;
  const firstLen = Buffer.byteLength(L.serializeEvent(mk(0)));
  check(L.readLedger(p, { maxBytes: size - firstLen }).lineCount === 5999, '起点在行首时保留整行');

  const q = freshProject('inc');
  const f = path.join(q, L.LEDGER_FILE);
  writeLedger(q, L.serializeEvent(mk(1)));
  let cur = L.readLedger(q);
  const steps = [L.serializeEvent(mk(2)), L.serializeEvent(up('u1', 'b1', '中文')), 'bad\n\n', L.serializeEvent(mk(2)),
    L.serializeEvent(Object.assign({}, mk(2), { id: 'dup' })), L.serializeEvent(up('u2', 'none', 'x'))];
  for (const s of steps) {
    const before = JSON.stringify(cur);
    fs.appendFileSync(f, s);
    const next = L.readLedger(q, { previous: cur });
    check(JSON.stringify(cur) === before, '旧结果不被修改');
    eq(next, L.readLedger(q), '增量与全量一致');
    if (cur.events.length) check(next.events[0] === cur.events[0], '确实走了增量路径');
    cur = next;
  }
  writeLedger(q, L.serializeEvent(mk(7)) + L.serializeEvent(mk(8)) + L.serializeEvent(mk(9)) + L.serializeEvent(mk(10)) + L.serializeEvent(mk(11)));
  eq(L.readLedger(q, { previous: cur }), L.readLedger(q), '内容被替换时全量重读');
});

test('缓存键包含台账路径 / mtimeMs / size', () => {
  const k1 = L.ledgerCacheKey('D:/x/.project_ledger.ndjson', { mtimeMs: 100, size: 10 });
  const k2 = L.ledgerCacheKey('d:/X/.project_ledger.ndjson', { mtimeMs: 100, size: 10 });
  const k3 = L.ledgerCacheKey('D:/x/.project_ledger.ndjson', { mtimeMs: 101, size: 10 });
  const k4 = L.ledgerCacheKey('D:/x/.project_ledger.ndjson', { mtimeMs: 100, size: 11 });
  check(k1 === k2, 'case-insensitive path key');
  check(k1 !== k3 && k1 !== k4, 'mtime/size change key');
});

// ---------------------------------------------------------------------------
// pending 确认匹配（单文件 / 序列）
// ---------------------------------------------------------------------------
function touchFile(full, content, mtimeMs) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  const d = new Date(mtimeMs);
  fs.utimesSync(full, d, d);
}

test('原生渲染 action 与项目外 external produced：规范化/校验/折叠/去重/不参与 pending 匹配', () => {
  // external 文件 / 序列字段
  const extFile = L.normalizeProduced({ kind: 'file', external: true, absPath: 'C:\\Out\\Seq\\final.MP4', size: 12, mtimeMs: AT });
  check(!!extFile && extFile.kind === 'file' && extFile.external === true && extFile.absPath === 'C:/Out/Seq/final.MP4'
    && extFile.ext === 'mp4' && extFile.size === 12 && extFile.mtimeMs === AT, 'external file normalize: ' + JSON.stringify(extFile));
  const extSeq = L.normalizeProduced({ kind: 'sequence', external: true, absDir: 'D:\\render\\shot\\', prefix: '动画_', ext: '.EXR',
    frameCount: 3, size: 99, first: '动画_0001.exr', last: '动画_0003.exr', mtimeMs: AT, fp: { size: 99, mtimeMs: AT } });
  check(!!extSeq && extSeq.kind === 'sequence' && extSeq.external === true && extSeq.absDir === 'D:/render/shot'
    && extSeq.prefix === '动画_' && extSeq.ext === 'exr' && extSeq.frameCount === 3 && extSeq.fp.size === 99, 'external sequence normalize: ' + JSON.stringify(extSeq));
  // 非法 external 拒绝
  check(L.normalizeProduced({ kind: 'file', external: true, relPath: 'a.mp4' }) === null, 'external file missing absPath rejected');
  check(L.normalizeProduced({ kind: 'file', external: true, absPath: 'relative/a.mp4' }) === null, 'external file relative rejected');
  check(L.normalizeProduced({ kind: 'file', external: true, absPath: 'C:/' }) === null, 'external root rejected');
  check(L.normalizeProduced({ kind: 'sequence', external: true, absDir: 'D:\\x', prefix: '../a' }) === null, 'external seq unsafe prefix rejected');
  check(L.normalizeProduced({ kind: 'sequence', external: true, absDir: 'relative', prefix: 'a_' }) === null, 'external seq relative dir rejected');
  // 项目内仍要求 relPath / dir
  check(L.normalizeProduced({ kind: 'file', relPath: 'out/a.mp4', external: false }).relPath === 'out/a.mp4', 'internal file still ok');
  check(!('external' in L.normalizeProduced({ kind: 'file', relPath: 'out/a.mp4' })), 'internal produced has no external flag');
  check(L.validateEvent({ v: 1, id: 'ext-1', at: AT, type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed',
    source: null, produced: { kind: 'file', external: true, absPath: 'C:/Out/a.mp4', size: 1, mtimeMs: AT } }).ok, 'ae_render external event valid');
  check(!L.validateEvent({ v: 1, id: 'ext-2', at: AT, type: 'output', host: 'ae', action: 'bad_action', state: 'confirmed',
    source: null, produced: fileProd() }).ok, 'unknown action still rejected');
  // 事件往返保留 external；semanticKey 使用绝对路径
  const p = freshProject('external');
  const ev = L.buildOutputEvent(outFields({ id: 'o-ext', host: 'ae', action: 'ae_render', state: 'confirmed',
    produced: { kind: 'file', external: true, absPath: 'C:/Out/a.mp4', size: 7, mtimeMs: AT } }));
  check(!!ev && ev.action === 'ae_render' && ev.produced.external === true, 'buildOutputEvent external ok');
  check(L.producedRelKey(ev.produced) === 'c:/out/a.mp4', 'producedRelKey external lowercase');
  check(L.appendEvent(p, ev) === 1, 'append external event');
  const rd = L.readLedger(p);
  check(rd.items.length === 1 && rd.items[0].produced.external === true && rd.items[0].produced.absPath === 'C:/Out/a.mp4'
    && rd.items[0].action === 'ae_render' && rd.items[0].linkedBy === 'auto', 'readLedger external folded', rd.items[0]);
  // external 相同路径大小写不同视为语义重复（60s 内）
  const evDup = L.buildOutputEvent(outFields({ id: 'o-ext-2', at: AT + 1000, host: 'ae', action: 'ae_render', state: 'confirmed',
    produced: { kind: 'file', external: true, absPath: 'c:\\out\\A.mp4', size: 8, mtimeMs: AT + 1000 } }));
  L.appendEvent(p, evDup);
  const rd2 = L.readLedger(p);
  check(rd2.items.length === 1 && rd2.issues.semanticDuplicates === 1, 'external same path semantic dedupe', rd2.issues);
  // different external abs path not deduped
  const evOther = L.buildOutputEvent(outFields({ id: 'o-ext-3', host: 'ae', action: 'ae_render', state: 'confirmed',
    produced: { kind: 'file', external: true, absPath: 'C:/Out/b.mp4', size: 8, mtimeMs: AT + 1000 } }));
  L.appendEvent(p, evOther);
  check(L.readLedger(p).items.length === 2, 'external different path kept');
  // external produced 不参与 matchPendingOutput（即使文件存在）
  const evPending = L.buildOutputEvent(outFields({ id: 'o-ext-p', host: 'ae', action: 'ae_render', state: 'pending', produced: extFile }));
  check(!!evPending && L.matchPendingOutput(p, evPending) === null, 'external pending never auto-confirmed');
  // update patch 可写 external produced（尺寸/时间变更后保留 external）
  const u = L.buildUpdateEvent({ at: AT + 2000, host: 'desktop', targetId: 'o-ext', patch: {
    state: 'confirmed', produced: { kind: 'file', external: true, absPath: 'C:/Out/a.mp4', size: 9, mtimeMs: AT + 2000 }
  } });
  check(!!u && L.foldEvents([ev, u]).items[0].produced.external === true && L.foldEvents([ev, u]).items[0].produced.size === 9, 'update external produced folded');
});

test('matchPendingOutput 单文件：存在且 size>0 且 mtime>=at-5s 才确认；越界/过旧/空文件保持 pending', () => {
  const p = freshProject('pendingfile');
  const rel = '06_EXPORT输出成片/03_FINAL最终交付版/星河汽车_VF_1080p.mp4';
  const full = path.join(p, rel);
  const ev = L.buildOutputEvent(outFields({ id: 'pf', at: AT, produced: fileProd({ relPath: rel, size: 0, mtimeMs: AT }) }));
  check(L.matchPendingOutput(p, ev) === null, '文件不存在 -> null');
  touchFile(full, '', AT + 1000); // 空文件
  check(L.matchPendingOutput(p, ev) === null, '空文件不确认');
  fs.writeFileSync(full, 'frame-data');
  fs.utimesSync(full, new Date(AT - 6000), new Date(AT - 6000));
  check(L.matchPendingOutput(p, ev) === null, 'mtime 早于 at-5s 不确认');
  fs.utimesSync(full, new Date(AT - 4500), new Date(AT - 4500));
  const hit = L.matchPendingOutput(p, ev);
  check(!!hit && hit.state === 'confirmed' && hit.produced.kind === 'file', '窗口内确认');
  check(hit.produced.size === 10 && hit.produced.ext === 'mp4' && hit.produced.fp && hit.produced.fp.size === 10, '带 size/ext/fp');
  check(Math.abs(hit.produced.fp.mtimeMs - (AT - 4500)) <= 2, 'fp mtime 来自真实文件');

  // 越界 relPath（事件里已不可能通过 normalize，这里验证 resolve 辅助）
  check(L.resolveInsideProject(p, '../outside.mp4') === null, '.. escape rejected');
  check(L.resolveInsideProject(p, 'C:/outside.mp4') === null, 'drive rejected');
  check(L.resolveInsideProject(p, rel) === full, 'inside resolved');
  // 符号链接逃逸（如环境允许创建 symlink；只对创建 symlink 的权限失败降级跳过，
  // 断言失败必须抛出，不能被 catch 当成无权限吞掉）
  const p3 = freshProject('pendinglink');
  const outside = path.join(RUN_TMP, 'outside-secret.mp4');
  fs.writeFileSync(outside, 'secret');
  fs.utimesSync(outside, new Date(AT), new Date(AT));
  const linkPath = path.join(p3, '06_EXPORT输出成片', '03_FINAL最终交付版', '星链.mp4');
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  let symlinkReady = false;
  let symlinkSkipped = false;
  try {
    fs.symlinkSync(outside, linkPath);
    symlinkReady = true;
  } catch (e) {
    if (e && (e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'ENOTSUP')) {
      symlinkSkipped = true; // 无符号链接权限的环境仅跳过该子断言
    } else {
      throw e;
    }
  }
  if (symlinkReady) {
    const linkRel = '06_EXPORT输出成片/03_FINAL最终交付版/星链.mp4';
    const linkEv = L.buildOutputEvent(outFields({ id: 'pl', at: AT, produced: fileProd({ relPath: linkRel }) }));
    check(L.matchPendingOutput(p3, linkEv) === null, 'symlink 逃出项目根不确认');
  } else if (!symlinkSkipped) {
    throw new Error('symlink 未能创建且非权限跳过');
  }
});

test('matchPendingOutput 序列：按 prefix 匹配、窗口内帧统计；旧帧不计；无命中保持 pending', () => {
  const p = freshProject('pendingseq');
  const dirRel = '06_EXPORT输出成片/cg';
  const dirFull = path.join(p, dirRel);
  const ev = L.buildOutputEvent(outFields({
    id: 'ps', host: 'c4d', action: 'cg_render', at: AT,
    produced: { kind: 'sequence', dir: dirRel, prefix: '动画_1201_' }
  }));
  check(L.matchPendingOutput(p, ev) === null, '目录不存在 -> null');
  fs.mkdirSync(dirFull, { recursive: true });
  touchFile(path.join(dirFull, '动画_1201_0001.png'), '11111', AT - 1000);
  touchFile(path.join(dirFull, '动画_1201_0002.png'), '222222', AT + 500);
  touchFile(path.join(dirFull, '动画_1201_0010.png'), '3333333', AT + 900);
  touchFile(path.join(dirFull, '动画_1201_0003.png'), 'old-frame', AT - 20000); // 窗口外旧帧
  touchFile(path.join(dirFull, '别的_0001.png'), 'other', AT + 100);           // 前缀不匹配
  touchFile(path.join(dirFull, '动画_1201_0004.png'), '', AT + 100);            // 空帧不计
  fs.mkdirSync(path.join(dirFull, '动画_1201_sub'), { recursive: true });       // 目录不计
  const hit = L.matchPendingOutput(p, ev);
  check(!!hit && hit.state === 'confirmed' && hit.produced.kind === 'sequence', '确认命中');
  check(hit.produced.frameCount === 3, 'frameCount=' + hit.produced.frameCount);
  check(hit.produced.size === 5 + 6 + 7, 'total size=' + hit.produced.size);
  check(hit.produced.first === '动画_1201_0001.png' && hit.produced.last === '动画_1201_0010.png', 'first/last natural sorted');
  check(hit.produced.ext === 'png', 'ext');
  check(hit.produced.prefix === '动画_1201_' && hit.produced.dir === dirRel, 'dir/prefix kept');
  check(hit.produced.fp && hit.produced.fp.size === 18, 'fp size total');
  check(Math.abs(hit.produced.mtimeMs - (AT + 900)) <= 2, 'mtime max');
  // 不区分大小写前缀
  fs.mkdirSync(path.join(p, '06_EXPORT输出成片/cg2'), { recursive: true });
  touchFile(path.join(p, '06_EXPORT输出成片/cg2/SCENE_01_0001.exr'), 'abc', AT + 10);
  const ev2 = L.buildOutputEvent(outFields({ id: 'ps2', host: 'blender', action: 'blender_render', at: AT, produced: { kind: 'sequence', dir: '06_EXPORT输出成片/cg2', prefix: 'scene_01_' } }));
  const hit2 = L.matchPendingOutput(p, ev2);
  check(!!hit2 && hit2.produced.frameCount === 1 && hit2.produced.ext === 'exr' && hit2.produced.first === 'SCENE_01_0001.exr', 'case-insensitive prefix');
  // 只命中窗口外旧帧 -> null
  const dirOld = '06_EXPORT输出成片/oldseq';
  touchFile(path.join(p, dirOld, '旧_0001.png'), 'x', AT - 60000);
  const evOld = L.buildOutputEvent(outFields({ id: 'ps3', at: AT, produced: { kind: 'sequence', dir: dirOld, prefix: '旧_' } }));
  check(L.matchPendingOutput(p, evOld) === null, '仅旧帧不确认');
});

// ---------------------------------------------------------------------------
// 汇总与清理
// ---------------------------------------------------------------------------
try { fs.rmSync(RUN_TMP, { recursive: true, force: true }); } catch (e) {}

console.log('SUMMARY: passed=' + passed + ' failed=' + failures.length + ' total=' + total);
if (failures.length) {
  failures.forEach((f) => {
    console.log('--- ' + f.name);
    if (f.error && f.error.stack) console.log(f.error.stack);
  });
  process.exit(1);
}
process.exit(0);
