#!/usr/bin/env node
/*
 * RC45（复核后修订）unit/stub tests for app/ae-revive.js + generated AE revive launcher.
 *
 * - Pure Node: no Electron, no real AfterFX.exe launch, no real tasklist/powershell invocation,
 *   no real %APPDATA% / AE plugin dir / real project changes. All files live under a temp dir.
 * - Covers: GBK/OEM decoding with captured real tasklist bytes, extractTitleAep forms,
 *   probe normalize/fail-closed, main/dialog window criteria, status ownership (process StartTime),
 *   thresholds/loading window/title stability, residual status file, startup guards,
 *   modal dialog block + dismissed early retry, rejected backoff/retry/max attempts/gave-up,
 *   late [enter], episode resets, multi-AE, launcher no-API/no-evalFile/visible/rotation,
 *   defaultSpawnAe wait-exit + post-check, launcher log failure fail-closed.
 *
 * Run: node app/scripts/run-ae-revive-unit.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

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
function tick() { return new Promise(resolve => setImmediate(resolve)); }

/* Captured from the real machine (2026-12-24) `tasklist /V /FO CSV /NH /FI "imagename eq AfterFX.exe"`:
 * 275 bytes of GBK/CP936 console output with a Chinese project path/title. */
const REAL_TASKLIST_GBK_B64 = 'IkFmdGVyRlguZXhlIiwiMzQ0NCIsIkNvbnNvbGUiLCIxIiwiMTUsOTg4LDg2NCBLIiwiUnVubmluZyIsIllDLTIwMjYxMDE1RkNPSFxBZG1pbmlzdHJhdG9yIiwiMDowMToyMCIsIkFkb2JlIEFmdGVyIEVmZmVjdHMgMjAyNiAtIEQ6XFByb2plY3RcMjAyNlzQ/rLftefBplxQIC4uLiAxMDVf0P6y37XnwaZfxvPStdD7tKvGrFwwM19BRbrPs8m5pLPMXDAxX9b3uaSzzM7EvP5c0P6y37XnwabQ+7SrxqxfQUVf7eO/2rrPs8k0ay1WRtfu1tW5pLPMLdOizsSw5l9WMDFfv63OxC5hZXAiDQo=';
const CN_TITLE_AEP = '玄策电力宣传片_AE_磴口合成4k-VF最终工程-英文版_V01_凯文.aep';
const CN_TITLE_AEP_B = '玄策电力宣传片_AE_磴口合成4k-VF最终工程-英文版_V02_凯文.aep';
const CN_TITLE_AEP_C = '玄策电力宣传片_AE_磴口合成4k-VF最终工程-英文版_V03_凯文.aep';
const CN_STATUS_DIR = 'D:\\Project\\2026\\玄策电力\\03_AE合成工程\\01_主工程文件';

