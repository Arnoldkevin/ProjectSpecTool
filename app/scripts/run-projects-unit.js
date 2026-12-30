#!/usr/bin/env node
/* 项目识别单测。 */
'use strict';
const { AE, assert, fs, path, put, readJ, test, run } = require('./lib/core-test');
const F = AE + '\\a.aep';
const spec = (p, m) => { put(path.join(p, '.project_spec.json'), m); return p; };

test('标准项目无重复时 id 不变', (box) => {
  const a = box.project('P001_20261201_甲_乙', [F]);
  box.project('组\\P002_20261201_甲_丙');
  box.project('普通目录', [F]);
  const st = box.core().getState();
  assert.deepStrictEqual(st.projects.map((p) => p.id), ['P002', 'P001']);
  const p = st.projects[1];
  assert.strictEqual(p.code, 'P001');
  assert.strictEqual(p.key, a.toLowerCase());
  assert.ok(!p.duplicateCode && !p.legacy);
  assert.deepStrictEqual(st.hiddenCopies, []);
});

test('老项目按标识文件识别', (box) => {
  const a = spec(box.project('老片', [F]), { projectId: 'P007', clientName: '客户', projectName: '名字', startDate: '20250102' });
  box.project('老片\\P050_20260101_x_y');
  const b = spec(box.project('无编号'), { startDate: '2025-01-02' });
  spec(box.project('旧备份'), {});
  const c = box.core();
  const st = c.getState();
  assert.strictEqual(st.projects.length, 2);
  const pa = st.projects.find((p) => p.path === a), pb = st.projects.find((p) => p.path === b);
  assert.deepStrictEqual([pa.id, pa.client, pa.name, pa.date, pa.count], ['P007', '客户', '名字', '20250102', 1]);
  assert.match(pb.id, /^L~[0-9a-f]{6}$/);
  assert.deepStrictEqual([pb.code, pb.client, pb.name, pb.date], ['', '', '无编号', '']);
  assert.strictEqual(c.getProjectDetail(b).id, pb.id);
});

test('老项目无标准目录时递归扫描', (box) => {
  const a = spec(box.project('老片', ['a.aep', 'x\\b.blend', '1\\2\\3\\4\\c.c4d', '1\\2\\3\\4\\5\\d.aep', '备份\\e.aep', 'Adobe After Effects Auto-Save\\f.aep']), {});
  const b = box.project('P001_20261201_甲_乙', ['a.aep']);
  const c = box.core();
  const rows = c.scanEngineering(a, c.loadRules(), new Map());
  assert.deepStrictEqual(rows.map((r) => r.name + ':' + r.kind).sort(), ['a.aep:AE', 'b.blend:BL', 'c.c4d:C4D']);
  assert.strictEqual(c.scanEngineering(b, c.loadRules(), new Map()).length, 0);
});

test('同编号不同名都显示并带重复标记', (box) => {
  const a = box.project('P009_20261201_甲_乙', [F]);
  const b = box.project('P009_20261202_甲_丙', [F]);
  const c = box.core();
  const list = c.getState().projects;
  assert.strictEqual(list.length, 2);
  assert.notStrictEqual(list[0].id, list[1].id);
  for (const p of list) {
    assert.match(p.id, /^P009~[0-9a-f]{6}$/);
    assert.strictEqual(p.code, 'P009');
    assert.ok(p.duplicateCode);
    assert.deepStrictEqual(p.duplicatePaths, [p.path === a ? b : a]);
    assert.strictEqual(c.getProjectDetail(p.path).id, p.id);
  }
  const plan = c.planProjectCreate({ id: 'P009', name: 'n', client: 'c' });
  assert.strictEqual(plan.suggestedId, 'P010');
  assert.ok(plan.errors.id);
});

test('相同副本隐藏，可指定主副本', (box) => {
  const deep = box.project('a组\\P003_20261201_甲_乙', [F]);
  const top = box.project('P003_20261201_甲_乙', [F]);
  const c = box.core();
  c.updateConfig((cfg) => { cfg.lastProjectPath = top; });
  let st = c.getState();
  assert.deepStrictEqual(st.projects.map((p) => [p.id, p.path]), [['P003', top]]);
  assert.deepStrictEqual(st.hiddenCopies.map((h) => h.path), [deep]);
  assert.strictEqual(c.allProjectsForCreate(box.root).length, 2);
  assert.strictEqual(c.setProjectPrimary(top).ok, false);
  assert.ok(c.setProjectPrimary(deep).ok);
  assert.strictEqual(readJ(path.join(box.ud, 'config.json')).projectPrimary.P003, deep);
  st = c.getState();
  assert.strictEqual(st.projects[0].path, deep);
  assert.strictEqual(st.activeProject.path, deep);
  c.updateConfig((cfg) => { cfg.projectPrimary = { P003: path.join(box.root, 'gone') }; });
  assert.strictEqual(c.getState().projects[0].path, top);
  put(path.join(deep, F), 'different size');
  assert.strictEqual(c.getState().projects.length, 2);
  put(path.join(deep, F));
  spec(deep, { a: 1 });
  assert.strictEqual(c.getState().projects.length, 2);
  assert.ok(!fs.existsSync(path.join(top, '.project_spec.json')));
});

test('同层级按路径字典序选主副本', async (box) => {
  const b = box.project('b\\P004_20261201_甲_乙');
  const a = box.project('a\\P004_20261201_甲_乙');
  const c = box.core();
  await c.start();
  const st = await c.store.queryState();
  assert.strictEqual(st.projects[0].path, a);
  assert.strictEqual(st.hiddenCopies[0].path, b);
});
run();
