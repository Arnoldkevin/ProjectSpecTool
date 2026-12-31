#!/usr/bin/env node
/* 本机接口服务单测：鉴权、越界、超大请求、幂等、冲突、占名和各方法。 */
'use strict';
const http = require('http');
const { APP, AE, OUT, assert, fs, path, put, readJ, sleep, until, test, run } = require('./lib/core-test');
const bridge = () => require(path.join(APP, 'core', 'bridge'));

let seq = 0;
function setup(b, opts) {
  const o = opts || {};
  const core = b.core();
  const clock = { t: Date.now() };
  const opened = [];
  const token = 'a'.repeat(64);
  const d = bridge().createDispatcher(core, Object.assign({ token, now: () => clock.t, openApp: (x) => { opened.push(x); return true; } }, o));
  const req = (method, params, extra) => Object.assign({ v: 1, id: 'r' + (++seq), token, client: { host: 'ae', instanceId: 'c1', pluginVersion: '1' }, method, params: params || {} }, extra);
  const call = (method, params, extra) => d.handle(req(method, params, extra));
  const ok = (method, params, extra) => { const r = call(method, params, extra); assert.ok(r.ok, method + ' ' + JSON.stringify(r)); return r.result; };
  const no = (code, method, params, extra) => { const r = call(method, params, extra); assert.strictEqual(r.ok, false, method + ' 应失败'); assert.strictEqual(r.code, code, JSON.stringify(r)); assert.ok(/[\u4e00-\u9fa5]/.test(r.message), r.message); return r; };
  const other = { client: { host: 'ae', instanceId: 'c2', pluginVersion: '1' } };
  return { core, clock, d, req, call, ok, no, opened, other };
}
const P1 = 'P001_20261201_客户_甲项目', P2 = 'P002_20261202_客户_乙项目';
const F = AE + '\\镜头_1201.aep';
const notesOf = (p) => readJ(path.join(p, '.project_notes.json')).items;
const setNotes = (p, items) => put(path.join(p, '.project_notes.json'), { version: 1, items });
const ledgerOf = (p) => { try { return fs.readFileSync(path.join(p, '.project_ledger.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
const setCfg = (b, patch) => { const f = path.join(b.ud, 'config.json'); put(f, Object.assign(readJ(f), patch)); };

function raw(port, o) {
  return new Promise((resolve, reject) => {
    const body = o.body || '';
    const r = http.request({ host: '127.0.0.1', port, method: o.method || 'POST', path: o.path || '/rpc', headers: Object.assign({ Host: '127.0.0.1' }, o.headers || {}) }, (res) => {
      const ch = [];
      res.on('data', (c) => ch.push(c));
      res.on('end', () => { const buf = Buffer.concat(ch); resolve({ status: res.statusCode, headers: res.headers, len: buf.length, json: JSON.parse(buf.toString('utf8')) }); });
    });
    r.on('error', reject);
    r.end(body);
  });
}

test('服务：发现文件、心跳、随机令牌、退出清理', async (b) => {
  const core = b.core();
  const s = bridge().createBridgeServer(core, { heartbeatMs: 30 });
  const ep = await s.start();
  const file = path.join(b.ud, 'bridge', 'endpoint.json');
  const disk = readJ(file);
  assert.strictEqual(disk.protocol, 1); assert.strictEqual(disk.pid, process.pid);
  assert.strictEqual(disk.token.length, 64); assert.strictEqual(disk.appVersion, '0.0.0'); assert.ok(disk.startedAt && disk.port);
  assert.strictEqual(s.address().address, '127.0.0.1');
  assert.ok(await until(() => readJ(file).heartbeatAt > disk.heartbeatAt));
  const body = JSON.stringify({ v: 1, id: 'x', token: ep.token, client: { host: 'ae', instanceId: 'i' }, method: 'config.patch', params: { defaultAuthor: '张三' } });
  const r = await raw(ep.port, { body });
  assert.strictEqual(r.json.result.config.defaultAuthor, '张三');
  assert.strictEqual(Number(r.headers['content-length']), r.len);
  assert.ok(!Object.keys(r.headers).some((h) => h.startsWith('access-control')));
  await s.stop();
  assert.ok(!fs.existsSync(file));
  const s2 = bridge().createBridgeServer(core);
  assert.notStrictEqual((await s2.start()).token, ep.token);
  await s2.stop();
});

test('服务：拒绝 Origin、外部 Host、超大请求和非法 JSON', async (b) => {
  const s = bridge().createBridgeServer(b.core());
  const { port } = await s.start();
  try {
    assert.strictEqual((await raw(port, { body: '{}', headers: { Origin: 'http://evil.test' } })).status, 403);
    assert.strictEqual((await raw(port, { body: '{}', headers: { Host: 'evil.test' } })).status, 403);
    assert.strictEqual((await raw(port, { method: 'GET' })).status, 405);
    assert.strictEqual((await raw(port, { body: 'x'.repeat(1024 * 1024 + 10) })).status, 413);
    assert.strictEqual((await raw(port, { body: '{oops' })).json.code, 'BAD_REQUEST');
  } finally { await s.stop(); }
});

test('测试模式默认不启动', () => {
  assert.strictEqual(bridge().shouldStart({}), true);
  assert.strictEqual(bridge().shouldStart({ PST_USER_DATA: 'x' }), false);
  assert.strictEqual(bridge().shouldStart({ PST_USER_DATA: 'x', PST_BRIDGE: '1' }), true);
});

test('后台启动：launcher.json 与快捷方式', (b) => {
  const core = b.core();
  const L = bridge().launcher;
  assert.ok(L.isBackground(['a.exe', '--background']));
  assert.ok(!L.isBackground(['a.exe', '--backgroundx']) && !L.isBackground(undefined));
  const links = [];
  const w = (f, o) => { links.push(o); fs.writeFileSync(f, 'lnk'); return true; };
  const dir = path.join(b.ud, 'bridge');
  L.writeLauncher(core, { exePath: 'C:\\App Dir\\pst.exe', packaged: true, appDir: 'x', env: {}, writeShortcut: w });
  assert.deepStrictEqual(readJ(path.join(dir, 'launcher.json')), { exePath: 'C:\\App Dir\\pst.exe', args: ['--background'], appVersion: core.APP_VERSION });
  assert.strictEqual(links[0].target, 'C:\\App Dir\\pst.exe'); assert.strictEqual(links[0].args, '--background'); assert.strictEqual(links[0].cwd, 'C:\\App Dir');
  L.writeLauncher(core, { exePath: 'C:\\e.exe', packaged: false, appDir: 'D:\\my app', env: {}, writeShortcut: w });
  assert.strictEqual(links[1].args, '"D:\\my app" --background');
  // 经资源管理器启动不继承 PST_* 环境，测试模式下不留下会打开真实数据的快捷方式
  L.writeLauncher(core, { exePath: 'C:\\e.exe', packaged: false, appDir: 'D:\\a', env: { PST_USER_DATA: b.ud }, writeShortcut: w });
  assert.strictEqual(links.length, 2); assert.ok(!fs.existsSync(path.join(dir, 'launch.lnk')));
  L.writeLauncher(core, { exePath: 'C:\\e.exe', packaged: false, appDir: 'D:\\a', env: { PST_USER_DATA: b.ud, PST_BRIDGE_LAUNCH_SCRIPT: 'D:\\t.js' }, writeShortcut: w });
  assert.strictEqual(links[2].args, 'D:\\t.js --background');
  L.writeLauncher(core, { exePath: 'C:\\e.exe', packaged: true, env: {}, writeShortcut: () => false });
  assert.ok(!fs.existsSync(path.join(dir, 'launch.lnk')), '写入失败时不保留旧快捷方式');
});

test('协议：鉴权、版本、未知方法、hello', (b) => {
  const t = setup(b);
  const h = t.call('hello');
  assert.strictEqual(h.v, 1); assert.strictEqual(h.result.protocol, 1); assert.ok(h.result.methods.includes('save.commit'));
  t.no('UNAUTHORIZED', 'hello', {}, { token: 'b'.repeat(64) });
  t.no('UNAUTHORIZED', 'hello', {}, { token: 'short' });
  t.no('UNAUTHORIZED', 'hello', {}, { token: undefined });
  t.no('UNSUPPORTED_VERSION', 'hello', {}, { v: 2 });
  t.no('BAD_REQUEST', 'fs.readFile');
  t.no('BAD_REQUEST', 'constructor');
  t.no('BAD_REQUEST', 'hello', {}, { id: '' });
  t.no('BAD_REQUEST', 'hello', {}, { client: { host: 'desktop', instanceId: 'x' } });
  t.no('BAD_REQUEST', 'hello', {}, { client: { host: 'ae', instanceId: '../x' } });
  t.no('BAD_REQUEST', 'hello', [], {});
});

test('state.get 与 project.resolve', (b) => {
  const p1 = b.project(P1, [F]); b.project(P2);
  setCfg(b, { lastProjectPath: p1, defaultAuthor: '李四' });
  const t = setup(b);
  const s = t.ok('state.get', { filePath: path.join(p1, F), docId: 'd1' });
  assert.strictEqual(s.config.defaultAuthor, '李四'); assert.strictEqual(s.config.namingModeEngineering, 'simple');
  assert.deepStrictEqual(s.projects.map((p) => p.name), [P1, P2]);
  assert.strictEqual(s.current.projectPath, p1); assert.strictEqual(s.current.relPath, F);
  assert.strictEqual(s.current.module, '镜头'); assert.strictEqual(s.current.versionLabel, '简洁');
  assert.strictEqual(typeof s.rev, 'number');
  const r = t.ok('project.resolve', { filePath: path.join(p1, F) });
  assert.strictEqual(r.projectPath, p1); assert.strictEqual(r.remapped, false);
  const out = put(path.join(b.tmp, 'loose', 'x.aep'));
  assert.strictEqual(t.ok('project.resolve', { filePath: out }).projectPath, '');
  t.no('BAD_REQUEST', 'project.resolve', {});
  t.no('BAD_REQUEST', 'project.resolve', { filePath: 'rel.aep' });
  t.no('BAD_REQUEST', 'state.get', { filePath: 5 });
});

test('根外项目仅对解析过它的客户端放行', (b) => {
  const t = setup(b);
  const ext = path.join(b.tmp, 'other', P2);
  const f = put(path.join(ext, F));
  t.no('FORBIDDEN_PATH', 'files.list', { projectPath: ext, kind: 'AE' });
  assert.strictEqual(t.ok('project.resolve', { filePath: f }).outside, true);
  assert.strictEqual(t.ok('files.list', { projectPath: ext, kind: 'AE' }).files.length, 1);
  t.ok('notes.set', { projectPath: ext, relPath: F, note: 'n' });
  t.ok('save.plan', { projectPath: ext, mode: 'major', content: 'a' });
  t.no('FORBIDDEN_PATH', 'files.list', { projectPath: ext, kind: 'AE' }, t.other);
  assert.strictEqual(t.core.assertProjectPath(ext).ok, false);
  assert.strictEqual(t.core.planSave({ projectPath: ext, mode: 'major', content: 'a' }).ok, false);
  t.no('FORBIDDEN_PATH', 'project.activate', { projectPath: ext });
});

test('测试根之外的项目不放行', (b) => {
  const inner = path.join(b.tmp, 'inner');
  const root = path.join(inner, 'root'); fs.mkdirSync(root, { recursive: true });
  setCfg(b, { projectsRoot: root });
  b.env.PST_TEST_ROOT = inner;
  const t = setup(b);
  const ext = path.join(b.tmp, P2);
  const f = put(path.join(ext, F));
  assert.strictEqual(t.ok('project.resolve', { filePath: f }).projectPath, '');
  t.no('FORBIDDEN_PATH', 'files.list', { projectPath: ext, kind: 'AE' });
});

test('重映射：仅本次会话切根且文件在上一个根内', (b) => {
  const p1 = b.project(P1, [F]);
  const root2 = path.join(b.tmp, 'root2');
  const q1 = path.join(root2, 'P001_20261220_客户_新'); fs.mkdirSync(q1, { recursive: true });
  const t = setup(b);
  const file = path.join(p1, F);
  t.ok('state.get', { filePath: file });
  setCfg(b, { projectsRoot: root2, lastProjectPath: p1 });
  const s = t.ok('state.get', { filePath: file, previousProject: p1 });
  assert.strictEqual(s.current.projectPath, q1); assert.strictEqual(s.current.remapped, true);
  assert.strictEqual(s.current.physicalPath, p1); assert.strictEqual(s.current.relPath, F);
  assert.strictEqual(s.carriedProject, q1);
  // 新会话没有经历切根
  const fresh = setup(b);
  assert.strictEqual(fresh.ok('project.resolve', { filePath: file, previousRoot: b.root }).remapped, false);
  // 不在上一个根内
  const third = put(path.join(b.tmp, 'third', P1, F));
  assert.strictEqual(t.ok('project.resolve', { filePath: third }).remapped, false);
  // 多个候选不自动选择
  fs.mkdirSync(path.join(root2, 'P001_20261221_客户_又一个'), { recursive: true });
  const amb = t.ok('project.resolve', { filePath: file });
  assert.strictEqual(amb.remapped, false); assert.strictEqual(amb.ambiguous, true); assert.strictEqual(amb.projectPath, p1);
});

test('changes.since', (b) => {
  const p1 = b.project(P1, [F]);
  const t = setup(b, { historySize: 3 });
  const r0 = t.ok('state.get').rev;
  t.ok('notes.set', { projectPath: p1, relPath: F, note: 'a' });
  const c = t.ok('changes.since', { rev: r0 });
  assert.strictEqual(c.changes[0].type, 'notes'); assert.strictEqual(c.changes[0].origin, 'plugin:ae');
  assert.deepStrictEqual(t.ok('changes.since', { rev: c.rev }).changes, []);
  setCfg(b, { defaultAuthor: '外部' });
  assert.strictEqual(t.ok('changes.since', { rev: c.rev }).changes[0].type, 'config');
  for (let i = 0; i < 5; i++) t.core.events.emit('files', p1);
  assert.strictEqual(t.ok('changes.since', { rev: r0 }).reset, true);
  assert.strictEqual(t.ok('changes.since', { rev: 99999 }).reset, true);
  t.no('BAD_REQUEST', 'changes.since', { rev: 'x' });
});

test('project.activate 与 config.patch', (b) => {
  const p1 = b.project(P1);
  const t = setup(b);
  const evs = []; t.core.events.subscribe((e) => evs.push(e));
  t.ok('project.activate', { projectPath: p1 });
  assert.strictEqual(readJ(path.join(b.ud, 'config.json')).lastProjectPath, p1);
  assert.ok(evs.some((e) => e.type === 'active' && e.origin === 'plugin:ae'));
  t.no('FORBIDDEN_PATH', 'project.activate', { projectPath: b.tmp });
  t.no('NOT_FOUND', 'project.activate', { projectPath: path.join(b.root, P2) });
  assert.strictEqual(t.ok('config.patch', { defaultAuthor: ' 王五 ' }).config.defaultAuthor, '王五');
  t.no('BAD_REQUEST', 'config.patch', { projectsRoot: 'C:\\' });
  t.no('BAD_REQUEST', 'config.patch', {});
  put(path.join(b.ud, 'config.json'), '{broken');
  t.no('DATA_CORRUPT', 'config.patch', { defaultAuthor: 'x' });
});

test('files.list 沿用 AE 范围与字段', (b) => {
  const p1 = b.project(P1, [F, AE + '\\00_测试草稿\\d.aep', '03_AE合成工程\\05_工程备份\\x.aep', '03_AE合成工程\\06_AE渲染输出\\y.aep', '03_AE合成工程\\客户备份\\z.aep', AE + '\\w.aepx']);
  setNotes(p1, [{ relPath: F, kind: 'AE', star: 'main', note: 'n' }]);
  const t = setup(b);
  const { files } = t.ok('files.list', { projectPath: p1, kind: 'AE' });
  assert.deepStrictEqual(files.map((f) => f.fileName), ['镜头_1201.aep', 'z.aep', 'd.aep']);
  assert.deepStrictEqual(Object.keys(files[0]).sort(), ['fileName', 'fsName', 'isDraft', 'mtime', 'mtimeFull', 'mtimeShort', 'note', 'rank', 'relPath', 'star']);
  assert.strictEqual(files[0].star, 'main'); assert.strictEqual(files[2].isDraft, true);
  t.no('BAD_REQUEST', 'files.list', { projectPath: p1, kind: 'C4D' });
  t.no('FORBIDDEN_PATH', 'files.list', { projectPath: b.root, kind: 'AE' });
});

test('notes.get / notes.set：冲突、覆盖、删除空条目', (b) => {
  const p1 = b.project(P1, [F]);
  const G = AE + '\\g.aep';
  setNotes(p1, [{ relPath: G, kind: 'AE', star: 'main', note: '' }, { relPath: F, kind: 'AE', star: '', note: 'old', extra: 1, updatedAt: '2026-12-01 10:00' }]);
  const t = setup(b);
  assert.deepStrictEqual(t.ok('notes.get', { projectPath: p1, relPath: F }), { star: '', note: 'old', updatedAt: '2026-12-01 10:00' });
  const c = t.no('CONFLICT', 'notes.set', { projectPath: p1, relPath: F, note: 'new', baseNote: 'stale' });
  assert.strictEqual(c.data.note, 'old'); assert.deepStrictEqual(c.data.fields, ['note']);
  t.no('CONFLICT', 'notes.set', { projectPath: p1, relPath: F, star: 'key', baseStar: 'test' });
  assert.strictEqual(t.ok('notes.set', { projectPath: p1, relPath: F, note: 'new', baseNote: 'stale', force: true }).note, 'new');
  t.ok('notes.set', { projectPath: p1, relPath: F, star: 'main', baseStar: '' });
  const it = notesOf(p1).find((i) => i.relPath === F);
  assert.strictEqual(it.extra, 1); assert.strictEqual(it.note, 'new'); assert.ok(it.noteUpdatedAt);
  assert.strictEqual(notesOf(p1).find((i) => i.relPath === G).star, 'main');
  assert.ok(fs.existsSync(path.join(p1, '工程备忘.txt')));
  t.ok('notes.set', { projectPath: p1, relPath: F, star: '', note: '' });
  assert.strictEqual(notesOf(p1).length, 1);
  // 桌面端行为不变
  t.core.mutateNotes(p1, F, 'AE', { note: '' });
  assert.strictEqual(notesOf(p1).length, 2);
  t.no('FORBIDDEN_PATH', 'notes.get', { projectPath: p1, relPath: '..\\x.aep' });
  t.no('FORBIDDEN_PATH', 'notes.set', { projectPath: p1, relPath: 'C:\\x.aep', note: 'a' });
  t.no('BAD_REQUEST', 'notes.set', { projectPath: p1, relPath: F, star: 'boss' });
  put(path.join(p1, '.project_notes.json'), '{bad');
  t.no('DATA_CORRUPT', 'notes.get', { projectPath: p1, relPath: F });
  t.no('DATA_CORRUPT', 'notes.set', { projectPath: p1, relPath: F, note: 'a' });
  assert.strictEqual(fs.readFileSync(path.join(p1, '.project_notes.json'), 'utf8'), '{bad');
});

test('幂等：同一 id 只执行一次', (b) => {
  const p1 = b.project(P1, [F]);
  const t = setup(b);
  const a = t.call('notes.set', { projectPath: p1, relPath: F, note: 'one' }, { id: 'same' });
  setNotes(p1, [{ relPath: F, note: 'later' }]);
  assert.deepStrictEqual(t.call('notes.set', { projectPath: p1, relPath: F, note: 'one' }, { id: 'same' }), a);
  assert.strictEqual(notesOf(p1)[0].note, 'later');
  t.no('BAD_REQUEST', 'config.patch', { defaultAuthor: 'x' }, { id: 'same' });
  t.clock.t += 11 * 60 * 1000;
  t.ok('notes.set', { projectPath: p1, relPath: F, note: 'one' }, { id: 'same' });
  assert.strictEqual(notesOf(p1)[0].note, 'one');
});

test('占名：参与其他请求，取消或过期后释放', (b) => {
  const p1 = b.project(P1);
  const t = setup(b);
  const q = { projectPath: p1, mode: 'major', content: '甲' };
  const a = t.ok('save.plan', q);
  assert.ok(a.planId && a.backupDir.endsWith('05_工程备份'));
  const pv = t.ok('save.plan', Object.assign({ preview: true }, q));
  assert.notStrictEqual(pv.fullPath, a.fullPath); assert.ok(!pv.planId);
  const c = t.ok('save.plan', q, t.other);
  assert.strictEqual(c.fullPath, pv.fullPath);
  const c2 = t.ok('save.plan', Object.assign({ replacePlanId: c.planId }, q), t.other);
  assert.strictEqual(c2.fullPath, c.fullPath);
  t.ok('plan.cancel', { planId: c2.planId }, t.other);
  const a2 = t.ok('save.plan', Object.assign({ replacePlanId: a.planId }, q));
  assert.strictEqual(a2.fullPath, a.fullPath);
  t.no('NOT_FOUND', 'plan.cancel', { planId: a2.planId }, t.other);
  t.ok('plan.cancel', { planId: a2.planId });
  t.no('NOT_FOUND', 'plan.cancel', { planId: a2.planId });
  assert.strictEqual(t.ok('save.plan', Object.assign({ preview: true }, q)).fullPath, a.fullPath);
  t.ok('save.plan', q, t.other);
  t.clock.t += 2 * 60 * 1000 - 1000;
  assert.strictEqual(t.ok('save.plan', Object.assign({ preview: true }, q)).fullPath, c.fullPath);
  t.clock.t += 1001;
  assert.strictEqual(t.ok('save.plan', Object.assign({ preview: true }, q)).fullPath, a.fullPath);
  t.no('BAD_REQUEST', 'save.plan', { projectPath: p1, mode: 'nope' });
  t.no('BAD_REQUEST', 'output.plan', { projectPath: p1, action: 'nope' });
  t.no('FORBIDDEN_PATH', 'output.plan', { projectPath: b.tmp, action: 'ae_draft' });
});

test('save.commit：台账、摘旧标记、主工程唯一、迁移暂存备注', (b) => {
  const p1 = b.project(P1, [F]);
  const G = AE + '\\g.aep';
  setNotes(p1, [{ relPath: F, kind: 'AE', star: 'key', note: 'old' }, { relPath: G, kind: 'AE', star: 'main', note: '' }]);
  const t = setup(b);
  t.core.appendPendingUnsavedNote({ host: 'ae', docId: 'doc1', note: '速记', projectPath: p1 });
  const plan = t.ok('save.plan', { projectPath: p1, mode: 'major', content: '新' });
  t.no('NOT_FOUND', 'save.commit', { planId: plan.planId, savedPath: plan.fullPath });
  put(plan.fullPath);
  t.no('BAD_REQUEST', 'save.commit', { planId: plan.planId, savedPath: path.join(p1, F) });
  t.no('BAD_REQUEST', 'save.commit', { planId: 'garbage', savedPath: plan.fullPath });
  const params = { planId: plan.planId, savedPath: plan.fullPath, sourcePath: path.join(p1, F), docId: 'doc1', star: 'main', note: '新备注' };
  const r = t.ok('save.commit', params);
  assert.strictEqual(r.current.projectPath, p1);
  const ev = ledgerOf(p1);
  assert.strictEqual(ev.length, 1); assert.strictEqual(ev[0].type, 'save'); assert.strictEqual(ev[0].host, 'ae');
  assert.strictEqual(ev[0].source.contentName, '镜头'); assert.strictEqual(ev[0].saveMode, 'major');
  const items = notesOf(p1);
  assert.strictEqual(items.length, 2);
  assert.strictEqual(items.find((i) => i.relPath === F).star, '');
  const n = items.find((i) => i.relPath === plan.relPath);
  assert.strictEqual(n.star, 'main'); assert.ok(n.note.includes('新备注') && n.note.includes('速记'));
  // 桌面端重启后重发同一提交，不重复记录
  const t2 = setup(b);
  assert.strictEqual(t2.ok('save.commit', params).duplicate, true);
  assert.strictEqual(ledgerOf(p1).length, 1);
});

test('save.commit：备注损坏时仍记录台账并报告', (b) => {
  const p1 = b.project(P1);
  const t = setup(b);
  put(path.join(p1, '.project_notes.json'), '{bad');
  const plan = t.ok('save.plan', { projectPath: p1, mode: 'draft', content: 'x' });
  put(plan.fullPath);
  const r = t.ok('save.commit', { planId: plan.planId, savedPath: plan.fullPath, note: 'n' });
  assert.ok(r.noteError); assert.strictEqual(ledgerOf(p1).length, 1);
});

test('output.commit', (b) => {
  const p1 = b.project(P1, [F]);
  const t = setup(b);
  const q = { projectPath: p1, action: 'film_final', content: '片', ext: '.mov' };
  const a = t.ok('output.plan', q);
  assert.ok(a.fullPath.startsWith(path.join(p1, OUT)));
  t.no('BAD_REQUEST', 'save.commit', { planId: a.planId, savedPath: a.fullPath });
  assert.strictEqual(t.ok('output.commit', { planId: a.planId, finalPath: a.fullPath, sourcePath: path.join(p1, F) }).recorded, true);
  const ev = ledgerOf(p1)[0];
  assert.strictEqual(ev.state, 'pending'); assert.strictEqual(ev.produced.ext, 'mov'); assert.strictEqual(ev.linkedBy, 'auto');
  const c = t.ok('output.plan', q);
  assert.strictEqual(t.ok('output.commit', { planId: c.planId, finalPath: c.fullPath }).recorded, false);
  t.no('BAD_REQUEST', 'output.commit', { finalPath: c.fullPath });
});

test('ledger.append：强制 host、去重、校验', (b) => {
  const p1 = b.project(P1, [F]);
  const t = setup(b);
  const ev = (id, extra) => Object.assign({ v: 1, id, at: Date.now(), type: 'output', host: 'desktop', action: 'ae_render', state: 'confirmed', sourcePath: path.join(p1, F), produced: { kind: 'file', relPath: 'o/a.mp4', size: 5, mtimeMs: 1000 }, linkedBy: 'auto' }, extra);
  assert.strictEqual(t.ok('ledger.append', { projectPath: p1, events: [ev('e1')] }).appended, 1);
  const l = ledgerOf(p1)[0];
  assert.strictEqual(l.host, 'ae'); assert.strictEqual(l.source.kind, 'AE');
  assert.strictEqual(t.ok('ledger.append', { projectPath: p1, events: [ev('e2')] }).appended, 0);
  const seqEv = ev('e3', { produced: { kind: 'sequence', dir: 'o', prefix: 's_', frameCount: 1, size: 1, first: 's_1.png', last: 's_1.png', mtimeMs: 5000 } });
  t.ok('ledger.append', { projectPath: p1, events: [seqEv] });
  const fresh = ev('e4', { produced: { kind: 'sequence', dir: 'o', prefix: 's_' }, frames: [['s_1.png', 1, 5000], ['s_2.png', 2, 9000]], fallbackMinMtime: 99999 });
  assert.strictEqual(t.ok('ledger.append', { projectPath: p1, events: [fresh] }).appended, 1);
  const s = ledgerOf(p1)[2].produced;
  assert.strictEqual(s.frameCount, 1); assert.strictEqual(s.first, 's_2.png'); assert.strictEqual(s.ext, 'png');
  t.no('BAD_REQUEST', 'ledger.append', { projectPath: p1, events: [{ v: 1, id: 'u', at: 1, type: 'update', targetId: 'e1', patch: { note: 'x' } }] });
  t.no('FORBIDDEN_PATH', 'ledger.append', { projectPath: p1, events: [ev('e5', { produced: { kind: 'file', relPath: '../a.mp4' } })] });
  t.no('BAD_REQUEST', 'ledger.append', { projectPath: p1, events: 'x' });
});

test('status.report 与 app.open', (b) => {
  const p1 = b.project(P1, [F]);
  const t = setup(b);
  const f = path.join(p1, F);
  t.ok('status.report', { filePath: f, docId: 'd', projectPath: p1, projectName: P1, activeAtMs: 100, updatedAtMs: 200 });
  const inst = path.join(b.ud, 'current_engineering_ae.c1.json'), mirror = path.join(b.ud, 'current_engineering_ae.json');
  assert.strictEqual(readJ(inst).filePath, f); assert.strictEqual(readJ(mirror).instanceId, 'c1');
  t.ok('status.report', { filePath: f, docId: 'd', projectPath: p1, projectName: P1, activeAtMs: 100, updatedAtMs: 300 });
  assert.strictEqual(readJ(inst).updatedAtMs, 300); assert.strictEqual(readJ(mirror).updatedAtMs, 200);
  t.ok('status.report', { clear: true });
  assert.ok(!fs.existsSync(inst) && !fs.existsSync(mirror));
  t.no('BAD_REQUEST', 'status.report', {});
  t.ok('app.open', { projectPath: p1 });
  assert.deepStrictEqual(t.opened[0], { page: 'project', projectPath: p1 });
  t.no('BAD_REQUEST', 'app.open', { page: 'evil' });
  t.no('FORBIDDEN_PATH', 'app.open', { projectPath: b.tmp });
});

test('锁占用返回 LOCKED 且可用同一 id 重试', (b) => {
  const p1 = b.project(P1, [F]);
  const t = setup(b);
  const lock = path.join(p1, '.project_notes.json.lock');
  fs.mkdirSync(lock);
  t.no('LOCKED', 'notes.set', { projectPath: p1, relPath: F, note: 'a' }, { id: 'L' });
  fs.rmdirSync(lock);
  t.ok('notes.set', { projectPath: p1, relPath: F, note: 'a' }, { id: 'L' });
});

run();
