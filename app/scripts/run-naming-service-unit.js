#!/usr/bin/env node
/* 命名服务单测。fixtures/naming-service.json 由旧版 AE 插件在模拟宿主中生成。 */
'use strict';
const { AE, OUT, assert, fs, path, put, readJ, test, run } = require('./lib/core-test');
const fx = readJ(path.join(__dirname, 'fixtures', 'naming-service.json'));
const dec = (s) => s.split('{D}').join('20261230').split('{M}').join('1230');

function setup(box, mode, rules) {
  const c = box.core();
  c.updateConfig((cfg) => { cfg.namingModeEngineering = mode; cfg.namingModeOutput = mode; });
  c.namingNow = new Date(2026, 11, 30, 12).getTime();
  if (rules) c.loadRules = () => ({ namingRules: rules });
  return c;
}

for (const sc of fx.scenarios) {
  test('与旧插件一致：' + sc.name + '（' + sc.cases.length + ' 条）', (box) => {
    const p = box.project(fx.folder);
    if (sc.meta) put(path.join(p, '.project_spec.json'), sc.meta);
    for (const f of sc.files) { if (f.endsWith('/')) fs.mkdirSync(path.join(p, dec(f)), { recursive: true }); else put(path.join(p, dec(f))); }
    const c = setup(box, sc.mode, sc.rules || fx.rules);
    for (const k of sc.cases) {
      const input = Object.assign({ projectPath: p, host: 'ae' }, k.input);
      if (k.kind === 'output') input.reserved = (sc.reserved || []).map((r) => path.join(p, dec(r)));
      const r = k.kind === 'save' ? c.planSave(input) : c.planOutput(input);
      assert.ok(r.ok, r.error);
      assert.deepStrictEqual({ rel: r.relPath.replace(/\\/g, '/'), content: r.content, exists: r.exists },
        Object.assign({}, k.expect, { rel: dec(k.expect.rel) }), JSON.stringify(k.input));
      assert.strictEqual(path.join(r.dir, r.fileName), r.fullPath);
      assert.strictEqual(r.warnings.length, r.exists ? 1 : 0);
    }
  });
}

test('默认值、真实扩展名与占名', (box) => {
  const p = box.project('P001_20261201_甲_乙');
  put(path.join(p, '.project_spec.json'), { filePrefix: 'AB' });
  const c = setup(box, 'standard');
  assert.strictEqual(c.planSave({ projectPath: p, host: 'ae', mode: 'major', content: 'x', author: 'me' }).fileName, 'AB_AE_x_V01_me.aep');
  const first = c.planSave({ projectPath: p, mode: 'major', content: 'x', author: 'me' });
  assert.strictEqual(c.planSave({ projectPath: p, mode: 'major', content: 'x', author: 'me', reserved: [first.fullPath] }).fileName, 'AB_AE_x_V02_me.aep');
  const o = c.planOutput({ projectPath: p, action: 'film_final', content: 'x', ext: 'mov', resTag: '4K' });
  assert.strictEqual(o.fileName, 'AB_VF_4K.mov');
  assert.ok(c.planOutput({ projectPath: p, action: 'film_final', content: 'x', ext: '.mov', resTag: '4K', reserved: [o.relPath] }).exists);
  assert.ok(!fs.existsSync(path.join(p, AE)) && !fs.existsSync(path.join(p, OUT)), '计划阶段不创建目录');
});

test('拒绝越界路径和无效参数', (box) => {
  const p = box.project('P001_20261201_甲_乙');
  const c = setup(box, 'standard', [
    { key: 'AE_PROJ', dir: '..\\escape', template: '{O}_{V}' },
    { key: 'AE_DRAFT', dir: 'out', template: '..\\..\\{O}' },
    { key: 'EXPORT_FINAL', dir: 'link', template: '{O}' }
  ]);
  assert.strictEqual(c.planSave({ projectPath: p, mode: 'major', content: 'x' }).ok, false);
  assert.strictEqual(c.planOutput({ projectPath: p, action: 'ae_draft', content: 'x' }).ok, false);
  const outside = path.join(box.tmp, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(p, 'link'), 'junction');
  assert.strictEqual(c.planOutput({ projectPath: p, action: 'film_final', content: 'x' }).ok, false);
  fs.rmdirSync(path.join(p, 'link'));
  for (const bad of [{ action: 'nope' }, { action: 'toString' }, { action: 'film_draft', ext: '../x' }, { action: 'film_draft', host: 'c4d' }]) {
    assert.strictEqual(c.planOutput(Object.assign({ projectPath: p, content: 'x' }, bad)).ok, false);
  }
  assert.strictEqual(c.planSave({ projectPath: outside, mode: 'major' }).ok, false);
  assert.strictEqual(c.planSave({ projectPath: p, mode: 'zzz' }).ok, false);
});
run();
