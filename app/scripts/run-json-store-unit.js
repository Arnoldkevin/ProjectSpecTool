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

/* @@MORE@@ */

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
process.exit(failed ? 1 : 0);