/* ============================================================================
 * 1) pure helpers
 * ========================================================================== */
{
  const cols = aeRevive.parseCsvLine('"AfterFX.exe","32164","Console","1","1,234 K","Running","Administrator","0:12:34","AE - D:\\a,b\\p.aep"');
  check(cols.length === 9 && cols[4] === '1,234 K' && cols[8] === 'AE - D:\\a,b\\p.aep', 'parseCsvLine 处理带逗号的引号字段', cols);

  // P1-1：真实 GBK 原始字节解码回归
  const gbkBuf = Buffer.from(REAL_TASKLIST_GBK_B64, 'base64');
  const decoded = aeRevive.decodeOemBuffer(gbkBuf);
  check(gbkBuf.length === 275 && decoded.indexOf('\uFFFD') === -1 &&
    decoded.indexOf('玄策电力') !== -1 && decoded.indexOf('磴口') !== -1 && decoded.indexOf('凯文') !== -1 &&
    gbkBuf.toString('utf8').indexOf('\uFFFD') !== -1,
    'decodeOemBuffer 按 GBK/CP936 解码真实 tasklist 原始字节（默认 utf8 会成 U+FFFD）', decoded.slice(-120));
  const gbkProcs = aeRevive.parseTasklistV(decoded + '\r\n' +
    '"blender.exe","111","Console","1","9 K","Running","Administrator","0:00:01","Blender"\r\n' +
    '信息: 没有运行的任务匹配指定标准。\r\n');
  check(gbkProcs.length === 1 && gbkProcs[0].pid === 3444 &&
    gbkProcs[0].title.indexOf('玄策电力') !== -1 &&
    aeRevive.extractTitleAep(gbkProcs[0].title) === CN_TITLE_AEP,
    'parseTasklistV + extractTitleAep 从真实 GBK 标题取到正确中文工程名', gbkProcs);

  // P3-1：extractTitleAep 多形态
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
  let badTitleCase = null;
  for (const tc of titleCases) {
    const got = aeRevive.extractTitleAep(tc[0]);
    if (got !== tc[1]) { badTitleCase = { input: tc[0], expect: tc[1], got }; break; }
  }
  check(!badTitleCase, 'extractTitleAep 兼容前缀/无路径/星号/(Modified)/[兼容性] 等标题形态', badTitleCase);

  check(aeRevive.basenameWin('D:\\a\\b\\c.aep') === 'c.aep' && aeRevive.basenameWin('D:/a/b.jsx') === 'b.jsx', 'basenameWin 兼容反斜杠/斜杠');

  // probe normalize / fail-closed
  const pr = aeRevive.normalizeProbeResult('{"ok":true,"procs":{"id":7,"responding":true,"title":"T","path":"C:\\\\x\\\\AfterFX.exe","startMs":123,"mainHwnd":55},"windows":{"hwnd":1,"pid":7,"cls":"#32770","title":"Dlg","owner":false,"visible":false,"enabled":true}}');
  check(pr && pr.ok === true && pr.procs.length === 1 && pr.procs[0].id === 7 && pr.procs[0].responding === true &&
    pr.procs[0].path === 'C:\\x\\AfterFX.exe' && pr.procs[0].startMs === 123 && pr.procs[0].mainHwnd === 55 &&
    pr.windows.length === 1 && pr.windows[0].visible === false && pr.windows[0].enabled === true,
    'normalizeProbeResult 兼容单对象/单窗口 JSON 且保留 startMs/visible/enabled', pr);
  check(aeRevive.normalizeProbeResult('not json') === null, 'normalizeProbeResult 坏 JSON 返回 null');
  const prNotOk = aeRevive.normalizeProbeResult('{"ok":false,"error":"Add-Type failed","procs":[],"windows":[]}');
  check(prNotOk && prNotOk.ok === false && prNotOk.error === 'Add-Type failed', 'normalizeProbeResult ok=false 视为探测失败（fail-closed）', prNotOk);
  check(/UTF8Encoding\(\$false\)/.test(aeRevive.PROBE_PS) && /catch \{/.test(aeRevive.PROBE_PS) &&
    /ok=\$false/.test(aeRevive.PROBE_PS) && /EnumWindows/.test(aeRevive.PROBE_PS) &&
    /IsWindowEnabled/.test(aeRevive.PROBE_PS) && /\$p\.StartTime/.test(aeRevive.PROBE_PS),
    'PROBE_PS 统一 UTF-8 输出/取 StartTime/枚举全部顶层窗口/含 enabled/异常 ok=false fail-closed');
  const aeSrc = fs.readFileSync(path.join(REPO, 'app', 'ae-revive.js'), 'utf8');
  check(/encoding:\s*'buffer'/.test(aeSrc) && /decodeOemBuffer\(buf\)/.test(aeSrc),
    'defaultListAeProcesses 以 buffer 读取 tasklist 原始字节再解码（P1-1）');

  // P2-4：主窗/对话框判据
  const wins = [
    { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'AE B', owner: false, visible: true, enabled: true },
    { hwnd: 101, pid: 7, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true },
    { hwnd: 102, pid: 7, cls: '#32770', title: 'Hidden', owner: false, visible: false, enabled: true },
    { hwnd: 103, pid: 7, cls: 'FloatingToolPanel', title: 'Notes', owner: true, visible: true, enabled: true },
    { hwnd: 104, pid: 9, cls: '#32770', title: 'Other', owner: true, visible: true, enabled: true }
  ];
  const dlgs = aeRevive.findDialogWindows(wins, 7);
  check(dlgs.length === 2 && dlgs.some(d => d.hwnd === 101) && dlgs.some(d => d.hwnd === 102) &&
    !dlgs.some(d => d.hwnd === 103) && !dlgs.some(d => d.hwnd === 100) && !dlgs.some(d => d.hwnd === 104),
    'findDialogWindows 只认 #32770（含隐藏/不要求可见），不把 owned 浮动面板当对话框', dlgs);
  const winsDisabled = [
    { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'AE B', owner: false, visible: true, enabled: false },
    { hwnd: 103, pid: 7, cls: 'FloatingToolPanel', title: 'Notes', owner: true, visible: true, enabled: true }
  ];
  const dlgsDisabled = aeRevive.findDialogWindows(winsDisabled, 7);
  check(dlgsDisabled.length === 1 && dlgsDisabled[0].synthetic === true && dlgsDisabled[0].cls === 'main-disabled',
    'findDialogWindows 主窗 IsWindowEnabled=false 判为主窗禁用模态态', dlgsDisabled);
  const mw = aeRevive.findMainWindow(wins, 7);
  check(mw && mw.hwnd === 100 && /^AE_CApplication/.test(mw.cls), 'findMainWindow 识别 AE_CApplication_* 主窗', mw);

  // jsStringLiteral / buildReviveScript（无 evalFile/浮动面板兜底）
  const litor = aeRevive.jsStringLiteral('C:\\项目\\项目规范助手.jsx');
  check(litor.indexOf('"') === 0 && /\\u9879/.test(litor) && litor.indexOf('\u9879') === -1 && /[^\x00-\x7f]/.test(litor) === false,
    'jsStringLiteral 转义中文为纯 ASCII \\uXXXX', litor);
  const script = aeRevive.buildReviveScript({ tag: 't1-abc' });
  let syntaxOk = true;
  try { new vm.Script(script, { filename: 'ae-revive-launcher.jsx' }); } catch (e) { syntaxOk = false; }
  check(syntaxOk && !/[^\x00-\x7f]/.test(script) &&
    script.indexOf('__pstQnStatusExternalState') !== -1 && script.indexOf('__pstQnStatusExternalRevive') !== -1 &&
    script.indexOf('var TAG = "t1-abc"') !== -1 &&
    script.indexOf('_rl("enter"') !== -1 &&
    script.indexOf('evalFile') === -1 && script.indexOf('__pstRc45FloatingReviveAt') === -1 &&
    script.indexOf('floating-panel') === -1 && script.indexOf('legacy-fresh-skip') === -1 &&
    script.indexOf('new Window') === -1 && script.indexOf('panelPath') === -1,
    'buildReviveScript 生成纯 ASCII ES3 脚本，彻底无 evalFile/浮动面板/legacy-fresh-skip', syntaxOk);

  // DEFAULTS 阈值契约（P2-2/P2-3/P3）
  const D = aeRevive.DEFAULTS;
  check(D.detectMissMs === undefined &&
    D.injectMinStatusAgeMs >= 130000 && D.injectMinStatusAgeMs <= 150000 &&
    D.processMinUptimeMs >= 30000 && D.processMinUptimeMs <= 60000 &&
    D.titleStableMs >= 10000 && D.titleStableMs <= 15000 &&
    D.verifyMs >= 20000 && D.verifyMs <= 30000 &&
    D.rejectBackoffMs >= 45000 && D.rejectBackoffMs <= 90000 &&
    D.retryBackoffMs >= 45000 && D.retryBackoffMs <= 90000 &&
    D.dialogDismissBackoffMs >= 8000 && D.dialogDismissBackoffMs <= 20000 &&
    D.maxAttemptsPerEpisode >= 2 && D.maxAttemptsPerEpisode <= 3 &&
    D.observeMs === 15000 && D.processCheckAfterMs >= 60000 && D.processPollMs >= 20000 &&
    D.observeProcessPollMs >= 300000 && D.spawnExitTimeoutMs >= 4000 && D.spawnPostCheckMs >= 1000 &&
    D.logMaxBytes >= 1024,
    'DEFAULTS 阈值契约：状态年龄135s/启动45s/标题稳定12s/验证25s/退避60s/弹窗消失12s/最多2次/降频采样', {
      injectMinStatusAgeMs: D.injectMinStatusAgeMs, processMinUptimeMs: D.processMinUptimeMs, titleStableMs: D.titleStableMs,
      verifyMs: D.verifyMs, rejectBackoffMs: D.rejectBackoffMs, maxAttemptsPerEpisode: D.maxAttemptsPerEpisode,
      processCheckAfterMs: D.processCheckAfterMs, processPollMs: D.processPollMs, observeProcessPollMs: D.observeProcessPollMs
    });

  // shouldAutoStart / hasPstTestEnv
  check(aeRevive.shouldAutoStart({ PATH: 'x' }) === true, 'shouldAutoStart 正常环境启用');
  check(aeRevive.shouldAutoStart({ PST_USER_DATA: 'C:\\tmp' }) === false, 'shouldAutoStart 任意 PST_* 环境变量禁用');
  check(aeRevive.shouldAutoStart({ PST_AE_REVIVE_DISABLE: '1' }) === false, 'shouldAutoStart 显式禁用');
  check(aeRevive.hasPstTestEnv({ PATH: 'x' }) === false && aeRevive.hasPstTestEnv({ PST_X: '' }) === true, 'hasPstTestEnv 仅检测 PST_* 变量');
}

/* ============================================================================
 * 2) status files / process ownership (pure)
 * ========================================================================== */
{
  const dir = path.join(TMP, 'status-pure');
  fs.mkdirSync(dir, { recursive: true });
  writeFile(path.join(dir, 'current_engineering_ae.instA.json'), '\uFEFF' + JSON.stringify({ host: 'ae', filePath: 'D:\\p\\A.aep', updatedAtMs: 1000 }));
  writeFile(path.join(dir, 'current_engineering_ae.json'), JSON.stringify({ host: 'ae', filePath: 'D:\\p\\B.aep', updatedAtMs: 5000 }));
  writeFile(path.join(dir, 'current_engineering_ae.instOld.json'), JSON.stringify({ host: 'ae', filePath: 'D:\\p\\Old.aep', updatedAtMs: 500 }));
  writeFile(path.join(dir, 'current_engineering_c4d.json'), JSON.stringify({ host: 'c4d', filePath: 'D:\\p\\X.aep', updatedAtMs: 9000 }));
  writeFile(path.join(dir, 'unrelated.json'), JSON.stringify({ host: 'ae', filePath: 'D:\\p\\Y.aep', updatedAtMs: 9999 }));
  const entries = aeRevive.readAeStatusEntries(dir, fs);
  check(entries.length === 3 && entries[0].file === 'current_engineering_ae.json' &&
    entries[0].effectiveAtMs === 5000 && entries[1].file === 'current_engineering_ae.instA.json' &&
    entries[1].docFilePath === 'D:\\p\\A.aep',
    'readAeStatusEntries 只读 current_engineering_ae*.json+host=ae 并按 effectiveAtMs 倒序', entries.map(x => ({ f: x.file, t: x.effectiveAtMs })));
  const newest = aeRevive.pickEffectiveStatus(entries);
  check(newest && newest.effectiveAtMs === 5000, 'pickEffectiveStatus 取最新状态');
  // startMs 4000, skew 1000 => min 3000, max now 20000+60000: 5000 qualifies, 1000 doesn't
  const owned1 = aeRevive.pickOwnedStatus(entries, 4000, 1000, 20000);
  check(owned1 && owned1.effectiveAtMs === 5000, 'pickOwnedStatus 只认 updatedAt >= startMs - skew 的本进程状态', owned1 && owned1.file);
  const ownedNone = aeRevive.pickOwnedStatus(entries, 7000, 1000, 20000);
  check(ownedNone === null && aeRevive.hasOwnedStatus(entries, 7000, 1000, 20000) === false,
    'pickOwnedStatus 早于进程启动的残留文件不算本进程证据', ownedNone);
  check(aeRevive.pickOwnedStatus([{ effectiveAtMs: 70000 }], 1000, 1000, 5000) === null &&
    aeRevive.pickOwnedStatus([{ effectiveAtMs: 65000 }], 1000, 1000, 5000).effectiveAtMs === 65000,
    'pickOwnedStatus 排除超出 now+60s 的未来时间戳', aeRevive.pickOwnedStatus([{ effectiveAtMs: 70000 }], 1000, 1000, 5000));
  // effectiveAt 较早但 <= now+60s；startMs=4500、skew 1000 => min 3500 => 5000 qualifies
  check(aeRevive.pickOwnedStatus(entries, 4500, 1000, 20000).effectiveAtMs === 5000, 'pickOwnedStatus skew 余量生效');
}

/* ============================================================================
 * 3) generated launcher execution in fake AE VM
 * ========================================================================== */
function createLauncherRuntime(tempDir) {
  const logFile = path.join(tempDir, 'pst-ae-revive.log');
  const stats = { reviveCalls: 0, stateCalls: 0, evalCalls: 0, windowCalls: 0 };
  const extGlobal = {};
  class FolderStub {
    constructor(p) { this._path = path.resolve(String(p == null ? '' : p)); }
    get fsName() { return this._path; }
    get exists() { try { return fs.statSync(this._path).isDirectory(); } catch (e) { return false; } }
    getFiles() { return []; }
  }
  FolderStub.temp = new FolderStub(tempDir);
  class FileStub {
    constructor(p) { this._path = path.resolve(String(p == null ? '' : p)); this.encoding = 'UTF-8'; this._content = ''; this._append = false; }
    get fsName() { return this._path; }
    get exists() { try { return fs.statSync(this._path).isFile(); } catch (e) { return false; } }
    get length() { try { return fs.statSync(this._path).size; } catch (e) { return 0; } }
    open(mode) {
      if (mode === 'r') { try { this._content = fs.readFileSync(this._path, 'utf8'); return true; } catch (e) { return false; } }
      try {
        fs.mkdirSync(path.dirname(this._path), { recursive: true });
        if (mode === 'a') {
          if (!fs.existsSync(this._path)) fs.writeFileSync(this._path, '', 'utf8');
          this._append = true;
        } else {
          fs.writeFileSync(this._path, '', 'utf8');
          this._content = '';
          this._append = false;
        }
        return true;
      } catch (e) { return false; }
    }
    write(s) {
      const str = String(s);
      try {
        if (this._append) fs.appendFileSync(this._path, str, 'utf8');
        else { this._content = (this._content || '') + str; fs.writeFileSync(this._path, this._content, 'utf8'); }
        return true;
      } catch (e) { return false; }
    }
    read() { try { return fs.readFileSync(this._path, 'utf8'); } catch (e) { return this._content || ''; } }
    close() { return true; }
  }
  return { tempDir, logFile, stats, extGlobal, FolderStub, FileStub };
}

function runLauncherInRuntime(script, rt) {
  const sandbox = {
    Folder: rt.FolderStub,
    File: rt.FileStub,
    $: {
      global: rt.extGlobal,
      evalFile() { rt.stats.evalCalls++; return true; }
    },
    app: { version: '26.0x67' },
    console,
    Window: function () { rt.stats.windowCalls++; throw new Error('launcher must not create Window'); },
    Panel: function () { rt.stats.windowCalls++; throw new Error('launcher must not create Panel'); }
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'ae-revive-launcher.jsx' });
}

