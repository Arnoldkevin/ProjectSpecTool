#!/usr/bin/env node
/* AE 工程识别单测：标题解析、匹配、稳定性、合并、docId 和探测进程管理。 */
'use strict';
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { APP, AE, assert, fs, path, put, readJ, sleep, until, test, run } = require('./lib/core-test');
const hw = () => require(path.join(APP, 'core', 'host-watch'));
const qc = require(path.join(APP, 'quicknote-core'));
const { createEngineeringStatusWatcher } = require(path.join(APP, 'open-engineering-status'));

const T = (s) => 'Adobe After Effects 2025' + (s ? ' - ' + s : '');
const cut = (p) => (p.length > 100 ? p.slice(0, 22) + ' ... ' + p.slice(-73) : p);
const ROOT = 'D:\\Projects\\2026\\work';
const longA = ROOT + '\\P001_20261201_客户甲_很长很长的项目名称一号\\03_AE合成工程\\01_主工程文件\\shot01_final_version_for_client_review_round_two_master_v03.aep';
const longB = ROOT + '\\P002_20261202_客户乙_很长很长的项目名称二号\\03_AE合成工程\\01_主工程文件\\shot01_final_version_for_client_review_round_two_master_v03.aep';
const A = 'D:\\p\\a.aep', B = 'D:\\p\\b.aep', C = 'D:\\p\\c.aep';

/* 虚拟文件系统 + 手动时钟 */
function rig(files, extra) {
  const clock = { t: 1800000000000 };
  const disk = new Map((files || [A, B]).map((f) => [f.toLowerCase(), { f, born: clock.t - 100000 }]));
  const opts = Object.assign({
    now: () => clock.t,
    stat: (f) => { const d = disk.get(String(f).toLowerCase()); return d ? { birthMs: d.born } : null; },
    listFiles: () => Array.from(disk.values()).map((d) => d.f),
    projectOf: (f) => (/^D:\\p\\/i.test(f) ? { path: 'D:\\p', name: 'P' } : null)
  }, extra || {});
  const tr = hw().createTracker(opts);
  let reports = [];
  const proc = (title, o) => Object.assign({ pid: 10, startMs: 1799999000000, title: T(title), responding: true, foreground: false, visible: true, enabled: true, dialogs: [] }, o);
  const feed = (...procs) => { clock.t += 1000; tr.sample({ t: clock.t, procs }); return tr.merge(reports, clock.t); };
  const settle = (...procs) => { feed(...procs); return feed(...procs); };
  const report = (r) => {
    const body = Object.assign({ host: 'ae', instanceId: 'i1', docId: 'pd1', updatedAtMs: clock.t, activeAtMs: clock.t }, r);
    body.docs = [{ docId: body.docId, filePath: body.filePath || '', unsaved: !!body.unsaved, active: true, activeAtMs: body.activeAtMs }];
    const e = qc.parseStatusRaw(JSON.stringify(body), 'ae');
    reports = reports.filter((x) => x.instanceId !== e.instanceId).concat(e);
    return tr.merge(reports, clock.t);
  };
  return { clock, tr, disk, opts, proc, feed, settle, report, merge: () => tr.merge(reports, clock.t), setReports: (r) => { reports = r; } };
}
const ctx = (files, reported) => ({ exists: (f) => files.includes(f), listFiles: () => files, reported });

