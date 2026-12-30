#!/usr/bin/env node
/* 单元测试：app/core/logger.js 与 app/core/json-store.js 等核心存储模块。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const BASE = process.env.PST_STORE_TEST_TMP || os.tmpdir();
fs.mkdirSync(BASE, { recursive: true });
const TMP = fs.mkdtempSync(path.join(BASE, 'pst-store-'));
let passed = 0, failed = 0, seq = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
function freshDir() { const d = path.join(TMP, 'c' + (++seq)); fs.mkdirSync(d, { recursive: true }); return d; }
const readLines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

/* ---------------- logger ---------------- */
const { createLogger } = require('../core/logger');

test('logger: JSON 行格式与级别过滤', () => {
  const d = freshDir();
  const log = createLogger({ dir: d });
  log.debug('s', 'hidden');
  log.info('s', 'hello');
  const err = new Error('boom'); err.code = 'EPERM';
  log.error('s', 'bad', err);
  const rows = readLines(path.join(d, 'app.log'));
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual([rows[0].level, rows[0].scope, rows[0].msg], ['info', 's', 'hello']);
  assert.ok(rows[0].t);
  assert.strictEqual(rows[1].code, 'EPERM');
  assert.strictEqual(rows[1].detail, 'boom');
});

test('logger: 轮转并保留 3 个历史文件', () => {
  const d = freshDir();
  const log = createLogger({ dir: d, maxBytes: 300 });
  for (let i = 0; i < 60; i++) log.info('s', 'message number ' + i);
  assert.deepStrictEqual(fs.readdirSync(d).sort(), ['app.1.log', 'app.2.log', 'app.3.log', 'app.log']);
  for (const f of fs.readdirSync(d)) assert.ok(fs.statSync(path.join(d, f)).size <= 300);
});

test('logger: 限流并记录被抑制数量', () => {
  const d = freshDir();
  let t = 1000;
  const log = createLogger({ dir: d, now: () => t });
  for (let i = 0; i < 9; i++) log.warn('s', 'same');
  assert.strictEqual(readLines(log.file).length, 5);
  t += 61000;
  log.warn('s', 'same');
  const rows = readLines(log.file);
  assert.strictEqual(rows[5].suppressed, 4);
  assert.strictEqual(rows.length, 7);
});

test('logger: 不记录备注正文和令牌', () => {
  const d = freshDir();
  const log = createLogger({ dir: d });
  log.info('s', 'x token=abc123', { note: '私密备注', token: 'tok999', nested: { password: 'pw' } });
  const raw = fs.readFileSync(log.file, 'utf8');
  for (const s of ['abc123', '私密备注', 'tok999', '"pw"']) assert.ok(!raw.includes(s), s);
});

test('logger: 目录不可写时不抛错', () => {
  const d = freshDir();
  const blocker = path.join(d, 'file');
  fs.writeFileSync(blocker, 'x');
  createLogger({ dir: path.join(blocker, 'logs') }).error('s', 'm');
  createLogger({}).error('s', 'm');
});

/* ---------------- json-store ---------------- */
const { createJsonStore, hasItemsArray } = require('../core/json-store');
function mkStore(extra) {
  const d = freshDir();
  const s = createJsonStore(Object.assign({ backupRoot: path.join(d, 'backups'), sleep: () => {} }, extra));
  return { d, s, f: path.join(d, 'data.json') };
}
const errWith = (code) => Object.assign(new Error(code), { code });
const OPT = { category: 'notes', validate: hasItemsArray, defaults: () => ({ version: 1, items: [] }) };

test('store: 读取状态', () => {
  const { s, f } = mkStore();
  assert.strictEqual(s.readJson(f).status, 'missing');
  fs.writeFileSync(f, '\uFEFF{"a":1}');
  const r = s.readJson(f);
  assert.deepStrictEqual([r.status, r.hadBom, r.data.a], ['ok', true, 1]);
  fs.writeFileSync(f, '{"p":"D:\\Project"}');
  assert.strictEqual(s.readJson(f).data.p, 'D:\\Project');
  fs.writeFileSync(f, '');
  assert.strictEqual(s.readJson(f).status, 'corrupt');
});

