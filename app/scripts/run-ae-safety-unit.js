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

const EXPOSE = ['parseJsonSafe', 'parseJsonStrict', 'serializeCompactJson', 'bridgeCall', 'bridgeMust', 'fetchState',
  'loadGlobalConfig', 'patchGlobalConfig', 'listManagedProjects', 'collectQueuedOutputs', 'scanAeFiles'];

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
  assert.deepStrictEqual(JSON.parse(J.fn.serializeCompactJson(o)), { hasOwnProperty: 3 });
});

test('json: 单反斜杠路径容错', () => {
  assert.strictEqual(J.fn.parseJsonSafe('{"p":"D:\\Project\\x"}').p, 'D:\\Project\\x');
});

test('json: 序列化往返无损', () => {
  let all = '';
  for (let i = 0; i < 40; i++) all += String.fromCharCode(i);
  const v = { s: all + '"\\中文\u2028', n: [0, -1.25, 1767000000000], e: {}, a: [], z: null, b: false };
  const inner = J.fn.parseJsonSafe(JSON.stringify(v));
  assert.deepStrictEqual(JSON.parse(J.fn.serializeCompactJson(inner)), v);
});

/* ---------------- T1.4 安全读写 ---------------- */
const rd = (f) => fs.readFileSync(f, 'utf8');
const writeNotes = (c, items) => fs.writeFileSync(c.notesPath, JSON.stringify({ version: 1, items }, null, 2));
const leftovers = (dir) => fs.readdirSync(dir).filter((n) => /\.lock$|\.bak-swap$|\.tmp-/.test(n));

/* 读写已交给桌面端核心；这里经插件的通信客户端验证同样的安全性质。 */
const getNote = (c) => c.fn.bridgeCall('notes.get', { projectPath: c.env.proj, relPath: c.rel });
const setNote = (c, star, note) => c.fn.bridgeMust('notes.set', { projectPath: c.env.proj, relPath: c.rel, star, note, force: true });

test('store: 插件不再直接读写项目数据', () => {
  const src = fs.readFileSync(H.AE_JSX, 'utf8');
  for (const n of ['.project_notes.json', '.project_ledger.ndjson', 'config.json', 'rules.json']) assert.ok(!src.includes(n), n);
});

test('store: 读取状态划分', () => {
  const c = boot();
  assert.strictEqual(getNote(c).ok, true);
  fs.writeFileSync(c.notesPath, '');
  assert.strictEqual(getNote(c).code, 'DATA_CORRUPT');
  fs.writeFileSync(c.notesPath, '{"a"');
  assert.strictEqual(getNote(c).code, 'DATA_CORRUPT');
  writeNotes(c, []);
  assert.strictEqual(getNote(c).ok, true);
});

test('store: 坏备注文件拒绝写入并提示', () => {
  for (const bad of ['{"items":[', '', '{"items":{}}', '[]']) {
    const c = boot({ setup: (env) => fs.writeFileSync(path.join(env.proj, '.project_notes.json'), bad) });
    assert.ok(c.ui.txtStatus.text.includes('备注文件损坏，已停止写入'), c.ui.txtStatus.text);
    assert.strictEqual(c.fn.scanAeFiles(c.env.proj)[0].note, '');
    assert.throws(() => setNote(c, 'key', 'x'), /备注文件/);
    assert.throws(() => setNote(c, '', ''), /备注文件/);
    const r = c.bridge.core.mutateNotesEx(c.env.proj, c.rel, 'AE', { star: 'main', note: '' }, { dropEmpty: true, clearStarOf: 'a.aep', uniqueMain: true });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(rd(c.notesPath), bad);
    assert.ok(!fs.existsSync(path.join(c.env.proj, '工程备忘.txt')));
    assert.deepStrictEqual(leftovers(c.env.proj), []);
  }
});

test('store: 保留未知字段并备份', () => {
  const c = boot();
  writeNotes(c, [{ relPath: c.rel, kind: 'AE', star: '', note: 'a', noteUpdatedAt: 'x', custom: 7 }]);
  setNote(c, 'key', '');
  const it = JSON.parse(rd(c.notesPath)).items[0];
  assert.strictEqual(it.custom, 7);
  assert.strictEqual(it.noteUpdatedAt, undefined);
  const root = path.join(path.dirname(c.cfgPath), 'backups', 'notes');
  const dirs = fs.readdirSync(root);
  assert.deepStrictEqual(dirs, [path.basename(c.env.proj) + '-' + require('../core/json-store').shortKey(c.env.proj)]);
  for (let i = 0; i < 12; i++) setNote(c, 'key', 'n' + i);
  const names = fs.readdirSync(path.join(root, dirs[0])).filter((n) => n !== 'origin.json');
  assert.strictEqual(names.length, 14); // 核心保留最近 20 份
  assert.deepStrictEqual(leftovers(c.env.proj), []);
});

