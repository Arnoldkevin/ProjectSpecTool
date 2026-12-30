#!/usr/bin/env node
/* 内存状态、后台扫描与变更事件单测。node scripts/run-store-unit.js */
'use strict';
const { APP, AE, OUT, assert, fs, path, put, sleep, until, test, run } = require('./lib/core-test');
const { createEventBus } = require(path.join(APP, 'core', 'events'));
const { createScanClient } = require(path.join(APP, 'core', 'scan-client'));
const L = require(path.join(APP, 'ledger-core'));

const P1 = 'P001_20260101_甲_一', P2 = 'P002_20260102_乙_二';
const F = AE + '\\a_0101.aep';
const notes = (p, text) => put(path.join(p, '.project_notes.json'), { version: 1, items: [{ relPath: F, kind: 'AE', star: '', note: text }] });
const first = (st) => st.recent[0].items[0];

test('事件总线：版本递增，100ms 内合并', async () => {
  const bus = createEventBus({ delayMs: 30 });
  const batches = [];
  bus.subscribeBatch((b) => batches.push(b));
  bus.emit('notes', 'D:\\a', 'desktop');
  bus.emit('notes', 'D:\\a', 'desktop');
  const ev = bus.emit('config');
  assert.deepStrictEqual(ev, { rev: 3, type: 'config', origin: 'desktop' });
  assert.throws(() => bus.emit('nope'));
  assert.ok(await until(() => batches.length === 1));
  assert.deepStrictEqual(batches[0].map((e) => e.rev), [2, 3]);
});

test('工作线程扫描结果与同步结果一致', async (b) => {
  const p = b.project(P1, [F, OUT + '\\o.mp4']);
  b.project(P2);
  notes(p, 'n');
  const sync = b.core({ worker: false }).buildState();
  const c = b.core();
  await c.start();
  assert.strictEqual(c.scanClient.status().mode, 'worker');
  const st = await c.store.queryState({ cached: true });
  assert.deepStrictEqual(st.projects, sync.projects);
  assert.deepStrictEqual(st.recent, sync.recent);
  const d = await c.store.queryDetail(p);
  assert.strictEqual(d.outputs.length, 1);
  assert.ok(c.store.entry(p).ledger);
  assert.strictEqual(c.store.entry(p).outputs[0].date, undefined, '返回值的加工不污染内存状态');
});

test('工作线程崩溃后重启一次，再崩溃退回主进程', async (b) => {
  const logs = [];
  const c = createScanClient({ logger: { warn: () => logs.push('w'), error: () => logs.push('e') } });
  put(path.join(b.root, 'x'));
  assert.strictEqual((await c.run('count', { dir: b.root })).count, 1);
  const job = c.run('count', { dir: b.root });
  c.crashForTest();
  assert.strictEqual((await job).count, 1);
  assert.deepStrictEqual([c.status().mode, c.status().crashes], ['worker', 1]);
  c.crashForTest();
  assert.ok(await until(() => c.status().mode === 'local'));
  assert.strictEqual((await c.run('count', { dir: b.root })).count, 1);
  assert.deepStrictEqual(logs, ['w', 'e']);
  await c.close();
});

test('本地写入立即更新状态并递增版本', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core();
  await c.start();
  const seen = [];
  c.events.subscribe((e) => seen.push(e));
  const rev = c.events.getRev();
  c.withOrigin('quicknote', () => c.mutateNotes(p, F, 'AE', { note: 'hi' }));
  assert.strictEqual(first(c.buildState({ cached: true })).note, 'hi');
  assert.deepStrictEqual(seen[0], { rev: rev + 1, type: 'notes', origin: 'quicknote', projectPath: p });
});

test('扫描期间的本地写入不会被旧结果覆盖', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core();
  await c.start();
  const job = c.store.refreshProject(p);
  c.mutateNotes(p, F, 'AE', { note: 'new' });
  await job;
  assert.strictEqual(first(c.buildState({ cached: true })).note, 'new');
});

test('本机改动工程文件后立即生效且不被旧扫描覆盖', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core();
  await c.start();
  const seen = [];
  c.events.subscribe((e) => seen.push(e.type));
  const job = c.store.backgroundScan();
  await new Promise((r) => setImmediate(r));
  const job2 = c.store.refreshProject(p);
  fs.renameSync(path.join(p, F), path.join(p, AE, 'renamed_0101.aep'));
  c.store.onLocalFilesChange(p);
  assert.strictEqual(c.store.entry(p).eng[0].name, 'renamed_0101.aep');
  await Promise.all([job, job2]);
  assert.strictEqual(c.store.entry(p).eng[0].name, 'renamed_0101.aep');
  assert.deepStrictEqual(seen, []);
});

