#!/usr/bin/env node
/* 草稿库单测。 */
'use strict';
const { APP, AE, assert, fs, path, put, readJ, test, run } = require('./lib/core-test');
const { DRAFT_TTL_MS } = require(path.join(APP, 'core', 'drafts'));

test('草稿保存、重启读取和删除', (box) => {
  const c = box.core();
  const k = 'd:\\p|a.aep|note';
  assert.ok(c.setDraft({ key: k, text: '新', base: '旧' }).ok);
  const saved = readJ(path.join(box.ud, 'drafts.json')).drafts[k];
  assert.deepStrictEqual(Object.keys(saved).sort(), ['at', 'base', 'text']);
  const c2 = box.core();
  assert.strictEqual(c2.listDrafts()[k].base, '旧');
  assert.ok(c2.deleteDraft(k).ok);
  assert.deepStrictEqual(box.core().listDrafts(), {});
});

test('超过 30 天自动清理，损坏文件不影响使用', (box) => {
  const f = path.join(box.ud, 'drafts.json');
  put(f, { version: 1, drafts: { 'p|a|note': { text: 'x', base: '', at: Date.now() - DRAFT_TTL_MS - 1000 }, 'p|b|note': { text: 'y', base: '', at: Date.now() } } });
  assert.deepStrictEqual(Object.keys(box.core().listDrafts()), ['p|b|note']);
  assert.deepStrictEqual(Object.keys(readJ(f).drafts), ['p|b|note']);
  put(f, '{bad');
  const c = box.core();
  assert.deepStrictEqual(c.listDrafts(), {});
  assert.strictEqual(c.setDraft({ key: 'bad', text: 'x' }).ok, false);
  assert.strictEqual(c.setDraft({ key: 'p|a|note', text: 1 }).ok, false);
});

test('改名时草稿跟随', async (box) => {
  const rel = AE + '\\片头_1201.aep';
  const p = box.project('P001_20261201_甲_乙', [rel]);
  const c = box.core();
  const key = (r) => p.toLowerCase() + '|' + r.toLowerCase() + '|note';
  c.setDraft({ key: key(rel), text: 'x', base: '' });
  const r = await c.renameProjectFile({ projectPath: p, relPath: rel, newContent: '开场' });
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(Object.keys(c.listDrafts()), [key(r.newRelPath)]);
});
run();