test('标题解析：完整路径、修改标记、UNC、未保存、空标题', () => {
  const p = hw().parseTitle;
  assert.deepStrictEqual([p(T('D:\\A - B\\x - y [a].aep *')).kind, p(T('D:\\A - B\\x - y [a].aep *')).path, p(T(A + ' *')).dirty], ['path', 'D:\\A - B\\x - y [a].aep', true]);
  assert.strictEqual(p(T('\\\\nas\\share\\a.aepx')).path, '\\\\nas\\share\\a.aepx');
  assert.strictEqual(p(T('无标题项目.aep *')).kind, 'unsaved');
  assert.strictEqual(p(T('Untitled Project.aep')).kind, 'unsaved');
  assert.strictEqual(p(T('')).kind, 'none');
  assert.strictEqual(p('').kind, 'none');
  assert.strictEqual(p('记事本').kind, 'invalid');
  const titleCases = [
    ['Adobe After Effects 2026 - D:\\p\\A.aep', 'A.aep'],
    ['Adobe After Effects 2026 - D:\\P ... 105\\玄策宣传片_英文版_V01_凯文.aep', '玄策宣传片_英文版_V01_凯文.aep'],
    ['Adobe After Effects 2026 - D:\\p\\A.aep *', 'A.aep'],
    ['Adobe After Effects 2026 - D:\\p\\A.aep (Modified)', 'A.aep'],
    ['Adobe After Effects 2026 - D:\\p\\A.aep (已修改)', 'A.aep'],
    ['Adobe After Effects 2026 - D:\\p\\A.aep [兼容性]', 'A.aep'],
    ['Adobe After Effects 2026 - [兼容性] D:\\p\\A.aep * (Modified)', 'A.aep'],
    ['Adobe After Effects 2026 - 玄策电力宣传片_V01_凯文.aep', '玄策电力宣传片_V01_凯文.aep'],
    ['A.aep', 'A.aep'],
    ['Adobe After Effects 2026 - D:\\p\\A.aepx*', 'A.aepx'],
    ['Adobe After Effects 2026 - 无标题项目.aep', '无标题项目.aep'],
    ['Adobe After Effects 2026 - 未命名项目', ''],
    ['', '']
  ];
  for (const [input, want] of titleCases) assert.strictEqual(hw().extractTitleAep(input), want, input);
});

test('完整路径且存在即确定；字面省略号优先按完整路径', () => {
  const m = hw().matchTitle;
  assert.deepStrictEqual(m(T(A), ctx([A])), { state: 'ok', filePath: A, confidence: 'high' });
  const lit = 'D:\\p\\a ... b.aep';
  assert.strictEqual(m(T(lit), ctx([lit, 'D:\\p\\a zzz b.aep'])).filePath, lit);
});

test('省略路径和纯文件名唯一命中', () => {
  const m = hw().matchTitle;
  assert.ok(longA.length > 100);
  const r = m(T(cut(longA) + ' *'), ctx([longA, A]));
  assert.strictEqual(r.state, 'ok'); assert.strictEqual(r.filePath, longA); assert.strictEqual(r.confidence, 'medium');
  const veryLong = ROOT + '\\' + 'n'.repeat(120) + '_end.aep';
  assert.strictEqual(m(T(cut(veryLong)), ctx([veryLong, longA])).filePath, veryLong);
  assert.strictEqual(m(T('a.aep'), ctx([A, B])).filePath, A);
  assert.strictEqual(m(T('Projet sans titre.aep'), ctx([A, B])).state, 'unsaved');
});

test('多候选：上报命中则采用，否则无法确定', () => {
  const m = hw().matchTitle;
  assert.strictEqual(cut(longA), cut(longB));
  const r = m(T(cut(longA)), ctx([longA, longB]));
  assert.strictEqual(r.state, 'unknown'); assert.deepStrictEqual(r.candidates, [longA, longB]); assert.ok(!r.filePath);
  assert.strictEqual(m(T(cut(longA)), ctx([longA, longB], longB)).filePath, longB);
  assert.strictEqual(m(T(cut(longA)), ctx([longA, longB], A)).state, 'unknown');
  // 未扫描到的工程可由一致的上报补上
  assert.strictEqual(m(T(cut(longB)), Object.assign(ctx([longA], longB), { exists: (f) => f === longA || f === longB })).filePath, longB);
  const none = m(T(cut(longA)), ctx([A]));
  assert.strictEqual(none.state, 'unknown'); assert.deepStrictEqual(none.candidates, []);
});

test('连续两次一致才生效，瞬时未保存标题被过滤', () => {
  const r = rig();
  assert.strictEqual(r.feed(r.proc(A)).length, 0);
  assert.strictEqual(r.feed(r.proc(A))[0].filePath, A);
  assert.strictEqual(r.feed(r.proc('无标题项目.aep'))[0].filePath, A);
  assert.strictEqual(r.feed(r.proc(B))[0].filePath, A);
  assert.strictEqual(r.feed(r.proc(B + ' *'))[0].filePath, B);
});

test('输出结构与 parseStatusRaw 一致', () => {
  const r = rig();
  const e = r.settle(r.proc(A))[0];
  const ref = qc.parseStatusRaw(JSON.stringify({ host: 'ae', filePath: A, docId: 'x', updatedAtMs: r.clock.t, docs: [] }), 'ae');
  for (const k of Object.keys(ref)) assert.ok(k in e, k);
  for (const k of Object.keys(ref.docs[0])) assert.ok(k in e.docs[0], k);
  assert.strictEqual(e.projectPath, 'D:\\p');
  assert.strictEqual(qc.pickEffectiveStatus([e], { nowMs: r.clock.t }).filePath, A);
  // 长时间无上报也不过期
  r.clock.t += 3600e3;
  const later = r.feed(r.proc(A));
  assert.strictEqual(qc.pickEffectiveStatus(later, { nowMs: r.clock.t }).filePath, A);
});