test('store: 写入中途失败保留原文件，中断后可恢复', () => {
  const c = boot();
  writeNotes(c, [{ relPath: c.rel, note: 'old' }]);
  const before = rd(c.notesPath);
  const orig = c.bridge.core.mutateNotesEx;
  c.bridge.core.mutateNotesEx = () => { throw Object.assign(new Error('EIO: boom'), { code: 'EIO' }); };
  let r;
  try { r = c.fn.bridgeCall('notes.set', { projectPath: c.env.proj, relPath: c.rel, note: 'new', force: true }); } finally { c.bridge.core.mutateNotesEx = orig; }
  assert.strictEqual(r.code, 'IO_ERROR');
  assert.strictEqual(rd(c.notesPath), before);
  assert.deepStrictEqual(leftovers(c.env.proj), []);
  fs.renameSync(c.notesPath, c.notesPath + '.bak-swap');
  assert.strictEqual(getNote(c).result.note, 'old');
  assert.strictEqual(rd(c.notesPath), before);
});

test('store: 锁被占用时拒绝，残留锁可清除', () => {
  const c = boot();
  writeNotes(c, []);
  const lock = c.notesPath + '.lock';
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner.json'), '{"owner":"desktop","pid":1,"at":1}');
  assert.throws(() => setNote(c, '', 'x'), /其他程序写入/);
  assert.ok(fs.existsSync(lock));
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(lock, old, old);
  setNote(c, '', 'x');
  assert.strictEqual(getNote(c).result.note, 'x');
  assert.ok(!fs.existsSync(lock));
});

test('store: 配置只改指定键，坏配置拒绝写入', () => {
  const c = boot();
  H.updateConfig(c.env, { fromDesktop: 1, namingModeOutput: undefined });
  c.ui.btnSetGlobal.onClick();
  const cfg = H.readConfig(c.env);
  assert.strictEqual(cfg.fromDesktop, 1);
  assert.ok(!('namingModeOutput' in cfg));
  c.ui.etAuthor.text = '李四';
  H.findButton(c.ui.etAuthor.parent, '保存').onClick();
  assert.strictEqual(H.readConfig(c.env).defaultAuthor, '李四');
  fs.writeFileSync(c.cfgPath, '{broken');
  c.fn.fetchState();
  assert.strictEqual(c.fn.loadGlobalConfig().projectsRoot, c.env.projectsRoot);
  c.ui.btnSetGlobal.onClick();
  assert.strictEqual(rd(c.cfgPath), '{broken');
  assert.ok(c.alerts.some((a) => a.includes('配置文件')), c.alerts.join('|'));
});

test('store: 没有根目录时列表为空并提示', () => {
  const c = boot({ setup: (env) => H.updateConfig(env, { projectsRoot: '' }) });
  assert.strictEqual(c.fn.loadGlobalConfig().projectsRoot, '');
  assert.strictEqual(c.fn.listManagedProjects(c.fn.loadGlobalConfig()).length, 0);
  c.app.project.file = null;
  c.ui.btnRefresh.onClick();
  assert.ok(c.ui.txtStatus.text.includes('请先在桌面端设置项目根目录'), c.ui.txtStatus.text);
});

test('store: 保存工程后备注写入失败会提示并保留输入', () => {
  const c = boot();
  c.ui.etCurNote.text = '我的输入';
  fs.writeFileSync(c.notesPath, '{bad');
  c.ui.btnSaveMajor.onClick();
  assert.strictEqual(c.saveCalls.length, 1);
  assert.ok(c.ui.txtStatus.text.includes('工程已保存，但备注未写入'), c.ui.txtStatus.text);
  assert.strictEqual(c.ui.etCurNote.text, '我的输入');
});

/* ---------------- T1.7 渲染队列防撞名 ---------------- */
const MMDD = H.TODAY.slice(4);
const bootSimple = () => boot({ setup: (env) => H.updateConfig(env, { namingModeOutput: 'simple' }) });
const outName = (c, i) => path.basename(c.renderQueue[i].om.file.fsName);
const draftDir = (c) => path.join(c.env.proj, '03_AE合成工程', '06_AE渲染输出', '01_测试小样');
const reviewDir = (c) => path.join(c.env.proj, '06_EXPORT输出成片', '02_REVIEW审片版');
function queueItem(c, file, status) {
  const it = H.makeRenderQueueItem(c, c.app.project.activeItem);
  it.om._file = new H.FakeFile(file);
  if (status) it.status = status;
  c.renderQueue.push(it);
  return it;
}

