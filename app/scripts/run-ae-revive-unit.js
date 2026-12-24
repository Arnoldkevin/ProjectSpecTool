#!/usr/bin/env node
/*
 * RC45 unit/stub tests for app/ae-revive.js and the generated AE revive launcher.
 *
 * - Pure Node: no Electron, no real AfterFX.exe launch, no real tasklist/powershell call,
 *   no real %APPDATA% / AE plugin folder writes. All files live under a temp dir.
 * - Covers: status/title detection, confirm/cooldown/max-attempt episode state machine,
 *   modal-dialog block, lazy spawn injection, generated launcher ES3/soft-revive/fallback paths.
 *
 * Run: node app/scripts/run-ae-revive-unit.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const REPO = path.resolve(__dirname, '..', '..');
const aeRevive = require(path.join(REPO, 'app', 'ae-revive.js'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-ae-revive-unit-'));
const results = [];

function check(cond, name, detail) {
  results.push({ ok: !!cond, name, detail });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + ((!cond && detail !== undefined) ? ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}

function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {} }
function writeFile(p, content) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content, 'utf8'); }

/* ============================================================================
 * 1) pure helpers
 * ========================================================================== */
{
  const cols = aeRevive.parseCsvLine('"AfterFX.exe","32164","Console","1","1,234 K","Running","Administrator","0:12:34","AE - D:\\a,b\\p.aep"');
  check(cols.length === 9 && cols[4] === '1,234 K' && cols[8] === 'AE - D:\\a,b\\p.aep', 'parseCsvLine 处理带逗号的引号字段', cols);

  const tl = [
    '"AfterFX.exe","32164","Console","1","1,234,567 K","Running","Administrator","0:12:34","Adobe After Effects 2026 - D:\\p\\A.aep"',
    '"blender.exe","111","Console","1","9 K","Running","Administrator","0:00:01","Blender"',
    '信息: 没有运行的任务匹配指定标准。'
  ].join('\r\n');
  const procs = aeRevive.parseTasklistV(tl);
  check(procs.length === 1 && procs[0].pid === 32164 && procs[0].title === 'Adobe After Effects 2026 - D:\\p\\A.aep', 'parseTasklistV 过滤 AfterFX.exe 并取窗口标题', procs);

  check(aeRevive.extractTitleAep('Adobe After Effects 2026 - D:\\p\\A.aep') === 'A.aep', 'extractTitleAep 普通标题');
  check(aeRevive.extractTitleAep('Adobe After Effects 2026 - D:\\P ... 105\\玄策宣传片_英文版_V01_凯文.aep') === '玄策宣传片_英文版_V01_凯文.aep', 'extractTitleAep 截断标题仍取结尾文件名');
  check(aeRevive.extractTitleAep('Adobe After Effects 2026 - D:\\p\\A.aep *') === 'A.aep', 'extractTitleAep 未保存星号');
  check(aeRevive.extractTitleAep('Adobe After Effects 2026 - 未命名项目') === '', 'extractTitleAep 未保存无 aep 返回空');
  check(aeRevive.extractTitleAep('') === '', 'extractTitleAep 空标题');

  const pr = aeRevive.normalizeProbeResult('{"ok":true,"procs":{"id":7,"responding":true,"title":"T","path":"C:\\\\x\\\\AfterFX.exe"},"windows":{"hwnd":1,"pid":7,"cls":"#32770","title":"Dlg","owner":false}}');
  check(pr && pr.ok && pr.procs.length === 1 && pr.procs[0].id === 7 && pr.procs[0].responding === true && pr.procs[0].path === 'C:\\x\\AfterFX.exe' && pr.windows.length === 1,
    'normalizeProbeResult 兼容单对象/单窗口 JSON', pr);
  check(aeRevive.normalizeProbeResult('not json') === null, 'normalizeProbeResult 坏 JSON 返回 null');

  const wins = [
    { pid: 7, cls: 'AE_CApplication_26.0', title: 'AE main', owner: false },
    { pid: 7, cls: '#32770', title: 'After Effects', owner: true },
    { pid: 7, cls: 'SomeOwned', title: 'Owned', owner: true },
    { pid: 9, cls: '#32770', title: 'Other', owner: true }
  ];
  const dlgs = aeRevive.findDialogWindows(wins, 7);
  check(dlgs.length === 2 && dlgs.some(d => d.cls === '#32770') && !dlgs.some(d => /AE_CApplication/.test(d.cls)), 'findDialogWindows 识别 #32770 / owned 窗口且忽略主窗口/其他进程', dlgs);

  const litor = aeRevive.jsStringLiteral('C:\\项目\\项目规范助手.jsx');
  check(litor.indexOf('"') === 0 && /\\u9879/.test(litor) && litor.indexOf('\u9879') === -1 && /[^\x00-\x7f]/.test(litor) === false,
    'jsStringLiteral 转义中文为纯 ASCII \\uXXXX', litor);

  const script = aeRevive.buildReviveScript({ panelPath: 'C:\\Program Files\\Adobe\\AE\\项目规范助手.jsx', statusDir: 'C:\\Users\\x\\AppData\\Roaming\\项目规范助手', tag: 't1' });
  let syntaxOk = true;
  try { new vm.Script(script); } catch (e) { syntaxOk = false; }
  check(syntaxOk && /[^\x00-\x7f]/.test(script) === false && script.indexOf('__pstQnStatusExternalState') !== -1 &&
    script.indexOf('__pstQnStatusExternalRevive') !== -1 && script.indexOf('$.evalFile') !== -1,
    'buildReviveScript 生成纯 ASCII 可解析 ES3 启动脚本', syntaxOk);

  // resolvePanelPath
  const ps = { groups: [{ app: 'AE', targets: [{ installPath: 'C:\\Program Files\\Adobe\\Adobe After Effects 2026', targetFile: 'C:\\Program Files\\Adobe\\Adobe After Effects 2026\\Support Files\\Scripts\\ScriptUI Panels\\项目规范助手.jsx' }] }] };
  const r1 = aeRevive.resolvePanelPath({ path: 'C:\\Program Files\\Adobe\\Adobe After Effects 2026\\Support Files\\AfterFX.exe' }, ps);
  check(r1.source === 'plugin-state' && /ScriptUI Panels/.test(r1.panelPath), 'resolvePanelPath 按 installPath 匹配已部署目标', r1);
  const r2 = aeRevive.resolvePanelPath({ path: 'D:\\Adobe\\AE 2027\\Support Files\\AfterFX.exe' }, ps);
  check(r2.source === 'fallback' && r2.panelPath === 'D:\\Adobe\\AE 2027\\Support Files\\Scripts\\ScriptUI Panels\\项目规范助手.jsx', 'resolvePanelPath 未匹配时回退到 exe 同级 Scripts', r2);

  check(aeRevive.shouldAutoStart({ PATH: 'x' }) === true, 'shouldAutoStart 正常环境启用');
  check(aeRevive.shouldAutoStart({ PST_USER_DATA: 'C:\\tmp' }) === false, 'shouldAutoStart 任意 PST_* 环境变量禁用');
  check(aeRevive.shouldAutoStart({ PST_AE_REVIVE_DISABLE: '1' }) === false, 'shouldAutoStart 显式禁用');
}