test('无响应或加载中保持上一结果，超过 30 秒提示正忙', () => {
  const r = rig();
  r.settle(r.proc(A));
  const hung = r.proc(B, { responding: false });
  assert.strictEqual(r.settle(hung)[0].filePath, A);
  assert.ok(!r.tr.info().busy);
  r.clock.t += 30000;
  assert.strictEqual(r.feed(hung)[0].filePath, A);
  assert.strictEqual(r.tr.info().busy, true);
  assert.strictEqual(r.settle(r.proc(B))[0].filePath, B);
  assert.ok(!r.tr.info().busy);
  const loading = r.proc(A, { enabled: false, dialogs: ['打开项目'] });
  assert.strictEqual(r.settle(loading)[0].filePath, B);
  // 普通对话框不影响识别
  assert.strictEqual(r.settle(r.proc(A, { enabled: false, dialogs: [''] }))[0].filePath, A);
});

test('无法确定时不沿用上一工程，可手动选择', () => {
  const r = rig([A, longA, longB]);
  r.settle(r.proc(A));
  const out = r.settle(r.proc(cut(longA)));
  const eff = qc.pickEffectiveStatus(out, { nowMs: r.clock.t });
  assert.ok(eff && eff.unresolved && !eff.filePath);
  const docs = qc.collectOpenDocs(out, { nowMs: r.clock.t });
  assert.ok(qc.pickFocusedDoc(docs).unresolved);
  const info = r.tr.info();
  assert.deepStrictEqual(info.unknown.candidates, [longA, longB]);
  assert.strictEqual(r.tr.choose(info.unknown.key, A).ok, false);
  assert.ok(r.tr.choose(info.unknown.key, longB).ok);
  assert.strictEqual(r.merge()[0].filePath, longB);
  assert.strictEqual(r.settle(r.proc(cut(longA) + ' *'))[0].filePath, longB);
  r.settle(r.proc(A));
  r.settle(r.proc(cut(longA)));
  assert.ok(r.tr.info().unknown, '切换后手动选择失效');
});

test('插件稍后上报可消除歧义', () => {
  const r = rig([longA, longB]);
  r.settle(r.proc(cut(longA)));
  assert.ok(r.tr.info().unknown);
  r.report({ filePath: longB });
  assert.strictEqual(r.settle(r.proc(cut(longA)))[0].filePath, longB);
});

test('未保存 → 新建文件沿用 docId，打开旧文件则更换', () => {
  const r = rig();
  const u = r.settle(r.proc('无标题项目.aep'))[0];
  assert.ok(u.unsaved && u.docId);
  assert.strictEqual(u.title, '无标题项目');
  assert.strictEqual(r.settle(r.proc('无标题项目.aep *'))[0].docId, u.docId);
  r.disk.set(C.toLowerCase(), { f: C, born: r.clock.t + 10 });
  assert.strictEqual(r.settle(r.proc(C))[0].docId, u.docId);
  const u2 = r.settle(r.proc('无标题项目.aep'))[0];
  assert.notStrictEqual(u2.docId, u.docId);
  const o = r.settle(r.proc(A))[0];
  assert.notStrictEqual(o.docId, u2.docId);
  assert.strictEqual(r.settle(r.proc(A))[0].docId, o.docId);
});

test('插件上报补充项目归属；save.commit 映射到同一 docId', () => {
  const r = rig();
  const u = r.settle(r.proc('无标题项目.aep'))[0];
  const m = r.report({ unsaved: true, docId: 'pd1', projectPath: 'D:\\p', projectName: 'P' })[0];
  assert.strictEqual(m.docId, u.docId); assert.strictEqual(m.projectPath, 'D:\\p');
  assert.strictEqual(r.tr.resolveSave({ instanceId: 'i1', docId: 'pd1', filePath: A, sourcePath: '', plannedAt: r.clock.t }), u.docId);
  assert.strictEqual(r.settle(r.proc(A))[0].docId, u.docId, '覆盖保存旧文件也沿用');
  assert.strictEqual(r.tr.resolveSave({ instanceId: 'zz', docId: 'other', filePath: B, sourcePath: A, plannedAt: r.clock.t }), 'other');
});

