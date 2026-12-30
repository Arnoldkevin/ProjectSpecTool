'use strict';
/* 核心单测公用工具：隔离的临时目录、核心实例和用例执行。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const APP = path.resolve(__dirname, '..', '..');
const AE = '03_AE合成工程\\01_主工程文件';
const OUT = '06_EXPORT输出成片\\03_FINAL最终交付版';
const quiet = { info() {}, warn() {}, error() {}, debug() {}, flush() {} };

function put(f, body) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body == null ? 'data' : (typeof body === 'string' ? body : JSON.stringify(body)));
  return f;
}
const readJ = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) {
  const end = Date.now() + (ms || 5000);
  while (Date.now() < end) { if (await fn()) return true; await sleep(25); }
  return false;
}

function sandbox(cfg) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pst-t-')));
  const ud = path.join(tmp, 'ud'), root = path.join(tmp, 'root');
  fs.mkdirSync(root, { recursive: true });
  put(path.join(ud, 'config.json'), Object.assign({ projectsRoot: root, onboardingCompleted: true }, cfg || {}));
  const cores = [];
  const env = { PST_USER_DATA: ud, PST_TEST_ROOT: tmp };
  return {
    tmp, ud, root, env,
    project(name, files) {
      const p = path.join(root, name);
      fs.mkdirSync(p, { recursive: true });
      for (const f of files || []) put(path.join(p, f));
      return p;
    },
    core(opts) {
      const c = require(path.join(APP, 'core')).createCore(Object.assign({ userDataDir: ud, appDir: APP, appVersion: '0.0.0', env, logger: quiet }, opts || {}));
      cores.push(c);
      return c;
    },
    async done() {
      for (const c of cores) await c.dispose();
      try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { /* 临时目录残留不影响结果 */ }
    }
  };
}

const cases = [];
const test = (name, fn) => cases.push([name, fn]);
async function run() {
  let passed = 0, failed = 0;
  const keep = setInterval(() => {}, 1000);
  for (const [name, fn] of cases) {
    const box = sandbox();
    try { await fn(box); passed++; console.log('PASS ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + String((e && e.stack) || e)); }
    finally { await box.done(); }
  }
  clearInterval(keep);
  console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
  process.exit(failed ? 1 : 0);
}

module.exports = { APP, AE, OUT, assert, fs, path, put, readJ, sleep, until, test, run };