test('监听项目与轮询项目的外部修改', async (b) => {
  const p1 = b.project(P1, [F]), p2 = b.project(P2, [F]);
  const c = b.core({ watch: { pollMs: 200 } });
  await c.start();
  const seen = [];
  c.events.subscribe((e) => seen.push(e.type + ':' + e.origin + ':' + path.basename(e.projectPath || '')));
  c.watcher.setWatched([p1]);
  notes(p1, 'x');
  notes(p2, 'y');
  L.appendEvents(p2, [L.buildSaveEvent({ host: 'ae', saveMode: 'major', produced: { kind: 'file', relPath: F } })]);
  assert.ok(await until(() => seen.includes('notes:external:' + P1) && seen.includes('notes:external:' + P2) && seen.includes('ledger:external:' + P2)), seen.join());
  assert.strictEqual(c.store.entry(p2).eng[0].note, 'y');
});

test('项目目录移走再移回后监听恢复', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core({ watch: { healthMs: 50, pollMs: 60000 } });
  await c.start();
  c.watcher.setWatched([p]);
  const away = path.join(b.tmp, 'away');
  fs.renameSync(p, away);
  assert.ok(await until(() => c.watcher.active().length === 0));
  fs.renameSync(away, p);
  assert.ok(await until(() => c.watcher.active().length === 1));
  const seen = [];
  c.events.subscribe((e) => seen.push(e.type));
  notes(p, 'back');
  assert.ok(await until(() => seen.includes('notes')));
});

test('根目录失效再恢复后监听自动挂回', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core({ watch: { pollMs: 60000 } });
  await c.start();
  assert.strictEqual(c.watchProjects([p]).length, 1);
  c.updateConfig((cfg) => { cfg.projectsRoot = ''; });
  await c.store.queryState();
  assert.strictEqual(c.watcher.active().length, 0);
  c.updateConfig((cfg) => { cfg.projectsRoot = b.root; });
  await c.store.queryState();
  assert.strictEqual(c.watcher.active().length, 1);
  const seen = [];
  c.events.subscribe((e) => seen.push(e.type));
  notes(p, 'again');
  assert.ok(await until(() => seen.includes('notes')));
});

test('后台检查发现文件和项目变化', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core();
  await c.start();
  const seen = [];
  c.events.subscribe((e) => seen.push(e.type));
  await c.store.backgroundScan();
  assert.deepStrictEqual(seen, []);
  put(path.join(p, AE, 'b_0101.aep'));
  b.project(P2);
  await c.store.backgroundScan();
  assert.deepStrictEqual(seen.sort(), ['files', 'projects']);
});

test('并发扫描合并', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core();
  await c.start();
  assert.strictEqual(c.store.scanAll(), c.store.scanAll());
  await c.store.scanAll();
  let n = 0;
  const orig = c.scanClient.run;
  c.scanClient.run = (...a) => { n++; return orig(...a); };
  await Promise.all([1, 2, 3, 4].map(() => c.store.refreshProject(p)));
  assert.strictEqual(n, 2);
});

test('切换根目录丢弃旧结果', async (b) => {
  b.project(P1, [F]);
  const root2 = path.join(b.tmp, 'root2');
  fs.mkdirSync(path.join(root2, P2), { recursive: true });
  const c = b.core();
  await c.start();
  const old = c.store.scanAll();
  c.updateConfig((cfg) => { cfg.projectsRoot = root2; });
  const st = await c.store.queryState();
  assert.strictEqual(await old, false);
  assert.deepStrictEqual(st.projects.map((x) => x.id), ['P002']);
  assert.strictEqual(c.store.info().size, 1);
});

test('扫描代价高时直接返回内存状态，强制刷新等待最新结果', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core({ store: { freshBudgetMs: -1, syncBudgetMs: -1 } });
  await c.start();
  put(path.join(p, AE, 'b_0101.aep'));
  assert.strictEqual((await c.store.queryState()).stats.totalEng, 1);
  assert.strictEqual((await c.store.queryState({ force: true })).stats.totalEng, 2);
});

test('全部工程列表来自内存状态', async (b) => {
  const p = b.project(P1, [F]);
  const c = b.core();
  await c.start();
  const a = await c.store.queryAllEngineering(false);
  assert.ok(!a.cached && a.rows.length === 1);
  assert.ok((await c.store.queryAllEngineering(false)).cached);
  c.mutateNotes(p, F, 'AE', { star: 'key' });
  const d = await c.store.queryAllEngineering(false);
  assert.ok(!d.cached && d.rows[0].mark === 'key');
  await sleep(1);
});

run();
