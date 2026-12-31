#!/usr/bin/env node
/* 依次运行全部单元测试。每组使用独立的临时目录。
 * npm run test:unit            全部
 * npm run test:unit -- ledger  只跑文件名含 ledger 的 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SUITES = [
  ['run-naming-unit.js', 'PST_NAMING_TEST_TMP'],
  ['run-ledger-unit.js', 'PST_LEDGER_TEST_TMP'],
  ['run-recent-outputs-unit.js', 'PST_RECENT_OUTS_TMP'],
  ['run-tray-unit.js', 'PST_TRAY_OUT'],
  ['run-thumbnail-unit.js', 'PST_THUMB_TMP'],
  ['run-ae-revive-unit.js'],
  ['run-plugin-ae-stub.js', 'PST_PLUGIN_TEST_TMP'],
  ['plugin_ae_quicknote_stub_test.js'],
  ['run-json-store-unit.js', 'PST_STORE_TEST_TMP'],
  ['run-ae-safety-unit.js'],
  ['run-demo-unit.js'],
  ['run-core-unit.js'],
  ['run-store-unit.js'],
  ['run-projects-unit.js'],
  ['run-rename-unit.js'],
  ['run-drafts-unit.js'],
  ['run-naming-service-unit.js'],
  ['run-bridge-unit.js'],
  ['run-compat-unit.js'],
  ['run-ae-bridge-unit.js'],
  ['run-ae-integration.js'],
  ['run-host-watch-unit.js']
];

const only = process.argv.slice(2);
const suites = SUITES.filter(([f]) => !only.length || only.some((k) => f.includes(k)));
if (!suites.length) { console.error('没有匹配的测试：' + only.join(' ')); process.exit(1); }

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-unit-'));
const clean = Object.assign({}, process.env);
for (const k of Object.keys(clean)) if (/^PST_/i.test(k)) delete clean[k];
let failed = 0;
suites.forEach(([file, envName], i) => {
  const dir = path.join(base, String(i));
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const env = Object.assign({}, clean, { TEMP: tmp, TMP: tmp, TMPDIR: tmp });
  if (envName) { env[envName] = path.join(dir, 'work'); fs.mkdirSync(env[envName]); }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const lines = out.split(/\r?\n/).filter((l) => l.trim());
  const sum = lines.filter((l) => /SUMMARY|RESULT|passed|通过|总计/i.test(l)).pop() || lines[lines.length - 1] || '';
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log((ok ? 'PASS ' : 'FAIL ') + file.padEnd(34) + ((Date.now() - t0) / 1000).toFixed(1).padStart(6) + 's  ' + sum.trim());
  if (!ok) console.log(out + (r.error ? String(r.error) : ''));
});
fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
console.log(`RESULT ${failed ? 'FAIL' : 'PASS'} (${suites.length - failed}/${suites.length})`);
process.exit(failed ? 1 : 0);