function launcherState(over) {
  return Object.assign({
    ok: true, active: true, visible: 'true', gen: 'g1', instanceId: 'inst1',
    lastTickAt: 1, lastWatchdogAt: 1, startedAt: 1, nowMs: 2, tickAgeMs: 50000,
    busy: false, statusPath: 'D:\\status\\current_engineering_ae.inst1.json'
  }, over || {});
}

function makeLauncherEnv(name, opts) {
  const o = opts || {};
  const dir = path.join(TMP, 'launch-' + name);
  fs.mkdirSync(dir, { recursive: true });
  const rt = createLauncherRuntime(dir);
  const stats = rt.stats;
  let stateFn = o.stateFn || (() => launcherState());
  let reviveFn = o.reviveFn || (() => true);
  if (o.installStateFn !== false) {
    rt.extGlobal.__pstQnStatusExternalState = function () { stats.stateCalls++; return stateFn.apply(null, arguments); };
  }
  if (o.installReviveFn !== false) {
    rt.extGlobal.__pstQnStatusExternalRevive = function (reason) { stats.reviveCalls++; return reviveFn.apply(null, arguments); };
  }
  return {
    rt, dir, logFile: rt.logFile, stats, extGlobal: rt.extGlobal,
    run(script) { runLauncherInRuntime(script, rt); },
    logText() { return fs.existsSync(rt.logFile) ? fs.readFileSync(rt.logFile, 'utf8') : ''; }
  };
}

{
  const script = aeRevive.buildReviveScript({ tag: 'unit-tag-1' });

  // 3.1 healthy -> healthy-skip
  {
    const env = makeLauncherEnv('healthy', { stateFn: () => launcherState({ tickAgeMs: 3000 }) });
    env.run(script);
    const log = env.logText();
    check(/\[enter\] tag=unit-tag-1 appVersion=26\.0x67 stateFn=1 reviveFn=1/.test(log) &&
      /\[state\] active=1 visible=true tickAgeMs=3000 gen=g1 busy=0/.test(log) &&
      /\[result\] mode=healthy-skip tickAgeMs=3000/.test(log) &&
      env.stats.reviveCalls === 0 && env.stats.evalCalls === 0 && env.stats.windowCalls === 0,
      'launcher 真写 [enter] 并在心跳新鲜时 healthy-skip（不重挂/不 evalFile）', log);
  }

  // 3.2 soft revive -> fresh
  {
    let st = launcherState({ tickAgeMs: 120000 });
    const env = makeLauncherEnv('soft', {
      stateFn: () => Object.assign({}, st),
      reviveFn: () => { st = launcherState({ tickAgeMs: 12, gen: 'g2' }); return true; }
    });
    env.run(script);
    const log = env.logText();
    check(/\[result\] mode=soft-revive ok=1 tickAgeMs=12/.test(log) && env.stats.reviveCalls === 1 &&
      env.stats.evalCalls === 0 && env.stats.windowCalls === 0,
      'launcher 心跳停更时调用 ExternalRevive 软恢复并确认心跳刷新', log);
  }

  // 3.3 soft revive -> busy -> soft-busy-skip
  {
    let st = launcherState({ tickAgeMs: 120000 });
    const env = makeLauncherEnv('softbusy', {
      stateFn: () => Object.assign({}, st),
      reviveFn: () => { st = launcherState({ tickAgeMs: 9000, busy: true }); return false; }
    });
    env.run(script);
    const log = env.logText();
    check(/\[result\] mode=soft-busy-skip/.test(log) && env.stats.reviveCalls === 1 && env.stats.evalCalls === 0,
      'launcher 软恢复后进入 busy 则 soft-busy-skip', log);
  }

  // 3.4 soft revive fails -> soft-failed
  {
    const env = makeLauncherEnv('softfailed', {
      stateFn: () => launcherState({ tickAgeMs: 120000 }),
      reviveFn: () => false
    });
    env.run(script);
    const log = env.logText();
    check(/\[result\] mode=soft-failed tickAgeMsAfter=120000/.test(log) && env.stats.reviveCalls === 1 && env.stats.evalCalls === 0 && env.stats.windowCalls === 0,
      'launcher 软恢复无效时只记 soft-failed（不再 evalFile 浮动面板）', log);
  }

  // 3.5 inactive / visible false / unknown
  {
    const envInactive = makeLauncherEnv('inactive', { stateFn: () => launcherState({ active: false, visible: 'false', tickAgeMs: -1 }) });
    envInactive.run(script);
    check(/\[result\] mode=inactive-skip/.test(envInactive.logText()) && envInactive.stats.reviveCalls === 0 && envInactive.stats.evalCalls === 0,
      'launcher active=false 时 inactive-skip', envInactive.logText());

    const envVisFalse = makeLauncherEnv('visfalse', { stateFn: () => launcherState({ visible: 'false', tickAgeMs: 120000 }) });
    envVisFalse.run(script);
    check(/\[result\] mode=visible-skip visible=false/.test(envVisFalse.logText()) && envVisFalse.stats.reviveCalls === 0 && envVisFalse.stats.evalCalls === 0,
      'launcher visible=false（关闭面板后 active 仍 true）时 visible-skip 不注入', envVisFalse.logText());

    const envVisUnknown = makeLauncherEnv('visunknown', { stateFn: () => launcherState({ visible: 'unknown', tickAgeMs: 120000 }) });
    envVisUnknown.run(script);
    check(/\[result\] mode=visible-skip visible=unknown/.test(envVisUnknown.logText()) && envVisUnknown.stats.reviveCalls === 0 && envVisUnknown.stats.evalCalls === 0,
      'launcher visible=unknown 时 visible-skip（未知不放行）', envVisUnknown.logText());

    const envVisUndef = makeLauncherEnv('visundef', { stateFn: () => launcherState({ visible: undefined, tickAgeMs: 120000 }) });
    envVisUndef.run(script);
    check(/\[result\] mode=visible-skip visible=unknown/.test(envVisUndef.logText()) && envVisUndef.stats.reviveCalls === 0,
      'launcher 旧快照缺 visible 字段按 unknown 处理并跳过', envVisUndef.logText());
  }

  // 3.6 busy fresh -> busy-skip
  {
    const env = makeLauncherEnv('busy', { stateFn: () => launcherState({ tickAgeMs: 9000, busy: true }) });
    env.run(script);
    check(/\[result\] mode=busy-skip/.test(env.logText()) && env.stats.reviveCalls === 0 && env.stats.evalCalls === 0,
      'launcher busy 中 busy-skip 不打断', env.logText());
  }

  // 3.7 no external API -> only log skip, no evalFile, no window
  {
    const env = makeLauncherEnv('noapi', { installStateFn: false, installReviveFn: false });
    env.run(script);
    const log = env.logText();
    check(/\[enter\] tag=unit-tag-1 .*stateFn=0 reviveFn=0/.test(log) &&
      /\[skip\] no-external-api stateFn=0 reviveFn=0/.test(log) &&
      /\[result\] mode=no-external-api/.test(log) &&
      env.stats.evalCalls === 0 && env.stats.windowCalls === 0 && env.stats.reviveCalls === 0,
      'launcher 无 ExternalState/ExternalRevive 只记 [skip] no-external-api（不 evalFile/不建窗口）', log);
  }

  // 3.8 state failed / throws -> state-failed
  {
    const envNull = makeLauncherEnv('statenull', { stateFn: () => null });
    envNull.run(script);
    check(/\[state\] err=state-null/.test(envNull.logText()) && /\[result\] mode=state-failed/.test(envNull.logText()) &&
      envNull.stats.reviveCalls === 0 && envNull.stats.evalCalls === 0,
      'launcher ExternalState 返回 null 时 state-failed', envNull.logText());

    const envThrow = makeLauncherEnv('statethrow', { stateFn: () => { throw new Error('state boom'); } });
    envThrow.run(script);
    check(/\[result\] mode=state-failed/.test(envThrow.logText()) && envThrow.stats.evalCalls === 0 && envThrow.stats.windowCalls === 0,
      'launcher ExternalState 抛异常时容错为 state-failed', envThrow.logText());
  }

  // 3.9 launcher log rotation (>1MB -> truncate/rotate, continue writing)
  {
    const env = makeLauncherEnv('rotate', { stateFn: () => launcherState({ tickAgeMs: 3000 }) });
    writeFile(env.logFile, 'x'.repeat(1024 * 1024 + 100));
    env.run(script);
    const log = env.logText();
    check(log.indexOf('--- rotated ---') === 0 && log.length < 4096 && log.indexOf('[enter] tag=unit-tag-1') !== -1 &&
      log.indexOf('[result] mode=healthy-skip') !== -1 && log.indexOf('xxxxxxxxxxxx') === -1,
      'launcher 日志 >1MB 时轮转/截断并继续写入（不是停写）', { len: log.length, head: log.slice(0, 80) });
  }
}