test('插件确认同一文档时沿用旧的迁移关联', () => {
  const r = rig();
  r.settle(r.proc('无标题项目.aep'));
  const u = r.report({ unsaved: true, docId: 'pd1' })[0];
  r.report({ filePath: A, docId: 'pd1' });
  assert.strictEqual(r.settle(r.proc(A))[0].docId, u.docId);
});

test('多开以前台为准，切走后保持', () => {
  const r = rig();
  const two = (fg) => [r.proc(A, { foreground: fg === 10 }), r.proc(B, { pid: 20, startMs: 1799999100000, foreground: fg === 20 })];
  const eff = (o) => qc.pickEffectiveStatus(o, { nowMs: r.clock.t }).filePath;
  assert.strictEqual(eff(r.settle(...two(10))), A);
  assert.strictEqual(eff(r.feed(...two(20))), B);
  assert.strictEqual(eff(r.settle(...two(0))), B);
  const docs = qc.collectOpenDocs(r.feed(...two(10)), { nowMs: r.clock.t });
  assert.strictEqual(docs.length, 2);
  assert.strictEqual(qc.pickFocusedDoc(docs).filePath, A);
  // 焦点不变时激活时间不变
  const at = r.feed(...two(10)).find((e) => e.filePath === A).activeAtMs;
  assert.strictEqual(r.feed(...two(10)).find((e) => e.filePath === A).activeAtMs, at);
});

test('多开时上报按内容归属到对应进程', () => {
  const r = rig([A, longA, longB]);
  const two = [r.proc(A), r.proc(cut(longA), { pid: 20, foreground: true })];
  r.settle(...two);
  r.report({ instanceId: 'x', filePath: A });
  r.report({ instanceId: 'y', filePath: longB });
  assert.deepStrictEqual(r.settle(...two).map((e) => e.filePath).sort(), [A, longB].sort());
});

test('C4D 条目原样保留；过期残留的 AE 上报被忽略；探测不可用时回退', () => {
  const r = rig();
  const c4d = qc.parseStatusRaw(JSON.stringify({ host: 'c4d', filePath: 'D:\\p\\x.c4d', updatedAtMs: r.clock.t }), 'c4d');
  const old = qc.parseStatusRaw(JSON.stringify({ host: 'ae', filePath: A, updatedAtMs: r.clock.t }), 'ae');
  assert.deepStrictEqual(r.tr.merge([c4d, old], r.clock.t), [c4d, old]);
  r.setReports([c4d, old]);
  const out = r.feed();
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0], c4d);
  r.clock.t += 60000;
  assert.deepStrictEqual(r.merge(), [c4d, old]);
});

test('进程退出后移除；没有主窗口的进程被忽略', () => {
  const r = rig();
  r.settle(r.proc(A));
  assert.strictEqual(r.settle(r.proc('', { pid: 99, title: '', visible: false, noWindow: true })).length, 0);
});

test('桌面端重启后同一进程沿用 docId', (b) => {
  const stateFile = path.join(b.ud, 'host-watch.json');
  const r = rig(null, { stateFile });
  const u = r.settle(r.proc('无标题项目.aep'))[0];
  const tr2 = hw().createTracker(r.opts);
  tr2.sample({ t: r.clock.t, procs: [r.proc('无标题项目.aep')] });
  tr2.sample({ t: r.clock.t, procs: [r.proc('无标题项目.aep')] });
  assert.strictEqual(tr2.merge([], r.clock.t)[0].docId, u.docId);
});

function fakeSpawn() {
  const kids = [];
  const spawn = () => {
    const c = new EventEmitter();
    c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.stdin = new PassThrough();
    c.pid = 1000 + kids.length;
    c.kill = () => { c.killed = true; setImmediate(() => c.emit('exit', null)); };
    kids.push(c); return c;
  };
  return { kids, spawn };
}

test('探测进程：解析分行输出、退出后退避重启、停止后不再重启', async () => {
  const f = fakeSpawn(), got = [];
  const p = hw().createProbe({ spawn: f.spawn, onSample: (s) => got.push(s), backoffMs: 20 });
  p.start();
  f.kids[0].stdout.write('noise\n{"t":1,"pro');
  f.kids[0].stdout.write('cs":[{"pid":5,"title":"\\u4e2d"}]}\r\n');
  assert.ok(await until(() => got.length === 1));
  assert.strictEqual(got[0].procs[0].title, '中');
  f.kids[0].emit('exit', 1);
  assert.ok(await until(() => f.kids.length === 2));
  assert.ok(hw().backoffDelay(3, 1000) > hw().backoffDelay(1, 1000));
  assert.ok(hw().backoffDelay(50, 1000) <= 60000);
  p.stop();
  assert.ok(f.kids[1].killed);
  await sleep(80);
  assert.strictEqual(f.kids.length, 2);
});

