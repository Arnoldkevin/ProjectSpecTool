#!/usr/bin/env node
/* 兼容与部署：协议版本、旧插件写入、单文件部署和占用提示。 */
'use strict';
const { APP, AE, assert, fs, path, put, until, test, run } = require('./lib/core-test');
const bridge = require(path.join(APP, 'core', 'bridge'));
const L = require(path.join(APP, 'ledger-core'));
const SRC = path.join(APP, '..', 'ae', '项目规范助手.jsx');
const P = 'P001_20261201_客户_甲项目', F = AE + '\\a.aep';

let n = 0;
function client(core) {
  const d = bridge.createDispatcher(core, { token: 't' });
  return (method, params, v) => d.handle({ v: v || 1, id: 'c' + (++n), token: 't', client: { host: 'ae', instanceId: 'i' }, method, params: params || {} });
}

test('协议 1 保持兼容，更高版本被拒绝', (b) => {
  const call = client(b.core());
  assert.ok(bridge.SUPPORTED_PROTOCOLS.includes(1));
  const h = call('hello');
  assert.strictEqual(h.v, 1);
  for (const m of ['hello', 'state.get', 'changes.since', 'project.resolve', 'project.activate', 'config.patch', 'files.list', 'notes.get', 'notes.set', 'save.plan', 'save.commit', 'output.plan', 'output.commit', 'plan.cancel', 'ledger.append', 'status.report', 'app.open']) assert.ok(h.result.methods.includes(m), m);
  const r = call('hello', {}, 99);
  assert.strictEqual(r.code, 'UNSUPPORTED_VERSION');
  assert.strictEqual(r.data.protocol, bridge.PROTOCOL);
});

test('旧 AE 插件和 C4D、Blender 直接写入仍被检测', async (b) => {
  const p = b.project(P, [F]);
  const c = b.core({ watch: { pollMs: 150 } });
  await c.start();
  const call = client(c);
  const seen = [];
  c.events.subscribe((e) => seen.push(e.type + ':' + e.origin));
  const rev = call('state.get', { filePath: path.join(p, F) }).result.rev;
  put(path.join(p, '.project_notes.json'), { version: 1, items: [{ relPath: F, kind: 'AE', star: '', note: '旧插件' }] });
  L.appendEvents(p, [L.buildSaveEvent({ host: 'c4d', saveMode: 'major', produced: { kind: 'file', relPath: 'x.c4d' } }), L.buildSaveEvent({ host: 'blender', saveMode: 'major', produced: { kind: 'file', relPath: 'y.blend' } })]);
  assert.ok(await until(() => seen.includes('notes:external') && seen.includes('ledger:external')), seen.join());
  assert.ok(call('changes.since', { rev }).result.changes.some((e) => e.origin === 'external'));
  assert.strictEqual(call('notes.get', { projectPath: p, relPath: F }).result.note, '旧插件');
  const qn = require(path.join(APP, 'quicknote-core'));
  for (const host of ['ae', 'c4d', 'blender']) {
    const st = qn.parseStatusRaw(JSON.stringify({ host, filePath: path.join(p, F), updatedAtMs: Date.now() }), host);
    assert.strictEqual(st.host, host);
  }
});

function deployBox(b, content) {
  const ov = path.join(b.tmp, 'ov');
  process.env.PST_PLUGIN_TARGET_OVERRIDE = ov;
  process.env.PST_PLUGIN_ELEVATION_STUB = 'success';
  const deploy = require(path.join(APP, 'plugin-deploy')), sync = require(path.join(APP, 'plugin-autosync'));
  const sup = path.join(ov, 'ae', 'Adobe After Effects 2025', 'Support Files');
  put(path.join(sup, 'AfterFX.exe'));
  const target = put(path.join(sup, 'Scripts', 'ScriptUI Panels', '项目规范助手.jsx'), content);
  deploy.invalidate();
  let calls = 0;
  const auto = (running) => sync.runStartupAutoSync({ force: true, isHostRunning: async () => !!running, deployFn: (ids, x) => { calls++; return deploy.deployPlugins(Object.assign({ ids }, x)); } });
  return { deploy, target, auto, calls: () => calls };
}

test('新插件单文件部署，内容不变时不替换', async (b) => {
  const src = fs.readFileSync(SRC, 'utf8');
  assert.ok(!/^\s*(#|\/\/@)include/m.test(src) && !/\$\.evalFile/.test(src));
  const x = deployBox(b, '// old');
  assert.strictEqual((await x.auto()).ok, true);
  assert.strictEqual(fs.readFileSync(x.target, 'utf8'), src);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(x.target)), ['项目规范助手.jsx']);
  const old = new Date(2020, 0, 1);
  fs.utimesSync(x.target, old, old);
  await x.auto();
  assert.strictEqual(x.calls(), 1);
  assert.strictEqual((await x.deploy.deployPlugins({ ids: 'all' })).results[0].status, 'skipped');
  assert.strictEqual(fs.statSync(x.target).mtimeMs, old.getTime());
});

test('AE 运行中或文件被占用时提示重启 AE', async (b) => {
  const x = deployBox(b, '// old');
  assert.ok((await x.auto(true)).notices[0].text.includes('重启 AE'));
  const orig = fs.renameSync;
  fs.renameSync = (a, c) => { if (path.resolve(c) === path.resolve(x.target)) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return orig(a, c); };
  try {
    const r = await x.deploy.deployPlugins({ ids: 'all' });
    assert.strictEqual(r.results[0].status, 'error');
    assert.ok(r.results[0].message.includes('重启 AE'), r.results[0].message);
    assert.ok((await x.auto()).notices[0].text.includes('重启 AE'));
  } finally { fs.renameSync = orig; }
  assert.strictEqual(fs.readFileSync(x.target, 'utf8'), '// old');
});

run();