/* ============================================================================
 * 4) defaultSpawnAe: wait child exit + post-check no new AE process
 * ========================================================================== */
function runDefaultSpawnCase(cfg) {
  const timers = [];
  let tid = 0;
  const setTimeoutFn = (fn, ms) => { const t = { id: ++tid, fn, ms, done: false, cleared: false }; timers.push(t); return t; };
  const clearTimeoutFn = (t) => { if (t) t.cleared = true; };
  let listCalls = 0;
  const calls = [];
  const listProcesses = () => { listCalls++; return Promise.resolve(listCalls === 1 ? (cfg.before || []) : (cfg.after || [])); };
  let child = null;
  const spawnImpl = cfg.spawnImpl || function (exe, args, options) {
    calls.push({ exe, args, options });
    child = new EventEmitter();
    child.pid = cfg.childPid || 900;
    return child;
  };
  const p = aeRevive.defaultSpawnAe('C:\\Program Files\\Adobe\\Adobe After Effects 2026\\Support Files\\AfterFX.exe', 'C:\\tmp\\ae-revive-launch.jsx', {
    listProcesses, spawnImpl, setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn,
    exitTimeoutMs: cfg.exitTimeoutMs || 8000, postCheckDelayMs: cfg.postCheckDelayMs || 1500
  });
  return {
    p, timers, calls, getChild: () => child, listCalls: () => listCalls,
    runNextTimer(ms) {
      const t = timers.find(x => !x.done && (ms === undefined || x.ms === ms));
      if (!t) throw new Error('no pending timer ms=' + ms + ' timers=' + JSON.stringify(timers.map(x => ({ ms: x.ms, done: x.done }))));
      t.done = true;
      t.fn();
      return t;
    }
  };
}

async function testDefaultSpawnAe() {
  // ok: waits for exit, then post-check 1.5s, no new AE process
  {
    const c = runDefaultSpawnCase({ before: [{ pid: 100 }], after: [{ pid: 100 }], childPid: 900 });
    await tick();
    const ch = c.getChild();
    check(!!ch, 'defaultSpawnAe 已调用 spawn 创建子进程');
    ch.emit('exit', 0, null);
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === true && r.code === 0 && r.pid === 900 && c.listCalls() === 2 &&
      c.calls.length === 1 && c.calls[0].args.length === 2 && c.calls[0].args[0] === '-r' &&
      c.calls[0].args[1] === 'C:\\tmp\\ae-revive-launch.jsx' &&
      c.calls[0].options.windowsHide === true && c.calls[0].options.stdio === 'ignore',
      'defaultSpawnAe 等子进程退出（带超时）并复查 1.5s 后无新 AE 进程才成功', { r, calls: c.calls.length, listCalls: c.listCalls() });
  }
  // new AE process appears after spawn -> fail new-ae-process
  {
    const c = runDefaultSpawnCase({ before: [{ pid: 100 }], after: [{ pid: 100 }, { pid: 901 }] });
    await tick();
    c.getChild().emit('exit', 0, null);
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === false && r.error === 'new-ae-process' && Array.isArray(r.newPids) && r.newPids.indexOf(901) !== -1,
      'defaultSpawnAe 复查发现 AE 进程数增加返回 new-ae-process（防起第二个实例）', r);
  }
  // child does not exit -> exit timeout after 8s, then post-check succeeds count -> child-not-exited
  {
    const c = runDefaultSpawnCase({ before: [], after: [] });
    await tick();
    c.runNextTimer(8000);
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === false && r.error === 'child-not-exited', 'defaultSpawnAe 子进程超时不退出判 child-not-exited', r);
  }
  // non-zero exit code
  {
    const c = runDefaultSpawnCase({ before: [{ pid: 100 }], after: [{ pid: 100 }] });
    await tick();
    c.getChild().emit('exit', 3, null);
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === false && r.error === 'exit-code-3' && r.code === 3, 'defaultSpawnAe 子进程非零退出码判失败', r);
  }
  // spawn throws
  {
    const c = runDefaultSpawnCase({ before: [], spawnImpl: () => { throw new Error('boom'); } });
    await tick();
    const r = await c.p;
    check(r.ok === false && /^spawn:boom/.test(String(r.error || '')), 'defaultSpawnAe spawn 抛异常返回失败不抛', r);
  }
  // child error event
  {
    const c = runDefaultSpawnCase({ before: [{ pid: 100 }], after: [{ pid: 100 }] });
    await tick();
    c.getChild().emit('error', new Error('ENOENT'));
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === false && String(r.error || '').indexOf('ENOENT') !== -1, 'defaultSpawnAe 子进程 error 事件返回失败', r);
  }
}

/* ============================================================================
 * 5) watcher state machine with injected procs/probe/spawn + temp files
 * ========================================================================== */
