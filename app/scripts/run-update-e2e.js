'use strict';

/* run-update-e2e.js — RC3 自动更新三态验收
 *
 *   cd app
 *   npm run e2e:update
 *
 * 用真实 Electron 应用 + 本地 generic 更新源，依次验证：
 *   1) 更新源不可达：静默失败、不弹窗、界面可用
 *   2) 已是最新：latest.yml 版本 == 当前版本
 *   3) 发现新版：latest.yml 版本比当前版本高一档，显示版本号与「下载并安装」
 *
 * 真实下载/安装需要访问 GitHub Releases 并拉起 NSIS 安装器，未自动化。
 * 全程使用临时 userData / 临时项目根目录，且运行前后对比真实项目目录、
 * 真实插件目录，确认没有被写入。
 */

const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const currentVersion = pkg.version;
const rcMatch = /^(.*-rc\.)(\d+)$/.exec(currentVersion);
const nextVersion = rcMatch ? rcMatch[1] + (Number(rcMatch[2]) + 1) : currentVersion + '.1';

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_UPDATE_E2E_TEMP
  ? path.resolve(process.env.PST_UPDATE_E2E_TEMP)
  : path.join(os.tmpdir(), 'pst-update-e2e-' + stamp);
const shots = process.env.PST_UPDATE_E2E_SHOTS
  ? path.resolve(process.env.PST_UPDATE_E2E_SHOTS)
  : path.join(repoDir, 'screenshots', 'v3.0-rc.17', 'update');

function mkdirp(dir) { fs.mkdirSync(dir, { recursive: true }); }
function rm(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} }

rm(base);
rm(shots);
mkdirp(base);
mkdirp(shots);
for (const mode of ['unreachable', 'uptodate', 'available']) mkdirp(path.join(shots, mode));

/* ---------------- 本地更新源 ---------------- */
function latestYml(version, fileName) {
  // 仅用于检查流程；sha512 不需要与真实安装包匹配（不触发下载）。
  const sha = Buffer.alloc(64, 7).toString('base64');
  return [
    'version: ' + version,
    'files:',
    '  - url: ' + fileName,
    '    sha512: ' + sha,
    '    size: 12345678',
    'path: ' + fileName,
    'sha512: ' + sha,
    "releaseDate: '2026-12-11T00:00:00.000Z'",
    ''
  ].join('\n');
}