test('测试模式默认不启动探测', () => {
  assert.strictEqual(hw().shouldStart({}, 'win32'), true);
  assert.strictEqual(hw().shouldStart({ PST_X: '1' }, 'win32'), false);
  assert.strictEqual(hw().shouldStart({ PST_X: '1', PST_HOST_WATCH: '1' }, 'win32'), true);
  assert.strictEqual(hw().shouldStart({}, 'darwin'), false);
});

test('真实 PowerShell 探测输出样本并可停止', async () => {
  if (process.platform !== 'win32') return;
  const got = [];
  const p = hw().createProbe({ onSample: (s) => got.push(s) });
  p.start();
  try {
    assert.ok(await until(() => got.length > 0, 20000), '没有输出');
    assert.ok(Array.isArray(got[0].procs));
  } finally { p.stop(); }
});

test('接入状态监听与核心：自动迁移、提交迁移和手动迁移', async (b) => {
  const proj = b.project('P001_20261201_客户_甲项目', [AE + '\\old.aep']);
  const core = b.core();
  await core.start();
  const old = path.join(proj, AE, 'old.aep');
  let t = Date.now();
  const born = new Map();
  const w = hw().createHostWatch(core, { now: () => t, probe: false, stat: (f) => (fs.existsSync(f) ? { birthMs: born.get(f) || 1 } : null) });
  const st = createEngineeringStatusWatcher({ dir: b.ud, env: {}, now: () => t, hostWatch: w });
  const go = (s) => { for (let i = 0; i < 2; i++) { t += 1000; w.sample({ t, procs: [{ pid: 7, startMs: 1700000000000, title: T(s), responding: true, foreground: true, visible: true, enabled: true }] }); } st.scan(); return st.getEffective(); };
  const note = (n) => (core.readNotes(proj).items.find((i) => i.relPath.endsWith(n)) || {}).note || '';
  const pend = (docId, text) => assert.ok(core.appendPendingUnsavedNote({ host: 'ae', docId, note: text }).ok);

  pend(go('无标题项目.aep').docId, '自动');
  const nf = put(path.join(proj, AE, 'new.aep'));
  born.set(nf, t + 10);
  core.migratePendingNotesForSavedStatus(go(nf));
  assert.strictEqual(note('new.aep'), '自动');

  // 覆盖已有文件：靠 save.commit 迁移
  const d = require(path.join(APP, 'core', 'bridge')).createDispatcher(core, { token: 'k', onSaved: (x) => w.resolveSave(x) });
  let n = 0;
  const call = (method, params) => { const r = d.handle({ v: 1, id: 'r' + (++n), token: 'k', client: { host: 'ae', instanceId: 'c1' }, method, params }); assert.ok(r.ok, JSON.stringify(r)); return r.result; };
  const plan = call('save.plan', { projectPath: proj, mode: 'major', content: '甲' });
  put(plan.fullPath);
  const u = go('无标题项目.aep');
  pend(u.docId, '提交');
  call('status.report', { unsaved: true, docId: 'plug', updatedAtMs: t, activeAtMs: t });
  st.scan();
  assert.ok(call('save.commit', { planId: plan.planId, savedPath: plan.fullPath, docId: 'plug' }).migrated);
  assert.strictEqual(note(path.basename(plan.fullPath)), '提交');

  // 无法关联的保留，手动移到当前工程
  pend('orphan', '遗留');
  go(old);
  const list = hw().orphanNotes(core, st.getOpenDocs());
  assert.deepStrictEqual(list.map((x) => x.note), ['遗留']);
  assert.strictEqual(hw().moveOrphanNote(core, list[0].key, path.join(b.tmp, 'nope.aep')).ok, false);
  assert.ok(hw().moveOrphanNote(core, list[0].key, old).ok);
  assert.strictEqual(note('old.aep'), '遗留');
  assert.strictEqual(readJ(path.join(b.ud, 'pending_unsaved_notes.json')).items.length, 0);
  assert.strictEqual(hw().moveOrphanNote(core, list[0].key, old).ok, false);
  st.close(); w.stop(); d.close();
});

run();