function makeWatcherEnv(name, opts) {
  const o = opts || {};
  const dir = path.join(TMP, 'watch-' + name);
  const statusDir = path.join(dir, 'status');
  const userDataDir = path.join(dir, 'userdata');
  fs.mkdirSync(statusDir, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  const exePath = o.exePath || 'C:\\Program Files\\Adobe\\Adobe After Effects 2026\\Support Files\\AfterFX.exe';
  const statusFile = path.join(statusDir, 'current_engineering_ae.inst1.json');
  const launcherLogPath = path.join(dir, 'pst-ae-revive.log');
  const rt = createLauncherRuntime(dir);
  const clock = { t: 1798090000000 };
  const titleA = CN_TITLE_AEP;
  const titleB = CN_TITLE_AEP_B;
  const titleC = CN_TITLE_AEP_C;
  const pathA = o.pathA || (CN_STATUS_DIR + '\\' + titleA);
  const pathB = o.pathB || (CN_STATUS_DIR + '\\' + titleB);
  const pathC = o.pathC || (CN_STATUS_DIR + '\\' + titleC);
  const fullTitle = (p) => 'Adobe After Effects 2026 - ' + p;

  const state = {
    pid: o.pid || 32164,
    startMs: clock.t - (o.procUptimeMs === undefined ? 300000 : o.procUptimeMs),
    titlePath: pathB,
    title: fullTitle(pathB),
    mainTitle: undefined,
    mainPresent: true,
    mainVisible: true,
    mainEnabled: true,
    responding: true,
    exePath,
    windowsExtra: [],
    probeMode: 'ok'
  };
  const procsRef = { calls: 0, list: [] };
  function syncProcList() {
    procsRef.list = [{ pid: state.pid, title: state.title }];
  }
  syncProcList();

  function buildProbe() {
    if (state.probeMode === 'null') return null;
    if (state.probeMode === 'not-ok') return { ok: false, error: 'ps probe failed', procs: [], windows: [] };
    const mainTitle = state.mainTitle !== undefined ? state.mainTitle : state.title;
    const procs = [{
      id: state.pid, responding: state.responding, title: state.title, path: state.exePath,
      startMs: state.startMs, mainHwnd: 100
    }];
    const windows = [];
    if (state.mainPresent) {
      windows.push({
        hwnd: 100, pid: state.pid, cls: 'AE_CApplication_26.0', title: mainTitle,
        owner: false, visible: state.mainVisible, enabled: state.mainEnabled
      });
    }
    for (const w of state.windowsExtra) windows.push(Object.assign({}, w, { pid: w.pid === undefined ? state.pid : w.pid }));
    return { ok: true, procs, windows };
  }

  const spawnCalls = [];
  const spawnRef = { fn: null };
  const logs = [];
  const launcherStats = { reviveCalls: 0, stateCalls: 0, enterLines: 0, evalCalls: 0, windowCalls: 0 };
  const aeState = launcherState({ tickAgeMs: 200000, statusPath: statusFile });
  let reviveBehavior = null; // null => default: tickAgeMs 20/gen g2 return true

  function installLauncherApi() {
    rt.extGlobal.__pstQnStatusExternalState = function () {
      launcherStats.stateCalls++;
      return Object.assign({}, aeState);
    };
    rt.extGlobal.__pstQnStatusExternalRevive = function (reason) {
      launcherStats.reviveCalls++;
      if (typeof reviveBehavior === 'function') return reviveBehavior(aeState, reason);
      aeState.tickAgeMs = 20;
      aeState.gen = 'g2';
      return true;
    };
  }
  installLauncherApi();

  function runLauncherForWatcher(scriptText) {
    try { rt.extGlobal.__pstQnStatusExternalState = function () { launcherStats.stateCalls++; return Object.assign({}, aeState); }; } catch (e1) {}
    try {
      rt.extGlobal.__pstQnStatusExternalRevive = function (reason) {
        launcherStats.reviveCalls++;
        if (typeof reviveBehavior === 'function') return reviveBehavior(aeState, reason);
        aeState.tickAgeMs = 20;
        aeState.gen = 'g2';
        return true;
      };
    } catch (e2) {}
    runLauncherInRuntime(scriptText, rt);
    launcherStats.evalCalls = rt.stats.evalCalls;
    launcherStats.windowCalls = rt.stats.windowCalls;
    launcherStats.enterLines += 1;
  }

  let probeCalls = 0;
  const watcher = aeRevive.createAeReviveWatcher({
    statusDir,
    userDataDir,
    launcherLogPath,
    now: () => clock.t,
    fs: o.fs || fs,
    listAeProcesses: () => {
      procsRef.calls += 1;
      return Promise.resolve(procsRef.list.map(p => ({ pid: p.pid, title: p.title })));
    },
    probeAe: () => {
      probeCalls += 1;
      return Promise.resolve(buildProbe());
    },
    spawnAe: (exe, launcher) => {
      spawnCalls.push({ exe, launcher, at: clock.t });
      return Promise.resolve().then(() => {
        if (spawnRef.fn) return spawnRef.fn(exe, launcher);
        const scriptText = fs.readFileSync(launcher, 'utf8').replace(/^\uFEFF/, '');
        runLauncherForWatcher(scriptText);
        return { ok: true, pid: 8888 };
      });
    },
    onLog: (line) => logs.push(line),
    options: o.options || {}
  });

  function writeStatus(obj) {
    const data = Object.assign({
      host: 'ae', filePath: pathA, unsaved: false, instanceId: 'inst1', updatedAtMs: clock.t
    }, obj || {});
    writeFile(statusFile, JSON.stringify(data));
  }
  writeStatus({});

  const env = {
    dir, statusDir, userDataDir, statusFile, launcherLogPath, exePath, clock, state, procsRef,
    spawnCalls, spawnRef, logs, launcherStats, aeState, watcher,
    titleA, titleB, titleC, pathA, pathB, pathC,
    writeStatus,
    poll: () => watcher.pollOnce(),
    log: () => watcher.getLogTail().join('\n'),
    getProbeCalls: () => probeCalls,
    setReviveBehavior(fn) { reviveBehavior = fn; },
    setTitlePath(p) { state.titlePath = p; state.title = fullTitle(p); syncProcList(); },
    setTitleAep(aep) { env.setTitlePath(CN_STATUS_DIR + '\\' + aep); },
    setTitleRaw(t) { state.title = t; syncProcList(); },
    setPid(pid, startMs) { state.pid = pid; if (startMs !== undefined) state.startMs = startMs; syncProcList(); }
  };
  return env;
}

async function reachSuspect(e, opts) {
  const o = opts || {};
  const age = o.statusAgeMs === undefined ? 150000 : o.statusAgeMs;
  e.writeStatus({ updatedAtMs: e.clock.t - age, filePath: o.statusPath || e.pathA });
  const r1 = await e.poll(); // first stale sample: title not stable yet
  e.clock.t += 20000;
  const r2 = await e.poll(); // second sample, >= 12s stable -> suspect
  return { r1, r2 };
}

(async () => {
  try {
    await testDefaultSpawnAe();

    // 5.1 healthy / Chinese title / threshold observation
    {
      const e = makeWatcherEnv('healthy');
      e.setTitlePath(e.pathA);
      e.writeStatus({ updatedAtMs: e.clock.t - 10000 });
      let r = await e.poll();
      check(r.action === 'healthy' && r.statusAgeMs === 10000 && e.procsRef.calls === 0 && e.spawnCalls.length === 0,
        'watcher 健康状态年龄 10s 不查进程不注入', { r, listCalls: e.procsRef.calls });

      e.clock.t += 20000; // age 30s
      r = await e.poll();
      const logHealthy = e.log();
      check(r.action === 'healthy' && e.procsRef.calls === 1 && e.spawnCalls.length === 0 &&
        e.launcherStats.reviveCalls === 0 && !/\[observe\].*titleMismatch=1/.test(logHealthy),
        'watcher 健康+中文工程名匹配+状态年龄 30s 不误触发（仅低频 observe 采样一次）', { r, listCalls: e.procsRef.calls });

      e.clock.t += 25000; // age 55s
      r = await e.poll();
      check(r.action === 'healthy' && e.procsRef.calls === 1 && e.spawnCalls.length === 0,
        'watcher 状态年龄 55s（<75s）健康区间不重复查进程/不注入', { r, listCalls: e.procsRef.calls });
    }

    // 5.2 observe log only: Chinese mismatch at age 15-60s
    {
      const e = makeWatcherEnv('observe-only');
      e.writeStatus({ updatedAtMs: e.clock.t - 20000, filePath: e.pathA });
      let r = await e.poll();
      const log = e.log();
      check(r.action === 'healthy' && e.procsRef.calls === 1 && e.spawnCalls.length === 0 &&
        /\[observe\] pid=32164 titleMismatch=1 statusAgeMs=20000 statusFile=current_engineering_ae\.inst1\.json titleAep=.*V02_凯文\.aep note=log-only-below-action-threshold/.test(log),
        'watcher 状态年龄 20s+中文标题不一致仅记 observe 日志不注入（detectMissMs 仅观察）', log.slice(-260));
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'healthy' && e.spawnCalls.length === 0 && e.procsRef.calls === 1,
        'watcher observe 后不立即升级/不注入', r);
    }

    // 5.2b stale heartbeat but title matches status file -> log-only observe, never inject
    {
      const e = makeWatcherEnv('stale-title-match');
      e.setTitlePath(e.pathA);
      e.writeStatus({ updatedAtMs: e.clock.t - 160000, filePath: e.pathA });
      let r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.getProbeCalls() === 0 &&
        /\[observe\] pid=32164 titleMismatch=0 statusAgeMs=160000 statusFile=current_engineering_ae\.inst1\.json titleAep=.*V01_凯文\.aep note=stale-heartbeat-title-match-log-only/.test(e.log()),
        'watcher 心跳过期但标题与状态文件一致只记日志 observe（绝不自动注入）', e.log().slice(-240));
      e.clock.t += 3500;
      r = await e.poll();
      const matchLogs = (e.log().match(/stale-heartbeat-title-match-log-only/g) || []).length;
      check(r.action === 'observe' && e.spawnCalls.length === 0 && matchLogs === 1,
        'watcher stale+标题一致日志只记一次且持续不注入', { r, matchLogs });
    }

    // 5.3 low-frequency process polling over 5 min of healthy 60s heartbeats
    {
      const e = makeWatcherEnv('lowfreq');
      const t0 = e.clock.t;
      writeFile(e.statusFile, JSON.stringify({ host: 'ae', filePath: e.pathA, unsaved: false, instanceId: 'inst1', updatedAtMs: t0 }));
      let lastBeat = t0;
      for (let i = 0; i < 85; i++) {
        e.clock.t += 3500;
        if (e.clock.t - lastBeat >= 60000) {
          lastBeat += 60000;
          writeFile(e.statusFile, JSON.stringify({ host: 'ae', filePath: e.pathA, unsaved: false, instanceId: 'inst1', updatedAtMs: lastBeat }));
        }
        await e.poll();
      }
      check(e.spawnCalls.length === 0 && e.procsRef.calls <= 2 && e.getProbeCalls() === 0,
        'watcher 5 分钟健康心跳期最多低频 observe 采样（<=2 次 tasklist，0 次 probe）', { listCalls: e.procsRef.calls, probeCalls: e.getProbeCalls(), polls: e.watcher.getState().polls });
    }

    // 5.4 loading window 70-133s: no inject even with mismatch + stable title
    {
      const e = makeWatcherEnv('loading');
      e.writeStatus({ updatedAtMs: e.clock.t - 70000, filePath: e.pathA }); // 70s
      let r = await e.poll();
      check(r.action === 'healthy' && e.spawnCalls.length === 0, 'watcher 加载期 70s 不注入', r);
      e.clock.t += 10000; // age 80s
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null, 'watcher 加载期 80s 不注入', r);
      e.clock.t += 20000; // age 100s
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null, 'watcher 加载期 100s 不注入', r);
      e.clock.t += 33000; // age 133s
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null, 'watcher 加载期 133s（<135s）即使标题不一致+稳定也不注入', { r, episode: e.watcher.getState().episode });
      e.clock.t += 2000; // age 135s
      r = await e.poll();
      check(r.action === 'suspect' && !!e.watcher.getState().episode && e.spawnCalls.length === 0,
        'watcher 状态年龄到 135s（>=2 心跳周期）且标题稳定才进入 suspect', r);
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1,
        'watcher suspect 确认窗 4s 后第一次注入（launcher 真实执行写 [enter]）', r);
    }

    // 5.5 title stability required / flapping titles never inject
    {
      const e = makeWatcherEnv('flap');
      e.writeStatus({ updatedAtMs: e.clock.t - 140000, filePath: e.pathA });
      let r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' && e.spawnCalls.length === 0,
        'watcher 状态过期但标题仅 1 次采样（未稳定）先观察', r);
      e.clock.t += 20000;
      e.setTitleAep(e.titleC);
      r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' && e.spawnCalls.length === 0, 'watcher 标题变化重置稳定采样（C）', r);
      e.clock.t += 20000;
      e.setTitleAep(e.titleB);
      r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' && e.spawnCalls.length === 0, 'watcher 标题再次变化重置稳定采样（B）', r);
      e.clock.t += 20000;
      r = await e.poll();
      check(r.action === 'suspect' && !!e.watcher.getState().episode && e.spawnCalls.length === 0,
        'watcher 标题稳定在多次采样中 >=12s 才进入 suspect', r);
    }

    // 5.6 probe failure fail-closed
    {
      const e = makeWatcherEnv('probefail');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.state.probeMode = 'null';
      let r = await e.poll();
      check(r.action === 'probe-failed' && e.spawnCalls.length === 0 && /\[probe\] failed pid=32164/.test(e.log()),
        'watcher 探测返回 null 时 probe-failed（fail-closed 不注入）', r);
      const e2 = makeWatcherEnv('probefail2');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 150000, filePath: e2.pathA });
      e2.state.probeMode = 'not-ok';
      r = await e2.poll();
      check(r.action === 'probe-failed' && e2.spawnCalls.length === 0, 'watcher 探测 ok=false 时 probe-failed（fail-closed）', r);
    }

    // 5.7 stray residual status file (process started after file was written) -> stale-orphan only
    {
      const e = makeWatcherEnv('orphan', { procUptimeMs: 60000 }); // process started 60s ago
      e.writeStatus({ updatedAtMs: e.clock.t - 200000, filePath: e.pathA }); // file from previous run, 200s old
      let r = await e.poll();
      const log = e.log();
      check(r.action === 'stale-orphan' && e.spawnCalls.length === 0 &&
        e.watcher.getState().episode === null &&
        /\[skip\] stale-orphan pid=32164 startMs=\d+ statusFile=current_engineering_ae\.inst1\.json .*owned=0 note=residual-from-previous-run/.test(log) &&
        !fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx')),
        'watcher 新 AE 进程+残留旧状态文件只记 stale-orphan，不注入/不写 launcher', log.slice(-260));
      e.clock.t += 3500;
      r = await e.poll();
      const orphanLogs = (e.log().match(/\[skip\] stale-orphan/g) || []).length;
      check(r.action === 'stale-orphan' && e.spawnCalls.length === 0 && orphanLogs === 1 && e.launcherStats.evalCalls === 0,
        'watcher 残留状态文件重复轮询仅记录一次且不 evalFile', { r, orphanLogs, log: e.log(), evalCalls: e.launcherStats.evalCalls });
    }

    // 5.8 startup guards / main window missing / not visible / no title / no startMs / bad exe / not responding
    {
      const e1 = makeWatcherEnv('guard-nomain');
      e1.writeStatus({ updatedAtMs: e1.clock.t - 150000, filePath: e1.pathA });
      e1.state.mainPresent = false;
      let r = await e1.poll();
      check(r.action === 'no-main-window' && e1.spawnCalls.length === 0 && /\[skip\] no-main-window pid=32164/.test(e1.log()),
        'watcher AE 主窗类 AE_CApplication_* 未出现时只观察 no-main-window', r);

      const e2 = makeWatcherEnv('guard-novisible');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 150000, filePath: e2.pathA });
      e2.state.mainVisible = false;
      r = await e2.poll();
      check(r.action === 'main-not-visible' && e2.spawnCalls.length === 0 && /\[skip\] main-not-visible pid=32164/.test(e2.log()),
        'watcher AE 主窗不可见时 main-not-visible 不注入', r);

      const e3 = makeWatcherEnv('guard-notitle');
      e3.writeStatus({ updatedAtMs: e3.clock.t - 150000, filePath: e3.pathA });
      e3.state.mainTitle = '';
      r = await e3.poll();
      check(r.action === 'no-title' && e3.spawnCalls.length === 0 && /\[skip\] no-title pid=32164/.test(e3.log()),
        'watcher AE 主窗标题为空时 no-title 只观察（不拿进程标题兜底）', r);

      const e4 = makeWatcherEnv('guard-nostart');
      e4.writeStatus({ updatedAtMs: e4.clock.t - 150000, filePath: e4.pathA });
      e4.state.startMs = 0;
      r = await e4.poll();
      check(r.action === 'no-start-time' && e4.spawnCalls.length === 0 && /\[skip\] no-start-time pid=32164 note=fail-closed/.test(e4.log()),
        'watcher 探测缺 StartTime 时 fail-closed no-start-time', r);

      const e5 = makeWatcherEnv('guard-uptime', { options: { processCheckAfterMs: 1000, injectMinStatusAgeMs: 5000, processMinUptimeMs: 45000 } });
      e5.writeStatus({ updatedAtMs: e5.clock.t - 6000, filePath: e5.pathA });
      e5.state.startMs = e5.clock.t - 3000; // uptime 3s, status updated 6s ago => owned (>= start - 3s)
      r = await e5.poll();
      check(r.action === 'startup-guard' && r.reason === 'uptime' && e5.spawnCalls.length === 0 &&
        /\[skip\] startup-guard pid=32164 uptimeMs=3000 minMs=45000/.test(e5.log()),
        'watcher 进程启动不足 processMinUptimeMs 时 startup-guard 只观察', r);

      const e6 = makeWatcherEnv('guard-badexe');
      e6.writeStatus({ updatedAtMs: e6.clock.t - 150000, filePath: e6.pathA });
      e6.state.exePath = 'C:\\Other\\not-ae.exe';
      r = await e6.poll();
      check(r.action === 'bad-exe' && e6.spawnCalls.length === 0 && /\[skip\] bad-exe pid=32164 path=C:\\Other\\not-ae\.exe/.test(e6.log()),
        'watcher 探测到的可执行文件不是 AfterFX.exe 时 bad-exe 不注入', r);

      const e7 = makeWatcherEnv('guard-notresp');
      e7.writeStatus({ updatedAtMs: e7.clock.t - 150000, filePath: e7.pathA });
      e7.state.responding = false;
      r = await e7.poll();
      check(r.action === 'not-responding' && e7.spawnCalls.length === 0 && /\[probe\] not-responding pid=32164 .*note=wait-do-not-inject/.test(e7.log()),
        'watcher AE Responding=false 时 not-responding 等待不注入', r);
    }

    // 5.9 multi-AE logs explicit [skip] multi-ae
    {
      const e = makeWatcherEnv('multi');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.procsRef.list = [
        { pid: 32164, title: 'Adobe After Effects 2026 - ' + e.pathB },
        { pid: 40000, title: 'Adobe After Effects 2025 - D:\\p\\C.aep' }
      ];
      const r = await e.poll();
      check(r.action === 'multi-ae' && r.count === 2 && e.spawnCalls.length === 0 && e.getProbeCalls() === 0 &&
        /\[skip\] multi-ae count=2 pids=32164,40000 note=auto-revive-disabled-when-multiple-ae/.test(e.log()),
        'watcher 多开 AE 明确记 [skip] multi-ae 且不自动恢复', r);
    }

    // 5.10 modal dialog block (visible + hidden #32770), dismiss + continue
    {
      const e = makeWatcherEnv('dialog-confirm');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      let s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 模态对话框场景先 suspect', s.r2);
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e.clock.t += 4000;
      let r = await e.poll();
      check(r.action === 'blocked-by-dialog' && r.count === 1 && e.spawnCalls.length === 0 &&
        /\[blocked\] dialog pid=32164 count=1 windows=#32770:After Effects 错误 note=skip-inject-to-avoid-modal-alert/.test(e.log()),
        'watcher 探测到可见 #32770 时 blocked-by-dialog 不注入', { r, spawns: e.spawnCalls.length, log: e.log().slice(-260) });
      e.state.windowsExtra[0].visible = false;
      e.clock.t += 100;
      r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0,
        'watcher 隐藏的 #32770 也阻断（枚举全部顶层窗口不只看可见）', r);
      e.state.windowsExtra = [];
      e.clock.t += 6000;
      r = await e.poll();
      check(r.action === 'attempted' && e.spawnCalls.length === 1 && /\[dialog\] dismissed pid=32164/.test(e.log()),
        'watcher 对话框消失后日志 dismissed 并继续注入', { r, log: e.log().slice(-240) });
    }

    // 5.11 main window disabled (AE_CApplication IsWindowEnabled=false) blocks
    {
      const e = makeWatcherEnv('dialog-maindisabled');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 主窗禁用场景先 suspect', s.r2);
      e.state.mainEnabled = false;
      e.clock.t += 4000;
      const r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && /windows=main-disabled:/.test(e.log()),
        'watcher 主窗 enabled=false（模态等待态）时 blocked-by-dialog', e.log().slice(-220));
    }

    // 5.12 owned floating tool panel window is NOT treated as dialog
    {
      const e = makeWatcherEnv('floating-owned');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.state.windowsExtra = [{ hwnd: 300, cls: 'FloatingToolPanel', title: '我的浮动工具面板', owner: true, visible: true, enabled: true }];
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 浮动面板不误判场景先 suspect', s.r2);
      e.clock.t += 4000;
      const r = await e.poll();
      check(r.action === 'attempted' && e.spawnCalls.length === 1 && !/\[blocked\]/.test(e.log()),
        'watcher 不把 owned 带标题浮动工具窗当对话框（避免误判不注入）', { r, log: e.log().slice(-200) });
    }

    // 5.13 rejected -> long backoff -> unique tag attempt2 -> gave-up; reset on status-advanced
    {
      const e = makeWatcherEnv('rejected');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 }); // 不执行 launcher：无 [enter]
      let s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher rejected 场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      const tag1 = r.tag || '';
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 &&
        /^p32164-e1-a1-[0-9a-z]+$/.test(tag1),
        'watcher 第 1 次尝试生成含 pid/episode/attempt/time 的唯一 tag', { r });
      const launcherPath = path.join(e.userDataDir, 'ae-revive-launch.jsx');
      const launcherText = fs.readFileSync(launcherPath, 'utf8');
      check(launcherText.charCodeAt(0) === 0xFEFF && launcherText.indexOf(tag1) !== -1 &&
        launcherText.indexOf('__pstQnStatusExternalRevive') !== -1 && launcherText.indexOf('evalFile') === -1,
        'watcher 写出带 BOM 的启动脚本（唯一 tag、外部入口、无 evalFile）', launcherText.slice(0, 80));
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'verify-wait' && r.entered === false && e.spawnCalls.length === 1,
        'watcher 注入后 4s 仍在验证窗内不重复触发', r);
      e.clock.t += 21000; // sinceAttempt 25000 >= verifyMs 25000
      r = await e.poll();
      check(r.action === 'rejected' && r.attempt === 1 && e.spawnCalls.length === 1 &&
        /\[rejected\] attempt=1 pid=32164 waitedMs=25000 reason=launcher-not-entered tag=p32164-e1-a1-[0-9a-z]+ note=AE-likely-modal-wait-or-script-rejected/.test(e.log()),
        'watcher 验证窗 25s 无 [enter] 判 rejected 并进入长退避', e.log().slice(-280));
      e.clock.t += 30000;
      r = await e.poll();
      check(r.action === 'backoff-wait' && r.waitMs === 30000 && e.spawnCalls.length === 1,
        'watcher rejected 后 60s 退避未到不重试', r);
      e.clock.t += 30000;
      r = await e.poll();
      const tag2 = r.tag || '';
      check(r.action === 'attempted' && r.attempt === 2 && e.spawnCalls.length === 2 &&
        /^p32164-e1-a2-[0-9a-z]+$/.test(tag2) && tag2 !== tag1,
        'watcher 60s 退避结束后第 2 次尝试且 tag 唯一不同', { r, tag1, tag2 });
      e.clock.t += 25000;
      r = await e.poll();
      check(r.action === 'gave-up' && r.reason === 'rejected' && r.attempts === 2 && e.spawnCalls.length === 2 &&
        /\[gave-up\] reason=rejected pid=32164 attempts=2/.test(e.log()),
        'watcher 同 episode 达 maxAttempts=2 后 gave-up（不无限弹窗）', r);
      const probeAtGaveUp = e.getProbeCalls();
      e.clock.t += 60000;
      r = await e.poll();
      check(r.action === 'gave-up' && e.spawnCalls.length === 2 && e.getProbeCalls() === probeAtGaveUp,
        'watcher gave-up 后不因时间流逝重复注入/不反复拉起 PowerShell 探测（等待重置信号）', { r, probeAtGaveUp, probeNow: e.getProbeCalls() });
      // reset on status advanced (still title mismatch): resolved status-advanced
      e.writeStatus({ updatedAtMs: e.clock.t, filePath: e.pathA });
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'resolved' && r.reason === 'status-advanced' && e.watcher.getState().episode === null && e.spawnCalls.length === 2,
        'watcher gave-up 后状态文件推进可重置 episode（不永久卡死）', r);
    }

    // 5.14 status advanced with title matching (same-title recovery branch)
    {
      const e = makeWatcherEnv('statusadv-sametitle');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 同标题恢复场景先 suspect', s.r2);
      const epId = e.watcher.getState().episode.id;
      // status advances and now matches title project B -> healthy early branch resolves status-advanced
      e.writeStatus({ updatedAtMs: e.clock.t, filePath: e.pathB });
      e.clock.t += 3500;
      const r = await e.poll();
      check(r.action === 'resolved' && r.reason === 'status-advanced' && e.watcher.getState().episode === null && e.spawnCalls.length === 0,
        'watcher 状态推进（标题恢复一致场景）走 status-advanced 分支恢复', { r, epId });
    }

    // 5.15 title restored to status file project -> stable -> resolved title-restored
    {
      const e = makeWatcherEnv('title-restored');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 标题恢复场景先 suspect', s.r2);
      e.setTitleAep(e.titleA);
      e.clock.t += 20000;
      let r = await e.poll();
      check(r.action === 'title-restore-wait' && e.watcher.getState().episode !== null,
        'watcher 标题切回状态文件工程先等稳定（title-restore-wait）', r);
      e.clock.t += 20000;
      r = await e.poll();
      check(r.action === 'resolved' && r.reason === 'title-restored' && e.watcher.getState().episode === null && e.spawnCalls.length === 0,
        'watcher 标题恢复一致并稳定后 resolved title-restored', r);
    }

    // 5.16 title changed to another project resets episode; PID change resets episode
    {
      const e = makeWatcherEnv('reset-title');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 标题变化重置场景先 suspect', s.r2);
      e.setTitleAep(e.titleC);
      e.clock.t += 20000;
      let r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' &&
        /\[episode\] reset reason=title-changed old=.*V02_.* new=.*V03_/.test(e.log()),
        'watcher 标题工程名变化重置 episode（reason=title-changed）', { r, log: e.log().slice(-200) });

      const e2 = makeWatcherEnv('reset-pid');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 150000, filePath: e2.pathA });
      const s2 = await reachSuspect(e2);
      check(s2.r2.action === 'suspect', 'watcher PID 变化重置场景先 suspect', s2.r2);
      e2.setPid(40000, e2.clock.t - 300000);
      e2.clock.t += 20000;
      r = await e2.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' &&
        /\[episode\] reset reason=ae-pid-changed old=32164 new=40000/.test(e2.log()),
        'watcher AE PID 变化重置 episode（reason=ae-pid-changed）', { r, log: e2.log().slice(-200) });
    }

    // 5.17 late [enter] during backoff is recognized (entered-late)
    {
      const e = makeWatcherEnv('late-enter');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 迟到 enter 场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      const tag = r.tag || '';
      check(r.action === 'attempted' && r.attempt === 1 && tag.length > 0, 'watcher 迟到 enter 场景第 1 次尝试', r);
      e.clock.t += 25000;
      r = await e.poll();
      check(r.action === 'rejected' && e.watcher.getState().episode.phase === 'backoff',
        'watcher 无 enter 25s 后 rejected 进入 backoff', r);
      // [enter] appears late during backoff
      fs.appendFileSync(e.launcherLogPath, e.clock.t + ' [enter] tag=' + tag + ' appVersion=26.0x67 stateFn=1 reviveFn=1\n', 'utf8');
      e.clock.t += 5000;
      r = await e.poll();
      check(r.action === 'backoff-wait' && /\[launcher\] attempt=1 entered-late tag=/.test(e.log()) &&
        /afterMs=30000/.test(e.log()),
        'watcher backoff 期间读到迟到 [enter] 记 entered-late 并可随后状态推进恢复', { r, log: e.log().slice(-240) });
      e.writeStatus({ updatedAtMs: e.clock.t, filePath: e.pathA });
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'resolved' && r.reason === 'status-advanced', 'watcher 迟到 enter 后状态推进正常 resolved', r);
    }

    // 5.18 [enter] after log truncation/rotation (file size < old offset) is still read from 0
    {
      const e = makeWatcherEnv('chunk-truncate');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      writeFile(e.launcherLogPath, 'old-log-line-'.repeat(15)); // 195 chars > later enter line
      e.spawnRef.fn = (exe, launcher) => {
        const ltxt = fs.readFileSync(launcher, 'utf8');
        const m = /var TAG = "([^"]+)"/.exec(ltxt);
        const tag = m ? m[1] : '';
        fs.writeFileSync(e.launcherLogPath, '[enter] tag=' + tag + ' appVersion=26.0x67 stateFn=1 reviveFn=1\n', 'utf8');
        return { ok: true, pid: 8888 };
      };
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 日志截断场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 1, 'watcher 日志截断场景第 1 次尝试', r);
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'verify-wait' && r.entered === true && /\[launcher\] attempt=1 entered tag=/.test(e.log()),
        'watcher launcher 日志被截断（size<offset）时从 0 读取仍识别 [enter]', { r, log: e.log().slice(-200) });
    }

    // 5.19 dialog seen after attempt and dismissed -> retry after ~12s instead of 60s
    {
      const e = makeWatcherEnv('dialog-dismissed-retry');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 弹窗消失提前重试场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 1 && e.launcherStats.enterLines === 1,
        'watcher 弹窗重试场景第 1 次尝试 launcher 真进入', r);
      const tAttempt = e.clock.t;
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e.clock.t += 3500;
      await e.poll(); // probe cache may still be from confirm
      e.clock.t += 3500; // +7s since attempt: cache expired -> dialog seen
      r = await e.poll();
      const epDialog = e.watcher.getState().episode;
      check(r.action === 'blocked-by-dialog' && epDialog && epDialog.dialogSeenAfterAttempt === true && epDialog.dialogDismissedAt === 0,
        'watcher 注入后出现错误弹窗记录 dialogSeenAfterAttempt 并暂停', { r, ep: epDialog && { seen: epDialog.dialogSeenAfterAttempt, dismissedAt: epDialog.dialogDismissedAt } });
      // owner clicks OK: dialog disappears; wait probe cache to expire
      e.state.windowsExtra = [];
      e.clock.t = tAttempt + 14000;
      r = await e.poll();
      const epDismissed = e.watcher.getState().episode;
      check(/\[dialog\] dismissed pid=32164/.test(e.log()) && epDismissed && epDismissed.dialogDismissedAt === e.clock.t,
        'watcher 错误弹窗消失记录 dialog dismissed 时间', { r, dismissedAt: epDismissed && epDismissed.dialogDismissedAt, now: e.clock.t });
      // verifyMs expires with entered=true -> ineffective -> backoff (60s) but dismissedAt+12s is earlier
      e.clock.t = tAttempt + 28000;
      r = await e.poll();
      const epBackoff = e.watcher.getState().episode;
      check(r.action === 'ineffective' && epBackoff && epBackoff.phase === 'backoff' &&
        epBackoff.dialogSeenAfterAttempt === true && epBackoff.dialogDismissedAt === tAttempt + 14000 &&
        /\[ineffective\] attempt=1 .*entered=1/.test(e.log()),
        'watcher 验证窗到期 entered 但无效 → ineffective 进入退避并保留弹窗消失信号', { r, ep: epBackoff && { phase: epBackoff.phase, seen: epBackoff.dialogSeenAfterAttempt, dismissed: epBackoff.dialogDismissedAt } });
      e.clock.t = tAttempt + 31500; // > dismissedAt+12000 (26000), < retryAt (88000)
      r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 2 && e.spawnCalls.length === 2 &&
        /\[retry\] attempt-next=2 pid=32164 .*dialogDismissed=1/.test(e.log()),
        'watcher 错误弹窗出现又消失后提前重试（12s 而非 60s）', { r, calls: e.spawnCalls.length, log: e.log().slice(-200) });
    }

    // 5.20 spawn failure -> ineffective-spawn backoff -> gave-up (not mislabeled rejected)
    {
      const e = makeWatcherEnv('spawnfail');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.spawnRef.fn = () => ({ ok: false, error: 'spawn boom' });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher spawn 失败场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      check(r.action === 'spawn-failed' && r.attempt === 1 && r.error === 'spawn boom' &&
        /\[attempt\] no=1 spawn-failed err=spawn boom/.test(e.log()),
        'watcher spawn 失败记 spawn-failed 不抛异常', { r });
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'verify-wait' && e.watcher.getState().episode.spawnFailed === true,
        'watcher spawn 失败在验证窗内不重试', r);
      e.clock.t += 21000;
      r = await e.poll();
      check(r.action === 'spawn-failed-backoff' && /\[ineffective\] attempt=1 pid=32164 entered=0 spawnFailed=1 waitedMs=25000/.test(e.log()),
        'watcher spawn 失败按无效尝试处理（不误判 rejected/未进入）', { r, log: e.log().slice(-220) });
      e.clock.t += 60000;
      r = await e.poll();
      check(r.action === 'spawn-failed' && r.attempt === 2 && e.spawnCalls.length === 2,
        'watcher spawn 失败退避后第 2 次尝试', r);
      e.clock.t += 25000;
      r = await e.poll();
      check(r.action === 'gave-up' && r.reason === 'spawn-failed' && r.attempts === 2,
        'watcher spawn 连续失败达上限 gave-up reason=spawn-failed', r);
    }

    // 5.21 launcher log stat failure -> fail-closed no spawn
    {
      const e = makeWatcherEnv('logstat-fail');
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      // build a wrapper fs that fails statSync on the watcher launcher log with EACCES
      const baseFs = fs;
      let targetLog = '';
      const wrapperFs = Object.create(baseFs);
      wrapperFs.statSync = function (p, opts2) {
        if (targetLog && path.resolve(String(p || '')).toLowerCase() === path.resolve(targetLog).toLowerCase()) {
          const err = new Error('EACCES: permission denied, stat launcher log');
          err.code = 'EACCES';
          throw err;
        }
        return baseFs.statSync(p, opts2);
      };
      const e2 = makeWatcherEnv('logstat-fail2', { fs: wrapperFs });
      targetLog = e2.launcherLogPath;
      e2.writeStatus({ updatedAtMs: e2.clock.t - 150000, filePath: e2.pathA });
      const s = await reachSuspect(e2);
      check(s.r2.action === 'suspect', 'watcher launcher 日志 stat 失败场景先 suspect', s.r2);
      e2.clock.t += 4000;
      const r = await e2.poll();
      check(r.action === 'log-unavailable' && e2.spawnCalls.length === 0 &&
        /\[skip\] launcher-log-unavailable path=.* err=.*EACCES.* note=fail-closed/.test(e2.log()),
        'watcher launcher 日志 stat 失败（非 ENOENT）fail-closed 不注入', { r, log: e2.log().slice(-240) });
    }

    // 5.22 no status / no AE / start-stop timer wiring / getState
    {
      const e = makeWatcherEnv('noae');
      fs.unlinkSync(e.statusFile);
      e.clock.t += 100000;
      let r = await e.poll();
      check(r.action === 'no-status' && e.spawnCalls.length === 0, 'watcher 无状态文件时 no-status', r);
      e.writeStatus({ updatedAtMs: e.clock.t - 150000, filePath: e.pathA });
      e.procsRef.list = [];
      r = await e.poll();
      check(r.action === 'no-ae' && e.spawnCalls.length === 0, 'watcher AE 未运行时不注入', r);
    }
    {
      const intervals = [];
      const cleared = [];
      const logs = [];
      const w = aeRevive.createAeReviveWatcher({
        statusDir: path.join(TMP, 'empty-status'),
        userDataDir: path.join(TMP, 'empty-userdata'),
        launcherLogPath: path.join(TMP, 'empty-launcher.log'),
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
      w.stop();
      check(intervals.length === 1 && intervals[0].ms === aeRevive.DEFAULTS.pollMs && cleared.length === 1 &&
        logs.some(l => /\[start\].*injectMinStatusAgeMs=135000.*titleStableMs=12000.*processMinUptimeMs=45000.*verifyMs=25000.*rejectBackoffMs=60000.*maxAttempts=2/.test(l)) &&
        logs.some(l => /\[stop\]/.test(l)),
        'watcher start/stop 幂等、注册/清理轮询定时器并记录新阈值配置', { intervals: intervals.length, cleared: cleared.length, start: logs.find(l => /\[start\]/.test(l)) });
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