/* ============================================================================
 * 2) generated launcher script execution in fake AE VM
 * ========================================================================== */
function makeFakeAe(opts) {
  const o = opts || {};
  const tempDir = o.tempDir;
  const logFile = path.join(tempDir, 'pst-ae-revive.log');
  let externalStateFn = o.stateFn;
  let reviveFn = o.reviveFn;
  let evalFileImpl = o.evalFile || function () {};
  let reviveCalls = 0;
  let evalCalls = 0;
  class FolderStub {
    constructor(p) { this._path = path.resolve(String(p == null ? '' : p)); }
    get fsName() { return this._path; }
    get exists() { try { return fs.statSync(this._path).isDirectory(); } catch (e) { return false; } }
    getFiles(pattern) {
      let names = [];
      try { names = fs.readdirSync(this._path); } catch (e) { return []; }
      const re = pattern ? new RegExp('^' + String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i') : null;
      const out = [];
      for (const n of names) {
        if (re && !re.test(n)) continue;
        out.push(new FileStub(path.join(this._path, n)));
      }
      return out;
    }
  }
  FolderStub.temp = new FolderStub(tempDir);
  class FileStub {
    constructor(p) { this._path = path.resolve(String(p == null ? '' : p)); this.encoding = 'UTF-8'; this._content = ''; }
    get fsName() { return this._path; }
    get exists() { try { return fs.statSync(this._path).isFile(); } catch (e) { return false; } }
    get length() { try { return fs.statSync(this._path).size; } catch (e) { return 0; } }
    open(mode) {
      if (mode === 'r') { try { this._content = fs.readFileSync(this._path, 'utf8'); return true; } catch (e) { return false; } }
      try { fs.mkdirSync(path.dirname(this._path), { recursive: true }); fs.writeFileSync(this._path, '', 'utf8'); this._content = ''; return true; } catch (e) { return false; }
    }
    write(s) { this._content = (this._content || '') + String(s); try { fs.appendFileSync(this._path, String(s), 'utf8'); return true; } catch (e) { return false; } }
    read() { return this._content || ''; }
    close() { return true; }
  }
  const extGlobal = {};
  if (o.legacyNoApi) {
    // no external state API (older deployed plugin)
  } else {
    extGlobal.__pstQnStatusExternalState = function () { return externalStateFn.apply(null, arguments); };
    extGlobal.__pstQnStatusExternalRevive = function () { reviveCalls++; return reviveFn.apply(null, arguments); };
  }
  const $ = {
    global: extGlobal,
    evalFile(f) { evalCalls++; return evalFileImpl(f); }
  };
  const sandbox = {
    Folder: FolderStub,
    File: FileStub,
    $,
    app: { version: '26.0x67' },
    console,
    Date, Number, String, RegExp, Object, Array, isNaN, isFinite, parseInt, parseFloat
  };
  return {
    sandbox, logFile, extGlobal,
    setStateFn(fn) { externalStateFn = fn; },
    setReviveFn(fn) { reviveFn = fn; },
    setEvalFile(fn) { evalFileImpl = fn; },
    getReviveCalls() { return reviveCalls; },
    getEvalCalls() { return evalCalls; },
    setExternalState(fn) { extGlobal.__pstQnStatusExternalState = fn; },
    deleteExternalState() { delete extGlobal.__pstQnStatusExternalState; }
  };
}

function runLauncher(script, fake) {
  vm.createContext(fake.sandbox);
  vm.runInContext(script, fake.sandbox, { filename: 'ae-revive-launch.jsx' });
  return fs.existsSync(fake.logFile) ? fs.readFileSync(fake.logFile, 'utf8') : '';
}

{
  const tdir = path.join(TMP, 'launcher');
  fs.mkdirSync(tdir, { recursive: true });
  const panelFile = path.join(tdir, '项目规范助手.jsx');
  writeFile(panelFile, '// fake panel\n');
  const statusDir = path.join(tdir, 'status');
  fs.mkdirSync(statusDir, { recursive: true });
  const script = aeRevive.buildReviveScript({ panelPath: panelFile, statusDir: statusDir, tag: 'unit' });

  // 2.1 healthy -> skip
  {
    const f = makeFakeAe({ tempDir: tdir });
    fs.rmSync(f.logFile, { force: true });
    f.setStateFn(() => ({ ok: true, active: true, tickAgeMs: 300, gen: 'g1', busy: false }));
    f.setReviveFn(() => { throw new Error('should not revive'); });
    const log = runLauncher(script, f);
    check(/\[result\] mode=healthy-skip/.test(log) && f.getReviveCalls() === 0 && f.getEvalCalls() === 0,
      'launcher 心跳新鲜直接跳过（不重挂/不 evalFile）', log);
  }

  // 2.2 stale -> soft revive -> fresh
  {
    const f = makeFakeAe({ tempDir: tdir });
    fs.rmSync(f.logFile, { force: true });
    let state = { ok: true, active: true, tickAgeMs: 50000, gen: 'g1', busy: false };
    f.setStateFn(() => state);
    f.setReviveFn((reason) => { state = { ok: true, active: true, tickAgeMs: 12, gen: 'g2', busy: false }; return true; });
    const log = runLauncher(script, f);
    check(/\[result\] mode=soft-revive ok=1 tickAgeMs=12/.test(log) && f.getReviveCalls() === 1 && f.getEvalCalls() === 0,
      'launcher 心跳停更时调用 ExternalRevive 软恢复并确认心跳刷新', log);
  }

  // 2.3 inactive -> skip (panel closed intentionally)
  {
    const f = makeFakeAe({ tempDir: tdir });
    fs.rmSync(f.logFile, { force: true });
    f.setStateFn(() => ({ ok: true, active: false, tickAgeMs: -1, gen: '', busy: false }));
    f.setReviveFn(() => { throw new Error('should not revive'); });
    const log = runLauncher(script, f);
    check(/\[result\] mode=inactive-skip/.test(log) && f.getReviveCalls() === 0 && f.getEvalCalls() === 0,
      'launcher 面板已关闭（active=false）不复活', log);
  }

  // 2.4 busy fresh -> skip
  {
    const f = makeFakeAe({ tempDir: tdir });
    fs.rmSync(f.logFile, { force: true });
    f.setStateFn(() => ({ ok: true, active: true, tickAgeMs: 9000, gen: 'g1', busy: true }));
    const log = runLauncher(script, f);
    check(/\[result\] mode=busy-skip/.test(log) && f.getReviveCalls() === 0 && f.getEvalCalls() === 0,
      'launcher busy 中不打断', log);
  }

  // 2.5 stale -> soft revive fails -> stage2 evalFile -> floating panel fresh
  {
    const f = makeFakeAe({ tempDir: tdir });
    fs.rmSync(f.logFile, { force: true });
    let state = { ok: true, active: true, tickAgeMs: 80000, gen: 'g1', busy: false };
    f.setStateFn(() => state);
    f.setReviveFn(() => false);
    f.setEvalFile((pf) => {
      if (path.resolve(pf.fsName) !== path.resolve(panelFile)) throw new Error('wrong panel path');
      state = { ok: true, active: true, tickAgeMs: 40, gen: 'g9', busy: false };
    });
    const log = runLauncher(script, f);
    check(/\[result\] mode=floating-panel-fallback tickAgeMs=40/.test(log) && f.getReviveCalls() === 1 && f.getEvalCalls() === 1,
      'launcher 软恢复无效时 evalFile 重建浮动面板并验证心跳', log);
  }

  // 2.6 old plugin without external API: status fresh -> legacy-fresh-skip
  {
    const f = makeFakeAe({ tempDir: tdir, legacyNoApi: true });
    fs.rmSync(f.logFile, { force: true });
    const nowMs = Date.now();
    writeFile(path.join(statusDir, 'current_engineering_ae.s-legacy.json'), JSON.stringify({ host: 'ae', updatedAtMs: nowMs - 3000 }));
    const log = runLauncher(script, f);
    check(/\[result\] mode=legacy-fresh-skip/.test(log) && f.getEvalCalls() === 0,
      'launcher 旧插件无外部入口时按状态文件新鲜度跳过', log);
  }

  // 2.7 old plugin without API + stale status -> evalFile fallback
  {
    const f = makeFakeAe({ tempDir: tdir, legacyNoApi: true });
    fs.rmSync(f.logFile, { force: true });
    f.setEvalFile(() => {});
    const nowMs = Date.now();
    writeFile(path.join(statusDir, 'current_engineering_ae.s-legacy.json'), JSON.stringify({ host: 'ae', updatedAtMs: nowMs - 120000 }));
    const log = runLauncher(script, f);
    check(/\[result\] mode=floating-panel-unverified/.test(log) && f.getEvalCalls() === 1,
      'launcher 旧插件状态过期时 evalFile 兜底', log);
  }

  // 2.8 stage2 recent guard prevents duplicate floating panels
  {
    const f = makeFakeAe({ tempDir: tdir, legacyNoApi: true });
    fs.rmSync(f.logFile, { force: true });
    f.extGlobal.__pstRc45FloatingReviveAt = Date.now() - 5000;
    const log = runLauncher(script, f);
    check(/\[result\] mode=stage2-recent-skip/.test(log) && f.getEvalCalls() === 0,
      'launcher Stage2 120s 内不重复 evalFile 防止重复浮动面板', log);
  }
}

/* ============================================================================
 * 3) watcher state machine with injected procs/probe/spawn + temp files
 * ========================================================================== */
function setupWatcherEnv(name) {
  const dir = path.join(TMP, 'watch-' + name);
  const statusDir = path.join(dir, 'status');
  const userDataDir = path.join(dir, 'userdata');
  fs.mkdirSync(statusDir, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  const panelFile = path.join(dir, '项目规范助手.jsx');
  writeFile(panelFile, '// fake panel\n');
  const exePath = 'C:\\Program Files\\Adobe\\Adobe After Effects 2026\\Support Files\\AfterFX.exe';
  const statusFile = path.join(statusDir, 'current_engineering_ae.inst1.json');
  const clock = { t: 1798090000000 };
  const procsRef = { list: [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\A.aep' }] };
  const probeRef = {
    result: {
      ok: true,
      procs: [{ id: 32164, responding: true, title: 'Adobe After Effects 2026 - D:\\proj\\A.aep', path: exePath }],
      windows: [{ hwnd: 100, pid: 32164, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - D:\\proj\\A.aep', owner: false }]
    }
  };
  const spawnCalls = [];
  const spawnRef = { fn: null };
  const logs = [];
  const launcherLogPath = path.join(dir, 'pst-ae-revive.log');
  const watcher = aeRevive.createAeReviveWatcher({
    statusDir,
    userDataDir,
    launcherLogPath,
    now: () => clock.t,
    fs,
    listAeProcesses: () => Promise.resolve(procsRef.list),
    probeAe: () => Promise.resolve(probeRef.result),
    spawnAe: (exe, launcher) => {
      spawnCalls.push({ exe, launcher });
      if (spawnRef.fn) return Promise.resolve(spawnRef.fn(exe, launcher));
      markLauncherEntered(spawnCalls.length);
      return Promise.resolve({ ok: true, pid: 8888 });
    },
    getPluginState: () => ({ groups: [{ app: 'AE', targets: [{ installPath: 'C:\\Program Files\\Adobe\\Adobe After Effects 2026', targetFile: panelFile }] }] }),
    onLog: (line) => logs.push(line),
    options: { pollMs: 3500, confirmMs: 3000, detectMissMs: 8000, staleHeartbeatMs: 90000, cooldownMs: 30000, verifyMs: 12000, maxAttemptsPerEpisode: 3 }
  });
  function writeStatus(obj) {
    writeFile(statusFile, JSON.stringify(Object.assign({ host: 'ae', filePath: 'D:\\proj\\A.aep', unsaved: false, instanceId: 'inst1' }, obj || {})));
  }
  /* 模拟 AE 内的启动脚本实际执行：向 launcher 日志追加 [enter] tag=auto-N。 */
  function markLauncherEntered(attemptNo) {
    fs.appendFileSync(launcherLogPath, clock.t + ' [enter] tag=auto-' + attemptNo + ' appVersion=26.0x67 stateFn=1 reviveFn=1 panelExists=1\n', 'utf8');
  }
  writeStatus({ updatedAtMs: clock.t });
  return { dir, statusDir, userDataDir, panelFile, statusFile, launcherLogPath, clock, procsRef, probeRef, spawnCalls, spawnRef, logs, watcher, writeStatus, markLauncherEntered };
}

(async () => {
  try {
    // 3.1 healthy
    {
      const e = setupWatcherEnv('healthy');
      e.watcher.start();
      e.watcher.stop();
      const r = await e.watcher.pollOnce();
      check(r.action === 'healthy' && e.spawnCalls.length === 0, 'watcher 标题匹配+状态新鲜判定健康', r);
    }

    // 3.2 title mismatch -> suspect -> confirm -> probe -> spawn -> status advance -> resolved
    {
      const e = setupWatcherEnv('mismatch');
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const statusA = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = statusA.updatedAtMs + 10000;
      const r1 = await e.watcher.pollOnce();
      check(r1.action === 'suspect' && e.spawnCalls.length === 0, 'watcher 标题切到新工程且状态过期先进入疑似', r1);
      e.clock.t += 3500;
      const r2 = await e.watcher.pollOnce();
      const launcherExists = fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx'));
      const launcherText = launcherExists ? fs.readFileSync(path.join(e.userDataDir, 'ae-revive-launch.jsx'), 'utf8') : '';
      check(r2.action === 'attempted' && e.spawnCalls.length === 1 &&
        e.spawnCalls[0].exe.indexOf('AfterFX.exe') !== -1 &&
        launcherExists && launcherText.charCodeAt(0) === 0xFEFF &&
        launcherText.indexOf('__pstQnStatusExternalRevive') !== -1 &&
        launcherText.indexOf('\\u9879\\u76ee\\u89c4\\u8303\\u52a9\\u624b.jsx') !== -1,
        'watcher 确认后写启动脚本并调用 AfterFX.exe -r（含 BOM/外部入口/转义路径）', { r2, calls: e.spawnCalls.length, launcherHead: launcherText.slice(0, 80) });
      const logText = fs.existsSync(path.join(e.userDataDir, 'ae-revive.log')) ? fs.readFileSync(path.join(e.userDataDir, 'ae-revive.log'), 'utf8') : '';
      check(/\[suspect\]/.test(logText) && /\[attempt\] no=1/.test(logText), 'watcher 日志记录 suspect/attempt', logText.slice(-300));
      // external revive writes status for new project -> resolve
      e.writeStatus({ filePath: 'D:\\proj\\B.aep', updatedAtMs: e.clock.t + 1000 });
      e.clock.t += 4000;
      const r3 = await e.watcher.pollOnce();
      check(r3.action === 'resolved' && e.spawnCalls.length === 1 && e.watcher.getState().episode === null,
        'watcher 状态文件推进后判定已恢复且不再触发', r3);
    }

    // 3.3 modal dialog blocks spawn until dialog closes
    {
      const e = setupWatcherEnv('dialog');
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      e.probeRef.result.windows.push({ hwnd: 200, pid: 32164, cls: '#32770', title: 'After Effects', owner: true });
      await e.watcher.pollOnce();
      e.clock.t += 3500;
      const r1 = await e.watcher.pollOnce();
      check(r1.action === 'blocked-by-dialog' && e.spawnCalls.length === 0, 'watcher 发现 AE 模态对话框时拒绝注入脚本（不叠弹窗）', r1);
      e.probeRef.result.windows.pop();
      e.clock.t += 3500;
      const r2 = await e.watcher.pollOnce();
      check(r2.action === 'attempted' && e.spawnCalls.length === 1, 'watcher 对话框消失后同一 episode 继续恢复', r2);
    }

    // 3.4 not responding blocks spawn
    {
      const e = setupWatcherEnv('notresp');
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      e.probeRef.result.procs[0].responding = false;
      await e.watcher.pollOnce();
      e.clock.t += 3500;
      const r1 = await e.watcher.pollOnce();
      check(r1.action === 'not-responding' && e.spawnCalls.length === 0, 'watcher AE 未响应时等待不注入', r1);
    }

    // 3.5 multiple AE processes -> skip
    {
      const e = setupWatcherEnv('multi');
      e.procsRef.list = [
        { pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' },
        { pid: 40000, title: 'Adobe After Effects 2025 - D:\\proj\\C.aep' }
      ];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      const r = await e.watcher.pollOnce();
      check(r.action === 'multi-ae' && e.spawnCalls.length === 0, 'watcher 多开 AE 时跳过避免唤错实例', r);
    }

    // 3.6 stale heartbeat without title mismatch (unsaved / title differs not detectable)
    {
      const e = setupWatcherEnv('stale');
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 95000;
      const r1 = await e.watcher.pollOnce();
      check(r1.action === 'suspect', 'watcher 心跳超时（无标题差异）也进入疑似', r1);
      e.clock.t += 3500;
      const r2 = await e.watcher.pollOnce();
      check(r2.action === 'attempted' && e.spawnCalls.length === 1, 'watcher 心跳超时确认后触发 revive', r2);
    }

    // 3.7 cooldown / verify / max attempts / gave-up
    {
      const e = setupWatcherEnv('gaveup');
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      await e.watcher.pollOnce();       // suspect
      e.clock.t += 3500;
      let r = await e.watcher.pollOnce(); // attempt 1
      check(r.action === 'attempted' && r.attempt === 1, 'watcher 第 1 次尝试', r);
      e.clock.t += 4000;
      r = await e.watcher.pollOnce();
      check(r.action === 'verify-wait' && e.spawnCalls.length === 1, 'watcher 尝试后在验证窗内不重复触发', r);
      e.clock.t += 9000; // total 13s >= verifyMs 12s, < cooldown 30s
      r = await e.watcher.pollOnce();
      check(r.action === 'cooldown-wait' && e.spawnCalls.length === 1, 'watcher 无效后等待冷却', r);
      const log1 = e.watcher.getLogTail().join('\n');
      check(/\[ineffective\] attempt=1/.test(log1), 'watcher 记录一次无效尝试', log1.slice(-240));
      e.clock.t += 18000; // total 31s since attempt 1 -> attempt 2
      r = await e.watcher.pollOnce();
      check(r.action === 'attempted' && r.attempt === 2 && e.spawnCalls.length === 2, 'watcher 冷却结束后第 2 次尝试', r);
      e.clock.t += 31000;
      r = await e.watcher.pollOnce();
      check(r.action === 'attempted' && r.attempt === 3 && e.spawnCalls.length === 3, 'watcher 第 3 次尝试', r);
      e.clock.t += 13000;
      r = await e.watcher.pollOnce();
      check(r.action === 'gave-up' && e.spawnCalls.length === 3, 'watcher 达到上限后放弃（不无限堆脚本）', r);
      const log2 = e.watcher.getLogTail().join('\n');
      check(/\[gave-up\]/.test(log2), 'watcher 记录 gave-up', log2.slice(-200));
    }

    // 3.8 spawn failure handled
    {
      const e = setupWatcherEnv('spawnfail');
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      e.spawnRef.fn = () => ({ ok: false, error: 'spawn boom' });
      await e.watcher.pollOnce();
      e.clock.t += 3500;
      const r = await e.watcher.pollOnce();
      const log = e.watcher.getLogTail().join('\n');
      check(r.action === 'spawn-failed' && /spawn-failed err=spawn boom/.test(log), 'watcher spawn 失败只记日志不抛异常', { r, log: log.slice(-160) });
      // spawn 失败不按 rejected 处理，验证窗后按无效/gave-up 收敛
      e.clock.t += 4000;
      const r2 = await e.watcher.pollOnce();
      e.clock.t += 9000;
      const r3 = await e.watcher.pollOnce();
      const log3 = e.watcher.getLogTail().join('\n');
      check(r2.action === 'verify-wait' && r3.action === 'cooldown-wait' && /spawnFailed=1/.test(log3),
        'watcher spawn 失败后按无效尝试记日志（不误判 rejected）', { r2, r3, log: log3.slice(-260) });
    }

    // 3.9 panel file missing -> skip
    {
      const e = setupWatcherEnv('nopanel');
      try { fs.unlinkSync(e.panelFile); } catch (err) {}
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      await e.watcher.pollOnce();
      e.clock.t += 3500;
      const r = await e.watcher.pollOnce();
      check(r.action === 'no-panel' && e.spawnCalls.length === 0, 'watcher 面板脚本不存在时不注入', r);
    }

    // 3.10 launcher 没进入 AE（被 modal 拒绝）→ 立刻 rejected 且不再尝试
    {
      const e = setupWatcherEnv('rejected');
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 }); // 不写 [enter] 行 = 脚本被 AE 拒绝/未执行
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      await e.watcher.pollOnce();
      e.clock.t += 3500;
      const r1 = await e.watcher.pollOnce();
      check(r1.action === 'attempted' && e.spawnCalls.length === 1, 'watcher 被拒场景先注入一次', r1);
      e.clock.t += 4000;
      const r2 = await e.watcher.pollOnce();
      check(r2.action === 'verify-wait' && r2.entered === false, 'watcher 验证窗内看到 launcher 未进入', r2);
      e.clock.t += 9000; // 距本次尝试 13s >= verifyMs 12s
      const r3 = await e.watcher.pollOnce();
      const log3 = e.watcher.getLogTail().join('\n');
      check(r3.action === 'rejected' && /\[rejected\] attempt=1/.test(log3) && /launcher-not-entered/.test(log3),
        'watcher launcher 未进入时判定 rejected（避免重复弹窗）', { r3, log3: log3.slice(-260) });
      e.clock.t += 60000;
      const r4 = await e.watcher.pollOnce();
      check(r4.action === 'rejected' && e.spawnCalls.length === 1, 'watcher rejected 后同一轮不再注入', r4);
      // 主人手动重开面板/状态推进后恢复，允许下一轮 episode
      e.writeStatus({ filePath: 'D:\\proj\\B.aep', updatedAtMs: e.clock.t + 500 });
      e.clock.t += 4000;
      const r5 = await e.watcher.pollOnce();
      check(r5.action === 'resolved' && e.watcher.getState().episode === null, 'watcher rejected 后状态恢复可清空 episode', r5);
    }

    // 3.11 默认 maxAttemptsPerEpisode=1（不反复注入）
    {
      check(aeRevive.DEFAULTS.maxAttemptsPerEpisode === 1 && aeRevive.DEFAULTS.verifyMs >= 10000 && aeRevive.DEFAULTS.detectMissMs >= 15000,
        'DEFAULTS 默认每轮最多注入 1 次、有验证窗且标题差异阈值大于切工程停顿', { max: aeRevive.DEFAULTS.maxAttemptsPerEpisode, verifyMs: aeRevive.DEFAULTS.verifyMs, detectMissMs: aeRevive.DEFAULTS.detectMissMs });
      const e = setupWatcherEnv('oneattempt');
      e.procsRef.list = [{ pid: 32164, title: 'Adobe After Effects 2026 - D:\\proj\\B.aep' }];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 10000;
      // setupWatcherEnv 传入了 options.maxAttemptsPerEpisode=3；这里单独用默认选项重建看行为
      const e2Dir = path.join(TMP, 'watch-defaults');
      fs.mkdirSync(path.join(e2Dir, 'status'), { recursive: true });
      fs.mkdirSync(path.join(e2Dir, 'userdata'), { recursive: true });
      const panel2 = path.join(e2Dir, '项目规范助手.jsx');
      writeFile(panel2, '// fake\n');
      const stFile2 = path.join(e2Dir, 'status', 'current_engineering_ae.i2.json');
      const clock2 = { t: 1798090000000 };
      const spawns2 = [];
      const w2 = aeRevive.createAeReviveWatcher({
        statusDir: path.join(e2Dir, 'status'),
        userDataDir: path.join(e2Dir, 'userdata'),
        launcherLogPath: path.join(e2Dir, 'pst-ae-revive.log'),
        now: () => clock2.t,
        fs,
        listAeProcesses: () => Promise.resolve([{ pid: 500, title: 'Adobe After Effects 2026 - D:\\p\\B.aep' }]),
        probeAe: () => Promise.resolve({ ok: true, procs: [{ id: 500, responding: true, title: 'Adobe After Effects 2026 - D:\\p\\B.aep', path: 'C:\\Program Files\\Adobe\\Adobe After Effects 2026\\Support Files\\AfterFX.exe' }], windows: [] }),
        spawnAe: () => { spawns2.push(1); fs.appendFileSync(path.join(e2Dir, 'pst-ae-revive.log'), '[enter] tag=auto-' + spawns2.length + ' x=1\n', 'utf8'); return Promise.resolve({ ok: true, pid: 77 }); },
        getPluginState: () => ({ groups: [{ app: 'AE', targets: [{ installPath: 'C:\\Program Files\\Adobe\\Adobe After Effects 2026', targetFile: panel2 }] }] }),
        onLog: () => {}
      });
      writeFile(stFile2, JSON.stringify({ host: 'ae', filePath: 'D:\\p\\A.aep', updatedAtMs: clock2.t }));
      await w2.pollOnce();
      clock2.t += 16000;
      const s0 = await w2.pollOnce();
      clock2.t += 4500;
      const a1 = await w2.pollOnce();
      clock2.t += 13000;
      const a2 = await w2.pollOnce();
      check(s0.action === 'suspect' && a1.action === 'attempted' && a2.action === 'gave-up' && spawns2.length === 1,
        'watcher 默认配置一轮只注入一次，无效后给 gave-up', { s0, a1, a2, spawns: spawns2.length });
    }

    // 3.12 no status or AE not running -> no action
    {
      const e = setupWatcherEnv('noae');
      e.procsRef.list = [];
      const st0 = JSON.parse(fs.readFileSync(e.statusFile, 'utf8'));
      e.clock.t = st0.updatedAtMs + 100000;
      const r = await e.watcher.pollOnce();
      check(r.action === 'no-ae' && e.spawnCalls.length === 0, 'watcher AE 未运行时不做任何事', r);
    }

    // 3.11 start/stop timer wiring with injected fake timers
    {
      const intervals = [];
      const cleared = [];
      const logs = [];
      const w = aeRevive.createAeReviveWatcher({
        statusDir: path.join(TMP, 'empty-status'),
        userDataDir: path.join(TMP, 'empty-userdata'),
        now: () => 1798090000000,
        onLog: (l) => logs.push(l),
        noFileLog: true,
        setInterval: (fn, ms) => { intervals.push({ fn, ms }); return { id: 1, unref() {} }; },
        clearInterval: (t) => { cleared.push(t); },
        listAeProcesses: () => Promise.resolve([]),
        probeAe: () => Promise.resolve(null),
        spawnAe: () => Promise.resolve({ ok: true })
      });
      w.start();
      w.start();
      w.stop();
      check(intervals.length === 1 && intervals[0].ms === aeRevive.DEFAULTS.pollMs && cleared.length === 1 && logs.some(l => /\[start\]/.test(l)) && logs.some(l => /\[stop\]/.test(l)),
        'watcher start/stop 幂等并注册/清理轮询定时器', { intervals: intervals.length, cleared: cleared.length, logs });
    }
  } catch (e) {
    console.error(e && e.stack || e);
    check(false, 'ae-revive 单元测试异常中止', e && e.message || String(e));
  } finally {
    const passed = results.filter(r => r.ok).length;
    console.log('RESULT ' + passed + '/' + results.length + ' PASS');
    if (!process.env.PST_KEEP_TEST_TMP) { try { rmrf(TMP); } catch (e) {} } else { console.log('kept temp: ' + TMP); }
    process.exit(passed === results.length ? 0 : 1);
  }
})();
