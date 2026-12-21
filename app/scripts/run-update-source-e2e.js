'use strict';

/* run-update-source-e2e.js — RC37 更新源切换验收
 *
 *   cd app
 *   npm run e2e:update-source
 *
 * 用真实 Electron 应用依次验证（全部使用临时 userData / 临时项目根，不访问真实更新源）：
 *   1) run              — 默认国内静态源（实际 setFeedURL 参数 generic + 国内 URL）→ 切 GitHub →
 *                         非法自定义地址被拒（不写 config）→ 合法自定义地址保存 → 切回国内源 → 一键切回自定义
 *   2) restart-custom   — 同一 userData 重启：启动即应用自定义源；再切到 GitHub
 *   3) restart-github   — 再次重启：启动即应用 GitHub 源；点「自定义地址」一键切回已保存地址
 *   4) fallback-http    — 手改配置 custom + http 地址：回落国内源，只读不改写 config.json；随后切 GitHub / 国内源清除残留 updateCustomUrl
 *   5) fallback-bogus   — 手改配置非法 updateSource：回落国内源
 *   6) fallback-loopback— 手改配置 custom + 回环地址（localhost）：回落国内源
 *   7) override         — PST_UPDATE_FEED_URL 本地 generic 测试源最高优先：覆盖用户设置，切换只写配置且不重置检查结果
 *
 * 运行前后对比真实项目目录与真实插件文件，确认没有被写入。
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const currentVersion = pkg.version;

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const base = process.env.PST_UPDATE_SOURCE_E2E_TEMP
  ? path.resolve(process.env.PST_UPDATE_SOURCE_E2E_TEMP)
  : path.join(os.tmpdir(), 'pst-update-source-e2e-' + stamp);
const outDir = process.env.PST_UPDATE_SOURCE_E2E_OUT
  ? path.resolve(process.env.PST_UPDATE_SOURCE_E2E_OUT)
  : path.join(base, 'out');

function mkdirp(dir) { fs.mkdirSync(dir, { recursive: true }); }
function rm(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} }

rm(base);
mkdirp(base);
mkdirp(outDir);

/* ---------------- 本地测试更新源（仅 override 场景使用） ---------------- */
function latestYml(version, fileName) {
  const sha = Buffer.alloc(64, 7).toString('base64');
  return [
    'version: ' + version,
    'files:',
    '  - url: ' + fileName,
    '    sha512: ' + sha,
    '    size: 12345678',
    'path: ' + fileName,
    'sha512: ' + sha,
    "releaseDate: '2026-12-21T00:00:00.000Z'",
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

/* ---------------- 真实目录快照（只读） ---------------- */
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
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^PST_/.test(k)) delete env[k];
  for (const k of Object.keys(extra || {})) env[k] = extra[k];
  return env;
}

let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error('[update-source-e2e] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[update-source-e2e] 无法解析 electron 可执行文件路径（请用 node 运行本脚本）');
  process.exit(1);
}

function runApp(label, extraEnv) {
  console.log('\n========== ' + label + ' ==========');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => { if (settled) return; settled = true; resolve(val); };
    const child = spawn(electronPath, ['.'], {
      cwd: appDir,
      env: cleanEnv(extraEnv),
      stdio: 'inherit',
      windowsHide: false
    });
    const timer = setTimeout(() => {
      console.error('[update-source-e2e] ' + label + ' 超时，强制结束');
      try { child.kill(); } catch (e) {}
      finish({ ok: false, error: 'timeout' });
    }, 150000);
    child.on('error', (err) => {
      clearTimeout(timer);
      console.error('[update-source-e2e] ' + label + ' 启动失败：', err && err.message || err);
      finish({ ok: false, error: String(err && err.message || err) });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      finish({ ok: code === 0, status: code });
    });
  });
}

function readReport(name) {
  const p = path.join(outDir, name, 'e2e-update-source-report.json');
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { console.error('[update-source-e2e] 缺少报告：', p); return null; }
}

const beforeReal = snapshotProjectRoot();
const beforePlugins = snapshotPluginFiles();
console.log('[update-source-e2e] 当前版本：', currentVersion);
console.log('[update-source-e2e] 真实项目目录快照：', beforeReal.count, '个文件；插件文件：', beforePlugins.length, '个');

