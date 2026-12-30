#!/usr/bin/env node
/* 核心特征测试：固定从 main.js 拆出的函数的输入输出。
 * node scripts/run-core-unit.js   （--record 重新生成期望值） */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const Module = require('module');

const APP = path.resolve(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'core-characterization.json');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pst-core-')));
const UD = path.join(TMP, 'ud');
const ROOT = path.join(TMP, 'root');
fs.mkdirSync(UD, { recursive: true });
fs.mkdirSync(ROOT, { recursive: true });

// 固定时钟：2026-06-17（周三）15:04:05 本地时间
const NOW = new Date(2026, 5, 17, 15, 4, 5).getTime();
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
global.Date = FakeDate;
for (const k of Object.keys(process.env)) if (k.startsWith('PST_')) delete process.env[k];
Object.assign(process.env, { PST_USER_DATA: UD, PST_TEST_ROOT: TMP });

const L = require(path.join(APP, 'ledger-core'));
const sent = [];

/* ---------- 被测对象 ---------- */
function loadSubject() {
  const realLoad = Module._load;
  Module._load = function (req, ...rest) {
    if (req === 'electron') throw new Error('核心模块不得依赖 electron');
    return realLoad.call(this, req, ...rest);
  };
  return require(path.join(APP, 'core')).createCore({
    userDataDir: UD, appDir: APP, appVersion: '0.0.0',
    host: { canPush: () => true, push: (c, p) => sent.push([c, p]) }
  });
}
const C = loadSubject();

/* ---------- 工具 ---------- */
const at = (d, h) => new RealDate(2026, 5, d, h || 10, 0, 0).getTime();
function put(f, body, ms) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body == null ? 'data' : (typeof body === 'string' ? body : JSON.stringify(body)));
  const t = (ms || at(16)) / 1000;
  fs.utimesSync(f, t, t);
  return f;
}
const readJ = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const cfgFile = path.join(UD, 'config.json');
const setCfg = (o) => put(cfgFile, Object.assign({ projectsRoot: ROOT, onboardingCompleted: true, defaultAuthor: '作者' }, o || {}));

function norm(v) {
  const esc = (s) => s.split(TMP).join('<TMP>').split(TMP.toLowerCase()).join('<TMP>')
    .split(TMP.replace(/\\/g, '/')).join('<TMP>').split(APP).join('<APP>')
    .replace(/\d{13}-(desktop|ae)-[0-9a-f]{8}/g, '<ID-$1>');
  const walk = (x, k) => {
    if (typeof x === 'string') return esc(x);
    if (typeof x === 'number' && x > 1e12) return x - NOW; // 去掉时区影响
    if (x instanceof Map) return Array.from(x.entries()).map((e) => walk(e));
    if (Array.isArray(x)) return x.map((e) => walk(e));
    if (x && typeof x === 'object') {
      const o = {};
      // T3.4 新增的身份字段：无重复时 code 必须等于 id，比对基线时略去
      const ident = typeof x.code === 'string' && typeof x.key === 'string' && 'date' in x && 'client' in x;
      if (ident && x.code !== x.id) throw new Error('无重复时 id 应等于 code：' + x.id);
      for (const key of Object.keys(x)) {
        if (x[key] === undefined) continue;
        if (ident && (key === 'key' || key === 'code')) continue;
        if (key === 'hiddenCopies' && Array.isArray(x.projects)) continue;
        if (key === 'projectCode' && 'projectId' in x) continue;
        o[esc(key)] = walk(x[key], key);
      }
      return o;
    }
    return x === undefined ? null : x;
  };
  return walk(v);
}
const pick = (o, keys) => { const r = {}; for (const k of keys) r[k] = o[k]; return r; };