test('queue: 连续入队两次不撞名', () => {
  const c = bootSimple();
  c.ui.btnRenDraft.onClick();
  c.ui.btnRenDraft.onClick();
  assert.strictEqual(outName(c, 0), '片头_' + MMDD + '.mp4');
  assert.strictEqual(outName(c, 1), '片头_' + MMDD + '_2.mp4');
});

test('queue: 按真实扩展名重新计算', () => {
  const c = boot();
  c.defaultOmFile = path.join(c.env.base, 'x.mov');
  c.ui.btnRenReview.onClick();
  const first = c.renderQueue[0].om.file.fsName;
  assert.ok(first.endsWith('.mov'));
  c.renderQueue.length = 0;
  H.writeBytes(first);
  c.ui.btnRenReview.onClick();
  const second = c.renderQueue[0].om.file.fsName;
  assert.notStrictEqual(second, first);
  assert.ok(second.includes(H.TODAY + '_01') && second.endsWith('.mov'), second);
});

test('queue: 排除刚添加的项', () => {
  const c = boot();
  c.ui.btnRenReview.onClick();
  const first = c.renderQueue[0].om.file.fsName;
  c.renderQueue.length = 0;
  c.defaultOmFile = first;
  c.ui.btnRenReview.onClick();
  assert.strictEqual(c.renderQueue[0].om.file.fsName, first);
});

test('queue: 标准模式序号避让', () => {
  const c = boot();
  c.ui.btnRenDraft.onClick();
  c.ui.btnRenDraft.onClick();
  assert.ok(outName(c, 0).includes(H.TODAY + '_01'));
  assert.ok(outName(c, 1).includes(H.TODAY + '_02'));
  c.ui.btnRenReview.onClick();
  c.ui.btnRenReview.onClick();
  assert.ok(outName(c, 3).includes(H.TODAY + '_01'));
});

test('queue: 状态过滤、大小写与序列帧', () => {
  const c = boot();
  const d = draftDir(c);
  queueItem(c, path.join(d, 'LOGO_' + MMDD + '_[####].png'), H.RQ_STATUS.WILL_CONTINUE);
  queueItem(c, path.join(d, 'logo_' + MMDD + '_5.mov'), H.RQ_STATUS.DONE);
  const bad = queueItem(c, path.join(d, 'z.mov'));
  bad.outputModule = () => { throw new Error('bad'); };
  const res = c.fn.collectQueuedOutputs(null);
  assert.strictEqual(res.length, 1);
  const plan = (content, reserved) => c.fn.bridgeMust('output.plan', { projectPath: c.env.proj, action: 'ae_draft', content, reserved: c.fn.parseJsonSafe(JSON.stringify(Array.from(reserved || []))), preview: true }).fileName;
  assert.ok(plan('logo', [path.join(d, 'a_' + H.TODAY + '_07[###].exr')]).includes(H.TODAY + '_08'));
  H.updateConfig(c.env, { namingModeOutput: 'simple' });
  assert.strictEqual(plan('logo', res), 'logo_' + MMDD + '_2.mp4');
  H.writeBytes(path.join(d, 'Shot_' + MMDD + '_3.mov'));
  assert.strictEqual(plan('shot'), 'shot_' + MMDD + '_4.mp4');
});

test('queue: 剪贴板兜底路径在会话内占名', () => {
  const c = bootSimple();
  c.renderSetSettingsFail = true; c.renderFileAssignFail = true;
  c.ui.btnRenDraft.onClick();
  c.ui.btnRenDraft.onClick();
  assert.ok(c.alerts[1].includes('_' + MMDD + '_2.mp4'), c.alerts[1]);
});

/* ---------------- T1.8 覆盖处理 ---------------- */
const dlgText = (d) => H.allControls(d).map((c) => String(c.text || '')).join('\n');
function overwriteHandler(c, answer, hook) {
  c.asked = [];
  c.onDialog = H.saveDialogHandler({ fallback: (d) => {
    c.asked.push(d);
    if (hook) hook(d);
    if (answer) H.clickDialogButton(d, '覆盖'); else H.defaultDialogAction(d);
  } });
}
function vfSetup() {
  const c = boot();
  c.ui.btnSaveVF.onClick();
  c.vf = c.saveCalls[0].fsName;
  fs.writeFileSync(c.vf, 'original');
  c.saveCalls.length = 0;
  c.bakDir = path.join(c.env.proj, '03_AE合成工程', '05_工程备份');
  return c;
}