function startFeed(version, fileName) {
  const log = [];
  const server = http.createServer((req, res) => {
    let pathname = '/';
    try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch (e) { pathname = req.url || '/'; }
    log.push(pathname);
    if (pathname === '/latest.yml') {
      res.writeHead(200, { 'content-type': 'text/yaml; charset=utf-8' });
      res.end(latestYml(version, fileName));
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, log, url: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

/* ---------------- 真实目录快照 ---------------- */
function walkDir(root, out, depth) {
  if (depth > 9) return;
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(root, ent.name);
    if (ent.isDirectory()) walkDir(full, out, depth + 1);
    else if (ent.isFile()) {
      try {
        const st = fs.statSync(full);
        out.count++;
        if (st.mtimeMs > out.maxMtimeMs) { out.maxMtimeMs = st.mtimeMs; out.newest = full; }
      } catch (e) {}
    }
  }
}

function snapshotProjectRoot() {
  const root = 'D:\\Project\\2026';
  const out = { root, exists: fs.existsSync(root), count: 0, maxMtimeMs: 0, newest: '' };
  if (out.exists) walkDir(root, out, 0);
  return out;
}

const PLUGIN_FILES = ['项目规范助手.jsx', 'ProjectSpecHelper.pyp', 'project_spec_helper.py'];
function snapshotPluginFiles() {
  const roots = [
    'C:\\Program Files\\Adobe',
    'C:\\Program Files\\Maxon',
    path.join(process.env.APPDATA || '', 'Adobe', 'After Effects'),
    path.join(process.env.APPDATA || '', 'Maxon'),
    path.join(process.env.APPDATA || '', 'Blender Foundation')
  ].filter((p) => p && fs.existsSync(p));
  const out = [];
  for (const root of roots) {
    (function scan(dir, depth) {
      if (depth > 9) return;
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { scan(full, depth + 1); continue; }
        if (PLUGIN_FILES.indexOf(ent.name) < 0) continue;
        try {
          const st = fs.statSync(full);
          out.push({ file: full, size: st.size, mtimeMs: st.mtimeMs });
        } catch (e) {}
      }
    })(root, 0);
  }
  return out;
}

/* ---------------- 运行 ---------------- */
function cleanEnv(extra) {
  const env = Object.assign({}, process.env, extra);
  for (const k of ['PST_E2E', 'PST_E2E_ROOT', 'PST_E2E_ROOT2', 'PST_E2E_IGNORE_LEGACY_CONFIG',
    'PST_ONBOARD_E2E', 'PST_PLUGIN_E2E', 'PST_PLUGIN_FORCE_ELEVATE', 'PST_PLUGIN_ELEVATION_STUB',
    'PST_DEMO_SRC', 'PST_USER_DATA', 'PST_CAPTURE_DIR', 'PST_PLUGIN_TARGET_OVERRIDE',
    'PST_UPDATE_E2E', 'PST_UPDATE_FEED_URL', 'PST_UPDATE_STARTUP_DELAY_MS', 'PST_UPDATE_EXPECT_CURRENT',
    'PST_UPDATE_E2E_TEMP', 'PST_UPDATE_E2E_SHOTS', 'PST_UPDATE_NEXT_VERSION']) {
    delete env[k];
  }
  for (const k of Object.keys(extra || {})) env[k] = extra[k];
  return env;
}

let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error('[update-e2e] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[update-e2e] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function runApp(label, extraEnv) {
  console.log('\n========== ' + label + ' ==========');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const child = spawn(electronPath, ['.'], {
      cwd: appDir,
      env: cleanEnv(extraEnv),
      stdio: 'inherit',
      windowsHide: false
    });
    const timer = setTimeout(() => {
      console.error('[update-e2e] ' + label + ' 超时，强制结束');
      try { child.kill(); } catch (e) {}
      finish({ ok: false, error: 'timeout' });
    }, 240000);
    child.on('error', (err) => {
      clearTimeout(timer);
      console.error('[update-e2e] ' + label + ' 启动失败：', err && err.message || err);
      finish({ ok: false, error: String(err && err.message || err) });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      finish({ ok: code === 0, status: code });
    });
  });
}

function readReport(mode) {
  const p = path.join(shots, mode, 'e2e-update-report.json');
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { console.error('[update-e2e] 缺少报告：', p); return null; }
}

const beforeReal = snapshotProjectRoot();
const beforePlugins = snapshotPluginFiles();
console.log('[update-e2e] 当前版本：', currentVersion);
console.log('[update-e2e] 真实项目目录快照：', beforeReal.count, '个文件；插件文件：', beforePlugins.length, '个');

const scenarios = [];
const feeds = {};

async function main() {
// 1) 更新源不可达：先占一个端口再关闭，确保连接被拒绝
const deadPort = await freePort();
feeds.unreachable = { url: 'http://127.0.0.1:' + deadPort };
// 2) 已是最新
feeds.uptodate = await startFeed(currentVersion, 'ProjectSpecTool_v3.0_RC3_Setup.exe');
// 3) 发现新版
feeds.available = await startFeed(nextVersion, 'ProjectSpecTool_v3.0_RC12_Setup.exe');

for (const mode of ['unreachable', 'uptodate', 'available']) {
  const root = path.join(base, mode, 'projects');
  const userData = path.join(base, mode, 'userdata');
  mkdirp(userData);
  const fixture = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), root, '--mini'], { stdio: 'inherit' });
  if (fixture.status !== 0) {
    console.error('[update-e2e] 构造临时项目 fixture 失败：', mode);
    process.exit(1);
  }
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
    projectsRoot: root,
    defaultAuthor: '更新验收',
    lastProjectPath: '',
    defaultResolution: '1080p',
    onboardingCompleted: true,
    firstRunCompleted: true
  }, null, 2) + '\n', 'utf8');

  const res = await runApp('自动更新 E2E · ' + mode, {
    PST_CAPTURE_DIR: path.join(shots, mode),
    PST_UPDATE_E2E: mode,
    PST_UPDATE_FEED_URL: feeds[mode].url,
    PST_UPDATE_STARTUP_DELAY_MS: '250',
    PST_UPDATE_EXPECT_CURRENT: currentVersion,
    PST_UPDATE_NEXT_VERSION: nextVersion,
    PST_USER_DATA: userData,
    PST_E2E_ROOT: root,
    PST_E2E_IGNORE_LEGACY_CONFIG: '1'
  });
  scenarios.push({ mode, run: res, report: readReport(mode), root, userData });
}