/* ---------- 数据 ---------- */
const AE = '03_AE合成工程\\01_主工程文件';
const A = path.join(ROOT, 'P010_20260601_星河科技_企业宣传片');
const B = path.join(ROOT, '分类', 'P020_20260501_客户乙_短片');
const Cc = path.join(ROOT, 'P005_20260101_只有客户');
put(path.join(A, '.project_spec.json'), { projectId: 'P010', filePrefix: '星河宣传', clientName: '星河科技', projectName: '企业宣传片', defaultAuthor: '甲' });
const A1 = AE + '\\片头_0610.aep';
const A2 = AE + '\\星河宣传_AE_主体_V02_乙.aep';
const A3 = AE + '\\00_测试草稿\\草稿_20260601_01.aep';
put(path.join(A, A1), 'aaaa', at(17, 9));
put(path.join(A, A2), 'bbbbbb', at(16, 9));
put(path.join(A, A3), 'c', at(15, 9));
put(path.join(A, '03_AE合成工程\\05_工程备份\\old.aep'), 'c', at(1));
put(path.join(A, '02_PRO剪辑工程\\01_主工程文件\\剪辑.prproj'), 'c', at(2));
put(path.join(A, '04_CG三维工程\\01_三维源工程\\场景.blend'), 'c', at(3));
put(path.join(A, '04_CG三维工程\\01_三维源工程\\模型.c4d'), 'c', at(4));
const O1 = '06_EXPORT输出成片\\03_FINAL最终交付版\\终稿.mp4';
const O2 = '06_EXPORT输出成片\\02_REVIEW审片版\\审片.mov';
const O3 = '03_AE合成工程\\06_AE渲染输出\\01_测试小样\\小样.mp4';
put(path.join(A, O1), 'o1', at(17, 11));
put(path.join(A, O2), 'o2', at(16, 11));
put(path.join(A, O3), 'o3', at(15, 11));
put(path.join(A, '06_EXPORT输出成片\\04_POSTER封面截图\\封面.png'), 'o4', at(14, 11));
put(path.join(A, '06_EXPORT输出成片\\音.wav'), 'o5', at(13, 11));
put(path.join(A, '05_AI生成内容\\x.mp4'), 'o6', at(12, 11));
const SEQ = '04_CG三维工程\\04_渲染序列_RENDER\\s';
for (let i = 1; i <= 3; i++) put(path.join(A, SEQ, 'f_00' + i + '.png'), 'ff', at(11, 11));
const EXT = put(path.join(TMP, 'ext', 'e.mp4'), 'ext', at(10, 11));
put(path.join(A, '.project_notes.json'), { version: 1, items: [
  { relPath: A1, kind: 'AE', star: 'main', note: '备注一', updatedAt: '2026-06-10 10:00' },
  { relPath: A2.replace(/\\/g, '/'), kind: 'AE', star: 'bogus', note: '', updatedAt: '2026-06-10 10:00', extra: 1 }
] });
const src = { relPath: A1, kind: 'AE', contentName: '片头', version: '简洁' };
L.appendEvents(A, [
  L.buildSaveEvent({ id: 's1', at: at(10), host: 'ae', saveMode: 'major', produced: { kind: 'file', relPath: A1 } }),
  L.buildSaveEvent({ id: 's2', at: at(11), host: 'ae', saveMode: 'major', source: src, produced: { kind: 'file', relPath: A2 } }),
  L.buildOutputEvent({ id: 'o1', at: at(12), host: 'ae', action: 'film_final', state: 'confirmed', source: src, linkedBy: 'auto', produced: { kind: 'file', relPath: O1 } }),
  L.buildOutputEvent({ id: 'o3', at: at(15, 10), host: 'ae', action: 'ae_draft', state: 'pending', source: src, produced: { kind: 'file', relPath: O3 } }),
  L.buildOutputEvent({ id: 'o6', at: at(12), host: 'ae', action: 'ae_render', state: 'confirmed', note: '台账备注', produced: { kind: 'file', relPath: '05_AI生成内容/x.mp4' } }),
  L.buildOutputEvent({ id: 'o7', at: at(12), host: 'ae', action: 'ae_render', state: 'confirmed', produced: { kind: 'file', relPath: 'gone/y.mp4', mtimeMs: at(9) } }),
  L.buildOutputEvent({ id: 'q1', at: at(12), host: 'c4d', action: 'cg_render', state: 'confirmed', produced: { kind: 'sequence', dir: SEQ, prefix: 'f_' } }),
  L.buildOutputEvent({ id: 'e1', at: at(12), host: 'ae', action: 'ae_render', state: 'confirmed', produced: { kind: 'file', external: true, absPath: EXT } }),
  L.buildUpdateEvent({ id: 'u1', at: at(13), host: 'desktop', targetId: 'o1', patch: { status: 'final' } })
]);
put(path.join(B, A1), 'b', at(16, 8));
fs.mkdirSync(Cc, { recursive: true });
fs.mkdirSync(path.join(ROOT, '旧备份', 'P099_20260101_a_b'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'x', 'y', 'z', 'P098_20260101_a_b'), { recursive: true });
fs.utimesSync(Cc, at(5) / 1000, at(5) / 1000);
const OUT_NOTE_KEY = path.relative(ROOT, path.join(A, O2));
setCfg({ outputNotes: { [OUT_NOTE_KEY]: '配置备注' }, lastProjectPath: B });

