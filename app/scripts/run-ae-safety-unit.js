#!/usr/bin/env node
/* AE 插件数据安全测试。复用 run-plugin-ae-stub.js 的模拟宿主环境。 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Module = require('module');

function loadHarness() {
  const file = path.join(__dirname, 'run-plugin-ae-stub.js');
  let src = fs.readFileSync(file, 'utf8');
  const cut = src.indexOf('// Test 1:');
  if (cut < 0) throw new Error('无法定位模拟宿主环境');
  src = src.slice(0, cut);
  const hook = 'new vm.Script(code, { filename: AE_JSX }).runInContext(sandbox);';
  if (!src.includes(hook)) throw new Error('无法定位模拟宿主加载点');
  src = src.replace(hook, 'if (opts.prepare) code = opts.prepare(code, sandbox, ctx);\n    ' + hook);
  src += '\nmodule.exports = { fs, path, AE_JSX, RUN_TMP, TODAY, RQ_STATUS, FakeFile, FakeFolder, FakeCompItem, makeEnv, createAeContext, useV3Config, updateConfig, readConfig, writeBytes, readNotesItems, ledgerOf, saveDialogHandler, setEdit, findButton, allControls, runPendingTick, todayMmddOf, defaultDialogAction, clickDialogButton, makeRenderQueueItem, rmrf };\n';
  const m = new Module(file, module);
  m.filename = file;
  m.paths = Module._nodeModulePaths(__dirname);
  m._compile(src, file);
  return m.exports;
}
const H = loadHarness();

let passed = 0, failed = 0, seq = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}

const EXPOSE = ['parseJsonSafe', 'parseJsonStrict', 'serializeJson', 'serializeCompactJson'];

function boot(opts) {
  opts = opts || {};
  const env = H.makeEnv('s' + (++seq));
  H.useV3Config(env);
  const aep = H.writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_片头_V01_张三.aep'));
  if (opts.setup) opts.setup(env, aep);
  const ctx = H.createAeContext(env, aep, '片头', {
    es3Strict: true,
    prepare(code, sandbox, c) {
      if (opts.prepare) opts.prepare(sandbox, c);
      const names = EXPOSE.filter((n) => new RegExp('function ' + n + '\\(').test(code));
      const inj = '\n    $.global.__api = {' + names.map((n) => n + ':' + n).join(',') + '};\n    buildUI(thisObj);\n})(this);';
      return code.replace(/\n    buildUI\(thisObj\);\s*\n\}\)\(this\);\s*$/, () => inj);
    }
  });
  ctx.fn = ctx.sandbox.$.global.__api;
  ctx.aep = aep;
  ctx.rel = path.relative(env.proj, aep);
  ctx.notesPath = path.join(env.proj, '.project_notes.json');
  ctx.cfgPath = path.join(env.appdata, '项目规范助手', 'config.json');
  return ctx;
}
const plain = (v) => JSON.parse(JSON.stringify(v));

/* ---------------- T1.2 JSON ---------------- */
const J = boot();

test('json: 源码不含 eval / new Function', () => {
  const src = fs.readFileSync(H.AE_JSX, 'utf8');
  assert.ok(!/\beval\s*\(/.test(src));
  assert.ok(!/new\s+Function\s*\(/.test(src));
});

test('json: 与 JSON.parse 结果一致', () => {
  const samples = [
    '{}', '[]', ' {"a":[1,-2.5,3e10,0,-0.1E-3,true,false,null]} \r\n',
    '"\\u4e2d\\u6587 \\" \\\\ \\/ \\b\\f\\n\\r\\t"', '"\\ud83d\\ude00"', '""', 'null', '12',
    JSON.stringify({ version: 1, items: [{ relPath: '03_AE合成工程\\a.aep', note: '第一行\n第二行 "引号" 😀', star: '' }] }, null, 2),
    fs.readFileSync(path.join(J.env.toolroot, 'rules.json'), 'utf8')
  ];
  for (const s of samples) {
    const r = J.fn.parseJsonStrict(s);
    assert.ok(r.ok, s + ' ' + r.error);
    assert.deepStrictEqual(plain(r.value), JSON.parse(s));
  }
  assert.deepStrictEqual(plain(J.fn.parseJsonSafe('\uFEFF{"a":1}')), { a: 1 });
});

test('json: 拒绝非 JSON 且不执行代码', () => {
  const bad = [
    '(function(){ $.global.pwned=1; return {} })()', '$.global.pwned=1', '{"a":1} x', "{'a':1}", '{a:1}',
    '[1,]', '{"a":1,}', '/*c*/{}', '[01]', '[1.]', '[.5]', '[+1]', '"abc', '"a\nb"', '{"a" 1}', '[1 2]', 'tru', '', '   ', '"\\u12G4"'
  ];
  for (const s of bad) {
    assert.strictEqual(J.fn.parseJsonStrict(s).ok, false, s);
    assert.strictEqual(J.fn.parseJsonSafe(s), null, s);
  }
  assert.strictEqual(J.sandbox.$.global.pwned, undefined);
});

test('json: 深度限制与危险键', () => {
  assert.ok(J.fn.parseJsonStrict('['.repeat(64) + ']'.repeat(64)).ok);
  assert.ok(!J.fn.parseJsonStrict('['.repeat(65) + ']'.repeat(65)).ok);
  const o = J.fn.parseJsonSafe('{"__proto__":{"x":1},"constructor":1,"prototype":2,"hasOwnProperty":3}');
  assert.strictEqual(o.x, undefined);
  assert.deepStrictEqual(Object.keys(o), ['hasOwnProperty']);
  assert.deepStrictEqual(JSON.parse(J.fn.serializeJson(o, 0)), { hasOwnProperty: 3 });
});

test('json: 单反斜杠路径容错', () => {
  assert.strictEqual(J.fn.parseJsonSafe('{"p":"D:\\Project\\x"}').p, 'D:\\Project\\x');
});

test('json: 序列化往返无损', () => {
  let all = '';
  for (let i = 0; i < 40; i++) all += String.fromCharCode(i);
  const v = { s: all + '"\\中文\u2028', n: [0, -1.25, 1767000000000], e: {}, a: [], z: null, b: false };
  const inner = J.fn.parseJsonSafe(JSON.stringify(v));
  assert.deepStrictEqual(JSON.parse(J.fn.serializeJson(inner, 0)), v);
  assert.deepStrictEqual(JSON.parse(J.fn.serializeCompactJson(inner)), v);
});

/* @@MORE@@ */

H.rmrf(H.RUN_TMP);
console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
process.exit(failed ? 1 : 0);