// 关闭本地更新源
for (const mode of ['uptodate', 'available']) {
  if (feeds[mode] && feeds[mode].server) await new Promise((r) => feeds[mode].server.close(r));
}

/* ---------------- 汇总 ---------------- */
const afterReal = snapshotProjectRoot();
const afterPlugins = snapshotPluginFiles();
const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
const pluginUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

const feedChecks = [];
const checkFeed = (mode, pass, name, detail) => feedChecks.push({ mode, pass: !!pass, name, detail: detail == null ? '' : String(detail) });
for (const mode of ['uptodate', 'available']) {
  const log = feeds[mode].log || [];
  checkFeed(mode, log.some((p) => p === '/latest.yml'), mode + '：检查请求读取了 latest.yml', log.join(', '));
  checkFeed(mode, !log.some((p) => /\.(exe|blockmap)$/i.test(p)), mode + '：未请求安装包（下载未在自动化中执行）', log.join(', '));
}
checkFeed('unreachable', true, 'unreachable：使用已关闭端口模拟更新源不可达', feeds.unreachable.url);

const summaries = scenarios.map((s) => {
  const checks = (s.report && s.report.checks) || [];
  const failed = checks.filter((c) => !c.pass);
  return {
    mode: s.mode,
    present: !!s.report,
    pass: !!(s.report && s.report.pass),
    total: checks.length,
    failed: failed.length,
    failedNames: failed.map((c) => c.name),
    runOk: s.run.ok,
    root: s.root,
    userData: s.userData
  };
});

const allPass = scenarios.every((s) => s.run.ok) &&
  summaries.every((s) => s.present && s.pass) &&
  feedChecks.every((c) => c.pass) &&
  realUnchanged && pluginUnchanged;

const summary = {
  pass: allPass,
  generatedAt: new Date().toISOString(),
  currentVersion,
  nextVersion,
  base,
  shots,
  runs: summaries,
  feedChecks,
  realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
  realPluginFiles: { before: beforePlugins, after: afterPlugins, unchanged: pluginUnchanged },
  notAutomated: '真实下载与安装需要访问 GitHub Releases 并拉起 NSIS 安装器，未在自动化中执行；E2E 覆盖检查、提示与下载入口。'
};
fs.writeFileSync(path.join(shots, 'update-run-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('\n================ 自动更新 E2E 结果 ================');
for (const s of summaries) {
  console.log((s.present && s.pass ? 'PASS' : 'FAIL') + '  ' + s.mode +
    '  ' + (s.present ? (s.total - s.failed) + '/' + s.total : '缺少报告') +
    (s.failedNames.length ? '  失败：' + s.failedNames.join(' | ') : ''));
}
for (const c of feedChecks) console.log((c.pass ? 'PASS' : 'FAIL') + '  ' + c.name + '  ::  ' + c.detail);
console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
console.log('真实插件文件未变化：' + (pluginUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
console.log('截图与报告：' + shots);
console.log('未自动化：' + summary.notAutomated);
console.log('==================================================');

process.exit(allPass ? 0 : 1);
}

main().catch((e) => {
  console.error('[update-e2e] 运行失败：', e && e.stack || e);
  process.exit(1);
});
