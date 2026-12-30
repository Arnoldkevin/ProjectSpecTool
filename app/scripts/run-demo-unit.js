#!/usr/bin/env node
/* 单元测试：示例目录的位置、覆盖备份与旧位置迁移。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const Module = require('module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-demo-'));
let passed = 0, failed = 0, seq = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
const put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s || 'x'); };
const rd = (f) => fs.readFileSync(f, 'utf8');

let cur;
const realLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { app: { getPath: (k) => (k === 'exe' ? path.join(cur.inst, 'app.exe') : cur.ud) } };
  return realLoad.call(this, req, ...rest);
};
const demo = require('../sample-projects');
const storage = require('../core/demo-storage');

function env() {
  const b = path.join(TMP, 'c' + (++seq));
  cur = { b, inst: path.join(b, 'inst'), ud: path.join(b, 'ud'), src: path.join(b, 'src') };
  fs.mkdirSync(cur.inst, { recursive: true }); fs.mkdirSync(cur.ud, { recursive: true });
  put(path.join(cur.src, 'P001_20260101_a_b', 'f.txt'), 'new');
  cur.dest = path.join(cur.ud, 'demo-projects');
  cur.old = path.join(cur.inst, 'DemoProjects');
  cur.cfg = {};
  process.env.PST_DEMO_SRC = cur.src;
  delete process.env.PST_DEMO_DEST; delete process.env.PST_INSTALL_DIR_OVERRIDE;
  return cur;
}
const migrate = (e, extra) => storage.migrateLegacyDemo(Object.assign({
  installDir: e.inst, userData: e.ud,
  readConfig: () => e.cfg,
  updateConfig: (fn) => { fn(e.cfg); }
}, extra));

test('默认位置在 userData，覆盖变量有效', () => {
  const e = env();
  assert.strictEqual(demo.demoDestDir(), e.dest);
  process.env.PST_DEMO_DEST = path.join(e.b, 'o');
  assert.strictEqual(demo.demoDestDir(), path.join(e.b, 'o'));
});

test('拒绝安装目录内和子目录', () => {
  const e = env();
  assert.ok(demo.allowedDemoDest(e.dest));
  assert.ok(!demo.allowedDemoDest(path.join(e.dest, 'sub')));
  assert.ok(!demo.allowedDemoDest(e.old));
  process.env.PST_DEMO_DEST = e.old;
  assert.strictEqual(demo.loadSampleProjects({}).ok, false);
  assert.ok(!fs.existsSync(e.old));
});

test('覆盖前备份，只保留 2 份', () => {
  const e = env();
  assert.ok(demo.loadSampleProjects({}).ok);
  put(path.join(e.dest, 'mine.txt'), 'mine');
  assert.ok(demo.loadSampleProjects({}).exists);
  const r = demo.loadSampleProjects({ overwrite: true });
  assert.ok(r.ok);
  assert.strictEqual(rd(path.join(r.backupDir, 'mine.txt')), 'mine');
  assert.ok(/demo-projects\.bak-\d{8}-\d{6}/.test(r.backupDir));
  demo.loadSampleProjects({ overwrite: true });
  const last = demo.loadSampleProjects({ overwrite: true });
  const baks = fs.readdirSync(e.ud).filter((n) => n.includes('.bak-'));
  assert.strictEqual(baks.length, 2);
  assert.ok(fs.existsSync(last.backupDir));
});

test('复制失败时回滚', () => {
  const e = env();
  put(path.join(e.dest, 'mine.txt'), 'mine');
  assert.throws(() => storage.replaceDir(e.dest, () => { put(path.join(e.dest, 'half')); throw new Error('boom'); }), /boom/);
  assert.deepStrictEqual(fs.readdirSync(e.dest), ['mine.txt']);
  assert.deepStrictEqual(fs.readdirSync(e.ud), ['demo-projects']);
});

test('迁移旧目录并改写配置', () => {
  const e = env();
  put(path.join(e.old, 'P1', 'f'), 'abc');
  e.cfg = { projectsRoot: e.old.toUpperCase(), lastProjectPath: path.join(e.old, 'P1') };
  const r = migrate(e);
  assert.ok(r.ok && r.migrated);
  assert.strictEqual(rd(path.join(e.dest, 'P1', 'f')), 'abc');
  assert.deepStrictEqual(e.cfg, { projectsRoot: e.dest, lastProjectPath: path.join(e.dest, 'P1') });
  assert.ok(!migrate(e).migrated);
  assert.deepStrictEqual(fs.readdirSync(e.ud).filter((n) => n.startsWith('demo-projects')), ['demo-projects']);
});

test('新位置已有内容时另存', () => {
  const e = env();
  put(path.join(e.dest, 'keep'));
  put(path.join(e.old, 'P1', 'f'));
  e.cfg = { projectsRoot: 'E:\\other', lastProjectPath: '' };
  const r = migrate(e);
  assert.ok(/demo-projects-legacy-\d{8}-\d{6}/.test(r.target));
  assert.ok(fs.existsSync(path.join(e.dest, 'keep')));
  assert.strictEqual(e.cfg.projectsRoot, 'E:\\other');
});

test('核对失败时保留原样', () => {
  const e = env();
  put(path.join(e.old, 'f'), 'abc');
  e.cfg = { projectsRoot: e.old };
  const r = migrate(e, { copy: (s, d) => put(path.join(d, 'f'), 'a') });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(e.cfg.projectsRoot, e.old);
  assert.deepStrictEqual(fs.readdirSync(e.ud), []);
  assert.strictEqual(rd(path.join(e.old, 'f')), 'abc');
});

test('接管安装器移出的目录', () => {
  const e = env();
  const moved = path.join(e.ud, 'demo-projects-legacy');
  put(path.join(moved, 'P1', 'f'));
  fs.writeFileSync(moved + '.origin', Buffer.from('\uFEFF' + e.old, 'utf16le'));
  e.cfg = { projectsRoot: e.old, lastProjectPath: path.join(e.old, 'P1') };
  assert.ok(migrate(e).migrated);
  assert.deepStrictEqual(e.cfg, { projectsRoot: e.dest, lastProjectPath: path.join(e.dest, 'P1') });
  assert.deepStrictEqual(fs.readdirSync(e.ud), ['demo-projects']);
});

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
process.exit(failed ? 1 : 0);
