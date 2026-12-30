#!/usr/bin/env node
/* 改名保持关联单测。 */
'use strict';
const { APP, AE, OUT, assert, fs, path, put, readJ, test, run } = require('./lib/core-test');
const L = require(path.join(APP, 'ledger-core'));

const PREV = AE + '\\旧版_1130.aep', CUR = AE + '\\片头_1201.aep', NEXT = AE + '\\新版_1202.aep', MOVIE = OUT + '\\成片.mp4';
const AT = 1766200000000;
const src = (rel) => ({ relPath: rel, kind: 'AE', contentName: '旧内容', version: '旧版本' });
const prod = (rel) => ({ kind: 'file', relPath: rel, size: 4, mtimeMs: AT });
const norm = (r) => r.replace(/\\/g, '/');

function setup(box) {
  const p = box.project('P001_20261201_甲_乙', [PREV, CUR, NEXT, MOVIE]);
  put(path.join(p, '.project_notes.json'), { version: 1, items: [{ relPath: CUR, kind: 'AE', star: 'main', note: '备注', updatedAt: '2026-12-01 10:00' }] });
  L.appendEvents(p, [
    L.buildSaveEvent({ id: 's1', at: AT, host: 'ae', saveMode: 'minor', source: src(PREV), produced: prod(CUR) }),
    L.buildSaveEvent({ id: 's2', at: AT, host: 'ae', saveMode: 'minor', source: src(CUR), produced: prod(NEXT) }),
    L.buildOutputEvent({ id: 'o1', at: AT, host: 'ae', action: 'film_final', state: 'confirmed', source: src(CUR), produced: prod(MOVIE), linkedBy: 'auto' }),
    L.buildOutputEvent({ id: 'o2', at: AT + 1e6, host: 'ae', action: 'film_final', state: 'confirmed', source: src(PREV), produced: prod(OUT + '\\其他.mp4') })
  ]);
  return p;
}
const ops = (box) => { try { return fs.readdirSync(path.join(box.ud, 'ops')); } catch (e) { return []; } };
const NEW = AE + '\\开场_1201.aep';
const rename = (c, p) => c.renameProjectFile({ projectPath: p, relPath: CUR, newContent: '开场' });

function assertMoved(box, p, c) {
  assert.ok(fs.existsSync(path.join(p, NEW)) && !fs.existsSync(path.join(p, CUR)));
  const items = readJ(path.join(p, '.project_notes.json')).items;
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].relPath, NEW);
  assert.strictEqual(items[0].note, '备注');
  assert.ok(fs.readFileSync(path.join(p, '工程备忘.txt'), 'utf8').includes('开场_1201'));
  const fold = L.readLedger(p);
  assert.strictEqual(fold.lineCount, 7, '三条更新且无重复');
  const by = Object.fromEntries(fold.items.map((i) => [i.id, i]));
  assert.strictEqual(by.s1.produced.relPath, norm(NEW));
  assert.strictEqual(by.s1.produced.size, 4);
  assert.strictEqual(by.s1.source.relPath, norm(PREV));
  assert.strictEqual(by.s2.source.relPath, norm(NEW));
  assert.strictEqual(by.o1.source.contentName, '开场');
  assert.strictEqual(by.o1.source.version, '简洁');
  assert.strictEqual(by.o2.source.relPath, norm(PREV));
  const shown = c.buildSourceDisplay(p, by.o1, c.loadRules());
  assert.ok(shown.exists && shown.displayName === '开场');
  const out = c.getProjectDetail(p).outputs.find((o) => o.ledgerId === 'o1');
  assert.ok(JSON.stringify(out).includes('开场_1201'), JSON.stringify(out));
  assert.deepStrictEqual(ops(box), []);
}

test('改名后备注、产出、来源和版本链都指向新文件', async (box) => {
  const p = setup(box), c = box.core();
  const evs = [];
  c.events.subscribe((e) => evs.push(e.type));
  const r = await rename(c, p);
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.warning, '');
  assert.ok(evs.includes('files'));
  assertMoved(box, p, c);
});

test('没有备注和台账时不新建这些文件', async (box) => {
  const p = box.project('P001_20261201_甲_乙', [CUR]);
  assert.ok((await rename(box.core(), p)).ok);
  assert.deepStrictEqual(fs.readdirSync(p), ['03_AE合成工程']);
});

test('预检失败时不改名', async (box) => {
  const p = setup(box), c = box.core();
  const lf = L.ledgerPathFor(p);
  fs.chmodSync(lf, 0o444);
  let r = await rename(c, p);
  fs.chmodSync(lf, 0o666);
  assert.ok(!r.ok && r.error.includes('台账'), r.error);
  put(path.join(p, '.project_notes.json'), '{broken');
  r = await rename(c, p);
  assert.ok(!r.ok && r.error.includes('备注'), r.error);
  assert.ok(fs.existsSync(path.join(p, CUR)));
  assert.deepStrictEqual(ops(box), []);
});

for (const stage of ['after-intent', 'after-rename', 'after-notes', 'after-ledger', 'after-clear']) {
  test('中断恢复：' + stage, async (box) => {
    const p = setup(box), c = box.core();
    c.renameHook = (s) => { if (s === stage) throw Object.assign(new Error('crash'), { simulatedCrash: true }); };
    await assert.rejects(rename(c, p));
    const c2 = box.core();
    await c2.start();
    assert.deepStrictEqual(c2.recoverRenames(), []);
    if (stage === 'after-intent') {
      assert.ok(fs.existsSync(path.join(p, CUR)));
      assert.strictEqual(L.readLedger(p).lineCount, 4);
      assert.deepStrictEqual(ops(box), []);
    } else assertMoved(box, p, c2);
  });
}

for (const stage of ['before-notes', 'before-ledger']) {
  test('步骤失败保留记录：' + stage, async (box) => {
    const p = setup(box), c = box.core();
    c.renameHook = (s) => { if (s === stage) throw new Error('磁盘忙'); };
    const r = await rename(c, p);
    assert.ok(r.ok && r.warning.includes('磁盘忙'));
    assert.strictEqual(ops(box).length, 1);
    const again = await c.renameProjectFile({ projectPath: p, relPath: NEW, newContent: '再改' });
    assert.strictEqual(again.ok, false);
    const away = path.join(box.tmp, 'away');
    fs.renameSync(p, away);
    c.recoverRenames();
    assert.strictEqual(ops(box).length, 1, '项目暂时不在时保留记录');
    fs.renameSync(away, p);
    const c2 = box.core();
    assert.strictEqual(c2.recoverRenames().length, 1);
    assertMoved(box, p, c2);
  });
}
run();