async function main() {
  // 临时项目根（mini fixture），所有场景的 userData 都指向它，绝不指向真实项目目录。
  const fixtureRoot = path.join(base, 'projects');
  const fixture = spawnSync(process.execPath, [path.join(appDir, 'scripts', 'build-write-fixture.js'), fixtureRoot, '--mini'], { stdio: 'inherit' });
  if (fixture.status !== 0) {
    console.error('[update-source-e2e] 构造临时项目 fixture 失败');
    process.exit(1);
  }

  const feed = await startFeed(currentVersion, 'ProjectSpecTool_v3.0_RC36_Setup.exe');
  const userDataDir = (name) => path.join(base, 'userdata', name);
  const baseCfg = (extra) => Object.assign({
    projectsRoot: fixtureRoot,
    defaultAuthor: '更新源验收',
    lastProjectPath: '',
    defaultResolution: '1080p',
    onboardingCompleted: true,
    firstRunCompleted: true
  }, extra || {});
  const writeCfg = (userData, cfg) => {
    mkdirp(userData);
    fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  };

  const sharedUserData = userDataDir('shared');
  writeCfg(sharedUserData, baseCfg());

  const scenarios = [
    { name: 'run', label: '更新源 · 默认国内源 / 切换 / 校验', userData: sharedUserData, env: {} },
    { name: 'restart-custom', label: '更新源 · 重启保持自定义源', userData: sharedUserData, env: {} },
    { name: 'restart-github', label: '更新源 · 重启保持 GitHub 源', userData: sharedUserData, env: {} },
    {
      name: 'fallback-http', label: '更新源 · 非法配置回落（custom + http）',
      userData: userDataDir('fallback-http'),
      cfg: baseCfg({ updateSource: 'custom', updateCustomUrl: 'http://insecure.example/updates/' }),
      env: {}
    },
    {
      name: 'fallback-bogus', label: '更新源 · 非法配置回落（未知 updateSource）',
      userData: userDataDir('fallback-bogus'),
      cfg: baseCfg({ updateSource: 'socks5' }),
      env: {}
    },
    {
      name: 'fallback-loopback', label: '更新源 · 非法配置回落（custom + 回环地址）',
      userData: userDataDir('fallback-loopback'),
      cfg: baseCfg({ updateSource: 'custom', updateCustomUrl: 'https://localhost:8443/projectspectool-updates/' }),
      env: {}
    },
    {
      name: 'override', label: '更新源 · PST_UPDATE_FEED_URL 覆盖',
      userData: userDataDir('override'),
      cfg: baseCfg({ updateSource: 'github', updateCustomUrl: 'https://updates.example.com/pst/' }),
      env: { PST_UPDATE_FEED_URL: feed.url, PST_UPDATE_STARTUP_DELAY_MS: '250' }
    }
  ];

  const runs = [];
  for (const sc of scenarios) {
    if (sc.cfg) writeCfg(sc.userData, sc.cfg);
    const dir = path.join(outDir, sc.name);
    mkdirp(dir);
    const res = await runApp(sc.label, Object.assign({
      PST_CAPTURE_DIR: dir,
      PST_UPDATE_SOURCE_E2E: sc.name,
      PST_USER_DATA: sc.userData,
      PST_E2E_ROOT: fixtureRoot,
      PST_E2E_IGNORE_LEGACY_CONFIG: '1'
    }, sc.env));
    runs.push({ name: sc.name, run: res, report: readReport(sc.name) });
  }

  await new Promise((r) => feed.server.close(r));

  /* ---------------- 汇总 ---------------- */
  const afterReal = snapshotProjectRoot();
  const afterPlugins = snapshotPluginFiles();
  const realUnchanged = beforeReal.count === afterReal.count && beforeReal.maxMtimeMs === afterReal.maxMtimeMs;
  const pluginUnchanged = JSON.stringify(beforePlugins) === JSON.stringify(afterPlugins);

  const ymlHits = feed.log.filter((p) => p === '/latest.yml').length;
  const feedChecks = [
    { name: 'override：检查请求读取了本地测试源 latest.yml', pass: ymlHits >= 2, detail: '请求 ' + ymlHits + ' 次：' + feed.log.join(', ') },
    { name: 'override：未请求安装包', pass: !feed.log.some((p) => /\.(exe|blockmap)$/i.test(p)), detail: feed.log.join(', ') }
  ];

  const summaries = runs.map((s) => {
    const checks = (s.report && s.report.checks) || [];
    const failed = checks.filter((c) => !c.pass);
    return {
      name: s.name,
      present: !!s.report,
      pass: !!(s.report && s.report.pass),
      total: checks.length,
      failed: failed.length,
      failedNames: failed.map((c) => c.name),
      runOk: s.run.ok
    };
  });

  const allPass = runs.every((s) => s.run.ok) &&
    summaries.every((s) => s.present && s.pass) &&
    feedChecks.every((c) => c.pass) &&
    realUnchanged && pluginUnchanged;

  const totalChecks = summaries.reduce((n, s) => n + s.total, 0);
  const appFailed = summaries.reduce((n, s) => n + s.failed, 0);
  const feedFailed = feedChecks.filter((c) => !c.pass).length;

  const summary = {
    pass: allPass,
    generatedAt: new Date().toISOString(),
    currentVersion,
    base,
    outDir,
    runs: summaries,
    feedChecks,
    totalChecks,
    totalFailed: appFailed + feedFailed,
    realProjectRoot: { before: beforeReal, after: afterReal, unchanged: realUnchanged },
    realPluginFiles: { before: beforePlugins, after: afterPlugins, unchanged: pluginUnchanged }
  };
  fs.writeFileSync(path.join(outDir, 'update-source-run-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

  console.log('\n================ RC37 更新源 E2E 结果 ================');
  for (const s of summaries) {
    console.log((s.present && s.pass && s.runOk ? 'PASS' : 'FAIL') + '  ' + s.name +
      '  ' + (s.present ? (s.total - s.failed) + '/' + s.total : '缺少报告') +
      (s.failedNames.length ? '  失败：' + s.failedNames.join(' | ') : ''));
  }
  for (const c of feedChecks) console.log((c.pass ? 'PASS' : 'FAIL') + '  ' + c.name + '  ::  ' + c.detail);
  console.log('应用内检查：' + (totalChecks - appFailed) + '/' + totalChecks + '；测试源检查：' + (feedChecks.length - feedFailed) + '/' + feedChecks.length);
  console.log('真实项目目录未变化：' + (realUnchanged ? '是' : '否') + '（' + afterReal.count + ' 个文件）');
  console.log('真实插件文件未变化：' + (pluginUnchanged ? '是' : '否') + '（' + afterPlugins.length + ' 个）');
  console.log('报告：' + path.join(outDir, 'update-source-run-summary.json'));
  console.log('=====================================================');

  process.exit(allPass ? 0 : 1);
}

main().catch((e) => {
  console.error('[update-source-e2e] 运行失败：', e && e.stack || e);
  process.exit(1);
});