test('store: 拒绝覆盖损坏文件', () => {
  const { s, f } = mkStore();
  for (const bad of ['{"items":[{"a":', '', '[]', '{"items":{}}']) {
    fs.writeFileSync(f, bad);
    const r = s.updateJson(f, (o) => { o.items = []; }, OPT);
    assert.strictEqual(r.code, 'DATA_CORRUPT');
    assert.strictEqual(fs.readFileSync(f, 'utf8'), bad);
  }
  assert.strictEqual(fs.readdirSync(s.backupDir(f, 'notes')).filter((n) => n.endsWith('.corrupt')).length, 4);
});

test('store: 被占用的文件重试后拒绝写入', () => {
  let calls = 0;
  const { s, f } = mkStore({ readFile: () => { calls++; throw errWith('EBUSY'); } });
  fs.writeFileSync(f, '{"items":[]}');
  assert.strictEqual(s.updateJson(f, () => {}, OPT).code, 'UNREADABLE');
  assert.strictEqual(calls, 4);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '{"items":[]}');
});

test('store: 替换失败时原文件完好且无残留', () => {
  let calls = 0;
  const { d, s, f } = mkStore({ rename: (a, b) => { if (b.endsWith('data.json')) { calls++; throw errWith('EPERM'); } fs.renameSync(a, b); } });
  fs.writeFileSync(f, '{"items":[1]}');
  const r = s.updateJson(f, (o) => { o.items.push(2); }, OPT);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(calls, 6);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '{"items":[1]}');
  assert.deepStrictEqual(fs.readdirSync(d).sort(), ['backups', 'data.json']);
});

test('store: 写入前被外部修改则重试合并', () => {
  const { s, f } = mkStore({ beforeCommit: (file, i) => { if (i === 0) fs.writeFileSync(file, '{"items":["ext"]}'); } });
  fs.writeFileSync(f, '{"items":[]}');
  assert.ok(s.updateJson(f, (o) => { o.items.push('mine'); }, OPT).ok);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).items, ['ext', 'mine']);
  let n = 0;
  const busy = mkStore({ beforeCommit: (file) => fs.writeFileSync(file, JSON.stringify({ items: [++n] })) });
  assert.strictEqual(busy.s.updateJson(busy.f, () => {}, OPT).code, 'CONFLICT_BUSY');
});

test('store: 锁占用与残留锁', () => {
  const { s, f } = mkStore({ lockWaitMs: 100 });
  fs.mkdirSync(f + '.lock');
  assert.strictEqual(s.updateJson(f, () => {}, OPT).code, 'LOCKED');
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(f + '.lock', old, old);
  assert.ok(s.updateJson(f, () => {}, OPT).ok);
  assert.ok(!fs.existsSync(f + '.lock'));
});

test('store: 恢复 AE 中断的替换', () => {
  const { s, f } = mkStore();
  fs.writeFileSync(f + '.bak-swap', '{"items":[1]}');
  assert.deepStrictEqual(s.readJson(f).data.items, [1]);
});

test('store: 两个进程并发追加不丢数据', () => {
  const { d, f } = mkStore();
  const worker = path.join(d, 'w.js');
  fs.writeFileSync(worker, `const {createJsonStore}=require(${JSON.stringify(require.resolve('../core/json-store'))});
const s=createJsonStore({lockWaitMs:20000});
for(let i=0;i<100;i++){const r=s.updateJson(${JSON.stringify(f)},o=>{o.items.push(i)},{defaults:()=>({items:[]})});if(!r.ok)process.exit(2);}`);
  const runner = `const cp=require('child_process');for(let i=0;i<2;i++)cp.spawn(process.execPath,[${JSON.stringify(worker)}],{stdio:'inherit'}).on('exit',c=>{if(c)process.exit(c);});`;
  require('child_process').execFileSync(process.execPath, ['-e', runner]);
  assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).items.length, 200);
});

