#!/usr/bin/env node
/* AE 插件与桌面端接口的交互测试。契约和界面用例在假服务与真实核心上各跑一遍。 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadHarness } = require('./lib/ae-harness');
const { createHost } = require('./lib/ae-bridge-host');
const { createFakeBridge } = require('./lib/ae-fake-bridge');

const H = loadHarness(['parseJsonSafe', 'bridgeCall', 'bridgeCommit', 'bridgeConnect', 'outboxFlush', 'appendLedgerEvents', '_bridge', '_qnRqMatchSequenceFresh']);
let passed = 0, failed = 0, seq = 0;
const hosts = [];
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
  while (hosts.length) hosts.pop().stop();
}

const DIR = '03_AE合成工程\\01_主工程文件';
function world(kind, o) {
  o = o || {};
  const env = H.makeEnv('b' + (++seq));
  H.updateConfig(env, { namingModeEngineering: 'simple', namingModeOutput: 'simple' });
  const aep = H.writeBytes(path.join(env.proj, DIR, '片头_1201.aep'));
  const aep2 = H.writeBytes(path.join(env.projB, DIR, '片尾_1201.aep'));
  const ud = path.join(env.appdata, '项目规范助手');
  const w = { env, aep, aep2, ud, rel: path.relative(env.proj, aep), box: path.join(ud, 'bridge', 'outbox'), ep: path.join(ud, 'bridge', 'endpoint.json') };
  if (kind === 'fake') {
    w.host = createFakeBridge({ userDataDir: ud, config: H.readConfig(env), projects: { [env.proj]: 'KHXM', [env.projB]: 'KHXB' }, files: [aep, aep2], autostart: !o.down });
    w.external = (text) => w.host.setNote(env.proj, w.rel, '', text);
    w.setCfg = (p) => w.host.setConfig(p);
    w.events = () => w.host.ledger;
  } else {
    w.host = createHost({ userDataDir: ud, appDir: env.toolroot, testRoot: H.RUN_TMP, autostart: !o.down });
    w.external = (text) => fs.writeFileSync(path.join(env.proj, '.project_notes.json'), JSON.stringify({ version: 1, items: [{ relPath: w.rel, kind: 'AE', star: '', note: text }] }));
    w.setCfg = (p) => H.updateConfig(env, p);
    w.events = () => H.ledgerOf(env.proj).events;
  }
  hosts.push(w.host);
  w.boot = (opts, file) => H.boot(env, file === undefined ? aep : file, Object.assign({ bridge: w.host }, opts));
  w.outbox = () => (fs.existsSync(w.box) ? fs.readdirSync(w.box) : []);
  w.count = (m) => w.host.callsOf(m).length;
  w.last = (m) => w.host.callsOf(m).slice(-1)[0];
  return w;
}
const err = (req, code, message) => ({ v: 1, id: req.id, ok: false, code, message: message || '出错了' });
const status = (c) => c.ui.txtStatus.text;
const shape = (v) => (Array.isArray(v) ? ['[]'] : v && typeof v === 'object' ? Object.keys(v).sort().map((k) => k + ':' + (v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]) ? '{' + shape(v[k]) + '}' : typeof v[k])).join(',') : typeof v);

/* ---------- 契约 ---------- */
const seen = {};
for (const kind of ['fake', 'real']) {
  test(`[${kind}] 契约：各方法的结果结构与错误码`, () => {
    const w = world(kind), c = w.boot(), P = w.env.proj, rec = {};
    const ok = (m, p) => { const r = c.rpc(m, p); assert.ok(r.ok, m + JSON.stringify(r)); rec[m] = shape(r.result); return r.result; };
    const no = (code, m, p) => assert.strictEqual(c.rpc(m, p).code, code, m);
    assert.strictEqual(ok('hello').protocol, 1);
    const s = ok('state.get', { filePath: w.aep });
    assert.strictEqual(s.current.projectPath, P); assert.strictEqual(s.projects.length, 2);
    rec.project = shape(s.projects[0]);
    assert.strictEqual(ok('project.resolve', { filePath: w.aep }).module, '片头');
    assert.strictEqual(ok('config.patch', { defaultAuthor: '李四' }).config.defaultAuthor, '李四');
    const ch = ok('changes.since', { rev: s.rev });
    assert.strictEqual(ch.changes[0].type, 'config');
    assert.strictEqual(c.rpc('changes.since', { rev: 1 }).result.reset, true);
    assert.strictEqual(ok('project.activate', { projectPath: P }).config.lastProjectPath, P);
    rec.file = shape(ok('files.list', { projectPath: P, kind: 'AE' }).files[0]);
    ok('notes.set', { projectPath: P, relPath: w.rel, note: 'a', baseNote: '' });
    assert.strictEqual(ok('notes.get', { projectPath: P, relPath: w.rel }).note, 'a');
    const cf = c.rpc('notes.set', { projectPath: P, relPath: w.rel, note: 'b', baseNote: 'x' });
    assert.deepStrictEqual([cf.code, cf.data.fields, cf.data.note], ['CONFLICT', ['note'], 'a']);
    const q = { projectPath: P, mode: 'major', content: '甲' };
    const a = ok('save.plan', q), b = ok('save.plan', q);
    assert.notStrictEqual(a.fullPath, b.fullPath);
    ok('plan.cancel', { planId: b.planId });
    no('NOT_FOUND', 'plan.cancel', { planId: b.planId });
    H.writeBytes(a.fullPath);
    const cm = { planId: a.planId, savedPath: a.fullPath, sourcePath: w.aep };
    assert.strictEqual(ok('save.commit', cm).duplicate, false);
    assert.strictEqual(c.rpc('save.commit', cm).result.duplicate, true);
    const out = ok('output.plan', { projectPath: P, action: 'ae_draft', content: '乙' });
    assert.strictEqual(ok('output.commit', { planId: out.planId, finalPath: out.fullPath, sourcePath: w.aep }).recorded, true);
    const ev = { v: 1, id: 'e1', at: Date.now(), type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed', produced: { kind: 'file', relPath: 'o/a.mp4', size: 5, mtimeMs: 1000 } };
    assert.strictEqual(ok('ledger.append', { projectPath: P, events: [ev] }).appended, 1);
    assert.strictEqual(c.rpc('ledger.append', { projectPath: P, events: [ev] }).result.skipped, 1);
    ok('status.report', { filePath: w.aep, docId: 'd' });
    ok('app.open', {});
    no('BAD_REQUEST', 'config.patch', { projectsRoot: 'C:\\' });
    no('FORBIDDEN_PATH', 'files.list', { projectPath: w.env.base, kind: 'AE' });
    no('FORBIDDEN_PATH', 'notes.get', { projectPath: P, relPath: '..\\x' });
    no('BAD_REQUEST', 'nope');
    seen[kind] = rec;
    if (seen.fake && seen.real) assert.deepStrictEqual(seen.fake, seen.real);
  });

  test(`[${kind}] 界面：启动、搜索、备注、打开工程`, () => {
    const w = world(kind), c = w.boot();
    assert.deepStrictEqual(w.host.methods().slice(0, 2), ['hello', 'state.get']);
    assert.strictEqual(w.last('state.get').params.filePath, w.aep);
    assert.strictEqual(w.last('hello').client.host, 'ae');
    assert.ok(w.count('status.report') >= 1);
    const n = w.count('files.list');
    const search = H.findControl(c.ui.tabView, (x) => x.type === 'edittext');
    search.text = '不存在'; search.onChanging();
    assert.strictEqual(c.ui.lstFiles.items.length, 0);
    search.text = ''; search.onChanging();
    assert.strictEqual(c.ui.lstFiles.items.length, 1);
    assert.strictEqual(w.count('files.list'), n, '搜索不重新请求列表');
    c.ui.etCurNote.text = '我的备注';
    c.ui.btnSaveCurNote.onClick();
    assert.deepStrictEqual(w.last('notes.set').params, { projectPath: w.env.proj, relPath: w.rel, note: '我的备注', baseNote: '' });
    w.external('别人的');
    c.ui.etCurNote.text = '覆盖';
    c.ui.btnSaveCurNote.onClick();
    assert.ok(c.confirms[0].includes('别人的'));
    assert.strictEqual(w.last('notes.set').params.force, true);
    assert.strictEqual(c.ui.etCurNote.text, '覆盖');
    const before = w.count('state.get');
    c.ui.lstFiles.selection = 0;
    c.ui.lstFiles.onDoubleClick();
    assert.ok(w.count('state.get') > before, '打开工程前取最新状态');
    c.ui.btnSetGlobal.onClick();
    assert.strictEqual(w.last('project.activate').params.projectPath, w.env.proj);
    c.ui.btnTopNewProj.onClick();
    assert.strictEqual(w.host.opened.length, 1);
  });

  test(`[${kind}] 界面：保存与输出走 plan → commit，失败时 cancel`, () => {
    const w = world(kind), c = w.boot();
    assert.ok(w.host.callsOf('save.plan').every((x) => x.params.preview === true), '预览不占名');
    c.ui.etCurNote.text = '随保存';
    c.ui.btnSaveMajor.onClick();
    const plan = w.host.callsOf('save.plan').find((x) => !x.params.preview).res.result;
    const cm = w.last('save.commit').params;
    assert.deepStrictEqual([cm.planId, cm.savedPath, cm.sourcePath, cm.note], [plan.planId, plan.fullPath, w.aep, '随保存']);
    assert.ok(cm.docId);
    assert.strictEqual(w.count('plan.cancel'), 0);
    c.saveFail = new Error('disk full');
    c.ui.btnSaveMajor.onClick();
    assert.strictEqual(w.last('plan.cancel').res.ok, true);
    c.saveFail = null;
    c.defaultOmFile = path.join(w.env.base, 'x.mov');
    c.ui.btnRenDraft.onClick();
    const held = w.host.callsOf('output.plan').filter((x) => !x.params.preview);
    assert.strictEqual(held.length, 2);
    assert.strictEqual(held[1].params.ext, '.mov');
    assert.strictEqual(held[1].params.replacePlanId, held[0].res.result.planId);
    assert.strictEqual(w.last('output.commit').params.finalPath, held[1].res.result.fullPath);
    assert.strictEqual(w.events().length, 2);
  });
}

/* ---------- 连接 ---------- */
test('连接：超时、坏响应都不抛错', () => {
  const w = world('fake'), c = w.boot();
  w.host.intercept = () => 'hang';
  const t0 = c.timeOffsetMs;
  assert.strictEqual(c.rpc('state.get').code, 'TIMEOUT');
  assert.ok(c.timeOffsetMs - t0 >= 1900 && c.timeOffsetMs - t0 < 2200);
  w.host.intercept = () => Buffer.from('HTTP/1.1 200 OK\r\n\r\n{}');
  assert.strictEqual(c.rpc('state.get').code, 'OFFLINE');
  w.host.intercept = () => Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nxx');
  assert.strictEqual(c.rpc('state.get').code, 'OFFLINE');
  w.host.intercept = null;
  assert.strictEqual(c.rpc('state.get').ok, true);
});

test('连接：中文和特殊字符往返', () => {
  const w = world('real'), c = w.boot();
  const text = '中文 "引号" \\ %41 😀\n第二行';
  c.rpc('notes.set', { projectPath: w.env.proj, relPath: w.rel, note: text });
  assert.strictEqual(c.rpc('notes.get', { projectPath: w.env.proj, relPath: w.rel }).result.note, text);
});

test('连接：桌面端重启后用新令牌和同一编号重发', () => {
  const w = world('real'), c = w.boot();
  w.host.stop(); w.host.start();
  const r = c.rpc('config.patch', { defaultAuthor: 'x' }, 0, 'fixed-id');
  assert.ok(r.ok);
  assert.strictEqual(w.last('config.patch').id, 'fixed-id');
});

test('连接：心跳过期不连接，拒绝过的端口不再重试', () => {
  const w = world('fake');
  w.host.stop(true);
  const ep = JSON.parse(fs.readFileSync(w.ep, 'utf8'));
  fs.writeFileSync(w.ep, JSON.stringify(Object.assign({}, ep, { heartbeatMs: 5000, heartbeatAt: Date.now() - 60000 })));
  const c = w.boot();
  assert.ok(!w.host.connects);
  fs.writeFileSync(w.ep, JSON.stringify(ep));
  c.rpc('state.get'); c.rpc('state.get');
  assert.strictEqual(w.host.connects, 1);
});

test('连接：协议版本不兼容时提示升级且不拉起', () => {
  const w = world('real');
  w.host.installLauncher();
  const c = w.boot({ prepare: (code) => code.replace('var BRIDGE_PROTOCOL = 1;', 'var BRIDGE_PROTOCOL = 2;') });
  assert.ok(status(c).includes('请升级'), status(c));
  c.ui.btnRefresh.onClick();
  assert.strictEqual(c.systemCalls.length, 0);
});

test('启动：打开面板时后台拉起桌面端', () => {
  const w = world('real', { down: true });
  w.host.installLauncher();
  const c = w.boot({ onSystem: () => w.host.start() });
  assert.deepStrictEqual(c.systemCalls, [`cmd.exe /c explorer.exe "${path.join(w.ud, 'bridge', 'launch.lnk')}"`]);
  assert.ok(status(c).startsWith('就绪'), status(c));
});

test('启动：失败后显示重试，60 秒内不重复自动拉起，不直接写文件', () => {
  const w = world('real', { down: true });
  w.host.installLauncher();
  const snap = () => H.listFilesRec(w.env.projectsRoot).concat(fs.readdirSync(w.ud)).join('|');
  const before = snap();
  const c = w.boot();
  assert.strictEqual(c.systemCalls.length, 1);
  assert.ok(c.timeOffsetMs >= 15000 && c.timeOffsetMs < 16000, '最多等待 15 秒');
  assert.ok(status(c).includes('无法连接项目规范助手'));
  assert.strictEqual(c.ui.btnRefresh.text, '重试');
  for (const b of ['btnSaveMajor', 'btnRenDraft', 'btnSaveCurNote', 'btnSetGlobal', 'btnTopNewProj']) c.ui[b].onClick();
  assert.strictEqual(c.systemCalls.length, 1);
  assert.strictEqual(c.saveCalls.length, 0);
  assert.ok(c.alerts.length >= 5 && c.alerts.every((a) => a.includes('无法连接')));
  c.timeOffsetMs += 61000;
  H.runPendingTick(c);
  assert.strictEqual(c.systemCalls.length, 1, '定时器不拉起');
  c.ui.btnSaveMajor.onClick();
  assert.strictEqual(c.systemCalls.length, 2);
  assert.strictEqual(snap(), before);
  c.onSystem = () => w.host.start();
  c.ui.btnRefresh.onClick();
  assert.strictEqual(c.ui.btnRefresh.text, '刷新');
  assert.ok(status(c).startsWith('就绪'), status(c));
});

/* ---------- 轮询 ---------- */
test('轮询：间隔不小于 3 秒，失败退避到 30 秒，恢复后自动连上', () => {
  const w = world('real'), c = w.boot({ realPollInterval: true });
  const tick = (ms) => { c.timeOffsetMs += ms; H.runPendingTick(c); };
  tick(2000);
  const n = w.count('changes.since');
  assert.strictEqual(n, 1);
  tick(1000);
  assert.strictEqual(w.count('changes.since'), n);
  c.ui.etCurNote.text = '编辑中';
  w.setCfg({ defaultAuthor: '王五' });
  tick(3000);
  assert.strictEqual(c.ui.etAuthor.text, '王五');
  assert.strictEqual(c.ui.etCurNote.text, '编辑中');
  w.host.stop();
  for (let i = 0; i < 8; i++) tick(31000);
  assert.strictEqual(c.fn._bridge.pollGap, 30000);
  assert.ok(status(c).includes('无法连接'));
  w.host.start();
  tick(31000);
  assert.strictEqual(c.fn._bridge.pollGap, 3000);
  assert.ok(status(c).startsWith('就绪'), status(c));
  assert.strictEqual(c.ui.etCurNote.text, '编辑中', '重连保留未保存的输入');
});

test('轮询：离线时切换工程，恢复后跟随', () => {
  const w = world('real'), c = w.boot();
  w.host.stop();
  H.runPendingTick(c);
  H.openDoc(c, w.aep2, '片尾');
  H.runPendingTick(c);
  w.host.start();
  H.runPendingTick(c);
  assert.strictEqual(c.ui.etModule.text, '片尾');
});

/* ---------- 预览 ---------- */
test('预览：停止输入 300ms 后才请求', () => {
  const w = world('fake'), c = w.boot();
  const n = w.count('save.plan');
  for (const s of ['a', 'ab', 'abc']) { c.ui.etModule.text = s; c.ui.etModule.onChanging(); c.timeOffsetMs += 50; }
  assert.strictEqual(w.count('save.plan'), n);
  const t = H.findPendingTask(c, '__pstPreview');
  assert.strictEqual(t.delayMs, 300);
  c.timeOffsetMs += 150;
  H.runScheduledTask(c, t);
  assert.strictEqual(w.count('save.plan'), n, '距最后一次输入不足 300ms');
  c.timeOffsetMs += 150;
  H.runScheduledTask(c, H.findPendingTask(c, '__pstPreview'));
  assert.strictEqual(w.last('save.plan').params.content, 'abc');
});

test('预览：对话框内无法延时时，确认仍以核心结果为准', () => {
  const w = world('real'), c = w.boot();
  c.onDialog = H.saveDialogHandler({ newName: '新名字', onOpen: () => { c.scheduleThrow = true; } });
  c.ui.btnSaveMajor.onClick();
  assert.ok(path.basename(c.saveCalls[0].fsName).startsWith('新名字_'));
});

/* ---------- outbox ---------- */
test('outbox：提交失败暂存，重启后用原编号补发', () => {
  const w = world('real'), c = w.boot();
  const token = JSON.parse(fs.readFileSync(w.ep, 'utf8')).token;
  const save = c.app.project.save;
  c.app.project.save = function (f) { save.call(this, f); w.host.stop(); };
  c.ui.etCurNote.text = '待补发';
  c.ui.btnSaveMajor.onClick();
  assert.ok(status(c).includes('自动补发'), status(c));
  assert.strictEqual(c.ui.etCurNote.text, '待补发');
  const [f] = w.outbox();
  const raw = fs.readFileSync(path.join(w.box, f), 'utf8');
  assert.ok(!raw.includes(token));
  w.host.start();
  H.runPendingTick(c);
  assert.deepStrictEqual(w.outbox(), []);
  assert.strictEqual(w.last('save.commit').id, JSON.parse(raw).id);
  assert.strictEqual(w.events().length, 1);
  assert.strictEqual(c.ui.etCurNote.text, '待补发');
});

test('outbox：响应丢失后重发不重复；无法提交的记录移到一边', () => {
  const w = world('real'), c = w.boot();
  w.host.intercept = (req, next) => { if (req.method === 'save.commit') { next(req); return 'hang'; } return null; };
  c.ui.btnSaveMajor.onClick();
  assert.strictEqual(w.outbox().length, 1);
  w.host.intercept = (req) => (req.method === 'save.commit' ? err(req, 'LOCKED') : null);
  H.runPendingTick(c);
  assert.strictEqual(w.outbox().length, 1, '暂时失败保留');
  w.host.intercept = null;
  fs.writeFileSync(path.join(w.box, '1-bad.json'), JSON.stringify({ id: 'bad', method: 'save.commit', params: { planId: 'x', savedPath: w.aep } }));
  fs.writeFileSync(path.join(w.box, '2-evil.json'), JSON.stringify({ id: 'evil', method: 'config.patch', params: { defaultAuthor: 'evil' } }));
  H.runPendingTick(c);
  assert.deepStrictEqual(w.outbox().sort(), ['1-bad.json.failed', '2-evil.json.failed']);
  assert.strictEqual(w.events().length, 1);
  assert.notStrictEqual(H.readConfig(w.env).defaultAuthor, 'evil');
});

test('台账：大量帧用紧凑格式，多事件分批', () => {
  const w = world('real'), c = w.boot();
  const dir = path.join(w.env.proj, 'seq');
  fs.mkdirSync(dir);
  for (let i = 0; i < 1200; i++) fs.writeFileSync(path.join(dir, 's_' + String(i).padStart(4, '0') + '.png'), 'x');
  const info = JSON.parse(JSON.stringify(c.fn._qnRqMatchSequenceFresh(dir, 's_[####].png', null, 0)));
  assert.ok(info.framePack && !info.frames);
  const base = { v: 1, at: Date.now(), type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed' };
  const evs = [Object.assign({ id: 'big', produced: { kind: 'sequence', dir: 'seq', prefix: 's_' }, framePack: info.framePack, fallbackMinMtime: 0 }, base)];
  for (let i = 0; i < 150; i++) evs.push(Object.assign({ id: 'f' + i, produced: { kind: 'file', relPath: `o/${i}.mp4`, size: 1, mtimeMs: 1000 } }, base));
  assert.strictEqual(c.fn.appendLedgerEvents(w.env.proj, c.inner(evs)), true);
  assert.strictEqual(w.count('ledger.append'), 2);
  const got = w.events();
  assert.strictEqual(got.length, 151);
  assert.deepStrictEqual([got[0].produced.frameCount, got[0].produced.first, got[0].produced.last], [1200, 's_0000.png', 's_1199.png']);
});

/* ---------- 简化后的周期任务 ---------- */
const live = (c) => c.tasks.filter((t) => !t.cancelled && !t.executed && t.code.includes('__pstQnStatus'));
function nativeItem(w, c, name, st) {
  const out = path.join(w.env.proj, '03_AE合成工程', '06_AE渲染输出', name);
  const it = H.makeRenderQueueItem(c, new H.FakeCompItem('原生', 1920, 1080));
  it.om.file = new H.FakeFile(out);
  it.status = st || H.RQ_STATUS.QUEUED;
  c.renderQueue.push(it);
  it.finish = () => { H.writeBytes(out); it.status = H.RQ_STATUS.DONE; };
  return it;
}
const confirmed = (w) => w.events().filter((x) => x.state === 'confirmed').length;

test('周期任务：只有一个，关闭时按数字 id 取消，旧回调空转', () => {
  const w = world('real'), c = w.boot();
  assert.strictEqual(live(c).length, 1);
  const old = live(c)[0];
  assert.ok(old.repeat);
  assert.deepStrictEqual(Object.keys(c.sandbox.$.global).filter((k) => /Watchdog|Probe|Pulse|Remount|Recheck|Revive|External/.test(k)), []);
  c.root.onClose();
  assert.deepStrictEqual(c.cancelledTasks, [old.id]);
  const n = w.count('status.report');
  H.runScheduledTask(c, old);
  assert.strictEqual(w.count('status.report'), n);
  assert.strictEqual(live(c).length, 0);
  for (const o of [{ scheduleThrow: true }, { scheduleRepeatFail: true }, { scheduleNoId: true }]) {
    const d = w.boot(o);
    d.root.onClose();
    assert.deepStrictEqual(d.badCancelCalls, []);
  }
});

test('周期任务：停摆后面板事件补跑并重新挂上', () => {
  const w = world('real'), c = w.boot();
  const old = live(c)[0];
  c.root.onActivate();
  assert.strictEqual(live(c)[0], old, '正常运行时不重挂');
  old.cancelled = true;
  H.openDoc(c, w.aep2, '片尾');
  c.timeOffsetMs += 60000;
  c.root.onActivate();
  assert.strictEqual(path.resolve(w.last('status.report').params.filePath), path.resolve(w.aep2));
  assert.strictEqual(live(c).length, 1);
  const n = w.count('status.report');
  H.openDoc(c, w.aep, '片头');
  H.runScheduledTask(c, old);
  assert.strictEqual(w.count('status.report'), n, '被替换的旧任务不再生效');
});

test('渲染补查：停摆期间完成的渲染在操作面板时登记', () => {
  const w = world('real'), c = w.boot();
  const a = nativeItem(w, c, 'a.mp4');
  H.runPendingTick(c);
  live(c)[0].cancelled = true;
  a.finish();
  nativeItem(w, c, 'b.mp4').finish(); // 停摆期间新加入并完成
  c.timeOffsetMs += 10 * 60000;
  c.ui.etCurNote.text = '备注';
  c.ui.btnSaveCurNote.onClick();
  assert.strictEqual(confirmed(w), 2);
  assert.strictEqual(live(c).length, 1);
  c.ui.btnRefresh.onClick();
  assert.strictEqual(confirmed(w), 2, '不重复登记');
});

test('渲染补查：周期任务从未运行时，其余按钮也能补查', () => {
  const w = world('real'), c = w.boot();
  live(c)[0].cancelled = true;
  nativeItem(w, c, 'c.mp4').finish();
  c.timeOffsetMs += 10 * 60000;
  c.ui.btnGrabComp.onClick();
  assert.strictEqual(confirmed(w), 1);
  assert.strictEqual(live(c).length, 1);
});

test('渲染补查：commit 后记录新入队项', () => {
  const w = world('real'), c = w.boot();
  H.runPendingTick(c);
  c.ui.btnRenDraft.onClick();
  const it = c.renderQueue[0];
  assert.ok(it, status(c));
  H.writeBytes(it.om.file.fsName);
  it.status = H.RQ_STATUS.DONE;
  c.timeOffsetMs += 10 * 60000;
  c.ui.btnRefresh.onClick();
  assert.strictEqual(confirmed(w), 1);
});

test('源码：版本常量与 ES3 语法', () => {
  const src = fs.readFileSync(H.AE_JSX, 'utf8');
  assert.ok(/var PLUGIN_VERSION = "\d+\.\d+\.\d+";/.test(src) && /var BRIDGE_PROTOCOL = 1;/.test(src));
  assert.ok(!/Date\.now\(|=>|\b(let|const)\s+\w+\s*=|\.trim\(\)|JSON\.(parse|stringify)/.test(src));
});

H.rmrf(H.RUN_TMP);
console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
process.exit(failed ? 1 : 0);