/* ---------- 用例 ---------- */
const cases = [];
const add = (name, fn) => cases.push([name, fn]);
const R = 'D:\\root';

add('paths', () => ({
  rel: [C.relPath(R, R), C.relPath(R, R + '\\a\\b'), C.relPath(R, 'D:\\other')],
  inside: [C.isInsideOrEqual(R, 'd:\\ROOT\\a'), C.isInsideOrEqual(R, R), C.isInsideOrEqual(R, 'D:\\root2'), C.isInsideOrEqual('D:\\', 'D:\\x')],
  resolve: ['a/b.aep', '..\\x', '.', '', null, 'E:\\x'].map((r) => C.resolveFileInProject(R, r)),
  same: [C.sameRelPath('/A/b', 'a\\B'), C.sameRelPath('a', 'b')],
  key: [C.outputNoteKeyNorm('A/B'), C.outputNoteRelKey(R, R + '\\p\\o.mp4'), C.outputNoteRelKey(R, R), C.outputNoteRelKey(R, 'D:\\x')],
  assert: [A, ROOT, '', path.join(ROOT, 'none'), path.join(A, A1), 'D:\\'].map((p) => C.assertProjectPath(p))
}));
add('format', () => ({
  size: [null, 0, 1023, 1024, 15360, 300 * 1024, 5e9].map((n) => C.formatSize(n)),
  rel: [0, at(17), at(16), at(1), new RealDate(2025, 1, 3).getTime()].map((t) => C.fmtRelative(t, NOW)),
  group: [at(17), at(16), at(15), at(14)].map((t) => C.groupKey(t, NOW)),
  full: C.fmtFull(at(3)), now: [C.formatNow(), C.formatNowSec(), C.todayStr(), C.todayStamp(new Date())]
}));
add('config', () => {
  const base = C.loadConfig();
  const ui = [{}, { fontScale: 'large', density: 'compact' }, { ui: { timeGroup: 'week', zoomScale: '125', showBall: 'false' } },
    { wallGroupMode: 'month', ui: { timeGroup: 'month' } }, { ui: { timeGroup: 'month', theme: 'x', ballStyle: 'nib' } }].map((c) => C.normalUiConfig(c));
  const n = [C.normalWallGroupMode('month'), C.normalWallMode('list'), C.normalRecentView('outputs'), C.normalFontScale('q'),
    C.normalSettingsSection('theme'), C.normalSettingsSection('defaults'), C.normalSettingsSection('rules'),
    C.normalInspectorWidth(100), C.normalInspectorWidth('x'), C.normalInspectorWidth(999),
    C.normalWallCollapsedMonths(['today', 'today', '2026-01', 'w2026-01-05', 'bad']), C.normalOutputNotes({ a: 'x', b: '', c: 3 })];
  const a = C.readConfigObject();
  C.updateConfig((c) => { c.other = 1; });
  a.mine = 2; C.saveConfigObject(a);
  const merged = pick(readJ(cfgFile), ['other', 'mine']);
  const good = fs.readFileSync(cfgFile, 'utf8');
  fs.writeFileSync(cfgFile, '{bad');
  const broken = C.loadConfig();
  const err = C.configErrorInfo();
  let thrown = '';
  try { C.updateConfig(() => {}); } catch (e) { thrown = e.code; }
  fs.writeFileSync(cfgFile, good);
  C.readConfigObject();
  return { base, ui, n, merged, broken: broken.onboardingCompleted, err: pick(err, ['status', 'message']), thrown, after: C.configErrorInfo() };
});
add('rules', () => {
  const r = C.loadRules();
  return { r: pick(r, ['schemeName', 'version', 'scanRoots', 'draftFolderName']), n: r.folders.length, top: C.topLevelDirs(r),
    ext: [C.normalizeExts([' .A '], '.b', ['.c']), C.normalizeExts(null, '.B', ['.c']), C.normalizeExts(null, '', ['.c'])] };
});
add('projects', () => ({
  parse: ['P043_20261105_甲_乙_丙', 'P1_20261105_甲', 'abc'].map((n) => C.parseProjectFolder(n)),
  list: C.scanProjects(ROOT).map((p) => pick(p, ['id', 'date', 'client', 'name', 'fullName', 'path', 'meta', 'notesCount', 'hasNotes'])),
  empty: C.scanProjects(''),
  next: C.nextProjectId(C.loadRules(), C.scanProjects(ROOT)),
  plan: [{ id: 'p021', client: ' 客 户 ', name: '项目..' }, { id: 'P010', client: 'a_b', name: 'x?' }, {}, { id: '1', client: 'c', name: 'n' }]
    .map((p) => { const r = C.planProjectCreate(p); delete r.leafDirs; return r; }),
  err: ['EPERM', 'ENOSPC', 'X'].map((code) => C.friendlyFsError({ code, message: 'm' }, '创建'))
}));
add('create', () => {
  const r = C.createProjectFromTemplate({ id: 'P030', client: '新客户名', name: '企业片头' });
  const meta = readJ(path.join(r.path, '.project_spec.json'));
  const bad = C.createProjectFromTemplate({ id: 'P030', client: 'a', name: 'b' });
  fs.rmSync(r.path, { recursive: true, force: true });
  return { r, meta, bad };
});
add('scanner', async () => {
  const r = C.loadRules();
  const notes = C.readNotes(A);
  const outs = ['06_EXPORT输出成片\\01_DRAFT草稿版\\a.mp4', '03_AE合成工程\\06_AE渲染输出\\02_交付\\a.mov', 'x\\a.mp4', 'x\\a.png'];
  return {
    eng: C.scanEngineering(A, r, notes.map),
    out: C.scanOutputs(A, r),
    cls: outs.map((o) => [C.useForOutput(o), C.categoryForOutput(o)]),
    st: C.scanStructure(A, r), ss: C.scanStructureStatus(A, r),
    snap: C.buildStructureSnapshot(A, r).structure.map((s) => [s.name, s.status, s.count])
  };
});
add('notes', async () => {
  const f = path.join(B, '.project_notes.json');
  const out = [];
  out.push(C.readNotes(A));
  out.push(C.mutateNotes(B, A1, '', { note: '一', baseNote: '' }));
  out.push(C.mutateNotes(B, A1, '', { note: '二', baseNote: '' }));
  out.push(C.mutateNotes(B, A1, '', { star: 'key', baseStar: 'main' }));
  out.push(C.mutateNotes(B, A1, '', { appendNote: '追加' }));
  out.push(C.mutateNotes(B, A1, '', { note: '强制', baseNote: '', force: true }));
  out.push(C.mutateNotes(B, A1, '', { note: '' }));
  out.push(C.mutateNotes(B, A1, 'AE', { note: '最终', star: 'key' }));
  out.push(await C.queueNotesWrite(() => C.syncProjectMemo(B)));
  out.push(fs.readFileSync(path.join(B, '工程备忘.txt'), 'utf8'), readJ(f));
  out.push(C.updateNotes(B, () => ({ ok: true, skip: true })));
  out.push(C.memoWriteErrorBrief({ code: 'EBUSY' }));
  return out;
});
add('pending', () => {
  const out = [];
  out.push(C.appendPendingUnsavedNote({ host: 'ae', docId: 'd1', note: '暂存', projectPath: B }));
  out.push(C.appendPendingUnsavedNote({ host: 'ae', title: 't', note: '无id', projectPath: B }));
  out.push(C.appendPendingUnsavedNote({ host: '', note: 'x' }));
  const s = C.readPendingUnsavedStore();
  out.push(C.findPendingNoteItem(s, 'ae', '', B, 't'));
  out.push(C.migratePendingNotesForSavedStatus({ host: 'ae', docId: 'd1', filePath: path.join(B, A1) }));
  out.push(C.readPendingUnsavedStore(), C.readNotes(B).items);
  return out;
});
add('naming', () => {
  const out = [C.expandTemplate('{P}{_O}_{V}', { P: 'p', O: '', V: 'V01' }), C.defaultFilePrefix('星河科技', '企业宣传片'),
    C.prefixForProject(A), C.prefixForProject(B), C.projectPrefixCandidates(A),
    ['a.aep', 'a.aepx', 'a.blend', 'a.prproj', 'a.x'].map((n) => [C.kindForRelPath(n), C.quicknoteKindForFileName(n)])];
  const run = () => [[A1, null], [A1, '片尾'], [A1, '片头'], [A1, 'a/b'], [A1, ''], [A2, '新主体'], [A3, '新草稿'], ['04_CG三维工程\\01_三维源工程\\模型.c4d', '新模型'], ['none.aep', 'x']]
    .map(([r, n]) => C.computeRenamePlan(A, r, n));
  out.push(run());
  C.updateConfig((c) => { c.namingModeEngineering = 'standard'; });
  out.push(run());
  C.updateConfig((c) => { delete c.namingModeEngineering; });
  return out;
});
add('ledger', () => {
  const r = C.loadRules(), cfg = C.loadConfig();
  const before = C.readLedgerFoldCached(A);
  const fold = C.loadProjectLedgerForDetail(A);
  return {
    std: [C.isStandardProjectDir(A), C.isStandardProjectDir(ROOT)],
    before: before.items.map((i) => i.id + ':' + i.state),
    after: fold.items.map((i) => i.id + ':' + i.state),
    merged: C.mergeLedgerIntoOutputs(A, C.scanOutputs(A, r), fold, r, cfg, NOW),
    missing: C.mergeLedgerIntoOutputs(A, [], fold, r, cfg, NOW, { includeMissing: true }).map((o) => o.key),
    meta: [[A1, 'AE'], [A2, 'AE'], [A3, 'AE'], ['x_VF_1.prproj', 'PR'], ['a_CG_b_V01_02_c.c4d', 'C4D']].map(([p, k]) => C.ledgerNamingMeta(p, k, r)),
    target: [{ ledgerId: 'o1' }, { outputKey: 'ledger:zz' }, { outputRelPath: O2 }, { outputKey: path.join(A, O1) }, { outputRelPath: SEQ + '\\f_001.png' }, { outputRelPath: A1 }, {}]
      .map((p) => C.resolveOutputTarget(A, p, fold)),
    link: [A2, O1, 'no.aep', '..\\x'].map((p) => C.resolveLinkSource(A, p, r)),
    first: C.inferSequenceFirstFrame(path.join(A, SEQ), ''),
    mode: C.ledgerNamingModeForConfig({ namingModeOutput: 'standard' }, 'output')
  };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
add('state', () => {
  const s = C.buildState();
  const out = pick(s, ['version', 'rootExists', 'root', 'configSource', 'configError', 'notesGuard', 'onboardingCompleted', 'config', 'ui', 'rulesSchemeName', 'activeId', 'activeProject', 'focusProject', 'projects', 'recent', 'stats']);
  out.rules = pick(s.rules, ['sourceLabel', 'folderTemplate', 'idPrefix', 'idDigits']);
  out.keys = Object.keys(s).filter((k) => k !== 'hiddenCopies');
  return out;
});
add('detail', async () => {
  const d = C.buildProjectDetail(A);
  for (let i = 0; i < 100 && !sent.some((e) => e[0] === 'detail:structure'); i++) await sleep(20);
  const d2 = C.buildProjectDetail(A);
  return { pending: d.structurePending, dirsOk: d.stats.dirsOk, d2, none: C.buildProjectDetail(path.join(ROOT, 'none')) };
});
add('recent', async () => {
  const first = C.getRecentOutputsPayload({});
  let r = first;
  for (let i = 0; i < 150 && (r.scanning || r.partial); i++) { await sleep(20); r = C.getRecentOutputsPayload({}); }
  return { first: pick(first, ['partial', 'scanning', 'total']), rows: r.rows, total: r.total };
});

const extra = [];
extra.push(['核心实例可独立查询和写入', () => {
  const seen = [];
  C.events.subscribe((e) => seen.push(e));
  assert.ok(C.getState().projects.length === 3);
  assert.ok(C.updateNotes(Cc, (o) => { o.items.push({ relPath: 'a.aep', note: 'n' }); }).ok);
  assert.strictEqual(C.getProjectDetail(Cc).hasNotes, true);
  assert.strictEqual(seen[0].type, 'notes');
  assert.strictEqual(seen[0].projectPath, Cc);
}]);

(async () => {
  const record = process.argv.includes('--record');
  const want = record ? {} : readJ(FIXTURE);
  let passed = 0, failed = 0;
  for (const [name, fn] of cases) {
    try {
      const got = JSON.parse(JSON.stringify(norm(await fn())));
      if (record) want[name] = got; else assert.deepStrictEqual(got, want[name]);
      passed++; console.log('PASS ' + name);
    } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + String(e && e.stack || e).slice(0, 3000)); }
  }
  for (const [name, fn] of extra) {
    try { await fn(); passed++; console.log('PASS ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + String(e && e.stack || e).slice(0, 3000)); }
  }
  C.dispose();
  if (record && !failed) { fs.mkdirSync(path.dirname(FIXTURE), { recursive: true }); fs.writeFileSync(FIXTURE, JSON.stringify(want, null, 1) + '\n'); }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
  process.exit(failed ? 1 : 0);
})();