test('store: 备份去重、限频、轮转', () => {
  let t = new Date(2026, 10, 1, 12).getTime();
  const { s, f } = mkStore({ now: () => t });
  s.backup(f, '{"a":1}', 'config');
  s.backup(f, '{"a":1}', 'config');
  assert.strictEqual(s.listBackups(f, 'config').length, 1);
  t += 1000;
  assert.strictEqual(s.backup(f, '{"a":2}', 'config', { minIntervalMs: 600000 }), null);
  assert.ok(s.backup(f, '{"a":2}', 'config', { minIntervalMs: 600000, force: true }));
  s.backup(f, '{"g":1}', 'config', { guarded: true });
  t += 40 * 86400000;
  for (let day = 0; day < 3; day++) { t += 86400000; s.backup(f, `{"d":${day}}`, 'config'); t += 10; s.backup(f, `{"e":${day}}`, 'config'); }
  t += 86400000;
  for (let i = 0; i < 25; i++) { t += 10; s.backup(f, `{"i":${i}}`, 'config'); }
  const list = s.listBackups(f, 'config');
  assert.strictEqual(list.filter((b) => !b.guarded).length, 23);
  assert.strictEqual(list.filter((b) => b.guarded).length, 1);
});

test('store: 从备份恢复', () => {
  const { s, f } = mkStore();
  fs.writeFileSync(f, '{"items":[1]}');
  s.updateJson(f, (o) => { o.items.push(2); }, OPT);
  const id = s.listBackups(f, 'notes')[0].id;
  assert.ok(s.restoreBackup(f, id, OPT).ok);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '{"items":[1]}');
  assert.strictEqual(s.listBackups(f, 'notes').length, 2);
  fs.writeFileSync(f, 'broken');
  assert.ok(s.restoreBackup(f, id, OPT).ok);
  assert.strictEqual(s.restoreBackup(f, '../x.json', OPT).ok, false);
});

/* ---------------- notes-guard ---------------- */
function guardEnv() {
  const d = freshDir();
  const store = require('../core/json-store').createJsonStore({ backupRoot: path.join(d, 'b') });
  const proj = path.join(d, 'P001_x'); fs.mkdirSync(proj);
  const f = path.join(proj, '.project_notes.json');
  const make = () => require('../core/notes-guard').createNotesGuard({ store });
  const put = (n) => fs.writeFileSync(f, JSON.stringify({ version: 1, items: Array.from({ length: n }, (_, i) => ({ relPath: 'a' + i + '.aep', note: 'n' })) }));
  return { store, proj, f, make, put, g: make() };
}

test('guard: 触发条件', () => {
  const { isSuspiciousDrop: s } = require('../core/notes-guard');
  assert.ok(s(3, 0)); assert.ok(s(5, 2)); assert.ok(s(10, 4));
  assert.ok(!s(2, 0)); assert.ok(!s(3, 2)); assert.ok(!s(4, 1 + 1)); assert.ok(!s(10, 5)); assert.ok(!s(5, 3));
});

test('guard: 外部清空后保留受保护备份并可恢复', () => {
  const e = guardEnv();
  e.put(4); e.g.observe(e.proj);
  const before = fs.readFileSync(e.f, 'utf8');
  e.put(0); e.g.observe(e.proj);
  assert.strictEqual(e.g.list().length, 1);
  assert.ok(e.store.listBackups(e.f, 'notes')[0].guarded);
  assert.strictEqual(JSON.parse(fs.readFileSync(e.f, 'utf8')).items.length, 0);
  const g2 = e.make(); g2.observe(e.proj);
  assert.strictEqual(g2.list().length, 1);
  assert.ok(g2.restore(e.proj).ok);
  assert.strictEqual(fs.readFileSync(e.f, 'utf8'), before);
  assert.strictEqual(g2.list().length, 0);
});

test('guard: 重启后发现变化，忽略后不再提示', () => {
  const e = guardEnv();
  e.put(6); e.g.observe(e.proj);
  e.put(1);
  const g2 = e.make(); g2.observe(e.proj);
  assert.strictEqual(g2.list().length, 1);
  assert.ok(g2.dismiss(e.proj).ok);
  const g3 = e.make(); g3.observe(e.proj);
  assert.strictEqual(g3.list().length, 0);
});

test('guard: 单条删除、本地写入、损坏内容不触发', () => {
  const e = guardEnv();
  e.put(5); e.g.observe(e.proj);
  e.put(4); e.g.observe(e.proj);
  fs.writeFileSync(e.f, ''); e.g.observe(e.proj);
  e.put(4); e.g.observe(e.proj);
  e.put(0); e.g.accept(e.proj); e.g.observe(e.proj);
  assert.strictEqual(e.g.list().length, 0);
});

/* @@MORE@@ */

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
process.exit(failed ? 1 : 0);