test('overwrite: 工程默认不覆盖', () => {
  const c = vfSetup();
  overwriteHandler(c, false);
  c.ui.btnSaveVF.onClick();
  assert.strictEqual(c.asked.length, 1);
  const d = c.asked[0];
  assert.ok(dlgText(d).includes(c.vf) && dlgText(d).includes('修改时间'));
  assert.strictEqual(d.defaultElement.text, '取消');
  assert.strictEqual(c.saveCalls.length, 0);
  assert.strictEqual(rd(c.vf), 'original');
});

test('overwrite: 确认后先备份工程再保存', () => {
  const c = vfSetup();
  overwriteHandler(c, true);
  c.ui.btnSaveVF.onClick();
  assert.strictEqual(rd(c.vf), 'fake-aep');
  const baks = fs.readdirSync(c.bakDir);
  assert.strictEqual(baks.length, 1);
  assert.ok(baks[0].startsWith(path.basename(c.vf, '.aep') + '_') && /_\d{8}-\d{6}\.aep$/.test(baks[0]), baks[0]);
  assert.strictEqual(rd(path.join(c.bakDir, baks[0])), 'original');
});

test('overwrite: 备份失败则中止保存', () => {
  const c = vfSetup();
  overwriteHandler(c, true);
  c.copyFail = true;
  c.ui.btnSaveVF.onClick();
  assert.strictEqual(c.saveCalls.length, 0);
  assert.strictEqual(rd(c.vf), 'original');
});

test('overwrite: 确认期间目标变化要重新判断', () => {
  const c = vfSetup();
  overwriteHandler(c, true, () => { if (c.asked.length === 1) fs.writeFileSync(c.vf, 'changed meanwhile'); });
  c.ui.btnSaveVF.onClick();
  assert.strictEqual(c.asked.length, 2);
  assert.strictEqual(rd(path.join(c.bakDir, fs.readdirSync(c.bakDir)[0])), 'changed meanwhile');
});

test('overwrite: 输出覆盖需确认', () => {
  const c = boot();
  c.ui.btnRenFinal.onClick();
  const target = c.renderQueue[0].om.file.fsName;
  overwriteHandler(c, false);
  c.ui.btnRenFinal.onClick();
  assert.strictEqual(c.asked.length, 1);
  assert.strictEqual(c.renderQueue.length, 1);
  c.renderQueue.length = 0;
  H.writeBytes(target);
  overwriteHandler(c, true);
  c.ui.btnRenFinal.onClick();
  assert.strictEqual(c.asked.length, 1);
  assert.strictEqual(c.renderQueue[0].om.file.fsName, target);
});

/* ---------------- T1.9 保留冲突基线 ---------------- */
function baselineCase(edit, btn) {
  const c = boot();
  writeNotes(c, [{ relPath: c.rel, kind: 'AE', star: '', note: 'base' }]);
  c.ui.btnRefresh.onClick();
  c.ui[edit].text = 'mine';
  writeNotes(c, [{ relPath: c.rel, kind: 'AE', star: 'key', note: 'theirs' }]);
  // 连续两次保留编辑的刷新
  H.updateConfig(c.env, { defaultResolution: '2k' });
  const before = c.bridge.callsOf('files.list').length;
  H.runPendingTick(c);
  assert.ok(c.bridge.callsOf('files.list').length > before, '配置变化应触发刷新');
  H.updateConfig(c.env, { defaultResolution: '4k' });
  c.confirmDefault = false;
  c.ui[btn].onClick();
  assert.strictEqual(c.confirms.length, 1, '应出现冲突确认');
  assert.ok(c.confirms[0].includes('theirs') && !c.confirms[0].includes('标记：'));
  assert.strictEqual(JSON.parse(rd(c.notesPath)).items[0].note, 'theirs');
  assert.strictEqual(c.ui[edit].text, 'theirs');
}
test('baseline: 当前工程备注刷新后仍能发现冲突', () => baselineCase('etCurNote', 'btnSaveCurNote'));
test('baseline: 列表备注刷新后仍能发现冲突', () => baselineCase('etListNote', 'btnSaveListNote'));

test('baseline: 未修改的字段采用新值', () => {
  const c = boot();
  writeNotes(c, [{ relPath: c.rel, kind: 'AE', star: '', note: 'base' }]);
  c.ui.btnRefresh.onClick();
  c.ui.etCurNote.text = 'mine';
  writeNotes(c, [{ relPath: c.rel, kind: 'AE', star: 'key', note: 'base' }]);
  H.updateConfig(c.env, { defaultResolution: '2k' });
  c.ui.btnSaveCurNote.onClick();
  const it = JSON.parse(rd(c.notesPath)).items[0];
  assert.deepStrictEqual([c.confirms.length, it.note, it.star], [0, 'mine', 'key']);
});

/* @@MORE@@ */

H.rmrf(H.RUN_TMP);
console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
process.exit(failed ? 1 : 0);
