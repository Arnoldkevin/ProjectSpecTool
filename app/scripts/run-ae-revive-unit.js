#!/usr/bin/env node
/*
 * RC45（第 3 轮复核后修订）unit/stub tests for app/ae-revive.js + generated AE revive launcher.
 *
 * - Pure Node: no Electron, no real AfterFX.exe launch, no real tasklist/powershell invocation,
 *   no real %APPDATA% / AE plugin dir / real project changes. All files live under a temp dir.
 * - Covers: GBK/OEM decoding with captured real tasklist bytes, extractTitleAep forms,
 *   probe normalize/fail-closed, main/dialog window criteria, status ownership (process StartTime),
 *   thresholds/loading timing (200s, worst heartbeat phase), title stability, residual status file,
 *   startup guards, TTL cleanup/mirror fallback without episode reset (R2-P2-1),
 *   R3-P2-1 age anchor under 180s TTL cleanup + old mirror (T0−120s): suspect/attempt1 not before
 *   T0+200s/+204s, mirror-only-no-anchor waits a full 200s from first observation,
 *   modal dialog block + dismissed early retry, rejected backoff/retry/max attempts/gave-up,
 *   late [enter], episode resets (incl. status-project-changed R3-P3-2), same-PID rolling attempt
 *   budget (R2-P3-4), multi-AE, AE_REVIVE_MODE=observe would-suspect/would-attempt (R2-P2-3),
 *   unknown AE_REVIVE_MODE warn (R3-P3-5), process-list failure vs no-ae and
 *   defaultListAeProcesses/defaultSpawnAe list-failure handling (R2-P3-2/P3-3), spawn-failed detail
 *   (R3-P3-4), IO failure backoff/exhaustion (R2-P3-5), launcher no-API/no-evalFile/visible/rotation,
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

  // R2-P3-10 / 编码覆写：生产用非 PST_ 前缀 AE_REVIVE_OEM_ENCODING（PST_ 旧名在真实环境会被当测试模式禁用）
  {
    const oldEnc = process.env.AE_REVIVE_OEM_ENCODING;
    let overrideWorked = false;
    let restoredWorked = false;
    try {
      process.env.AE_REVIVE_OEM_ENCODING = 'utf-8';
      const viaOverride = aeRevive.decodeOemBuffer(gbkBuf);
      overrideWorked = viaOverride.indexOf('玄策电力') === -1 && viaOverride.indexOf('\uFFFD') !== -1;
      delete process.env.AE_REVIVE_OEM_ENCODING;
      restoredWorked = aeRevive.decodeOemBuffer(gbkBuf).indexOf('玄策电力') !== -1;
    } finally {
      if (oldEnc === undefined) delete process.env.AE_REVIVE_OEM_ENCODING; else process.env.AE_REVIVE_OEM_ENCODING = oldEnc;
    }
    check(overrideWorked && restoredWorked, 'AE_REVIVE_OEM_ENCODING（非 PST_）可覆盖 OEM 解码；默认仍按 GBK 解码');
  }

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

  // DEFAULTS 阈值契约（第二轮复核：200s 门槛 / PID 滚动预算 / IO 失败上限）
  const D = aeRevive.DEFAULTS;
  check(D.detectMissMs === undefined &&
    D.injectMinStatusAgeMs === 200000 &&
    D.processMinUptimeMs >= 30000 && D.processMinUptimeMs <= 60000 &&
    D.titleStableMs >= 10000 && D.titleStableMs <= 15000 &&
    D.verifyMs >= 20000 && D.verifyMs <= 30000 &&
    D.rejectBackoffMs >= 45000 && D.rejectBackoffMs <= 90000 &&
    D.retryBackoffMs >= 45000 && D.retryBackoffMs <= 90000 &&
    D.dialogDismissBackoffMs >= 8000 && D.dialogDismissBackoffMs <= 20000 &&
    D.maxAttemptsPerEpisode >= 2 && D.maxAttemptsPerEpisode <= 3 &&
    D.maxAttemptsPerPidWindow === 4 && D.pidAttemptWindowMs === 600000 &&
    D.maxIoFailures === 2 && D.ioBackoffMs >= 5000 && D.ioBackoffMs <= 30000 &&
    D.observeMs === 15000 && D.processCheckAfterMs >= 60000 && D.processPollMs >= 20000 &&
    D.observeProcessPollMs >= 300000 && D.spawnExitTimeoutMs >= 4000 && D.spawnPostCheckMs >= 1000 &&
    D.logMaxBytes >= 1024,
    'DEFAULTS 阈值契约：状态年龄200s/标题稳定12s/验证25s/退避60s/弹窗消失12s/每episode最多2次/PID预算4次10分钟/IO失败2次', {
      injectMinStatusAgeMs: D.injectMinStatusAgeMs, titleStableMs: D.titleStableMs,
      verifyMs: D.verifyMs, rejectBackoffMs: D.rejectBackoffMs, maxAttemptsPerEpisode: D.maxAttemptsPerEpisode,
      maxAttemptsPerPidWindow: D.maxAttemptsPerPidWindow, pidAttemptWindowMs: D.pidAttemptWindowMs,
      maxIoFailures: D.maxIoFailures, ioBackoffMs: D.ioBackoffMs
    });

  // 200s 门槛最坏心跳相位推导（R2-P2-2）：x = T_open - T0 ∈ [0, 60s]；加载 L=133s
  // attempt 最早 = T0 + injectMin + confirmMs + poll 余量(≤0.5s) => T_open + (injectMin + confirmMs + 500) - 60000
  const worstAttemptOffsetMs = D.injectMinStatusAgeMs + D.confirmMs + 500 - 60000;
  check(worstAttemptOffsetMs === 144500 && worstAttemptOffsetMs > 133000 && worstAttemptOffsetMs > 140000,
    '200s 门槛在最坏心跳相位 x=60s 下最早 attempt 偏移 T_open+144.5s > 133s(且 >140s) 加载期', { worstAttemptOffsetMs });

  // shouldAutoStart / hasPstTestEnv
  check(aeRevive.shouldAutoStart({ PATH: 'x' }) === true, 'shouldAutoStart 正常环境启用');
  check(aeRevive.shouldAutoStart({ PST_USER_DATA: 'C:\\tmp' }) === false, 'shouldAutoStart 任意 PST_* 环境变量禁用');
  check(aeRevive.shouldAutoStart({ PST_AE_REVIVE_DISABLE: '1' }) === false, 'shouldAutoStart 显式禁用');
  check(aeRevive.hasPstTestEnv({ PATH: 'x' }) === false && aeRevive.hasPstTestEnv({ PST_X: '' }) === true, 'hasPstTestEnv 仅检测 PST_* 变量');

  // R2-P2-3 运行模式开关（非 PST_ 前缀；默认 active；observe 只记 would-*）
  check(aeRevive.REVIVE_MODE_ENV === 'AE_REVIVE_MODE' &&
    aeRevive.resolveReviveMode({ PATH: 'x' }) === 'active' &&
    aeRevive.resolveReviveMode({ AE_REVIVE_MODE: 'observe' }) === 'observe' &&
    aeRevive.resolveReviveMode({ AE_REVIVE_MODE: ' OBSERVE ' }) === 'observe' &&
    aeRevive.resolveReviveMode({ AE_REVIVE_MODE: 'active' }) === 'active' &&
    aeRevive.resolveReviveMode({ AE_REVIVE_MODE: 'bogus' }) === 'active' &&
    aeRevive.resolveReviveMode({ AE_REVIVE_MODE: 'observe' }, 'active') === 'active' &&
    aeRevive.shouldAutoStart({ AE_REVIVE_MODE: 'observe' }) === true,
    'R2-P2-3 AE_REVIVE_MODE=observe|active 开关：默认 active、非 PST_ 前缀不被测试门控误杀');

  // R2-P3-2 进程列表结果归一
  check(aeRevive.normalizeProcListResult([{ pid: 1 }]).ok === true && aeRevive.normalizeProcListResult([{ pid: 1 }]).procs.length === 1 &&
    aeRevive.normalizeProcListResult({ ok: true, procs: [] }).ok === true && aeRevive.normalizeProcListResult({ ok: true, procs: [] }).procs.length === 0 &&
    aeRevive.normalizeProcListResult(null).ok === false && aeRevive.normalizeProcListResult(undefined).ok === false &&
    aeRevive.normalizeProcListResult({ ok: false, error: 'tasklist:timeout' }).ok === false &&
    aeRevive.normalizeProcListResult({ ok: false, error: 'tasklist:timeout' }).error === 'tasklist:timeout' &&
    aeRevive.normalizeProcListResult({ foo: 1 }).ok === false,
    'R2-P3-2 normalizeProcListResult 区分确定无进程({ok:true,procs:[]})与失败(null/ok:false)');
}

/* 2b) defaultListAeProcesses 失败/超时不再吞成 []（R2-P3-2；注入假 execFile，不调用真实 tasklist） */
async function testDefaultListAeProcesses() {
  const fakeRun = (behavior) => new Promise((resolve) => {
    const execFileImpl = (file, args, opts2, cb) => { behavior(file, args, opts2, cb); };
    aeRevive.defaultListAeProcesses(1234, { execFileImpl }).then(resolve);
  });
  const gbkBuf = Buffer.from(REAL_TASKLIST_GBK_B64, 'base64');
  const rTimeout = await fakeRun((file, args, opts2, cb) => cb(Object.assign(new Error('timeout'), { killed: true, signal: 'SIGTERM' }), Buffer.alloc(0)));
  const rErr = await fakeRun((file, args, opts2, cb) => cb(Object.assign(new Error('spawn failed'), { code: 'ENOENT' }), Buffer.alloc(0)));
  const rNonzero = await fakeRun((file, args, opts2, cb) => cb(Object.assign(new Error('exit 1'), { code: 1 }), Buffer.from('ERROR: access denied while listing processes\r\n', 'utf8')));
  const rEmpty = await fakeRun((file, args, opts2, cb) => cb(null, Buffer.from('信息: 没有运行的任务匹配指定标准。\r\n', 'utf8')));
  let captured = null;
  const rOk = await fakeRun((file, args, opts2, cb) => { captured = { file, args, opts2 }; cb(null, gbkBuf); });
  const rThrow = await new Promise((resolve) => {
    aeRevive.defaultListAeProcesses(1234, { execFileImpl: () => { throw new Error('sync boom'); } }).then(resolve);
  });
  check(rTimeout.ok === false && /^tasklist:/.test(rTimeout.error) && rErr.ok === false && /^tasklist:/.test(rErr.error) &&
    rNonzero.ok === false && /^tasklist:/.test(rNonzero.error) && rNonzero.detail === 'ERROR: access denied while listing processes' &&
    rNonzero.detail.length <= 60 && rTimeout.detail === '' &&
    rThrow.ok === false && /^spawn:/.test(rThrow.error) &&
    rEmpty.ok === true && Array.isArray(rEmpty.procs) && rEmpty.procs.length === 0 &&
    rOk.ok === true && rOk.procs.length === 1 && rOk.procs[0].pid === 3444 &&
    captured.file === 'tasklist.exe' && captured.opts2.encoding === 'buffer' && captured.opts2.windowsHide === true &&
    captured.opts2.timeout === 1234 && captured.args.indexOf('/V') !== -1 && captured.args.indexOf('CSV') !== -1,
    'R2-P3-2 defaultListAeProcesses：超时/错误/同步抛错返回 ok:false，确定无进程返回 ok:true+procs=[]，GBK 原始字节正常解码', {
      rTimeout, rErr, rThrow, rEmpty, rOkCount: rOk.ok ? rOk.procs.length : -1
    });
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

  // 3.10 RC46 launcher 诊断：[enter]/[state]/[result] 摘要含 lastTick/lastWatchdog/watchdogAgeMs/gen/任务状态
  {
    const st = launcherState({
      tickAgeMs: 3000, gen: 'g7', instanceId: 'inst9', lastTickAt: 19000, lastWatchdogAt: 4500,
      nowMs: 22000, startedAt: 1000,
      tickRepeatOk: true, watchdogRepeatOk: false, taskState: 'tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2'
    });
    const env = makeLauncherEnv('rc46diag', { stateFn: () => Object.assign({}, st) });
    env.run(script);
    const log = env.logText();
    const lines = log.split(/\r?\n/);
    const enterLine = lines.find(l => /\[enter\]/.test(l)) || '';
    const stateLine = lines.find(l => /\[state\]/.test(l)) || '';
    const resultLine = lines.find(l => /\[result\]/.test(l)) || '';
    check(/gen=g7 instanceId=inst9 lastTickAt=19000 lastWatchdogAt=4500 watchdogAgeMs=17500 startedAt=1000 tickAgeMs=3000 busy=0 tickRepeatOk=1 wdRepeatOk=0 tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2/.test(enterLine) &&
      /lastTickAt=19000 lastWatchdogAt=4500 watchdogAgeMs=17500 tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2 tickRepeatOk=1/.test(stateLine) &&
      /mode=healthy-skip tickAgeMs=3000 gen=g7 instanceId=inst9 lastTickAt=19000 lastWatchdogAt=4500 watchdogAgeMs=17500 startedAt=1000 tickAgeMs=3000 busy=0 tickRepeatOk=1 wdRepeatOk=0 tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2/.test(resultLine),
      'RC46 launcher [enter]/[state]/[result] 摘要包含 lastTick/watchdog/gen/tickRepeatOk/wdRepeatOk/tasks 任务状态', { enterLine, stateLine, resultLine });
    check(!/\b(let|const)\s+[A-Za-z_$]/.test(script) && script.indexOf('=>') === -1,
      'RC46 launcher 脚本保持 ES3（无 let/const/箭头函数）');
    const envNoApi = makeLauncherEnv('rc46diag-noapi', { installStateFn: false, installReviveFn: false });
    envNoApi.run(script);
    check(/\[enter\].*stateFn=0 reviveFn=0 state=none/.test(envNoApi.logText()) &&
      /\[result\] mode=no-external-api state=none/.test(envNoApi.logText()),
      'RC46 launcher 旧 JSX 无 External API 时 [enter]/[result] 记 state=none', envNoApi.logText());
    const envFail = makeLauncherEnv('rc46diag-fail', { stateFn: () => null });
    envFail.run(script);
    check(/\[result\] mode=state-failed state=none/.test(envFail.logText()),
      'RC46 launcher state 失败时 [result] 记 state=none', envFail.logText());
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
  const listProcesses = () => {
    listCalls++;
    if (listCalls === 1 && cfg.beforeThrow) return Promise.reject(new Error(cfg.beforeThrow));
    if (listCalls === 2 && cfg.afterThrow) return Promise.reject(new Error(cfg.afterThrow));
    const val = listCalls === 1 ? (cfg.before === undefined ? [] : cfg.before) : (cfg.after === undefined ? [] : cfg.after);
    return Promise.resolve(val);
  };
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
  // R2-P3-2: before-list failure ({ok:false}) / reject -> fail closed, no spawn, not treated as empty list
  {
    const c = runDefaultSpawnCase({ before: { ok: false, error: 'tasklist:SIGTERM' }, after: [] });
    await tick();
    const r = await c.p;
    check(r.ok === false && r.error === 'list-failed' && r.phase === 'before-list' &&
      String(r.detail || '').indexOf('tasklist:SIGTERM') !== -1 && c.calls.length === 0 && c.listCalls() === 1,
      'R2-P3-2 defaultSpawnAe before-list 返回 ok:false 时 fail-closed list-failed 且不 spawn', { r, calls: c.calls.length, listCalls: c.listCalls() });
  }
  {
    const c = runDefaultSpawnCase({ beforeThrow: 'tasklist boom', after: [] });
    await tick();
    const r = await c.p;
    check(r.ok === false && r.error === 'list-failed' && r.phase === 'before-list' &&
      String(r.detail || '').indexOf('tasklist boom') !== -1 && c.calls.length === 0,
      'R2-P3-2 defaultSpawnAe before-list reject 时 fail-closed list-failed 且不 spawn', r);
  }
  // R2-P3-2: after-list failure -> postcheck-list-failed (not new-ae-process)
  {
    const c = runDefaultSpawnCase({ before: { ok: true, procs: [{ pid: 100 }] }, after: { ok: false, error: 'tasklist:timeout' } });
    await tick();
    c.getChild().emit('exit', 0, null);
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === false && r.error === 'postcheck-list-failed' && r.phase === 'postcheck' &&
      String(r.detail || '').indexOf('tasklist:timeout') !== -1,
      'R2-P3-2 defaultSpawnAe 复查列表失败返回 postcheck-list-failed（不误报 new-ae-process）', r);
  }
  // object form {ok:true, procs} from defaultListAeProcesses works end-to-end
  {
    const c = runDefaultSpawnCase({ before: { ok: true, procs: [{ pid: 100 }] }, after: { ok: true, procs: [{ pid: 100 }] } });
    await tick();
    c.getChild().emit('exit', 0, null);
    await tick();
    c.runNextTimer(1500);
    const r = await c.p;
    check(r.ok === true && r.code === 0, 'defaultSpawnAe 兼容默认实现 {ok:true,procs} 对象返回（before/after 正常）', r);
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
    mainHung: false,
    mainLastActivePopup: 0,
    procHung: false,
    fg: null,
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
      startMs: state.startMs, mainHwnd: 100,
      hung: !!state.procHung,
      cpuSec: state.cpuSec === undefined ? 1.5 : state.cpuSec,
      workingSetBytes: state.workingSetBytes === undefined ? 256 * 1048576 : state.workingSetBytes
    }];
    const windows = [];
    if (state.mainPresent) {
      windows.push({
        hwnd: 100, pid: state.pid, cls: 'AE_CApplication_26.0', title: mainTitle,
        owner: false, visible: state.mainVisible, enabled: state.mainEnabled,
        hung: !!state.mainHung, lastActivePopup: Number(state.mainLastActivePopup) || 0
      });
    }
    for (const w of state.windowsExtra) windows.push(Object.assign({}, w, { pid: w.pid === undefined ? state.pid : w.pid }));
    const out = { ok: true, procs, windows };
    if (state.fg) out.fg = Object.assign({}, state.fg);
    return out;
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
  const listFnRef = { fn: null };
  const watcher = aeRevive.createAeReviveWatcher({
    statusDir,
    userDataDir,
    launcherLogPath,
    env: o.env,
    mode: o.mode,
    now: () => clock.t,
    fs: o.fs || fs,
    listAeProcesses: () => {
      procsRef.calls += 1;
      if (listFnRef.fn) return Promise.resolve().then(() => listFnRef.fn());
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
    options: o.options || {},
    testHooks: o.testHooks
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
    writeMirror(obj) {
      const data = Object.assign({
        host: 'ae', filePath: pathA, unsaved: false, instanceId: 'inst1', updatedAtMs: clock.t
      }, obj || {});
      writeFile(path.join(statusDir, 'current_engineering_ae.json'), JSON.stringify(data));
    },
    removeInstance() { try { fs.unlinkSync(statusFile); } catch (eRm) {} },
    setListFn(fn) { listFnRef.fn = fn; },
    clearListFn() { listFnRef.fn = null; },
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
  const age = o.statusAgeMs === undefined ? 210000 : o.statusAgeMs;
  e.writeStatus({ updatedAtMs: e.clock.t - age, filePath: o.statusPath || e.pathA });
  const r1 = await e.poll(); // first stale sample: title not stable yet
  e.clock.t += 20000;
  const r2 = await e.poll(); // second sample, >= 12s stable -> suspect
  return { r1, r2 };
}

(async () => {
  try {
    await testDefaultListAeProcesses();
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

    // 5.2b R2-P3-0 功能边界：心跳过期（含 >=200s 门槛）但标题与状态文件一致 → 只记日志 observe，绝不自动注入
    {
      const e = makeWatcherEnv('stale-title-match');
      e.setTitlePath(e.pathA);
      e.writeStatus({ updatedAtMs: e.clock.t - 260000, filePath: e.pathA });
      let r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.getProbeCalls() === 1 &&
        /\[observe\] pid=32164 titleMismatch=0 statusAgeMs=260000 statusFile=current_engineering_ae\.inst1\.json titleAep=.*V01_凯文\.aep note=stale-heartbeat-title-match-log-only/.test(e.log()),
        'watcher 心跳过期 260s（>200s 门槛）但标题与状态文件一致只记日志 observe（同工程失联不自动恢复；R2-1 起首轮仅 1 次节流只读预检探测）', { r, probes: e.getProbeCalls(), log: e.log().slice(-240) });
      e.clock.t += 3500;
      r = await e.poll();
      const matchLogs = (e.log().match(/stale-heartbeat-title-match-log-only/g) || []).length;
      check(r.action === 'observe' && e.spawnCalls.length === 0 && matchLogs === 1,
        'watcher stale+标题一致日志只记一次且持续不注入', { r, matchLogs });
      // 持续 5 分钟（超过 200s 门槛）仍不注入
      for (let i = 0; i < 85; i++) { e.clock.t += 3500; await e.poll(); }
      const probes300 = e.getProbeCalls();
      check(e.spawnCalls.length === 0 && probes300 >= 30 && probes300 <= 50 && e.watcher.getState().episode === null,
        '标题一致失联面板 300s 内 0 次注入/0 episode；只读预检探测受节流约束（约每 7s 一次，实测 ' + probes300 + ' 次 <=50，R2-1/R2-7）', { spawns: e.spawnCalls.length, probes: probes300 });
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

    // 5.4 R2-P2-2 4K 加载时序（门槛 200s，从最后心跳起算）：最坏相位 x=60s、L=133s 下加载结束于 T0+193s，attempt 最早 T0+204s
    {
      const e = makeWatcherEnv('loading');
      const T0 = e.clock.t - 70000;
      e.writeStatus({ updatedAtMs: T0, filePath: e.pathA }); // age 70s
      let r = await e.poll();
      check(r.action === 'healthy' && e.spawnCalls.length === 0, '加载期 70s（<75s 健康区）不注入', r);
      e.clock.t += 10000; // age 80s
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null, '加载期 80s 不注入', r);
      e.clock.t += 20000; // age 100s
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null, '加载期 100s（标题已稳定）不注入', r);
      e.clock.t += 33000; // age 133s
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null, '加载期 133s（<200s）即使标题不一致+稳定也不注入', { r, episode: e.watcher.getState().episode });
      e.clock.t += 62000; // age 195s（加载期结束后、门槛前）
      r = await e.poll();
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null &&
        e.getProbeCalls() === 1 && e.watcher.getState().ageAnchor && e.watcher.getState().ageAnchor.anchorAtMs === T0 &&
        e.watcher.getState().ageAnchor.lastInstanceUpdatedAtMs === T0,
        '加载期后 195s（135–195s 区间）仍不注入，保持 observe（仅 1 次只读锚点探测，锚点=T0）', { r, episode: e.watcher.getState().episode, probeCalls: e.getProbeCalls(), anchor: e.watcher.getState().ageAnchor });
      check((e.clock.t - T0) === 195000, '加载时序时钟到 T0+195s');
      e.clock.t += 5000; // age 200s
      r = await e.poll();
      check(r.action === 'suspect' && !!e.watcher.getState().episode && e.spawnCalls.length === 0,
        '状态年龄到 200s（>=3 个 60s 心跳周期+余量）且标题稳定才进入 suspect', r);
      e.clock.t += 4000; // age 204s
      r = await e.poll();
      const attemptAgeMs = e.clock.t - T0;
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 && attemptAgeMs === 204000 &&
        attemptAgeMs > 193000 && (attemptAgeMs - 60000) === 144000,
        'suspect 确认窗 4s 后第一次注入：T0+204s = T_open(60s)+144s > 加载结束 T_open+133s（T0+193s）', { r, attemptAgeMs });
    }

    // 5.5 title stability required / flapping titles never inject
    {
      const e = makeWatcherEnv('flap');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.state.probeMode = 'null';
      let r = await e.poll();
      check(r.action === 'probe-failed' && e.spawnCalls.length === 0 && /\[probe\] failed pid=32164/.test(e.log()),
        'watcher 探测返回 null 时 probe-failed（fail-closed 不注入）', r);
      const e2 = makeWatcherEnv('probefail2');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      e2.state.probeMode = 'not-ok';
      r = await e2.poll();
      check(r.action === 'probe-failed' && e2.spawnCalls.length === 0, 'watcher 探测 ok=false 时 probe-failed（fail-closed）', r);
    }

    // 5.7 stray residual status file (process started after file was written) -> stale-orphan only
    {
      const e = makeWatcherEnv('orphan', { procUptimeMs: 60000 }); // process started 60s ago
      e.writeStatus({ updatedAtMs: e.clock.t - 250000, filePath: e.pathA }); // file from previous run, 250s old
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
      e1.writeStatus({ updatedAtMs: e1.clock.t - 210000, filePath: e1.pathA });
      e1.state.mainPresent = false;
      let r = await e1.poll();
      check(r.action === 'no-main-window' && e1.spawnCalls.length === 0 && /\[skip\] no-main-window pid=32164/.test(e1.log()),
        'watcher AE 主窗类 AE_CApplication_* 未出现时只观察 no-main-window', r);

      const e2 = makeWatcherEnv('guard-novisible');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      e2.state.mainVisible = false;
      r = await e2.poll();
      check(r.action === 'main-not-visible' && e2.spawnCalls.length === 0 && /\[skip\] main-not-visible pid=32164/.test(e2.log()),
        'watcher AE 主窗不可见时 main-not-visible 不注入', r);

      const e3 = makeWatcherEnv('guard-notitle');
      e3.writeStatus({ updatedAtMs: e3.clock.t - 210000, filePath: e3.pathA });
      e3.state.mainTitle = '';
      r = await e3.poll();
      check(r.action === 'no-title' && e3.spawnCalls.length === 0 && /\[skip\] no-title pid=32164/.test(e3.log()),
        'watcher AE 主窗标题为空时 no-title 只观察（不拿进程标题兜底）', r);

      const e4 = makeWatcherEnv('guard-nostart');
      e4.writeStatus({ updatedAtMs: e4.clock.t - 210000, filePath: e4.pathA });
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
      e6.writeStatus({ updatedAtMs: e6.clock.t - 210000, filePath: e6.pathA });
      e6.state.exePath = 'C:\\Other\\not-ae.exe';
      r = await e6.poll();
      check(r.action === 'bad-exe' && e6.spawnCalls.length === 0 && /\[skip\] bad-exe pid=32164 path=not-ae\.exe/.test(e6.log()) &&
        e6.log().indexOf('Other') === -1 && e6.log().indexOf('C:\\') === -1,
        'watcher 探测到的可执行文件不是 AfterFX.exe 时 bad-exe 不注入（R2-2：日志 path 只写 basename）', { r, log: e6.log().slice(-200) });

      const e7 = makeWatcherEnv('guard-notresp');
      e7.writeStatus({ updatedAtMs: e7.clock.t - 210000, filePath: e7.pathA });
      e7.state.responding = false;
      r = await e7.poll();
      check(r.action === 'not-responding' && e7.spawnCalls.length === 0 && /\[probe\] not-responding pid=32164 .*note=wait-do-not-inject/.test(e7.log()),
        'watcher AE Responding=false 时 not-responding 等待不注入', r);
    }

    // 5.9 multi-AE logs explicit [skip] multi-ae
    {
      const e = makeWatcherEnv('multi');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 标题变化重置场景先 suspect', s.r2);
      e.setTitleAep(e.titleC);
      e.clock.t += 20000;
      let r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' &&
        /\[episode\] reset reason=title-changed old=.*V02_.* new=.*V03_/.test(e.log()),
        'watcher 标题工程名变化重置 episode（reason=title-changed）', { r, log: e.log().slice(-200) });

      const e2 = makeWatcherEnv('reset-pid');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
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
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.spawnRef.fn = () => ({ ok: false, error: 'spawn boom', detail: 'tasklist:SIGTERM' });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher spawn 失败场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      check(r.action === 'spawn-failed' && r.attempt === 1 && r.error === 'spawn boom' &&
        /\[attempt\] no=1 spawn-failed err=spawn boom detail=tasklist:SIGTERM/.test(e.log()),
        'watcher spawn 失败记 spawn-failed 不抛异常（R3-P3-4 日志带 detail=）', { r, log: e.log().slice(-240) });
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

    // 5.21 R2-P3-5 launcher log stat failure -> fail-closed, counted backoff (not every poll) -> exhausted
    {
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
      const e2 = makeWatcherEnv('logstat-fail', { fs: wrapperFs });
      targetLog = e2.launcherLogPath;
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      const s = await reachSuspect(e2);
      check(s.r2.action === 'suspect', 'watcher launcher 日志 stat 失败场景先 suspect', s.r2);
      e2.clock.t += 4000;
      let r = await e2.poll();
      const epAfterIo1 = e2.watcher.getState().episode;
      check(r.action === 'log-unavailable' && r.ioFailures === 1 && r.backoffMs === 15000 &&
        e2.spawnCalls.length === 0 && epAfterIo1 && epAfterIo1.phase === 'backoff' && epAfterIo1.ioFailures === 1 &&
        /\[skip\] launcher-log-unavailable path=.* err=.*EACCES.* ioFailures=1 backoffMs=15000 note=fail-closed-backoff/.test(e2.log()),
        'R2-P3-5 launcher 日志 stat 失败（非 ENOENT）fail-closed 不注入，ioFailures=1 进入 15s 退避', { r, ep: epAfterIo1 && { phase: epAfterIo1.phase, ioFailures: epAfterIo1.ioFailures }, log: e2.log().slice(-260) });
      e2.clock.t += 3500;
      r = await e2.poll();
      const ioLogs1 = (e2.log().match(/launcher-log-unavailable/g) || []).length;
      check(r.action === 'backoff-wait' && ioLogs1 === 1 && e2.spawnCalls.length === 0,
        'R2-P3-5 日志失败退避期间不再每 poll 重试/刷日志', { r, ioLogs1 });
      e2.clock.t += 11500; // 距首次失败 15s
      r = await e2.poll();
      const epAfterIo2 = e2.watcher.getState().episode;
      check(r.action === 'gave-up' && r.reason === 'log-unavailable' && e2.spawnCalls.length === 0 &&
        epAfterIo2 && epAfterIo2.phase === 'exhausted' && epAfterIo2.giveUpReason === 'log-unavailable' && epAfterIo2.ioFailures === 2 &&
        /ioFailures=2 note=fail-closed; exhausted-after-max-io-failures/.test(e2.log()) &&
        /\[gave-up\] reason=log-unavailable pid=32164 attempts=0 ioFailures=2/.test(e2.log()),
        'R2-P3-5 日志 stat 连续失败 2 次后 exhausted（不无限重试）', { r, ep: epAfterIo2 && { phase: epAfterIo2.phase, ioFailures: epAfterIo2.ioFailures } });
      const ioLogs2 = (e2.log().match(/launcher-log-unavailable/g) || []).length;
      const probesAtIoGiveUp = e2.getProbeCalls();
      for (let i = 0; i < 10; i++) { e2.clock.t += 3500; await e2.poll(); }
      const ioLogs3 = (e2.log().match(/launcher-log-unavailable/g) || []).length;
      check(ioLogs3 === ioLogs2 && ioLogs2 === 2 && e2.spawnCalls.length === 0 && e2.getProbeCalls() === probesAtIoGiveUp,
        'R2-P3-5 exhausted 后不再重试日志失败/不反复拉起探测', { ioLogs2, ioLogs3, spawns: e2.spawnCalls.length });
    }

    // 5.21b R2-P3-5 写 launcher 失败 -> 计数退避 -> exhausted
    {
      const baseFs = fs;
      let targetLauncher = '';
      const wrapperFs = Object.create(baseFs);
      wrapperFs.writeFileSync = function (p, data, enc) {
        if (targetLauncher && path.resolve(String(p || '')).toLowerCase() === path.resolve(targetLauncher).toLowerCase()) {
          const err = new Error('EACCES: permission denied, write launcher');
          err.code = 'EACCES';
          throw err;
        }
        return baseFs.writeFileSync(p, data, enc);
      };
      const e = makeWatcherEnv('write-fail', { fs: wrapperFs });
      targetLauncher = path.join(e.userDataDir, 'ae-revive-launch.jsx');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'watcher 写 launcher 失败场景先 suspect', s.r2);
      e.clock.t += 4000;
      let r = await e.poll();
      const wf1 = e.watcher.getState().episode;
      check(r.action === 'write-failed' && r.ioFailures === 1 && r.backoffMs === 15000 &&
        e.spawnCalls.length === 0 && wf1 && wf1.phase === 'backoff' && wf1.ioFailures === 1 &&
        /\[skip\] write-launcher-err=.*EACCES.* ioFailures=1 backoffMs=15000 note=fail-closed-backoff/.test(e.log()) &&
        !fs.existsSync(targetLauncher),
        'R2-P3-5 写 launcher 失败（EACCES）计数退避、不 spawn、不每 poll 重试', { r, ep: wf1 && { phase: wf1.phase, ioFailures: wf1.ioFailures }, log: e.log().slice(-260) });
      e.clock.t += 3500;
      r = await e.poll();
      const wfLogs1 = (e.log().match(/write-launcher-err/g) || []).length;
      check(r.action === 'backoff-wait' && wfLogs1 === 1 && e.spawnCalls.length === 0,
        'R2-P3-5 写失败退避期间不重复写/不刷日志', { r, wfLogs1 });
      e.clock.t += 11500;
      r = await e.poll();
      check(r.action === 'gave-up' && r.reason === 'write-failed' && e.spawnCalls.length === 0 &&
        /\[gave-up\] reason=write-failed pid=32164 attempts=0 ioFailures=2/.test(e.log()),
        'R2-P3-5 写 launcher 连续失败 2 次后 exhausted', { r, log: e.log().slice(-240) });
      e.clock.t += 60000;
      r = await e.poll();
      check(r.action === 'gave-up' && (e.log().match(/write-launcher-err/g) || []).length === 2 && e.spawnCalls.length === 0,
        'R2-P3-5 写失败 exhausted 后不再重试', { r, spawns: e.spawnCalls.length });
    }

    // 5.22 no status / no AE / start-stop timer wiring / getState
    {
      const e = makeWatcherEnv('noae');
      fs.unlinkSync(e.statusFile);
      e.clock.t += 100000;
      let r = await e.poll();
      check(r.action === 'no-status' && e.spawnCalls.length === 0, 'watcher 无状态文件时 no-status', r);
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.procsRef.list = [];
      r = await e.poll();
      check(r.action === 'no-ae' && e.spawnCalls.length === 0, 'watcher AE 未运行时不注入', r);
    }
    // 5.23 R2-P2-1 桌面端 180s TTL 删除实例状态文件后落回同工程镜像：不重置 episode、总 attempt<=2、第二次 >= lastAttemptAt+60s
    {
      const e = makeWatcherEnv('ttl-mirror');
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 }); // 不执行 launcher：无 [enter]
      const T0 = e.clock.t;
      e.writeStatus({ updatedAtMs: T0, filePath: e.pathA });        // 实例文件（最后心跳 T0）
      e.writeMirror({ updatedAtMs: T0 - 1000, filePath: e.pathA }); // 旧固定名镜像（同工程，早 1s，确定性选中实例文件）
      e.clock.t = T0 + 190000; // age 190s < 200s
      let r = await e.poll();
      check(r.action === 'observe' && e.watcher.getState().episode === null && e.spawnCalls.length === 0,
        'TTL 场景：状态年龄 190s（<200s 门槛）先 observe 不注入', r);
      e.clock.t = T0 + 212000; // age 212s，第二次 stale 进程采样（>=20s）标题稳定 >=12s
      r = await e.poll();
      const epCreated = e.watcher.getState().episode;
      check(r.action === 'suspect' && epCreated && epCreated.id === 1 && epCreated.statusFile === 'current_engineering_ae.inst1.json' &&
        epCreated.attempts === 0 && e.spawnCalls.length === 0,
        'TTL 场景：200s 后创建 episode#1（引用实例状态文件）', { r, ep: epCreated && { id: epCreated.id, statusFile: epCreated.statusFile } });
      e.clock.t += 4000; // age 216s
      r = await e.poll();
      const lastAttempt1 = e.clock.t;
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 && e.watcher.getState().episode.id === 1,
        'TTL 场景：attempt1 使用实例状态文件', r);
      // 模拟桌面端 open-engineering-status.js TTL(180s) 清理：删除实例文件，仅保留同工程镜像（effectiveAtMs T0-1000 <= baseline T0）
      e.removeInstance();
      e.clock.t += 3500;
      r = await e.poll();
      const epAfterMirror = e.watcher.getState().episode;
      check(epAfterMirror && epAfterMirror.id === 1 && epAfterMirror.statusFile === 'current_engineering_ae.json' &&
        epAfterMirror.attempts === 1 && epAfterMirror.phase === 'awaiting' &&
        /\[episode\] status-file-switched episode=1 from=current_engineering_ae\.inst1\.json to=current_engineering_ae\.json .*note=same-project-keep-episode/.test(e.log()) &&
        !/\[episode\] reset/.test(e.log()) && !/episode-key-changed/.test(e.log()),
        'R2-P2-1 TTL 清理/镜像回落：仅切换状态文件引用，不重置 episode（无 reset/episode-key-changed）', {
          r, ep: epAfterMirror && { id: epAfterMirror.id, statusFile: epAfterMirror.statusFile, attempts: epAfterMirror.attempts, phase: epAfterMirror.phase },
          log: e.log().slice(-320)
        });
      // 验证窗 25s 到期 → rejected → 60s 退避（此时仍只有 1 次注入）
      e.clock.t = lastAttempt1 + 25000;
      r = await e.poll();
      check(r.action === 'rejected' && r.attempt === 1 && e.spawnCalls.length === 1 && e.watcher.getState().episode.id === 1,
        'TTL 场景：attempt1 25s 无 [enter] rejected（同一 episode）', r);
      e.clock.t = lastAttempt1 + 60000; // 距 attempt1 60s：rejected(+25s) 后 60s 退避未到（需 +85s）
      r = await e.poll();
      check(r.action === 'backoff-wait' && e.spawnCalls.length === 1,
        'TTL 场景：rejected 后 60s 退避未到（attempt1+60s 时仍不重试；旧 bug 会在 +45.5s 附近重置重试）', r);
      e.clock.t = lastAttempt1 + 85000;
      r = await e.poll();
      const lastAttempt2 = e.clock.t;
      const epAt2 = e.watcher.getState().episode;
      check(r.action === 'attempted' && r.attempt === 2 && e.spawnCalls.length === 2 && epAt2 && epAt2.id === 1 &&
        (lastAttempt2 - lastAttempt1) === 85000 && (lastAttempt2 - lastAttempt1) >= 60000,
        'TTL 场景：attempt2 仍在 episode#1 且距 attempt1 85s（>=60s 退避；总计 <=2 次）', { r, gapMs: lastAttempt2 - lastAttempt1, id: epAt2 && epAt2.id });
      e.clock.t = lastAttempt2 + 25000;
      r = await e.poll();
      check(r.action === 'gave-up' && r.reason === 'rejected' && r.attempts === 2 && e.spawnCalls.length === 2,
        'TTL 场景：同 episode 达 maxAttempts=2 后 gave-up，总计仅 2 次注入', { r, spawns: e.spawnCalls.length });
      for (let i = 0; i < 80; i++) { e.clock.t += 3500; await e.poll(); }
      check(e.spawnCalls.length === 2 && e.watcher.getState().episode && e.watcher.getState().episode.phase === 'exhausted',
        'TTL 场景：gave-up 后 5 分钟无第 3 次注入（镜像仍在盘上）', { spawns: e.spawnCalls.length });
    }

    // 5.23b R3-P2-1 默认生产路径（TTL 180s 删除实例文件 + 旧镜像 T_sw=T0−120s）：锚点以 T0 计，
    // suspect 不早于 T0+200s（约 T0+203s）、attempt1 不早于 T0+204s（而非 T0+189s）；最坏相位 T_open=T0−60s 时 attempt1 ≥ T_open+144s > 133s
    {
      const e = makeWatcherEnv('ttl-anchor-default');
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 }); // 不执行 launcher：无 [enter] → rejected
      const T0 = e.clock.t;
      const SW = T0 - 120000;
      e.writeStatus({ updatedAtMs: T0, filePath: e.pathA });        // 实例文件（最后心跳 T0）
      e.writeMirror({ updatedAtMs: SW, filePath: e.pathA });        // 旧固定名镜像（最后一次语义写 T_sw = T0−120s）
      let instanceRemoved = false;
      let firstSuspectAt = 0;
      let epAtSuspect = null;
      const attemptTimes = [];
      const tryTtl = () => {
        if (!instanceRemoved && (e.clock.t - T0) > 180000) { e.removeInstance(); instanceRemoved = true; }
      };
      for (let i = 0; i < 120; i++) {
        e.clock.t += 3500;
        tryTtl();
        const r = await e.poll();
        if (!firstSuspectAt && r.action === 'suspect') { firstSuspectAt = e.clock.t; epAtSuspect = e.watcher.getState().episode; }
        if (r.action === 'attempted') attemptTimes.push({ at: e.clock.t, attempt: r.attempt, id: e.watcher.getState().episode && e.watcher.getState().episode.id });
        if (attemptTimes.length >= 2 && e.watcher.getState().episode && e.watcher.getState().episode.phase === 'exhausted') break;
      }
      const resets = (e.log().match(/\[episode\] reset/g) || []).length;
      const gap = attemptTimes.length >= 2 ? attemptTimes[1].at - attemptTimes[0].at : -1;
      const epFinal = e.watcher.getState().episode;
      check(instanceRemoved === true && !fs.existsSync(e.statusFile) && fs.existsSync(path.join(e.statusDir, 'current_engineering_ae.json')),
        'R3-P2-1 TTL 模拟：T0+180s 后实例文件被删除、仅剩旧镜像', { instanceRemoved });
      check(firstSuspectAt > 0 && (firstSuspectAt - T0) === 203000 &&
        epAtSuspect && epAtSuspect.baselineEffectiveAtMs === T0 && epAtSuspect.statusFile === 'current_engineering_ae.json',
        'R3-P2-1 镜像回落按锚点 T0 计龄：suspect 不早于 T0+200s（约 T0+203s，而非 T0+182s），baseline=锚点 T0 而非旧镜像 T_sw', { firstSuspectAt, delta: firstSuspectAt - T0, ep: epAtSuspect && { baseline: epAtSuspect.baselineEffectiveAtMs, file: epAtSuspect.statusFile } });
      check(attemptTimes.length === 2 && (attemptTimes[0].at - T0) === 210000 &&
        (attemptTimes[0].at - T0) - 60000 >= 144000 && (attemptTimes[0].at - T0) - 60000 - T0 > 133000 - T0,
        'R3-P2-1 attempt1 不早于 T0+204s；最坏相位 T_open=T0−60s 时 attempt1 = T_open+(attempt1−T0−60)s ≥ T_open+144s > 133s 加载', { attemptTimes, delta: attemptTimes.length ? attemptTimes[0].at - T0 : -1, T0 });
      check(gap >= 60000 && attemptTimes.length === 2 && gap === 91000 && attemptTimes[0].attempt === 1 && attemptTimes[1].attempt === 2 &&
        attemptTimes[0].id === 1 && attemptTimes[1].id === 1 &&
        resets === 0 && e.spawnCalls.length === 2 && epFinal && epFinal.phase === 'exhausted' && epFinal.giveUpReason === 'rejected',
        'R3-P2-1 默认 TTL 路径：总 attempts=2、episode 恒为 #1、无重置、attempt2 间隔 ≥60s、gave-up', { attemptTimes, gap, resets, spawns: e.spawnCalls.length, epFinal: epFinal && { id: epFinal.id, phase: epFinal.phase, attempts: epFinal.attempts, reason: epFinal.giveUpReason } });
    }

    // 5.29 R3-P2-1 首次只有旧镜像、无实例文件锚点：不信任旧镜像时间戳，锚点=首次观察时刻，至少满 200s 才 suspect
    {
      const e = makeWatcherEnv('mirror-only-anchor');
      e.removeInstance();
      const firstObs = e.clock.t;
      e.writeMirror({ updatedAtMs: firstObs - 220000, filePath: e.pathA }); // 旧镜像年龄 220s（>200s），若直接信任会立刻 strongAge
      let r = await e.poll();
      const a0 = e.watcher.getState().ageAnchor;
      check(r.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null &&
        /\[observe\] mirror-only-no-anchor pid=32164 startMs=\d+ statusFile=current_engineering_ae\.json mirrorUpdatedAtMs=\d+ anchorAtMs=\d+ note=wait-full-threshold/.test(e.log()) &&
        a0 && a0.mirrorOnly === true && a0.anchorAtMs === firstObs && a0.lastInstanceUpdatedAtMs === 0 && e.getProbeCalls() === 1,
        'R3-P2-1 首次只有旧镜像无实例锚点：锚点初始化为首次观察时刻 now，记 mirror-only-no-anchor（不立刻 suspect）', { r, anchor: a0, probes: e.getProbeCalls(), log: e.log().slice(-280) });
      let firstSuspectAt = 0;
      let firstAttemptAt = 0;
      let epAt = null;
      for (let i = 0; i < 70; i++) {
        e.clock.t += 3500;
        r = await e.poll();
        if (r.action === 'attempted') { firstAttemptAt = e.clock.t; break; }
        if (r.action === 'suspect') { firstSuspectAt = e.clock.t; epAt = e.watcher.getState().episode; break; }
      }
      check(firstSuspectAt > 0 && firstAttemptAt === 0 && (firstSuspectAt - firstObs) === 203000 &&
        e.spawnCalls.length === 0 &&
        epAt && epAt.baselineEffectiveAtMs === firstObs,
        'R3-P2-1 无实例锚点首次仅旧镜像：从首次观察起满 200s 后（约 +203s）才 suspect，不提前注入', { firstObs, firstSuspectAt, delta: firstSuspectAt - firstObs, spawns: e.spawnCalls.length, ep: epAt && { baseline: epAt.baselineEffectiveAtMs } });
    }

    // 5.29b R3-P2-1 健康期新心跳推进锚点：锚点只在状态过期被看到过 T0，之后健康心跳 T1 也要推进；再失联+TTL 回落按 T1 计龄
    {
      const e = makeWatcherEnv('anchor-healthy-advance');
      const T0 = e.clock.t - 220000;
      const T1 = e.clock.t;
      e.writeStatus({ updatedAtMs: T0, filePath: e.pathA });
      let r = await e.poll();
      const a0 = e.watcher.getState().ageAnchor;
      e.writeStatus({ updatedAtMs: T1, filePath: e.pathA }); // 健康心跳 T1
      r = await e.poll();
      const a1 = e.watcher.getState().ageAnchor;
      check(r.action === 'healthy' && a0 && a0.anchorAtMs === T0 && a1 && a1.anchorAtMs === T1 && a1.lastInstanceUpdatedAtMs === T1,
        'R3-P2-1 健康心跳推进锚点：T0 锚点 → 健康区看到实例心跳 T1 后 anchorAtMs/lastInstanceUpdatedAtMs=T1', { r, a0, a1 });
      e.removeInstance();
      e.writeMirror({ updatedAtMs: T1 - 120000, filePath: e.pathA }); // 旧镜像 T_sw=T1−120s（若按镜像自身计时会在 T1+80s 就 suspect）
      let firstSuspectAt = 0;
      for (let i = 0; i < 70; i++) {
        e.clock.t += 3500;
        r = await e.poll();
        if (r.action === 'suspect') { firstSuspectAt = e.clock.t; break; }
      }
      check(firstSuspectAt > 0 && (firstSuspectAt - T1) === 203000 && e.spawnCalls.length === 0,
        'R3-P2-1 健康心跳 T1 后失联+TTL 旧镜像回落：suspect 在 T1+203s（不是按镜像 T_sw 的 T1+80s）', { firstSuspectAt, delta: firstSuspectAt - T1, spawns: e.spawnCalls.length });
    }

    // 5.30 R3-P3-2 status-project-changed：同 pid/同标题/同 startMs 下状态文件切到另一工程 basename 且 updatedAtMs 更旧 → 重置 episode
    {
      const e = makeWatcherEnv('project-changed');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      const ep1 = e.watcher.getState().episode;
      const oldTs = (e.clock.t - 210000) - 50000; // 比 baseline 更旧（不会先触发 status-advanced）
      e.writeStatus({ updatedAtMs: oldTs, filePath: e.pathC });
      e.clock.t += 4000;
      const r = await e.poll();
      const ep2 = e.watcher.getState().episode;
      check(s.r2.action === 'suspect' && !!ep1 && ep1.id === 1 &&
        /\[episode\] reset reason=status-project-changed old=.*V01_凯文\.aep new=.*V03_凯文\.aep statusFile=current_engineering_ae\.inst1\.json/.test(e.log()) &&
        r.action === 'suspect' && ep2 && ep2.id === 2 && ep2.statusName === CN_TITLE_AEP_C &&
        e.spawnCalls.length === 0,
        'R3-P3-2 同 pid/同标题/同 startMs 下状态文件切到另一工程 basename（updatedAtMs 更旧）→ status-project-changed 重置 episode', { r, ep1: ep1 && ep1.id, ep2: ep2 && { id: ep2.id, name: ep2.statusName }, log: e.log().slice(-360) });
    }

    // 5.31 R3-P3-5 非空非法 AE_REVIVE_MODE 值：默认 active + [warn] unknown AE_REVIVE_MODE=… treat=active
    {
      const e = makeWatcherEnv('mode-unknown', { env: { AE_REVIVE_MODE: 'bogus' } });
      check(e.watcher.getState().mode === 'active' &&
        /\[warn\] unknown AE_REVIVE_MODE=bogus treat=active/.test(e.log()),
        'R3-P3-5 非空非法 AE_REVIVE_MODE 记 [warn] unknown AE_REVIVE_MODE=… treat=active（默认 active 不变）', { mode: e.watcher.getState().mode, log: e.log().slice(-200) });
    }

    // 5.24 R2-P2-3 AE_REVIVE_MODE=observe：只记 would-suspect/would-attempt，不写 launcher、不 spawn
    {
      const e = makeWatcherEnv('observe-mode', { env: { AE_REVIVE_MODE: 'observe' } });
      check(e.watcher.getState().mode === 'observe', 'observe 模式 getState().mode=observe');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      let r = await e.poll(); // sample1
      check(r.action === 'observe' && r.reason === 'title-not-stable', 'observe 模式先等标题稳定', r);
      e.clock.t += 20000;
      r = await e.poll(); // stable -> would-suspect
      const epOb = e.watcher.getState().episode;
      check(r.action === 'would-suspect' && r.observeOnly === true && epOb && epOb.observeOnly === true &&
        e.spawnCalls.length === 0 && !fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx')) &&
        /\[observe\] would-suspect pid=32164 episode=1 .*launcherWouldBe=.*note=observe-mode-no-injection/.test(e.log()) &&
        !/\[suspect\]/.test(e.log()),
        'observe 模式强信号只记 would-suspect（不写 launcher、不 spawn）', { r, log: e.log().slice(-280) });
      e.clock.t += 4000;
      r = await e.poll(); // confirm -> would-attempt
      check(r.action === 'would-attempt' && r.observeOnly === true && r.episode === 1 &&
        e.spawnCalls.length === 0 && !fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx')) &&
        /\[observe\] would-attempt no=1 pid=32164 episode=1 .*launcherWouldBe=.*note=observe-mode-no-launcher-no-spawn/.test(e.log()) &&
        e.watcher.getState().episode && e.watcher.getState().episode.phase === 'exhausted' &&
        e.watcher.getState().episode.giveUpReason === 'observe-only',
        'observe 模式确认窗后只记 would-attempt，不写 launcher、不 spawn', { r, log: e.log().slice(-320), spawns: e.spawnCalls.length });
      e.clock.t += 60000;
      r = await e.poll();
      check(r.action === 'would-attempt' && e.spawnCalls.length === 0 && !fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx')),
        'observe 模式持续只记 would-attempt 不升级为注入', r);
      const wouldCount = (e.log().match(/would-attempt no=/g) || []).length;
      check(wouldCount === 1, 'observe 模式 would-attempt 日志只记一次', { wouldCount });
    }

    // 5.25 R2-P3-2 进程列表失败（ok:false/reject）≠ no-ae：保持 episode 不重置；确定空列表才 no-ae
    {
      const e = makeWatcherEnv('listfail');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.watcher.getState().episode && e.watcher.getState().episode.id === 1, 'list-failed 场景先 suspect', s.r2);
      const epId = e.watcher.getState().episode.id;
      e.setListFn(() => ({ ok: false, error: 'tasklist:SIGTERM' }));
      e.clock.t += 20000; // 强制刷新进程列表
      let r = await e.poll();
      check(r.action === 'list-failed' && r.error === 'tasklist:SIGTERM' &&
        e.watcher.getState().episode && e.watcher.getState().episode.id === epId && e.watcher.getState().episode.phase === 'confirm' &&
        !/\[episode\] reset/.test(e.log()) &&
        /\[probe\] proc-list-failed err=tasklist:SIGTERM note=keep-state-no-reset/.test(e.log()) &&
        e.spawnCalls.length === 0,
        'R2-P3-2 tasklist 取列表失败（ok:false）保持 episode 不重置、不当作 no-ae', { r, ep: e.watcher.getState().episode && e.watcher.getState().episode.id, log: e.log().slice(-240) });
      e.clock.t += 3500;
      r = await e.poll();
      const listFailLogs = (e.log().match(/proc-list-failed/g) || []).length;
      check(r.action === 'list-failed' && listFailLogs === 1 && e.watcher.getState().episode && e.watcher.getState().episode.id === epId,
        'R2-P3-2 列表失败重复轮询只记一次日志且保持状态', { r, listFailLogs });
      // 列表 reject 也按失败处理
      e.setListFn(() => { throw new Error('list boom'); });
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'list-failed' && String(r.error || '').indexOf('list boom') !== -1 && e.watcher.getState().episode && e.watcher.getState().episode.id === epId,
        'R2-P3-2 列表 reject 也保持状态不重置', r);
      // 列表恢复后继续原 episode（不重新 suspect/不丢 attempts）
      e.clearListFn();
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 && e.watcher.getState().episode && e.watcher.getState().episode.id === epId,
        'R2-P3-2 列表恢复后继续原 episode#1 直接进入首次尝试（未重置）', { r, epId });

      const e2 = makeWatcherEnv('listempty');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      const s2 = await reachSuspect(e2);
      check(s2.r2.action === 'suspect', 'no-ae(空列表)场景先 suspect', s2.r2);
      e2.setListFn(() => ({ ok: true, procs: [] }));
      e2.clock.t += 20000;
      r = await e2.poll();
      check(r.action === 'no-ae' && e2.watcher.getState().episode === null &&
        /\[episode\] reset reason=ae-not-running/.test(e2.log()),
        'R2-P3-2 确定无进程（ok:true+procs=[]）才判 no-ae 并重置 episode', r);
    }

    // 5.27 R2-P3-4 同一 PID 滚动预算：title-changed 重置不能绕过上限（10 分钟最多 4 次 attempt），窗口滑过后恢复
    {
      const e = makeWatcherEnv('pid-budget');
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 }); // 不执行 launcher：无 [enter] → rejected
      const pollUntil = async (pred, label, maxSteps) => {
        let r = null;
        for (let i = 0; i < (maxSteps || 60); i++) {
          e.clock.t += 3500;
          r = await e.poll();
          if (pred(r)) return r;
        }
        throw new Error('pollUntil timeout: ' + label + ' last=' + JSON.stringify(r));
      };
      await pollUntil(x => x.action === 'suspect', 'ep1 suspect', 80);
      const ep1 = e.watcher.getState().episode.id;
      e.clock.t += 4000;
      let r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 1 && e.watcher.getState().episode.id === ep1,
        'PID 预算场景：episode1 attempt1', r);
      await pollUntil(x => x.action === 'rejected', 'ep1 rejected1', 15);
      r = await pollUntil(x => x.action === 'attempted', 'ep1 attempt2', 30);
      check(r.attempt === 2 && e.spawnCalls.length === 2, 'PID 预算场景：episode1 attempt2', { r, spawns: e.spawnCalls.length });
      r = await pollUntil(x => x.action === 'gave-up', 'ep1 gave-up', 15);
      check(r.reason === 'rejected' && r.attempts === 2 && e.watcher.getState().episode.id === ep1,
        'PID 预算场景：episode1 gave-up（2 次）', r);
      // 切到另一个工程标题（C）→ title-changed 重置 → 新 episode 再获得最多 2 次（把窗口内预算消耗到 4）
      e.setTitleAep(e.titleC);
      r = await pollUntil(x => x.action === 'suspect' || x.action === 'attempted', 'ep2 suspect', 40);
      const ep2 = e.watcher.getState().episode && e.watcher.getState().episode.id;
      check(ep2 && ep2 !== ep1 && /\[episode\] reset reason=title-changed/.test(e.log()),
        'PID 预算场景：title-changed 重置后新 episode2', { ep2, ep1, r });
      if (r.action === 'suspect') { e.clock.t += 4000; r = await e.poll(); }
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 3,
        'PID 预算场景：episode2 attempt1（窗口内第 3 次 attempt）', { r, spawns: e.spawnCalls.length });
      await pollUntil(x => x.action === 'rejected', 'ep2 rejected1', 15);
      r = await pollUntil(x => x.action === 'attempted', 'ep2 attempt2', 30);
      check(r.attempt === 2 && e.spawnCalls.length === 4,
        'PID 预算场景：episode2 attempt2（窗口内第 4 次 attempt）', { r, spawns: e.spawnCalls.length });
      r = await pollUntil(x => x.action === 'gave-up', 'ep2 gave-up', 15);
      check(r.reason === 'rejected' && r.attempts === 2, 'PID 预算场景：episode2 gave-up', r);
      // 第三次切标题（B）→ 新 episode3 → 第 5 次 attempt 被同一 PID 预算拦截
      e.setTitleAep(e.titleB);
      r = await pollUntil(x => x.action === 'suspect', 'ep3 suspect', 40);
      const ep3 = e.watcher.getState().episode && e.watcher.getState().episode.id;
      check(ep3 && ep3 !== ep2, 'PID 预算场景：title-changed 再次重置新 episode3', { ep3 });
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'gave-up' && r.reason === 'pid-attempt-budget' && e.spawnCalls.length === 4 &&
        e.watcher.getState().episode && e.watcher.getState().episode.phase === 'exhausted' &&
        /\[skip\] pid-attempt-budget pid=32164 recent=4 windowMs=600000 max=4 note=no-more-injections-in-window/.test(e.log()) &&
        /\[gave-up\] reason=pid-attempt-budget pid=32164 attempts=0 recent=4/.test(e.log()),
        'R2-P3-4 同一 PID 10 分钟窗口内第 5 次 attempt 被预算拦截（记日志不注入）', { r, spawns: e.spawnCalls.length, log: e.log().slice(-320) });
      r = await pollUntil(x => x.action === 'gave-up', 'ep3 still gave-up', 20);
      check(r.action === 'gave-up' && r.reason === 'pid-attempt-budget' && e.spawnCalls.length === 4,
        'PID 预算拦截后保持 gave-up 不注入', r);
      // 滚动窗口滑过（4 次 attempt 全部早于 now-600000）后，切标题重置可再次注入
      const times = e.watcher.getState().pidAttempts.times.slice();
      const lastAttemptAt = Math.max.apply(null, times);
      e.clock.t = Math.max(e.clock.t, lastAttemptAt + 600000 + 5000);
      e.setTitleAep(e.titleC);
      r = await pollUntil(x => x.action === 'suspect' || x.action === 'attempted', 'ep4 suspect', 40);
      const ep4 = e.watcher.getState().episode && e.watcher.getState().episode.id;
      if (r.action === 'suspect') { e.clock.t += 4000; r = await e.poll(); }
      check(ep4 && ep4 !== ep3 && r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 5,
        'R2-P3-4 滚动窗口滑过后（>10 分钟）预算恢复，可再次注入', { ep4, r, spawns: e.spawnCalls.length });
    }

    // ===== 5.30 RC46 纯函数：模态/加载门控决策表 & 诊断字段 =====
    {
      const main = { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - B.aep', owner: false, visible: true, enabled: true, hung: false, lastActivePopup: 100 };
      const baseProbe = (over) => {
        const p = {
          ok: true,
          procs: [{ id: 7, responding: true, title: 'Adobe After Effects 2026 - B.aep', path: 'C:\\AE\\AfterFX.exe', startMs: 1000, mainHwnd: 100, hung: false, cpuSec: 12.5, workingSetBytes: 256 * 1048576 }],
          windows: [Object.assign({}, main)],
          fg: { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - B.aep' }
        };
        return Object.assign(p, over || {});
      };
      const g0 = aeRevive.evaluateModalGate(baseProbe(), 7);
      check(g0.allow === true && g0.reason === 'ok' && g0.lastActivePopupIsMain === true,
        'RC46 门控：主窗可见可用+无对话框+LastActivePopup=主窗+前景=主窗+responding/hung 正常 → allow', g0);
      const gLegacy = aeRevive.evaluateModalGate({ ok: true, procs: [{ id: 7, responding: true, startMs: 1000 }], windows: [{ hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'x - B.aep', visible: true, enabled: true }] }, 7);
      check(gLegacy.allow === true && gLegacy.reason === 'ok',
        'RC46 门控：旧 probe 桩缺 fg/hung/lastActivePopup 视为未知不误拦截（兼容）', gLegacy);
      const cases = [
        ['visible #32770', baseProbe({ windows: [main, { hwnd: 200, pid: 7, cls: '#32770', title: 'After Effects 错误', visible: true, enabled: true }] }), 7, 'dialog-32770'],
        ['hidden #32770', baseProbe({ windows: [main, { hwnd: 201, pid: 7, cls: '#32770', title: 'Plugin Error', visible: false, enabled: false }] }), 7, 'dialog-32770'],
        ['main enabled=false (无 #32770)', baseProbe({ windows: [Object.assign({}, main, { enabled: false })] }), 7, 'main-disabled'],
        ['main visible=false', baseProbe({ windows: [Object.assign({}, main, { visible: false })] }), 7, 'main-hidden'],
        ['LastActivePopup=其他窗口', baseProbe({ windows: [Object.assign({}, main, { lastActivePopup: 200 })] }), 7, 'last-active-popup'],
        ['前景窗=同 PID 非主窗', baseProbe({ fg: { hwnd: 300, pid: 7, cls: '#32770', title: 'AE 脚本错误' } }), 7, 'foreground-non-main'],
        ['主窗 hung', baseProbe({ windows: [Object.assign({}, main, { hung: true })] }), 7, 'hung'],
        ['进程 hung', baseProbe({ procs: [{ id: 7, responding: true, startMs: 1000, mainHwnd: 100, hung: true }] }), 7, 'hung'],
        ['responding=false', baseProbe({ procs: [{ id: 7, responding: false, startMs: 1000, mainHwnd: 100, hung: false }] }), 7, 'not-responding'],
        ['probe 失败', { ok: false, error: 'x' }, 7, 'probe-failed'],
        ['pid 缺失', baseProbe({ procs: [] }), 7, 'pid-missing']
      ];
      const bad = [];
      for (const c of cases) {
        const g = aeRevive.evaluateModalGate(c[1], c[2]);
        if (!(g.allow === false && g.reason === c[3])) bad.push(c[0] + '=>' + g.reason);
      }
      check(bad.length === 0, 'RC46 门控决策表：任一 #32770(显/隐)/主窗 disabled/hidden/LastActivePopup/前景非主窗/hung/responding=false 均 fail-closed', bad);
      const gOtherFg = aeRevive.evaluateModalGate(baseProbe({ fg: { hwnd: 999, pid: 4242, cls: 'Notepad', title: 'C:\\Users\\me\\note.txt - 记事本' } }), 7);
      check(gOtherFg.allow === true && gOtherFg.reason === 'ok',
        'RC46 门控：前景窗属于其他进程（非该 AE）不阻塞', gOtherFg);

      const fullTitle = 'Adobe After Effects 2026 - 超长工程标题_' + '长'.repeat(150) + '_V02_凯文.aep';
      const tFields = aeRevive.formatTitleFields(fullTitle);
      const diag = aeRevive.formatProbeDiag(baseProbe({ fg: { hwnd: 999, pid: 4242, cls: 'Notepad', title: 'C:\\Users\\me\\secret\\note.txt - 记事本' } }), 7, { fresh: true, ageMs: 0 });
      const statusDiag = aeRevive.formatStatusDiag({ file: 'current_engineering_ae.inst1.json', docFilePath: 'C:\\Users\\me\\proj\\V02_凯文.aep', unsaved: false, instanceId: 'inst1', updatedAtMs: 12345 }, { ageMs: 210000 });
      check(tFields.indexOf(fullTitle) !== -1 && tFields.indexOf('titleLen=' + fullTitle.length) !== -1 &&
        aeRevive.cleanLogStr('a\nb\t"c"') === "a b 'c'" &&
        diag.indexOf('probeFresh=1') !== -1 && diag.indexOf('probeAgeMs=0') !== -1 &&
        diag.indexOf('responding=1') !== -1 && diag.indexOf('mainHwnd=100') !== -1 &&
        diag.indexOf('mainVisible=1') !== -1 && diag.indexOf('mainEnabled=1') !== -1 &&
        diag.indexOf('lastActivePopup=100') !== -1 && diag.indexOf('lastActivePopupIsMain=1') !== -1 &&
        diag.indexOf('fgIsAe=0') !== -1 && diag.indexOf('fgTitle="note.txt - 记事本"') !== -1 &&
        diag.indexOf('Users') === -1 && diag.indexOf('winCount=1') !== -1 && diag.indexOf('winSummary="AE_CApplication_26.0:') !== -1 &&
        diag.indexOf('dialogs=0') !== -1 && diag.indexOf('procCpuSec=12.5') !== -1 && diag.indexOf('procWsMb=256') !== -1 &&
        statusDiag.indexOf('statusProject=V02_凯文.aep') !== -1 && statusDiag.indexOf('unsaved=0') !== -1 &&
        statusDiag.indexOf('instanceId=inst1') !== -1 && statusDiag.indexOf('updatedAtMs=12345') !== -1 &&
        statusDiag.indexOf('statusAgeMs=210000') !== -1 && statusDiag.indexOf('Users') === -1,
        'RC46 诊断字段：完整标题+titleLen/单行清洗/probeDiag/状态 basename 脱敏', { tFields: tFields.slice(0, 80), diag, statusDiag });
    }

    // ===== 5.31 RC46 #32770（可见/隐藏）→ 不 spawn + modal-gate；持续多轮不消耗预算/不刷日志；消失当 poll 注入 =====
    {
      const e = makeWatcherEnv('rc46-dialog-persist');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.spawnCalls.length === 0, 'RC46 对话框场景先 suspect', s.r2);
      const epId = e.watcher.getState().episode.id;
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误: 无法执行脚本', owner: true, visible: true, enabled: true }];
      e.clock.t += 4000;
      let r = await e.poll();
      const ep1 = e.watcher.getState().episode;
      const logD1 = e.log();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && ep1 && ep1.attempts === 0 &&
        e.watcher.getState().pidAttempts.times.length === 0 &&
        /\[skip\] modal-gate reason=dialog-32770 pid=32164 episode=1 phase=confirm attempts=0 gateSkipCount=1 probeSource=fresh/.test(logD1) &&
        /modal-gate reason=dialog-32770 .*dialogWins="#32770:After Effects 错误: 无法执行脚本\(v=1,e=1,own=1,pid=32164,hwnd=200\)"/.test(logD1) &&
        /modal-gate reason=dialog-32770 .*title="Adobe After Effects 2026 - .*V02_凯文\.aep" titleLen=\d+/.test(logD1) &&
        /modal-gate reason=dialog-32770 .*statusProject=.*V01_凯文\.aep unsaved=0 instanceId=inst1/.test(logD1) &&
        /modal-gate reason=dialog-32770 .*probeFresh=1 probeAgeMs=0 responding=1/.test(logD1) &&
        /\[confirm\] episode=1 pid=32164 decision=blocked gate=deny gateReason=dialog-32770 .*probeFresh=1/.test(logD1) &&
        /note=wait-for-modal-or-load-clear-no-attempt-consumed/.test(logD1) &&
        e.watcher.getState().gateWait && e.watcher.getState().gateWait.reason === 'dialog-32770',
        'RC46 可见 #32770 阻断：不 spawn、不消耗 attempts/pid 预算，记 [skip] modal-gate（含 dialogWins/标题/状态/probeDiag）', { r, ep: ep1 && { attempts: ep1.attempts }, gate: logD1.split('\n').filter(l => /modal-gate/.test(l)).join(' | ') });

      e.state.windowsExtra[0].visible = false;
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && e.watcher.getState().episode.attempts === 0 &&
        /\[blocked\] dialog pid=32164 .*dialogDetail="#32770:After Effects 错误: 无法执行脚本/.test(e.log()) &&
        (e.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length === 1,
        'RC46 隐藏 #32770 同样阻断（枚举全部顶层窗）且同对话框不重复刷 [skip] modal-gate', r);

      const probesBefore = e.getProbeCalls();
      for (let i = 0; i < 5; i++) { e.clock.t += 3500; r = await e.poll(); }
      const ep2 = e.watcher.getState().episode;
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && ep2.id === epId && ep2.attempts === 0 &&
        e.watcher.getState().pidAttempts.times.length === 0 &&
        e.getProbeCalls() - probesBefore === 5 &&
        (e.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length === 1,
        'RC46 对话框持续多轮：每轮 fresh probe（gateWait 2s 缓存），不消耗 attempts/PID 预算、不刷屏', { spawns: e.spawnCalls.length, attempts: ep2.attempts, probeDelta: e.getProbeCalls() - probesBefore });

      e.clock.t += 60000;
      r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && e.watcher.getState().episode.attempts === 0,
        'RC46 对话框长时间存在（>60s）仍不注入/不消耗预算', r);

      e.state.windowsExtra = [];
      const tClear = e.clock.t + 3500;
      e.clock.t = tClear;
      r = await e.poll();
      const attemptLine = e.log().split('\n').find(l => /\[attempt\] no=1 episode=1/.test(l)) || '';
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 &&
        /\[dialog\] dismissed pid=32164/.test(e.log()) &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 waitedMs=\d+ skipCount=8 phase=confirm why=pre-suspect-clean/.test(e.log()) &&
        /probeFresh=1/.test(attemptLine) && /gate=allow/.test(attemptLine) &&
        /title="Adobe After Effects 2026 - .*V02_凯文\.aep" titleLen=\d+/.test(attemptLine) &&
        e.watcher.getState().gateWait === null &&
        e.spawnCalls[0].at === tClear,
        'RC46 对话框消失后同一 poll 内 fresh probe 门控通过 → 立即注入（恢复延迟 ~1 poll），[attempt] 记 probeFresh/gate/完整标题', { r, spawns: e.spawnCalls.length, attemptLine: attemptLine.slice(0, 260) });
    }

    // ===== 5.32 RC46 主窗 disabled/hidden / LastActivePopup / 前景非主窗 / hung / responding=false 逐项 fail-closed =====
    {
      const e = makeWatcherEnv('rc46-gate-variants');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'RC46 门控变体场景先 suspect', s.r2);
      const noAttempts = () => { const st = e.watcher.getState(); return st.episode && st.episode.attempts === 0 && e.spawnCalls.length === 0 && st.pidAttempts.times.length === 0; };

      e.state.mainEnabled = false;
      e.clock.t += 6000;
      let r = await e.poll();
      check(r.action === 'blocked-by-dialog' && noAttempts() &&
        /\[blocked\] dialog pid=32164 .*windows=main-disabled:/.test(e.log()) &&
        /\[skip\] modal-gate reason=main-disabled pid=32164 episode=1 phase=confirm attempts=0/.test(e.log()),
        'RC46 主窗 enabled=false（无 #32770）：blocked-by-dialog + modal-gate reason=main-disabled，不 spawn/不消耗预算', r);

      e.state.mainEnabled = true;
      e.state.mainVisible = false;
      e.clock.t += 6000;
      r = await e.poll();
      check(r.action === 'main-not-visible' && noAttempts() &&
        /\[skip\] main-not-visible pid=32164 hwnd=100/.test(e.log()) &&
        /\[skip\] modal-gate reason=main-hidden pid=32164 episode=1 .*probeFresh=1/.test(e.log()),
        'RC46 主窗 visible=false：main-not-visible + modal-gate reason=main-hidden，不 spawn', r);

      e.state.mainVisible = true;
      e.state.mainLastActivePopup = 200;
      e.clock.t += 6000;
      r = await e.poll();
      check(r.action === 'modal-gate' && r.reason === 'last-active-popup' && r.phase === 'confirm' && noAttempts() &&
        /\[skip\] modal-gate reason=last-active-popup pid=32164 episode=1 .*lastActivePopup=200 lastActivePopupIsMain=0/.test(e.log()),
        'RC46 GetLastActivePopup≠主窗：modal-gate reason=last-active-popup，不 spawn', { r, log: e.log().slice(-320) });

      e.state.mainLastActivePopup = 100;
      e.state.fg = { hwnd: 300, pid: e.state.pid, cls: '#32770', title: 'After Effects 错误: 脚本' };
      e.clock.t += 6000;
      r = await e.poll();
      check(r.action === 'modal-gate' && r.reason === 'foreground-non-main' && noAttempts() &&
        /\[skip\] modal-gate reason=foreground-non-main pid=32164 episode=1 .*fgPid=32164 .*fgIsAe=1 fgIsMain=0 fgHwnd=300 fgTitle="After Effects 错误: 脚本"/.test(e.log()),
        'RC46 前景窗属于该 AE 的非主窗：modal-gate reason=foreground-non-main，不 spawn', { r, log: e.log().slice(-360) });

      e.state.fg = { hwnd: 999, pid: 4242, cls: 'Notepad', title: 'C:\\Users\\me\\secret\\note.txt - 记事本' };
      e.state.mainHung = true;
      e.clock.t += 6000;
      r = await e.poll();
      check(r.action === 'modal-gate' && r.reason === 'hung' && noAttempts() &&
        /\[skip\] modal-gate reason=hung pid=32164 episode=1 .*mainHung=1 .*fgIsAe=0 .*fgTitle="note.txt - 记事本"/.test(e.log()) &&
        !/Users\\me/.test(e.log()),
        'RC46 主窗 IsHungAppWindow=true：modal-gate reason=hung，不 spawn；非 AE 前景窗不阻塞且路径脱敏为 basename', { r, log: e.log().slice(-360) });

      e.state.mainHung = false;
      e.state.fg = null;
      e.state.responding = false;
      e.clock.t += 6000;
      r = await e.poll();
      check(r.action === 'not-responding' && noAttempts() &&
        /\[probe\] not-responding pid=32164 title="Adobe After Effects 2026 - .*V02_凯文\.aep" titleLen=\d+ note=wait-do-not-inject probeFresh=1/.test(e.log()) &&
        /\[skip\] modal-gate reason=not-responding pid=32164 episode=1 .*responding=0/.test(e.log()),
        'RC46 responding=false：not-responding + modal-gate reason=not-responding，不 spawn', { r, log: e.log().slice(-380) });

      e.state.responding = true;
      e.clock.t += 6000;
      r = await e.poll();
      const attemptLine = e.log().split('\n').find(l => /\[attempt\] no=1 episode=1/.test(l)) || '';
      const epCleared = /\[gate\] cleared pid=32164 episode=1 reason=not-responding waitedMs=\d+ skipCount=6 phase=confirm why=pre-suspect-clean/.test(e.log());
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 &&
        noAttempts() === false && epCleared &&
        /\[gate\] cleared pid=32164 episode=1 reason=not-responding/.test(e.log()) &&
        /probeFresh=1/.test(attemptLine) && /gate=allow/.test(attemptLine),
        'RC46 各项门控轮换共 6 次 skip 均未消耗 attempts；全部清除后 fresh probe 门控通过 → attempt1', { r, epCleared, attempts: e.watcher.getState().episode.attempts, attemptLine: attemptLine.slice(0, 200) });
    }

    // ===== 5.33 RC46 fresh probe：缓存干净但 fresh 发现对话框 → 不 spawn；成功 spawn 前必有 fresh probe =====
    {
      const e = makeWatcherEnv('rc46-fresh-vs-cache');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'RC46 fresh probe 场景先 suspect', s.r2);
      const probesBefore = e.getProbeCalls();
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e.clock.t += 4000; // < probeCacheMs(5000)：pre-suspect 命中干净缓存，但 confirm 注入前必须 fresh probe
      const r = await e.poll();
      const st = e.watcher.getState();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 &&
        e.getProbeCalls() === probesBefore + 1 &&
        st.episode && st.episode.attempts === 0 &&
        st.lastProbeMeta && st.lastProbeMeta.fresh === true && st.lastProbeMeta.at === e.clock.t &&
        /\[skip\] modal-gate reason=dialog-32770 pid=32164 episode=1 phase=confirm attempts=0 gateSkipCount=1 probeSource=fresh/.test(e.log()),
        'RC46 缓存干净但 fresh probe 发现 #32770：确认前强制重新探测，不使用 probeCacheMs 缓存放行', { r, probeCalls: e.getProbeCalls(), lastProbeMeta: st.lastProbeMeta, log: e.log().slice(-260) });

      const e2 = makeWatcherEnv('rc46-fresh-clean');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      const s2 = await reachSuspect(e2);
      check(s2.r2.action === 'suspect', 'RC46 fresh probe 干净场景先 suspect', s2.r2);
      const p2 = e2.getProbeCalls();
      e2.clock.t += 6000;
      const r2 = await e2.poll();
      const st2 = e2.watcher.getState();
      const attemptLine2 = e2.log().split('\n').find(l => /\[attempt\] no=1 episode=1/.test(l)) || '';
      const probeOkLine = e2.log().split('\n').find(l => /\[probe\] ok pid=32164/.test(l)) || '';
      check(r2.action === 'attempted' && r2.attempt === 1 && e2.spawnCalls.length === 1 &&
        e2.getProbeCalls() === p2 + 1 &&
        st2.lastProbeMeta && st2.lastProbeMeta.fresh === true && st2.lastProbeMeta.at === e2.clock.t &&
        /probeFresh=1 probeAgeMs=0/.test(probeOkLine) && /gate=allow gateReason=ok probeFresh=1/.test(probeOkLine) &&
        /\[confirm\] episode=1 pid=32164 decision=allow gate=allow gateReason=ok .*probeFresh=1/.test(e2.log()) &&
        /probeFresh=1/.test(attemptLine2) && /gate=allow/.test(attemptLine2),
        'RC46 正常注入前必做 fresh probe（probe 调用 +1、lastProbeMeta.fresh/at 同步），[probe] ok/[attempt] 记 probeFresh/gate', { r: r2, probeCalls: e2.getProbeCalls(), attemptLine: attemptLine2.slice(0, 200) });
    }

    // ===== 5.34 RC46 rejected 后新脚本错误框：newDialog 记录；持续存在不重试/不消耗预算；消失后 fresh clean 再 retry =====
    {
      const e = makeWatcherEnv('rc46-rejected-dialog-persist');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 });
      const s = await reachSuspect(e);
      e.clock.t += 6000;
      let r = await e.poll();
      const tag1 = r.tag || '';
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1 && /^p32164-e1-a1-/.test(tag1),
        'RC46 rejected+dialog 场景第 1 次尝试', r);
      const t1 = e.clock.t;
      // 先到 t1+24500 正常轮询（fresh 干净 probe 缓存），再在 25s 验证窗到期 poll 前弹出新错误框：
      // pre-suspect 复用 3.5s 前的干净缓存 → awaiting 强制 fresh probe 发现新对话框 → rejected newDialog=1
      e.clock.t = t1 + 24500;
      r = await e.poll();
      check(r.action === 'verify-wait' && e.spawnCalls.length === 1, 'RC46 rejected 场景验证窗内 verify-wait', r);
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误: 无法执行脚本', owner: true, visible: true, enabled: true }];
      e.clock.t = t1 + 28000;
      r = await e.poll();
      const epR = e.watcher.getState().episode;
      const rejLine = e.log().split('\n').filter(l => /\[rejected\] /.test(l)).pop() || '';
      check(r.action === 'rejected' && r.attempt === 1 && r.newDialog === 1 && epR.phase === 'backoff' && epR.attempts === 1 &&
        epR.dialogSeenAfterAttempt === true && epR.dialogDismissedAt === 0 &&
        e.spawnCalls.length === 1 &&
        /newDialog=1/.test(rejLine) && /dialogWins="#32770:After Effects 错误: 无法执行脚本/.test(rejLine) &&
        /gateReason=dialog-32770/.test(rejLine) && /probeFresh=1/.test(rejLine) &&
        /\[verify\] attempt=1 pid=32164 entered=0 spawnFailed=0 waitedMs=28000 .*newDialog=1 gate=deny gateReason=dialog-32770 probeFresh=1/.test(e.log()) &&
        /\[blocked\] dialog pid=32164 .*dialogDetail="#32770:After Effects 错误: 无法执行脚本/.test(e.log()),
        'RC46 rejected 时检测到新脚本错误框：记 newDialog=1/dialogWins/gateReason 并进入退避（不按 12s 提前重试）', { r, rejLine: rejLine.slice(0, 320) });

      const probesBefore = e.getProbeCalls();
      const gateBefore = (e.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length;
      for (let i = 0; i < 4; i++) { e.clock.t += 3500; r = await e.poll(); }
      const gateMid = (e.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length;
      e.clock.t = t1 + 100000; // 超过 rejectBackoffMs(60s) 的 retryAt
      for (let i = 0; i < 3; i++) { e.clock.t += 3500; r = await e.poll(); }
      const gateAfter = (e.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length;
      const epStill = e.watcher.getState().episode;
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 1 && epStill.attempts === 1 && epStill.phase === 'backoff' &&
        !/\[retry\] attempt-next=2/.test(e.log()) &&
        gateAfter === gateMid && gateMid === gateBefore + 1 &&
        e.getProbeCalls() > probesBefore,
        'RC46 新错误框持续存在：即使超过 rejectBackoffMs 也不重试/不弹新框、不消耗 attempt、modal-gate 不刷屏（每 poll fresh probe）', { spawns: e.spawnCalls.length, attempts: epStill.attempts, phase: epStill.phase, gateBefore, gateMid, gateAfter, probeBefore: probesBefore, probeAfter: e.getProbeCalls() });

      e.state.windowsExtra = [];
      const tGone = e.clock.t + 3500;
      e.clock.t = tGone;
      r = await e.poll();
      const retryLine = e.log().split('\n').filter(l => /\[retry\] /.test(l)).pop() || '';
      const epEnd = e.watcher.getState().episode;
      check(r.action === 'attempted' && r.attempt === 2 && r.tag && r.tag !== tag1 && e.spawnCalls.length === 2 && e.spawnCalls[1].at === tGone &&
        epEnd.attempts === 2 && epEnd.phase === 'awaiting' &&
        /\[dialog\] dismissed pid=32164/.test(e.log()) &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 .*why=pre-suspect-clean/.test(e.log()) &&
        /\[retry\] attempt-next=2 pid=32164 .*dialogDismissed=1 .*gate=allow probeFresh=1/.test(retryLine),
        'RC46 错误框消失后同一 poll 复核 fresh probe+标题稳定 → retry attempt2 成功（总 spawn=2，无额外弹框）', { r, retryLine: retryLine.slice(0, 300) });

      // 另一路径：弹窗在退避 60s 内提前消失 → 仍需等 dialogDismissBackoffMs(12s) 且 fresh probe 通过才 retry
      const e2 = makeWatcherEnv('rc46-rejected-dialog-early');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      e2.spawnRef.fn = () => ({ ok: true, pid: 8888 });
      await reachSuspect(e2);
      e2.clock.t += 6000;
      r = await e2.poll();
      const t2 = e2.clock.t;
      check(r.action === 'attempted' && r.attempt === 1, 'RC46 提前重试场景 attempt1', r);
      e2.clock.t = t2 + 24500; r = await e2.poll();
      e2.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e2.clock.t = t2 + 28000; r = await e2.poll();
      const tRej = e2.clock.t;
      check(r.action === 'rejected' && r.newDialog === 1 && e2.watcher.getState().episode.phase === 'backoff', 'RC46 提前重试场景 rejected + newDialog', r);
      e2.state.windowsExtra = [];
      e2.clock.t = tRej + 3500; r = await e2.poll();
      check(r.action === 'blocked-by-dialog' && e2.spawnCalls.length === 1, 'RC46 对话框消失前缓存内仍阻断（不误放行）', r);
      e2.clock.t = tRej + 7000; r = await e2.poll();
      const epD = e2.watcher.getState().episode;
      check(r.action === 'backoff-wait' && /\[dialog\] dismissed pid=32164/.test(e2.log()) && epD &&
        epD.dialogDismissedAt === e2.clock.t && epD.dialogSeenAfterAttempt === true,
        'RC46 新错误框消失记录 dialogDismissedAt 并保留 dialogSeenAfterAttempt', { r, dismissedAt: epD && epD.dialogDismissedAt, now: e2.clock.t });
      e2.clock.t = tRej + 15500; r = await e2.poll();
      check(r.action === 'backoff-wait' && e2.spawnCalls.length === 1 && r.waitMs === 3500,
        'RC46 错误框消失后仍需等 dialogDismissBackoffMs(12s)：dismissed+8.5s 不提前重试', r);
      const pBeforeRetry = e2.getProbeCalls();
      e2.clock.t = tRej + 19000; r = await e2.poll();
      const retryLine2 = e2.log().split('\n').filter(l => /\[retry\] /.test(l)).pop() || '';
      check(r.action === 'attempted' && r.attempt === 2 && e2.spawnCalls.length === 2 && e2.spawnCalls[1].at === tRej + 19000 &&
        e2.getProbeCalls() === pBeforeRetry + 1 &&
        /dialogDismissed=1/.test(retryLine2) && /gate=allow probeFresh=1/.test(retryLine2),
        'RC46 rejected 弹窗消失后 12s（非 60s）且 fresh probe 门控通过才重试 attempt2', { r, retryLine: retryLine2.slice(0, 280) });
    }

    // ===== 5.35 RC46 退避重试前 fresh probe 门控：缓存干净但 fresh 发现新 #32770 → 不 spawn/不消耗 attempt/不记 [retry] =====
    {
      const e = makeWatcherEnv('rc46-backoff-gate');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.spawnRef.fn = () => ({ ok: true, pid: 8888 });
      await reachSuspect(e);
      e.clock.t += 6000;
      let r = await e.poll();
      const tag1 = r.tag || '';
      check(r.action === 'attempted' && r.attempt === 1, 'RC46 backoff 门控场景 attempt1', r);
      const t1 = e.clock.t;
      e.clock.t = t1 + 24500; r = await e.poll();
      e.clock.t = t1 + 28000; r = await e.poll();
      check(r.action === 'rejected' && e.watcher.getState().episode.phase === 'backoff' &&
        e.watcher.getState().episode.retryAt === t1 + 28000 + 60000,
        'RC46 backoff 门控场景 rejected 进入 60s 退避', r);
      e.clock.t = t1 + 88000 - 3500;
      r = await e.poll();
      check(r.action === 'backoff-wait' && r.waitMs === 3500 && e.spawnCalls.length === 1,
        'RC46 退避未到期前 backoff-wait（不重试）', r);
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误: 脚本错误', owner: true, visible: true, enabled: true }];
      const pBefore = e.getProbeCalls();
      e.clock.t = t1 + 88000;
      r = await e.poll();
      const epB = e.watcher.getState().episode;
      const gateLine = e.log().split('\n').filter(l => /\[skip\] modal-gate reason=dialog-32770/.test(l)).pop() || '';
      check(r.action === 'modal-gate' && r.reason === 'dialog-32770' && r.phase === 'backoff' &&
        e.spawnCalls.length === 1 && epB.attempts === 1 && epB.phase === 'backoff' &&
        !/\[retry\] attempt-next=2/.test(e.log()) &&
        e.getProbeCalls() === pBefore + 1 &&
        e.watcher.getState().lastProbeMeta && e.watcher.getState().lastProbeMeta.fresh === true &&
        /\[skip\] modal-gate reason=dialog-32770 pid=32164 episode=1 phase=backoff attempts=1 gateSkipCount=1 probeSource=fresh/.test(gateLine) &&
        /dialogWins="#32770:After Effects 错误: 脚本错误/.test(gateLine),
        'RC46 退避重试前必须 fresh probe：缓存干净但 fresh 发现 #32770 → modal-gate(backoff)，不 spawn/不消耗 attempt/不记 [retry]', { r, gateLine: gateLine.slice(0, 300), spawns: e.spawnCalls.length });

      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 1 && e.watcher.getState().episode.attempts === 1 &&
        (e.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length === 1,
        'RC46 退避门控对话框持续存在：保持 blocked，不重复 modal-gate 日志', r);

      e.state.windowsExtra = [];
      const tClear = e.clock.t + 3500;
      e.clock.t = tClear;
      r = await e.poll();
      const retryLine = e.log().split('\n').filter(l => /\[retry\] /.test(l)).pop() || '';
      check(r.action === 'attempted' && r.attempt === 2 && r.tag !== tag1 && e.spawnCalls.length === 2 && e.spawnCalls[1].at === tClear &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 .*why=pre-suspect-clean/.test(e.log()) &&
        /\[retry\] attempt-next=2 pid=32164 .*dialogDismissed=1 .*gate=allow probeFresh=1/.test(retryLine),
        'RC46 退避门控清除后同一 poll 内 fresh probe 通过 → retry attempt2（不额外消耗预算）', { r, retryLine: retryLine.slice(0, 280) });
    }

    // ===== 5.36 RC46 加载/切工程期标题变化：重置 titleStableSince 与 episode，重新稳定 ≥12s 后才 suspect/注入 =====
    {
      const e = makeWatcherEnv('rc46-title-reload');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.watcher.getState().episode.id === 1, 'RC46 标题稳定场景先 suspect ep1', s.r2);
      e.setTitleAep(e.titleC);
      e.clock.t += 6000;
      let r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-changed-during-probe' && e.spawnCalls.length === 0 &&
        e.watcher.getState().episode === null &&
        /\[episode\] reset reason=title-changed old=.*V02_凯文\.aep new=.*V03_凯文\.aep/.test(e.log()),
        'RC46 probe 标题与进程标题不一致（加载/切换中）：重置 episode 与稳定起点，不注入', { r, log: e.log().slice(-200) });
      e.clock.t += 3500;
      r = await e.poll();
      check(r.action === 'observe' && r.reason === 'title-changed-during-probe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null,
        'RC46 标题不一致期间持续 fail-closed（不注入）', r);
      e.clock.t += 20000;
      r = await e.poll();
      const ep2 = e.watcher.getState().episode;
      check(r.action === 'suspect' && ep2 && ep2.id === 2 && ep2.attempts === 0 && e.spawnCalls.length === 0 &&
        /\[suspect\] pid=32164 episode=2 .*titleStableMs=\d+/.test(e.log()),
        'RC46 标题 C 追上并稳定 ≥titleStableMs 后新建 episode2 suspect', { r, ep2: ep2 && { id: ep2.id, attempts: ep2.attempts } });
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'attempted' && r.attempt === 1 && e.spawnCalls.length === 1,
        'RC46 新稳定标题确认窗后 fresh probe 注入', r);

      const e2 = makeWatcherEnv('rc46-title-probe-wait');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      const s2 = await reachSuspect(e2);
      check(s2.r2.action === 'suspect' && e2.watcher.getState().episode.id === 1, 'RC46 probe 标题抖动场景先 suspect', s2.r2);
      e2.state.mainTitle = 'Adobe After Effects 2026 - ' + e2.pathC;
      e2.clock.t += 6000;
      r = await e2.poll();
      check(r.action === 'observe' && r.reason === 'title-changed-during-probe' && e2.spawnCalls.length === 0 &&
        e2.watcher.getState().episode === null,
        'RC46 probe 主窗标题变为 C（tasklist 仍 B）：重置 episode/staleWatch，不注入', r);
      e2.state.mainTitle = undefined;
      e2.clock.t += 6000; // > probeCacheMs 强制 fresh probe 回 B
      r = await e2.poll();
      check(r.action === 'observe' && r.reason === 'title-not-stable' && e2.spawnCalls.length === 0 && e2.watcher.getState().episode === null,
        'RC46 标题恢复后重置 titleStableSince：首次采样 samples=1 仍 title-not-stable', r);
      const tBack = e2.clock.t;
      for (let i = 0; i < 4; i++) { e2.clock.t += 3500; r = await e2.poll(); }
      const epW = e2.watcher.getState().episode;
      check(r.action === 'suspect' && epW && epW.id === 2 && e2.spawnCalls.length === 0 &&
        (e2.clock.t - tBack) >= 12000 && /titleStableMs=(1[2-9]\d{3}|[2-9]\d{4})/.test(e2.log()),
        'RC46 标题恢复后需重新稳定 ≥titleStableMs(12s) 才重新 suspect（不在加载中误注入）', { r, ep: epW && { id: epW.id }, waitedMs: e2.clock.t - tBack, log: e2.log().slice(-220) });
      e2.clock.t += 4000;
      r = await e2.poll();
      check(r.action === 'attempted' && r.attempt === 1 && e2.spawnCalls.length === 1,
        'RC46 重新稳定后注入 attempt1', r);
    }

    // ===== 5.37 RC46 observe 模式：门控一致但只记日志，绝不写 launcher/不 spawn =====
    {
      const e = makeWatcherEnv('rc46-observe-gate', { env: { AE_REVIVE_MODE: 'observe' } });
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      let r = await e.poll();
      e.clock.t += 20000;
      r = await e.poll();
      check(r.action === 'would-suspect' && e.spawnCalls.length === 0 && /\[observe\] would-suspect .*titleLen=\d+.*probeFresh=1/.test(e.log()),
        'RC46 observe 模式 would-suspect 日志含完整标题/probeFresh 诊断（不 spawn）', r);
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && !fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx')) &&
        /\[skip\] modal-gate reason=dialog-32770 pid=32164 episode=1 phase=confirm/.test(e.log()),
        'RC46 observe 模式遇到 #32770 同样 blocked-by-dialog + modal-gate（不写 launcher/不 spawn）', r);
      e.state.windowsExtra = [];
      e.clock.t += 4000;
      r = await e.poll();
      check(r.action === 'would-attempt' && r.observeOnly === true && e.spawnCalls.length === 0 &&
        !fs.existsSync(path.join(e.userDataDir, 'ae-revive-launch.jsx')) &&
        /\[observe\] would-attempt no=1 pid=32164 episode=1 .*titleAep=.*launcherWouldBe=.*note=observe-mode-no-launcher-no-spawn title="Adobe After Effects 2026 - .*titleLen=\d+/.test(e.log()) &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 .*why=pre-suspect-clean/.test(e.log()) &&
        e.launcherStats.reviveCalls === 0 && e.launcherStats.evalCalls === 0,
        'RC46 observe 模式对话框消失后只记 would-attempt（含 title/probeDiag），不写 launcher/不 spawn', { r, log: e.log().slice(-360) });
    }

    // ===== 5.38 RC46 P3-1 最终 fail-closed 校验（isAttemptProbeFresh 纯函数 + performAttempt 测试钩子） =====
    {
      const pOk = { ok: true };
      const ctxOk = { probeFresh: true, gate: { allow: true, reason: 'ok' }, probe: pOk };
      const metaOk = { fresh: true, pid: 7, at: 1000, result: pOk };
      check(aeRevive.isAttemptProbeFresh(ctxOk, metaOk, 1000, 7) === true &&
        aeRevive.isAttemptProbeFresh(ctxOk, Object.assign({}, metaOk, { fresh: false }), 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(ctxOk, Object.assign({}, metaOk, { at: 999 }), 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(ctxOk, Object.assign({}, metaOk, { pid: 8 }), 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(ctxOk, Object.assign({}, metaOk, { result: { ok: true } }), 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(Object.assign({}, ctxOk, { probeFresh: false }), metaOk, 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(Object.assign({}, ctxOk, { gate: { allow: false, reason: 'dialog-32770' } }), metaOk, 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(Object.assign({}, ctxOk, { probe: { ok: false } }), Object.assign({}, metaOk, { result: { ok: false } }), 1000, 7) === false &&
        aeRevive.isAttemptProbeFresh(null, metaOk, 1000, 7) === false,
        'P3-1 isAttemptProbeFresh：仅 fresh+gate allow+同 poll 同 pid 同对象 probe 才放行；任何一项不满足 fail-closed', null);

      const hookRef = { fn: null };
      const e = makeWatcherEnv('rc46-final-failclosed', { testHooks: { beforeAttemptCheck: (c) => { if (hookRef.fn) hookRef.fn(c); } } });
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.getProbeCalls() > 0, 'P3-1 最终校验场景先 suspect', s.r2);
      const launcherFile = path.join(e.userDataDir, 'ae-revive-launch.jsx');
      // 情况 A：最终校验前 probe 变旧（lastProbeMeta.at != nowMs）
      hookRef.fn = (c) => { c.state.lastProbeMeta.fresh = false; c.state.lastProbeMeta.at = c.nowMs - 1; };
      e.clock.t += 6000;
      let r = await e.poll();
      let ep = e.watcher.getState().episode;
      let lg = e.log();
      check(r.action === 'modal-gate' && r.reason === 'stale-probe' && e.spawnCalls.length === 0 &&
        !fs.existsSync(launcherFile) && ep && ep.attempts === 0 && ep.phase === 'confirm' &&
        e.watcher.getState().pidAttempts.times.length === 0 &&
        /\[skip\] modal-gate reason=stale-probe pid=32164 episode=1 phase=confirm attempts=0 .*attemptGateAllow=1 attemptGateReason=ok attemptMetaFresh=0 attemptMetaAt=\d+ attemptNowMs=\d+/.test(lg) &&
        !/\[attempt\] no=1/.test(lg) && !/\[probe\] ok pid=32164/.test(lg) && !/\[retry\]/.test(lg),
        'P3-1 fresh 校验最终失败（probe 变旧）→ reason=stale-probe，不写 launcher/不 spawn/不消耗 attempts/pid 预算', { r, ep: ep && { attempts: ep.attempts, phase: ep.phase }, log: lg.slice(-360) });

      // 情况 B：最终校验前 gate 变 deny（钩子篡改 ctx.gate）
      hookRef.fn = (c) => { c.ctx.gate = { allow: false, reason: 'dialog-32770', dialogs: [] }; };
      e.clock.t += 3500;
      r = await e.poll();
      ep = e.watcher.getState().episode;
      lg = e.log();
      const staleLines = (lg.match(/\[skip\] modal-gate reason=stale-probe/g) || []).length;
      check(r.action === 'modal-gate' && r.reason === 'stale-probe' && e.spawnCalls.length === 0 &&
        !fs.existsSync(launcherFile) && ep && ep.attempts === 0 && ep.phase === 'confirm' &&
        e.watcher.getState().pidAttempts.times.length === 0 && staleLines === 2 &&
        /\[skip\] modal-gate reason=stale-probe pid=32164 episode=1 phase=confirm attempts=0 .*attemptGateAllow=0 attemptGateReason=dialog-32770/.test(lg) &&
        !/\[attempt\] no=1/.test(lg),
        'P3-1 fresh 校验最终失败（gate 变 deny）→ 仍 reason=stale-probe 并记录 attemptGateAllow=0/attemptGateReason，不写 launcher/不 spawn/不耗预算', { r, staleLines, log: lg.slice(-420) });
    }

    // ===== 5.39 RC46 P3-2 标题变化恢复延迟：tasklist 滞后 20s / 长期缺 .aep 不再重置稳定起点 =====
    {
      const e = makeWatcherEnv('rc46-title-lag20');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.watcher.getState().episode && e.watcher.getState().episode.titleAep === e.titleB,
        'P3-2 tasklist 滞后场景先 suspect（标题 B）', s.r2);
      const tChange = e.clock.t;
      // 标题立即切到 C（probe 主窗立即变 C）；tasklist 保持 B：即使 probe 首次看到 C(+7s) 后 20s 内、
      // 以及 +21s 的 tasklist 刷新仍返回旧标题 B，直到 +27s 才追上（旧实现会在 +21s 刷新时重置稳定起点 → 42s）
      e.state.titlePath = CN_STATUS_DIR + '\\' + e.titleC;
      e.state.title = 'Adobe After Effects 2026 - ' + e.pathC;
      let attemptedAt = 0;
      let sawStaleBeforeAttempt = false;
      let r = null;
      for (let i = 0; i < 40; i++) {
        e.clock.t += 3500;
        if (e.clock.t - tChange >= 27000) e.procsRef.list = [{ pid: e.state.pid, title: 'Adobe After Effects 2026 - ' + e.pathC }];
        r = await e.poll();
        if (r.action === 'attempted') { attemptedAt = e.clock.t; break; }
      }
      const lagMs = attemptedAt - tChange;
      const ep2 = e.watcher.getState().episode;
      check(attemptedAt > 0 && e.spawnCalls.length === 1 && e.spawnCalls[0].at === attemptedAt &&
        ep2 && ep2.titleAep === e.titleC && ep2.id === 2 &&
        lagMs <= 30000 &&
        /\[suspect\] pid=32164 episode=2 .*titleAep=.*V03_凯文\.aep/.test(e.log()) &&
        /\[episode\] reset reason=title-changed old=.*V02_凯文\.aep new=.*V03_凯文\.aep/.test(e.log()),
        'P3-2 标题立即切 C 但 tasklist 滞后 20s：按 probe 权威标题恢复 ' + lagMs + 'ms 内注入（修复前 ~42000ms），加载中不注入', { lagMs, attemptedAt, ep2: ep2 && { id: ep2.id, titleAep: ep2.titleAep }, spawns: e.spawnCalls.length, log: e.log().slice(-240) });

      const e2 = makeWatcherEnv('rc46-title-noaep');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      e2.procsRef.list = [{ pid: e2.state.pid, title: 'Adobe After Effects 2026' }];
      const t0 = e2.clock.t;
      let attemptedAt2 = 0;
      let noAepListAtAttempt = false;
      let r2 = null;
      for (let i = 0; i < 40; i++) {
        e2.clock.t += 3500;
        r2 = await e2.poll();
        if (r2.action === 'attempted') {
          attemptedAt2 = e2.clock.t;
          noAepListAtAttempt = e2.procsRef.list[0].title.indexOf('.aep') === -1;
          break;
        }
      }
      const epB = e2.watcher.getState().episode;
      const log2 = e2.log();
      check(attemptedAt2 > 0 && e2.spawnCalls.length === 1 && noAepListAtAttempt &&
        epB && epB.titleAep === e2.titleB &&
        attemptedAt2 - t0 >= 16000 && attemptedAt2 - t0 <= 25000 &&
        /\[suspect\] pid=32164 episode=1 .*titleAep=.*V02_凯文\.aep/.test(log2) &&
        !/\[episode\] reset reason=title-changed old=.*V02_凯文\.aep new=-/.test(log2) &&
        /\[attempt\] no=1 .*title="Adobe After Effects 2026 - .*V02_凯文\.aep"/.test(log2),
        'P3-2 tasklist 标题长期缺 .aep：probe 主窗标题兜底 ' + (attemptedAt2 - t0) + 'ms 内注入（不被 tasklist 刷新重置），加载稳定前不注入', { lagMs: attemptedAt2 - t0, ep: epB && { id: epB.id, titleAep: epB.titleAep }, spawns: e2.spawnCalls.length, log: log2.slice(-260) });
    }

    // ===== 5.40 RC46 P3-3 日志隐私：title/fgTitle/winSummary/dialogWins/dialogDetail 统一脱敏 =====
    {
      const driveTitle = 'Adobe After Effects 2026 - C:\\Users\\Alice\\Documents\\秘密项目\\玄策_V02.aep *';
      const uncTitle = 'Adobe After Effects 2026 - \\\\fileserver\\share\\dept\\Bob\\项目_V03.aep';
      const tfD = aeRevive.formatTitleFields(driveTitle);
      const tfU = aeRevive.formatTitleFields(uncTitle);
      const r1 = aeRevive.redactLogPaths('\\\\fileserver\\share\\My Projects\\Bob\\proj v04.aep');
      check(tfD === 'title="Adobe After Effects 2026 - 玄策_V02.aep *" titleLen=' + driveTitle.length &&
        tfU === 'title="Adobe After Effects 2026 - 项目_V03.aep" titleLen=' + uncTitle.length &&
        tfD.indexOf('Users') === -1 && tfD.indexOf('Alice') === -1 && tfD.indexOf('Documents') === -1 &&
        tfU.indexOf('fileserver') === -1 && tfU.indexOf('share') === -1 && tfU.indexOf('Bob') === -1 && tfU.indexOf('dept') === -1 &&
        r1 === 'proj v04.aep' &&
        aeRevive.redactLogPaths('//fileserver/share/dir/proj.aep') === 'proj.aep',
        'P3-3 盘符/UNC/正斜杠 UNC 路径统一折叠为 basename（保留 .aep 与 * 标记，titleLen 保留原长度）', { tfD, tfU, r1 });

      const e = makeWatcherEnv('rc46-privacy');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.state.titlePath = 'C:\\Users\\Alice\\Documents\\秘密项目\\' + e.titleB;
      e.state.title = 'Adobe After Effects 2026 - ' + e.state.titlePath;
      e.procsRef.list = [{ pid: e.state.pid, title: 'Adobe After Effects 2026 - C:\\Users\\Alice\\Documents\\秘密项目\\' + e.titleB }];
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.spawnCalls.length === 0, 'P3-3 隐私场景先 suspect（带盘符路径标题仍可识别工程名）', s.r2);
      e.state.fg = { hwnd: 999, pid: 4242, cls: 'Notepad', title: '\\\\fileserver\\share\\users\\Carol\\note.txt - 记事本' };
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: '\\\\fileserver\\share\\dept\\Bob\\错误对话框.dlg', owner: true, visible: true, enabled: true }];
      e.clock.t += 6000;
      const r = await e.poll();
      const lg = e.log();
      const lastSkip = lg.split('\n').filter(l => /\[skip\] modal-gate reason=dialog-32770/.test(l)).pop() || '';
      const lastBlocked = lg.split('\n').filter(l => /\[blocked\] dialog/.test(l)).pop() || '';
      const leaks = ['Alice', 'Users', 'Documents', '秘密项目', 'fileserver', 'share', 'Bob', 'dept', 'Carol'];
      const leaked = leaks.filter(w => lastSkip.indexOf(w) !== -1 || lastBlocked.indexOf(w) !== -1);
      check(r.action === 'blocked-by-dialog' && e.spawnCalls.length === 0 && leaked.length === 0 &&
        lastSkip.indexOf('title="Adobe After Effects 2026 - ' + e.titleB + '"') !== -1 &&
        lastSkip.indexOf('dialogWins="#32770:错误对话框.dlg(v=1,e=1,own=1,pid=32164,hwnd=200)"') !== -1 &&
        lastSkip.indexOf('fgTitle="note.txt - 记事本"') !== -1 &&
        lastSkip.indexOf('winSummary="AE_CApplication_26.0:Adobe After Effects 2026 - 玄策') !== -1 &&
        lastSkip.indexOf('_V02_(v=1,e=1,o=0,h=0,pid=32164,hwnd=100)') !== -1 &&
        lastBlocked.indexOf('windows=#32770:错误对话框.dlg') !== -1 &&
        lastBlocked.indexOf('dialogDetail="#32770:错误对话框.dlg') !== -1,
        'P3-3 集成：title/fgTitle/winSummary/dialogWins/dialogDetail/windows 全部脱敏，无盘符目录/用户名/UNC 服务器名', { leaks: leaked, lastSkip: lastSkip.slice(0, 520), lastBlocked: lastBlocked.slice(0, 260) });
    }

    // ===== 5.41 RC46 P3-4 launcher 摘要接入 [verify]/[rejected]/[ineffective] + [enter] 行 640 上限 =====
    {
      const tag = 'p32164-e1-a1-abc';
      const realEnter = '[enter] tag=' + tag + ' appVersion=26.0x67 stateFn=1 reviveFn=1 gen=g7 instanceId=inst-0123456789abcdef-ghijkl lastTickAt=1798090000123 lastWatchdogAt=1798089999000 watchdogAgeMs=1123 startedAt=1798080000000 tickAgeMs=3000 busy=0 tickRepeatOk=1 wdRepeatOk=0 tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2';
      const gotLine = aeRevive.extractLauncherLine('1798090000123 ' + realEnter + '\n', '[enter] tag=' + tag + ' ');
      const longLine = aeRevive.extractLauncherLine('1 [' + 'x'.repeat(900) + ']\n', '[xxxx');
      check(realEnter.length > 300 && gotLine === realEnter && /tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2$/.test(gotLine) &&
        longLine.length === 640,
        'P3-4 extractLauncherLine 上限 640：真实长度 [enter]（>300）完整保留 tasks= 末尾，超长行截断到 640', { len: realEnter.length, gotLen: gotLine.length, longLen: longLine.length });
      const chunk = '1798090000123 ' + realEnter + '\n1798090000124 [state] active=1 gen=g7 tasks=tick=repeat statusPath=C:\\Users\\Alice\\x\\inst.json\n1798090000125 [result] mode=soft-revive ok=1\n';
      const sum = aeRevive.extractLauncherSummary(chunk, tag, 0);
      check(sum.indexOf('[enter] tag=' + tag) !== -1 && sum.indexOf('[state]') !== -1 && sum.indexOf('[result]') !== -1 &&
        sum.indexOf('tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2') !== -1 &&
        sum.indexOf('Alice') === -1 && sum.indexOf('Users') === -1 && sum.indexOf('inst.json') !== -1 && sum.length <= 1200,
        'P3-4 extractLauncherSummary 默认上限 1200：提取 [enter]/[state]/[result] 并脱敏路径（保留 basename）', { sum: sum.slice(0, 200), len: sum.length });

      // 集成 A：默认真实 launcher（[enter]/[state]/[result] 均 >300 字符场景）→ [launcher] launcherEnter 完整 + [ineffective] launcherSum
      const eA = makeWatcherEnv('rc46-launcher-sum-ineff');
      eA.writeStatus({ updatedAtMs: eA.clock.t - 210000, filePath: eA.pathA });
      Object.assign(eA.aeState, {
        tickAgeMs: 3000, gen: 'g7', instanceId: 'inst-0123456789abcdef-ghijkl',
        lastTickAt: 1798090000123, lastWatchdogAt: 1798089999000, nowMs: 1798090003123,
        startedAt: 1798080000000, tickRepeatOk: true, watchdogRepeatOk: false,
        taskState: 'tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2'
      });
      await reachSuspect(eA);
      eA.clock.t += 6000;
      let rA = await eA.poll();
      const tA = eA.clock.t;
      check(rA.action === 'attempted' && rA.attempt === 1 && eA.spawnCalls.length === 1, 'P3-4 集成A：attempt1（默认真实 launcher 写入日志）', rA);
      eA.clock.t += 3500;
      rA = await eA.poll();
      const launcherLogLine = eA.log().split('\n').filter(l => /\[launcher\] attempt=1 entered/.test(l)).pop() || '';
      check(rA.action === 'verify-wait' && /launcherEnter="\[enter\] tag=p32164-e1-a1-/.test(launcherLogLine) &&
        /lastTickAt=1798090000123 lastWatchdogAt=1798089999000 watchdogAgeMs=4123 startedAt=1798080000000 tickAgeMs=3000 busy=0 tickRepeatOk=1 wdRepeatOk=0 tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2/.test(launcherLogLine) &&
        launcherLogLine.length > 300,
        'P3-4 集成A：[launcher] launcherEnter 保留完整 [enter] 行（13 位时间戳/长 instanceId/末尾 tasks=，>300 字符不截断）', { len: launcherLogLine.length, launcherLogLine: launcherLogLine.slice(0, 420) });
      eA.clock.t = tA + 25000;
      rA = await eA.poll();
      const ineffLine = eA.log().split('\n').filter(l => /\[ineffective\] /.test(l)).pop() || '';
      check(rA.action === 'ineffective' && ineffLine.indexOf('launcherSum="') !== -1 &&
        ineffLine.indexOf('[enter] tag=p32164-e1-a1-') !== -1 && ineffLine.indexOf('[result] mode=healthy-skip') !== -1 &&
        ineffLine.indexOf('tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2') !== -1 &&
        ineffLine.indexOf('Alice') === -1,
        'P3-4 集成A：[ineffective] 带 launcherSum（[enter]/[state]/[result] 摘要含完整 tasks=），非死代码', { ineffLine: ineffLine.slice(0, 520) });

      // 集成 B：无 [enter] 但 launcher 写了 [soft]/[result] → [verify]/[rejected] 带 launcherSum（路径脱敏）
      const eB = makeWatcherEnv('rc46-launcher-sum-rej');
      eB.writeStatus({ updatedAtMs: eB.clock.t - 210000, filePath: eB.pathA });
      eB.spawnRef.fn = () => {
        fs.appendFileSync(eB.launcherLogPath, '1798090000200 [soft] revOk=0 tickAgeMsAfter=none activeAfter=1 statusPath=C:\\Users\\Alice\\secret\\inst.json\n1798090000201 [result] mode=soft-failed tickAgeMsAfter=none tasks=tick=repeat,wd=off\n', 'utf8');
        return { ok: true, pid: 8888 };
      };
      await reachSuspect(eB);
      eB.clock.t += 6000;
      let rB = await eB.poll();
      const tB = eB.clock.t;
      check(rB.action === 'attempted' && rB.attempt === 1, 'P3-4 集成B：attempt1（无 [enter]，仅 [soft]/[result] 日志）', rB);
      eB.clock.t = tB + 25000;
      rB = await eB.poll();
      const rejLine = eB.log().split('\n').filter(l => /\[rejected\] /.test(l)).pop() || '';
      const verLine = eB.log().split('\n').filter(l => /\[verify\] attempt=1 /.test(l)).pop() || '';
      check(rB.action === 'rejected' && rejLine.indexOf('launcherSum="') !== -1 &&
        rejLine.indexOf('[soft] revOk=0') !== -1 && rejLine.indexOf('[result] mode=soft-failed') !== -1 &&
        rejLine.indexOf('tasks=tick=repeat,wd=off') !== -1 &&
        rejLine.indexOf('Alice') === -1 && rejLine.indexOf('Users') === -1 && rejLine.indexOf('secret') === -1 &&
        rejLine.indexOf('inst.json') !== -1 &&
        verLine.indexOf('launcherSum="') !== -1 && /launcherSum=".*\[result\] mode=soft-failed/.test(verLine),
        'P3-4 集成B：[rejected]/[verify] 带 launcherSum（[soft]/[result] 摘要，路径脱敏为 basename）', { rejLine: rejLine.slice(0, 460), verLine: verLine.slice(-260) });
    }

    // ===== 5.42 RC46 P3-5/P3-6 schema2 未知字段 fail-closed + 主窗 mainHwnd + gate 违规窗诊断 =====
    {
      const mainS2 = { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - C:\\Users\\Alice\\proj_V02.aep', owner: false, visible: true, enabled: true, hung: false, lastActivePopup: 100 };
      const mkS2 = (over) => Object.assign({
        ok: true, schema: 2, fgErr: false, hungErr: false,
        procs: [{ id: 7, responding: true, title: 'Adobe After Effects 2026 - proj_V02.aep', path: 'C:\\AE\\AfterFX.exe', startMs: 1000, mainHwnd: 100, hung: false }],
        windows: [Object.assign({}, mainS2)],
        fg: { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - proj_V02.aep' }
      }, over || {});
      check(aeRevive.evaluateModalGate(mkS2(), 7).allow === true &&
        aeRevive.evaluateModalGate(mkS2({ fgErr: true }), 7).reason === 'probe-field-error' &&
        aeRevive.evaluateModalGate(mkS2({ hungErr: true }), 7).reason === 'probe-field-error' &&
        aeRevive.evaluateModalGate(mkS2({ fg: null }), 7).reason === 'fg-unknown' &&
        aeRevive.evaluateModalGate(mkS2({ windows: [Object.assign({}, mainS2, { lastActivePopup: null })] }), 7).reason === 'last-active-popup-unknown' &&
        aeRevive.evaluateModalGate(mkS2({ procs: [{ id: 7, responding: true, startMs: 1000, mainHwnd: 100, hung: null }], windows: [Object.assign({}, mainS2, { hung: null })] }), 7).reason === 'hung-unknown',
        'P3-5 schema2 严格模式：fgErr/hungErr→probe-field-error；缺 fg/lastActivePopup/hung → deny（未知不当干净）', null);

      const normMissing = aeRevive.normalizeProbeResult(JSON.stringify({
        ok: true, schema: 2,
        procs: [{ id: 7, responding: true, mainHwnd: 100, path: 'C:\\AE\\AfterFX.exe', startMs: 1000 }],
        windows: [{ hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - proj_V02.aep', visible: true, enabled: true }],
        fg: null
      }));
      const normHungMissing = aeRevive.normalizeProbeResult(JSON.stringify({
        ok: true, schema: 2, procs: [{ id: 7, responding: true, mainHwnd: 100 }],
        windows: [{ hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'x - B.aep', visible: true, enabled: true, lastActivePopup: 100 }],
        fg: { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'x' }
      }));
      const normLegacy = aeRevive.normalizeProbeResult(JSON.stringify({
        ok: true, procs: [{ id: 7, responding: true, mainHwnd: 100 }],
        windows: [{ hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'x - B.aep', visible: true, enabled: true }]
      }));
      check(normMissing.schema === 2 && normMissing.fgErr === false && normMissing.hungErr === false &&
        normMissing.windows[0].hung === null && normMissing.windows[0].lastActivePopup === null && normMissing.procs[0].hung === null &&
        aeRevive.evaluateModalGate(normMissing, 7).reason === 'last-active-popup-unknown' &&
        aeRevive.evaluateModalGate(normHungMissing, 7).reason === 'hung-unknown' &&
        normLegacy.schema === 0 && normLegacy.windows[0].hung === false && normLegacy.windows[0].lastActivePopup === 0 &&
        aeRevive.evaluateModalGate(normLegacy, 7).allow === true,
        'P3-5 normalizeProbeResult：schema2 缺失字段归一为 null（未知→deny），无 schema 旧桩保持 false/0 兼容（仍 allow）',
        { gNm: aeRevive.evaluateModalGate(normMissing, 7).reason, gHung: aeRevive.evaluateModalGate(normHungMissing, 7).reason, gLegacy: aeRevive.evaluateModalGate(normLegacy, 7).reason });

      const ps = aeRevive.PROBE_PS;
      check(/schema=2/.test(ps) && /fgErr=\$fgErr/.test(ps) && /hungErr=\$hungErr/.test(ps) &&
        /\$fgErr = \$false/.test(ps) && /\$hungErr = \$false/.test(ps) && /\$fgErr = \$true/.test(ps) && /\$hungErr = \$true/.test(ps) &&
        /hungFlag = IsHungAppWindow\(h\) \? "1" : "0"/.test(ps) && /hungFlag = "-1"/.test(ps) && /fgErr=\$fgErr; hungErr=\$hungErr/.test(ps),
        'P3-5 PROBE_PS 输出 schema=2 并捕获 Foreground()/Hung() 失败（fgErr/hungErr 标记）', null);

      const winsS2 = [
        { hwnd: 101, pid: 7, cls: 'AE_CApplication_26.0', title: '', visible: false, enabled: true, hung: false, lastActivePopup: 0, owner: false },
        { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - proj_V02.aep', visible: true, enabled: true, hung: false, lastActivePopup: 100, owner: false }
      ];
      const popTitle = '\\\\fileserver\\share\\dept\\Bob\\浮动面板.dlg';
      const popWin = { hwnd: 200, pid: 7, cls: 'AE_FloatingPanel', title: popTitle, owner: true, visible: true, enabled: true, hung: false, lastActivePopup: 200 };
      const gLap = aeRevive.evaluateModalGate(mkS2({ windows: [winsS2[0], Object.assign({}, winsS2[1], { lastActivePopup: 200 }), popWin], fg: { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: 'x' } }), 7);
      const gFg = aeRevive.evaluateModalGate(mkS2({ windows: [winsS2[0], winsS2[1], popWin], fg: { hwnd: 200, pid: 7, cls: 'AE_FloatingPanel', title: popTitle } }), 7);
      const sumPop = aeRevive.summarizeOneWindow(popWin);
      check(aeRevive.findMainWindow(winsS2, 7, 100).hwnd === 100 && aeRevive.findMainWindow(winsS2, 7, 0).hwnd === 100 &&
        aeRevive.findMainWindow([winsS2[0], { hwnd: 105, pid: 7, cls: 'AE_CApplication_26.0', title: 'HasTitle - B.aep', visible: false, enabled: true }], 7, 0).hwnd === 105 &&
        gLap.reason === 'last-active-popup' && gLap.lastActivePopupWin && gLap.lastActivePopupWin.hwnd === 200 &&
        gFg.reason === 'foreground-non-main' && gFg.foregroundWin && gFg.foregroundWin.hwnd === 200 &&
        sumPop === 'AE_FloatingPanel:浮动面板.dlg(v=1,e=1,own=1,h=0,pid=7,hwnd=200)',
        'P3-6 findMainWindow 优先 mainHwnd（多 AE_CApplication* 窗）；gate 返回 lastActivePopupWin/foregroundWin 且摘要脱敏', { gLap: gLap.reason, gFg: gFg.reason, sumPop });

      const e6 = makeWatcherEnv('rc46-gate-wininfo');
      e6.writeStatus({ updatedAtMs: e6.clock.t - 210000, filePath: e6.pathA });
      const s6 = await reachSuspect(e6);
      check(s6.r2.action === 'suspect', 'P3-6 集成场景先 suspect', s6.r2);
      e6.state.mainLastActivePopup = 200;
      e6.state.windowsExtra = [{ hwnd: 200, cls: 'AE_FloatingPanel', title: '\\\\fileserver\\share\\dept\\Bob\\浮动面板.dlg', owner: true, visible: true, enabled: true, hung: false }];
      e6.clock.t += 6000;
      let r6 = await e6.poll();
      const lapLine = e6.log().split('\n').filter(l => /\[skip\] modal-gate reason=last-active-popup/.test(l)).pop() || '';
      check(r6.action === 'modal-gate' && r6.reason === 'last-active-popup' && e6.spawnCalls.length === 0 &&
        /lastActivePopupHwnd=200 lastActivePopupWin="AE_FloatingPanel:浮动面板\.dlg\(v=1,e=1,own=1,h=0,pid=32164,hwnd=200\)"/.test(lapLine) &&
        lapLine.indexOf('fileserver') === -1 && lapLine.indexOf('share') === -1 && lapLine.indexOf('Bob') === -1 && lapLine.indexOf('dept') === -1,
        'P3-6 集成：last-active-popup skip 记录 lastActivePopupWin 诊断（cls/脱敏 title/visible/enabled/hung/pid/hwnd）', { r6, lapLine: lapLine.slice(-340) });
      e6.state.mainLastActivePopup = 100;
      e6.state.fg = { hwnd: 200, pid: e6.state.pid, cls: 'AE_FloatingPanel', title: 'C:\\Users\\Alice\\AppData\\Roaming\\浮动面板.dlg' };
      e6.clock.t += 6000;
      r6 = await e6.poll();
      const fgLine = e6.log().split('\n').filter(l => /\[skip\] modal-gate reason=foreground-non-main/.test(l)).pop() || '';
      check(r6.action === 'modal-gate' && r6.reason === 'foreground-non-main' && e6.spawnCalls.length === 0 &&
        /fgWinInfo="AE_FloatingPanel:浮动面板\.dlg\(v=1,e=1,own=1,h=0,pid=32164,hwnd=200\)"/.test(fgLine) &&
        /fgTitle="浮动面板\.dlg"/.test(fgLine) &&
        fgLine.indexOf('Alice') === -1 && fgLine.indexOf('Users') === -1 && fgLine.indexOf('AppData') === -1,
        'P3-6 集成：foreground-non-main skip 记录 fgWinInfo（窗口 cls/脱敏 title/visible/enabled/hung/pid/hwnd）+ fgTitle 脱敏', { r6, fgLine: fgLine.slice(-340) });
    }

    // ===== 5.43 RC46 P3-7/P3-10 gate 清除/重记、[retry] gateWaitMs、时钟回拨、窗口摘要优先级 =====
    {
      // (a) 健康区间清除 gateWait：只写一条 [gate] cleared（why=healthy），之后不再重复
      const e = makeWatcherEnv('rc46-gate-healthy-clear');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect', 'P3-7 场景先 suspect', s.r2);
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e.clock.t += 6000;
      let r = await e.poll();
      check(r.action === 'blocked-by-dialog' && e.watcher.getState().gateWait && e.watcher.getState().episode.gateBlocked === true,
        'P3-7 对话框出现 → blocked 且 gateWait/gateBlocked 置位', r);
      e.state.windowsExtra = [];
      e.writeStatus({ updatedAtMs: e.clock.t, filePath: e.pathA });
      e.clock.t += 3500;
      r = await e.poll();
      const clearedCount1 = (e.log().match(/\[gate\] cleared /g) || []).length;
      const clearedLine = e.log().split('\n').filter(l => /\[gate\] cleared /.test(l)).pop() || '';
      e.clock.t += 3500;
      const rH = await e.poll();
      const clearedCount2 = (e.log().match(/\[gate\] cleared /g) || []).length;
      check(rH.action === 'healthy' && e.watcher.getState().gateWait === null && clearedCount1 === 1 && clearedCount2 === 1 &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 waitedMs=\d+ skipCount=1 phase=confirm why=healthy note=probe-cache-restored/.test(clearedLine),
        'P3-7 健康区间清除 gateWait：仅一条 [gate] cleared（why=healthy，含 waitedMs/skipCount），后续 poll 不重复', { rH, clearedCount1, clearedCount2, clearedLine });

      // (a2) pre-suspect 门控解释放后清除 gate: 去重 key，同一 reason 再次出现会重新记 [skip] modal-gate（且 cleared 只有一条）
      const e2 = makeWatcherEnv('rc46-gate-presuspect-clear');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      const dlg = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e2.state.windowsExtra = dlg.slice();
      let r2 = await e2.poll();
      const skip1 = (e2.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length;
      e2.state.windowsExtra = [];
      let cleared2 = 0;
      for (let i = 0; i < 8 && cleared2 === 0; i++) {
        e2.clock.t += 3500;
        r2 = await e2.poll();
        cleared2 = (e2.log().match(/\[gate\] cleared /g) || []).length;
      }
      const clearedLine2 = e2.log().split('\n').filter(l => /\[gate\] cleared /.test(l)).pop() || '';
      e2.state.windowsExtra = dlg.slice();
      e2.clock.t += 6000; // > probeCacheMs 强制 fresh probe 发现重新出现的对话框
      r2 = await e2.poll();
      const skip2 = (e2.log().match(/\[skip\] modal-gate reason=dialog-32770/g) || []).length;
      const cleared2b = (e2.log().match(/\[gate\] cleared /g) || []).length;
      check(skip1 === 1 && cleared2 === 1 && skip2 === 2 && cleared2b === 1 &&
        /\[gate\] cleared pid=32164 reason=dialog-32770 waitedMs=\d+ skipCount=0 why=pre-suspect-clean note=probe-cache-restored/.test(clearedLine2),
        'P3-7 pre-suspect 门控清除（无 episode）：[gate] cleared 仅一条；gate: 去重 key 被清除，同一对话框再次出现会重新记 [skip] modal-gate', { skip1, cleared2, skip2, cleared2b, log: e2.log().slice(-300) });

      // (b) [retry] gateWaitMs：退避门控阻塞 7s 后清除 → [retry] 记 gateWaitMs=7000 gateSkipCount=2（不再恒为 0）
      const e3 = makeWatcherEnv('rc46-retry-gatewait');
      e3.writeStatus({ updatedAtMs: e3.clock.t - 210000, filePath: e3.pathA });
      e3.spawnRef.fn = () => ({ ok: true, pid: 8888 });
      await reachSuspect(e3);
      e3.clock.t += 6000;
      let r3 = await e3.poll();
      const t1 = e3.clock.t;
      check(r3.action === 'attempted' && r3.attempt === 1, 'P3-7 [retry] gateWaitMs 场景 attempt1', r3);
      e3.clock.t = t1 + 24500; r3 = await e3.poll();
      e3.clock.t = t1 + 28000; r3 = await e3.poll();
      check(r3.action === 'rejected' && e3.watcher.getState().episode.phase === 'backoff', 'P3-7 [retry] gateWaitMs 场景 rejected 进入退避', r3);
      e3.clock.t = t1 + 88000 - 3500; r3 = await e3.poll();
      e3.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误: 脚本错误', owner: true, visible: true, enabled: true }];
      e3.clock.t = t1 + 88000; r3 = await e3.poll();
      e3.clock.t = t1 + 91500; r3 = await e3.poll();
      const blockedLine = r3.action === 'blocked-by-dialog';
      e3.state.windowsExtra = [];
      e3.clock.t = t1 + 95000; r3 = await e3.poll();
      const retryLine = e3.log().split('\n').filter(l => /\[retry\] /.test(l)).pop() || '';
      const cleared3 = (e3.log().match(/\[gate\] cleared /g) || []).length;
      check(blockedLine && r3.action === 'attempted' && r3.attempt === 2 && e3.spawnCalls.length === 2 &&
        cleared3 === 1 &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 waitedMs=7000 skipCount=2 phase=backoff why=pre-suspect-clean/.test(e3.log()) &&
        /\[retry\] attempt-next=2 pid=32164 .*gate=allow probeFresh=1 probeAgeMs=0 gateWaitMs=7000 gateSkipCount=2/.test(retryLine),
        'P3-7 [retry] gateWaitMs/gateSkipCount 记录本次退避门控实际等待 7000ms/2 次 skip（修复前恒 0）', { r3, cleared3, retryLine: retryLine.slice(0, 320) });

      // (c) 时钟回拨（now < probeCache.at）强制重新 probe，不把旧缓存当 age=0/fresh
      const e4 = makeWatcherEnv('rc46-clock-rollback');
      e4.writeStatus({ updatedAtMs: e4.clock.t - 210000, filePath: e4.pathA });
      const s4 = await reachSuspect(e4);
      check(s4.r2.action === 'suspect', 'P3-10 时钟回拨场景先 suspect', s4.r2);
      const pBefore = e4.getProbeCalls();
      e4.clock.t -= 1000;
      const r4 = await e4.poll();
      const st4 = e4.watcher.getState();
      check(r4.action === 'confirm-wait' && r4.sinceMs === -1000 && e4.getProbeCalls() === pBefore + 1 &&
        st4.lastProbeMeta && st4.lastProbeMeta.fresh === true && st4.lastProbeMeta.at === e4.clock.t && st4.lastProbeMeta.ageMs === 0 &&
        e4.spawnCalls.length === 0,
        'P3-10 时钟回拨（now < probeCache.at）强制重新 probe（fresh/ageMs=0/at=now），不把旧缓存当 age=0 放行', { r4, probeDelta: e4.getProbeCalls() - pBefore, meta: st4.lastProbeMeta });

      // (d) summarizeTopWindows / summarizeDialogsDetailed 优先级与上限：主窗/对话框不被普通窗口挤出，标题脱敏
      const manyWins = [];
      for (let i = 0; i < 10; i++) manyWins.push({ cls: 'Chrome_WidgetWin_1', title: 'n' + i, visible: true, enabled: true, pid: 32164, hwnd: 500 + i });
      manyWins.push({ cls: '#32770', title: 'C:\\Users\\Alice\\err.dlg', visible: false, enabled: false, pid: 32164, hwnd: 200 });
      manyWins.push({ cls: 'AE_CApplication_26.0', title: 'Adobe After Effects 2026 - \\\\srv\\share\\u\\V02.aep', visible: true, enabled: true, pid: 32164, hwnd: 100 });
      const top = aeRevive.summarizeTopWindows(manyWins, 6);
      const manyDialogs = [];
      for (let i = 0; i < 8; i++) manyDialogs.push({ hwnd: 300 + i, pid: 1, cls: '#32770', title: 'Synthetic' + i, visible: false, enabled: false, owner: false });
      manyDialogs.push({ hwnd: 200, pid: 1, cls: '#32770', title: 'C:\\Users\\Alice\\真的错误.dlg', visible: true, enabled: true, owner: true });
      const dsum = aeRevive.summarizeDialogsDetailed(manyDialogs, 6);
      check(top.indexOf('AE_CApplication_26.0:Adobe After Effects 2026 - V02.aep(') !== -1 &&
        top.indexOf('#32770:err.dlg(') !== -1 && top.indexOf('+6') !== -1 &&
        top.indexOf('Alice') === -1 && top.indexOf('srv') === -1 && top.indexOf('share') === -1 &&
        top.split(' ; ').length === 7 &&
        dsum.indexOf('#32770:真的错误.dlg(v=1,e=1,own=1,pid=1,hwnd=200)') === 0 &&
        dsum.indexOf('+3 more') !== -1 && dsum.indexOf('Alice') === -1,
        'P3-10 summarizeTopWindows 主窗/#32770 优先（不被 10 个普通窗挤出，+6 余数）；dialogs 可见优先（+3 more）；标题脱敏', { top, dsum });
    }

    // ===== 5.44 RC46 R2-1/R2-7/R2-8 强信号同工程 stale 节流只读预检（S1 / S4 / S3） =====
    {
      // S1（R2-1）：状态工程 A 过期 210s；进程/tasklist 标题 A（同工程，看似 healthy）；用户切到 C；tasklist 缓存 20s 内仍返回 A。
      // 期望：节流只读预检 probe 在切换后 <=7s 发现 probe 主窗标题 C；按 probe 权威标题重新稳定 12s + 确认窗 4s → attempt <=30s；
      //       切后至 attempt 的 probe 次数 <=5（约每 7s 一次）；tasklist 刷新前不建 episode、不注入。
      const e = makeWatcherEnv('rc46-r2-s1-precheck');
      e.setTitlePath(e.pathA);
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const r0 = await e.poll(); // t0：同工程 stale 首轮：刷新 tasklist 缓存（20s 后刷新）+ 首轮节流只读预检 probe（标题 A == 状态 A）
      check(r0.action === 'observe' && e.spawnCalls.length === 0 && e.watcher.getState().episode === null &&
        e.getProbeCalls() === 1 && e.procsRef.calls === 1,
        'R2-1 S1 初始：同工程 stale（标题 A == 状态 A）只记 observe，0 episode/0 spawn，仅 1 次节流只读预检探测', { r0, probes: e.getProbeCalls() });
      const tChange = e.clock.t;
      e.setListFn(() => [{
        pid: e.state.pid,
        title: 'Adobe After Effects 2026 - ' + CN_STATUS_DIR + '\\' + ((e.clock.t - tChange >= 20000) ? e.titleC : e.titleA)
      }]);
      e.state.titlePath = CN_STATUS_DIR + '\\' + e.titleC;
      e.state.title = 'Adobe After Effects 2026 - ' + e.pathC; // probe 主窗/进程标题立即变 C；tasklist 仍滞后（20s 缓存）
      const pAtChange = e.getProbeCalls();
      let attemptedAt1 = 0;
      let r1 = null;
      let suspectBeforeRefresh = false;
      for (let i = 0; i < 20; i++) {
        e.clock.t += 3500;
        r1 = await e.poll();
        if (e.clock.t - tChange < 20000 && (r1.action === 'suspect' || r1.action === 'attempted' || r1.action === 'confirm-wait')) suspectBeforeRefresh = true;
        if (r1.action === 'attempted') { attemptedAt1 = e.clock.t; break; }
      }
      const s1Lag = attemptedAt1 - tChange;
      const s1ProbesAfter = e.getProbeCalls() - pAtChange;
      const ep1 = e.watcher.getState().episode;
      const log1 = e.log();
      const precheckLogs = (log1.match(/note=precheck-probe-found-new-title/g) || []).length;
      check(attemptedAt1 > 0 && e.spawnCalls.length === 1 && e.spawnCalls[0].at === attemptedAt1 &&
        ep1 && ep1.id === 1 && ep1.titleAep === e.titleC && ep1.attempts === 1 &&
        s1Lag >= 20000 && s1Lag <= 30000 && s1ProbesAfter >= 3 && s1ProbesAfter <= 5 &&
        suspectBeforeRefresh === false && precheckLogs === 1 &&
        /\[observe\] pid=32164 titleMismatch=1 statusAgeMs=\d+ statusFile=current_engineering_ae\.inst1\.json titleAep=.*V03_凯文\.aep titleSource=probe-main note=precheck-probe-found-new-title/.test(log1) &&
        /\[suspect\] pid=32164 episode=1 .*titleAep=.*V03_凯文\.aep/.test(log1) &&
        /\[attempt\] no=1 episode=1 .*title="Adobe After Effects 2026 - .*V03_凯文\.aep"/.test(log1),
        'R2-1 S1（标题 A→C、tasklist 滞后 20s）：节流只读预检 probe 发现新标题，按 probe 权威完成 12s 稳定 + 4s 确认窗，' + s1Lag + 'ms 内注入（<=30000ms；修复前 42000ms），切后 probe ' + s1ProbesAfter + ' 次（<=5），tasklist 刷新前不注入', { s1Lag, s1ProbesAfter, precheckLogs, suspectBeforeRefresh, ep: ep1 && { id: ep1.id, titleAep: ep1.titleAep, attempts: ep1.attempts }, log: log1.slice(-340) });

      // S4（R2-7）：tasklist 标题长期无 .aep（Adobe After Effects 2026）、状态过期 >=200s、probe 主窗标题 == 状态工程 A。
      // 期望：兜底 probe 受 precheckNoAepProbeMinMs=20000 节流（30 poll / 105s 内 <=8 次，旧实现每 5–7s 一次 ~15 次）；不注入、不建 episode。
      const e2 = makeWatcherEnv('rc46-r2-s4-noaep');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      e2.procsRef.list = [{ pid: e2.state.pid, title: 'Adobe After Effects 2026' }];
      e2.state.title = 'Adobe After Effects 2026';                   // 进程/tasklist 标题长期无 .aep
      e2.state.mainTitle = 'Adobe After Effects 2026 - ' + e2.pathA; // probe 主窗标题 == 状态工程 A（同工程）
      let s4AllObserve = true;
      let s4R = null;
      for (let i = 0; i < 30; i++) {
        e2.clock.t += 3500;
        s4R = await e2.poll();
        if (!(s4R.action === 'observe' || s4R.action === 'healthy')) s4AllObserve = false;
      }
      const s4Probes = e2.getProbeCalls();
      const log2 = e2.log();
      check(s4AllObserve && e2.spawnCalls.length === 0 && e2.watcher.getState().episode === null &&
        s4Probes >= 3 && s4Probes <= 8 &&
        (log2.match(/note=tasklist-title-missing-probe-fallback/g) || []).length === 1 &&
        !/\[suspect\]/.test(log2) && !/\[attempt\]/.test(log2),
        'R2-7 S4（tasklist 标题长期无 .aep、状态过期、probe 主窗标题 == 状态工程 A）：兜底 probe 受 20s 节流（30 poll 内 ' + s4Probes + ' 次 <=8，旧实现 ~15 次），0 注入/0 episode，同工程只记 1 条 observe', { s4Probes, allObserve: s4AllObserve, last: s4R, log: log2.slice(-260) });

      // S3（R2-8）：tasklist 标题过期不一致（B != 状态 A）但 probe 主窗标题 == 状态工程 A（同工程）→ ownedMismatch=false → healthy，0 注入。
      // 变异 ownedMismatch=true（或 curMismatch=true）时本用例必须 FAIL（旧 m5 漏网项）。
      const e3 = makeWatcherEnv('rc46-r2-s3-sameproj');
      e3.writeStatus({ updatedAtMs: e3.clock.t - 210000, filePath: e3.pathA });
      e3.setTitlePath(e3.pathB); // tasklist/进程标题 B（!= 状态工程 A）
      e3.state.mainTitle = 'Adobe After Effects 2026 - ' + e3.pathA; // probe 主窗标题 == 状态工程 A
      let s3AllHealthy = true;
      let s3Last = null;
      for (let i = 0; i < 12; i++) {
        e3.clock.t += 3500;
        s3Last = await e3.poll();
        if (!(s3Last.action === 'healthy' && s3Last.reason === 'owned-status-below-threshold')) s3AllHealthy = false;
      }
      check(e3.spawnCalls.length === 0 && e3.watcher.getState().episode === null && s3AllHealthy,
        'R2-8 S3（tasklist 过期不一致 B、probe 主窗标题 == 状态工程 A）：同工程守卫 ownedMismatch=false → 每轮 healthy owned-status-below-threshold，0 spawn/0 episode', { spawns: e3.spawnCalls.length, allHealthy: s3AllHealthy, last: s3Last, probes: e3.getProbeCalls() });
    }

    // ===== 5.45 RC46 R2-2 watcher 自身路径字段脱敏（statusDir/launcher/launcherLog/exe/launcherWouldBe/path=/launcher-log-unavailable/write-launcher-err） =====
    {
      const leaks = ['Alice', 'Users', 'AppData', 'Temp', 'Administrator', 'watch-rc46-ownpaths', 'fileserver', 'share', 'dept', 'Bob', 'C:\\', 'D:\\'];
      const noLeak = (line) => leaks.every(w => line.indexOf(w) === -1);
      check(aeRevive.redactLogPaths('C:\\Users\\Alice\\AppData\\Roaming\\x\\ae-revive-launch.jsx') === 'ae-revive-launch.jsx' &&
        aeRevive.redactLogPaths('\\\\fileserver\\share\\dept\\Bob\\AfterFX.exe') === 'AfterFX.exe',
        'R2-2 redactLogPaths：watcher 自身路径字段折叠为 basename（盘符/UNC）', null);

      // (a) [start] statusDir=basename；[attempt] exe/launcher/launcherLog=basename
      const e = makeWatcherEnv('rc46-ownpaths-attempt');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      e.watcher.start();
      e.watcher.stop();
      const startLine = e.log().split('\n').filter(l => /\[start\] /.test(l)).pop() || '';
      await reachSuspect(e);
      e.clock.t += 6000;
      const rA = await e.poll();
      const attemptLine = e.log().split('\n').filter(l => /\[attempt\] no=1 episode=1 pid=32164 tag=/.test(l)).pop() || '';
      check(rA.action === 'attempted' && startLine.indexOf('statusDir=status ') !== -1 &&
        attemptLine.indexOf(' exe=AfterFX.exe ') !== -1 && attemptLine.indexOf(' launcher=ae-revive-launch.jsx ') !== -1 &&
        attemptLine.indexOf(' launcherLog=pst-ae-revive.log ') !== -1 &&
        noLeak(startLine) && noLeak(attemptLine),
        'R2-2 [start] statusDir 与 [attempt] exe/launcher/launcherLog 只写 basename，日志无盘符目录/用户名', { startLine: startLine.slice(0, 170), attemptLine: attemptLine.slice(0, 300) });

      // (b) observe 模式 would-suspect / would-attempt 的 launcherWouldBe
      const eO = makeWatcherEnv('rc46-ownpaths-observe', { env: { AE_REVIVE_MODE: 'observe' } });
      eO.writeStatus({ updatedAtMs: eO.clock.t - 210000, filePath: eO.pathA });
      await eO.poll();
      eO.clock.t += 20000;
      const rO1 = await eO.poll();
      eO.clock.t += 4000;
      const rO2 = await eO.poll();
      const wouldSuspect = eO.log().split('\n').filter(l => /\[observe\] would-suspect /.test(l)).pop() || '';
      const wouldAttempt = eO.log().split('\n').filter(l => /\[observe\] would-attempt /.test(l)).pop() || '';
      check(rO1.action === 'would-suspect' && rO2.action === 'would-attempt' &&
        wouldSuspect.indexOf('launcherWouldBe=ae-revive-launch.jsx ') !== -1 &&
        wouldAttempt.indexOf('launcherWouldBe=ae-revive-launch.jsx ') !== -1 &&
        noLeak(wouldSuspect) && noLeak(wouldAttempt),
        'R2-2 [observe] would-suspect/would-attempt 的 launcherWouldBe 只写 basename', { rO1, rO2, wouldSuspect: wouldSuspect.slice(0, 220), wouldAttempt: wouldAttempt.slice(0, 260) });

      // (c) bad-exe path=：盘符与 UNC 均只写 basename
      const eB = makeWatcherEnv('rc46-ownpaths-badexe');
      eB.writeStatus({ updatedAtMs: eB.clock.t - 210000, filePath: eB.pathA });
      eB.state.exePath = 'C:\\Users\\Alice\\Tools\\not-ae.exe';
      const rB1 = await eB.poll();
      eB.state.exePath = '\\\\fileserver\\share\\dept\\Bob\\bad.exe';
      eB.clock.t += 5000;
      const rB2 = await eB.poll();
      const beLog = eB.log().split('\n').filter(l => /\[skip\] bad-exe /.test(l));
      check(rB1.action === 'bad-exe' && rB2.action === 'bad-exe' && beLog.length === 2 &&
        beLog[0].indexOf('path=not-ae.exe') !== -1 && beLog[1].indexOf('path=bad.exe') !== -1 &&
        noLeak(beLog[0]) && noLeak(beLog[1]),
        'R2-2 bad-exe path= 只写 basename（盘符与 UNC 均脱敏）', { beLog: beLog.map(l => l.slice(0, 140)) });

      // (d) launcher-log-unavailable path= 与 err= 中的盘符路径
      const baseFs = fs;
      const targetLog = { p: '' };
      const wrapFs1 = Object.create(baseFs);
      wrapFs1.statSync = function (p, o2) {
        if (targetLog.p && path.resolve(String(p || '')).toLowerCase() === path.resolve(targetLog.p).toLowerCase()) {
          const err = new Error("EACCES: permission denied, stat 'C:\\Users\\Alice\\AppData\\Local\\Temp\\pst-ae-revive.log'");
          err.code = 'EACCES';
          throw err;
        }
        return baseFs.statSync(p, o2);
      };
      const eL = makeWatcherEnv('rc46-ownpaths-logstat', { fs: wrapFs1 });
      targetLog.p = eL.launcherLogPath;
      eL.writeStatus({ updatedAtMs: eL.clock.t - 210000, filePath: eL.pathA });
      await reachSuspect(eL);
      eL.clock.t += 4000;
      const rL = await eL.poll();
      const lul = eL.log().split('\n').filter(l => /\[skip\] launcher-log-unavailable /.test(l)).pop() || '';
      check(rL.action === 'log-unavailable' && lul.indexOf('launcher-log-unavailable path=pst-ae-revive.log ') !== -1 &&
        /err=EACCES: permission denied, stat 'pst-ae-revive\.log' ioFailures=1/.test(lul) && noLeak(lul),
        'R2-2 launcher-log-unavailable path=/err= 中的盘符路径脱敏为 basename', { lul: lul.slice(0, 260) });

      // (e) write-launcher-err 错误消息中的盘符路径
      const targetLauncher = { p: '' };
      const wrapFs2 = Object.create(baseFs);
      wrapFs2.writeFileSync = function (p, data, enc) {
        if (targetLauncher.p && path.resolve(String(p || '')).toLowerCase() === path.resolve(targetLauncher.p).toLowerCase()) {
          const err = new Error("EACCES: permission denied, open 'C:\\Users\\Alice\\AppData\\Roaming\\x\\ae-revive-launch.jsx'");
          err.code = 'EACCES';
          throw err;
        }
        return baseFs.writeFileSync(p, data, enc);
      };
      const eW = makeWatcherEnv('rc46-ownpaths-writefail', { fs: wrapFs2 });
      targetLauncher.p = path.join(eW.userDataDir, 'ae-revive-launch.jsx');
      eW.writeStatus({ updatedAtMs: eW.clock.t - 210000, filePath: eW.pathA });
      await reachSuspect(eW);
      eW.clock.t += 4000;
      const rW = await eW.poll();
      const wl = eW.log().split('\n').filter(l => /\[skip\] write-launcher-err=/.test(l)).pop() || '';
      check(rW.action === 'write-failed' && /\[skip\] write-launcher-err=EACCES: permission denied, open 'ae-revive-launch\.jsx' ioFailures=1/.test(wl) && noLeak(wl),
        'R2-2 write-launcher-err 错误消息中的盘符路径脱敏为 basename', { wl: wl.slice(0, 260) });
    }

    // ===== 5.46 RC46 R2-3 launcher 摘要默认上限 1600：4 行真实形状（含 [soft]）总长 1147 不截断 =====
    {
      const mkLine = (len, head, tail) => { const pad = len - head.length - tail.length; return head + 'x'.repeat(pad) + tail; };
      const l1 = mkLine(315, '[enter] tag=p32164-e1-a1-abc ', ' tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2');
      const l2 = mkLine(207, '[state] active=1 visible=true tickAgeMs=120000 gen=g7 busy=0 ', ' tickRepeatOk=1');
      const l3 = mkLine(326, '[soft] revOk=0 tickAgeMsAfter=120000 activeAfter=1 visibleAfter=true genAfter=g7 ', ' tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2');
      const l4 = mkLine(290, '[result] mode=soft-failed tickAgeMsAfter=120000 ', ' tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2');
      const expect4 = [l1, l2, l3, l4].join(' | ');
      const sum4 = aeRevive.extractLauncherSummary('1 ' + l1 + '\n2 ' + l2 + '\n3 ' + l3 + '\n4 ' + l4 + '\n', 'p32164-e1-a1-abc', 0);
      check(expect4.length === 1147 && sum4 === expect4.replace(/"/g, "'") && sum4.length === 1147 && sum4.indexOf('…') === -1 &&
        sum4.indexOf('[soft] revOk=0') !== -1 && sum4.indexOf('[result] mode=soft-failed') !== -1 && /probes=2$/.test(sum4),
        'R2-3 extractLauncherSummary 默认上限 1600：4 行真实形状（[enter]315/[state]207/[soft]326/[result]290，总长 1147）完整保留、[result] 不截断', { len: expect4.length, sumLen: sum4.length });

      const l5 = mkLine(188, '[skip] busy-skip ', ' tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2');
      const five = '1 ' + l1 + '\n2 ' + l2 + '\n3 ' + l3 + '\n4 ' + l4 + '\n5 ' + l5 + '\n';
      const sum5 = aeRevive.extractLauncherSummary(five, 'p32164-e1-a1-abc', 0);
      const m1200 = aeRevive.extractLauncherSummary(five, 'p32164-e1-a1-abc', 1200);
      check(sum5.indexOf('…') === -1 && sum5.indexOf('[result] mode=soft-failed') !== -1 && sum5.indexOf('[skip] busy-skip') !== -1 &&
        sum5.length > 1200 && sum5.length <= 1600 && m1200.indexOf('…') !== -1,
        'R2-3 默认上限 1600：4 行 + 1 条 [skip] 行（总长 ' + sum5.length + '）仍完整保留 [result]（旧上限 1200 会尾截断）', { len5: sum5.length, len1200: m1200.length });

      const eR = makeWatcherEnv('rc46-r2-launcher-4line');
      eR.writeStatus({ updatedAtMs: eR.clock.t - 210000, filePath: eR.pathA });
      Object.assign(eR.aeState, {
        tickAgeMs: 8000, gen: 'g7', instanceId: 'inst-0123456789abcdef-ghijkl',
        lastTickAt: 1798090000123, lastWatchdogAt: 1798089999000, nowMs: 1798090003123,
        startedAt: 1798080000000, tickRepeatOk: true, watchdogRepeatOk: false,
        taskState: 'tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2'
      });
      eR.setReviveBehavior(() => false); // soft revive 失败不抛异常：launcher 写 [soft] revOk=0 + [result] mode=soft-failed
      await reachSuspect(eR);
      eR.clock.t += 6000;
      let rR = await eR.poll();
      const tR = eR.clock.t;
      check(rR.action === 'attempted' && rR.attempt === 1 && eR.spawnCalls.length === 1, 'R2-3 集成：attempt1（真实 launcher 4 行 soft-failed 形态）', rR);
      eR.clock.t = tR + 25000;
      rR = await eR.poll();
      const ineffR = eR.log().split('\n').filter(l => /\[ineffective\] /.test(l)).pop() || '';
      const mSum = /launcherSum="([^"]*)"/.exec(ineffR);
      const sumStr = mSum ? mSum[1] : '';
      const rawChunk = fs.readFileSync(eR.launcherLogPath, 'utf8');
      const picked = rawChunk.split(/\r?\n/).map(l => l.replace(/^\d+\s+/, '')).filter(l => /\[(enter|state|soft|result)\]/.test(l));
      const pickedLens = picked.map(l => l.length);
      check(rR.action === 'ineffective' && picked.length === 4 && pickedLens[0] >= 300 && pickedLens[3] >= 260 &&
        picked.every(l => sumStr.indexOf(l.replace(/"/g, "'")) !== -1) &&
        sumStr.indexOf('[soft] revOk=0') !== -1 && sumStr.indexOf('[result] mode=soft-failed') !== -1 &&
        sumStr.indexOf('tasks=tick=repeat,wd=off,oneShot=0,wdPending=0,probes=2') !== -1 &&
        sumStr.indexOf('…') === -1 && sumStr.length > 1000 && sumStr.length <= 1600,
        'R2-3 集成：[ineffective] launcherSum 完整容纳真实 4 行（[enter]/[state]/[soft]/[result]，总长 ' + sumStr.length + '）不截断（默认上限 1600）', { len: sumStr.length, pickedLens, sum: sumStr.slice(0, 160) });
    }

    // ===== 5.47 RC46 R2-4/R2-6 findMainWindow preferredHwnd 判别用例 + episode 重置/结束走 clearGateWait =====
    {
      const winsPref = [
        { hwnd: 105, pid: 7, cls: 'AE_CApplication_26.0', title: 'T.aep', visible: true, enabled: true },
        { hwnd: 100, pid: 7, cls: 'AE_CApplication_26.0', title: '', visible: false, enabled: true }
      ];
      const withPref = aeRevive.findMainWindow(winsPref, 7, 100);
      const noPref = aeRevive.findMainWindow(winsPref, 7, 0);
      check(withPref && withPref.hwnd === 100 && noPref && noPref.hwnd === 105,
        'R2-4 findMainWindow preferredHwnd 判别：preferred=100 返回 100（无 preferred 分支时回退逻辑返回 105）；无 preferred 回退旧逻辑返回 105', { withPref: withPref && withPref.hwnd, noPref: noPref && noPref.hwnd });

      // (a) resetEpisode 路径：episode gateBlocked 后标题切到 C → reset 走 clearGateWait(why=episode-reset)，仅 1 条 cleared，gate: key 清除
      const e = makeWatcherEnv('rc46-r2-ep-reset-gate');
      e.writeStatus({ updatedAtMs: e.clock.t - 210000, filePath: e.pathA });
      const s = await reachSuspect(e);
      check(s.r2.action === 'suspect' && e.watcher.getState().episode && e.watcher.getState().episode.gateBlocked !== true, 'R2-6 重置场景先 suspect', s.r2);
      e.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e.clock.t += 6000;
      let r = await e.poll();
      const epBlocked = e.watcher.getState().episode;
      check(r.action === 'blocked-by-dialog' && epBlocked && epBlocked.gateBlocked === true && !!e.watcher.getState().gateWait, 'R2-6 重置场景：对话框阻塞使 episode gateBlocked/gateWait 置位', r);
      e.state.windowsExtra = [];
      e.setTitlePath(e.titleC);
      e.clock.t += 21000; // tasklist 刷新（20s）后标题 C 生效；probe 缓存过期
      r = await e.poll();
      const lgA = e.log();
      const clearedA = (lgA.match(/\[gate\] cleared /g) || []).length;
      check(r.action === 'observe' && e.watcher.getState().episode === null &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 waitedMs=21000 skipCount=1 phase=confirm why=episode-reset note=probe-cache-restored/.test(lgA) &&
        /\[episode\] reset reason=title-changed old=.*V02_凯文\.aep new=.*V03_凯文\.aep/.test(lgA) && clearedA === 1,
        'R2-6 resetEpisode 路径（标题切 C）：走 clearGateWait(why=episode-reset) 输出 1 条 [gate] cleared 并清 gate: key', { r, clearedA, log: lgA.slice(-320) });
      e.clock.t += 3500;
      r = await e.poll();
      check((e.log().match(/\[gate\] cleared /g) || []).length === 1,
        'R2-6 resetEpisode 后不再重复输出 [gate] cleared', { cleared: (e.log().match(/\[gate\] cleared /g) || []).length });

      // (b) resolveEpisode 路径：episode gateBlocked 后标题恢复为状态工程 A 并稳定 → resolve 走 clearGateWait(why=episode-resolved)
      const e2 = makeWatcherEnv('rc46-r2-ep-resolve-gate');
      e2.writeStatus({ updatedAtMs: e2.clock.t - 210000, filePath: e2.pathA });
      const s2 = await reachSuspect(e2);
      check(s2.r2.action === 'suspect' && e2.watcher.getState().episode && e2.watcher.getState().episode.titleAep === e2.titleB, 'R2-6 结束场景先 suspect（标题 B）', s2.r2);
      e2.state.windowsExtra = [{ hwnd: 200, cls: '#32770', title: 'After Effects 错误', owner: true, visible: true, enabled: true }];
      e2.clock.t += 6000;
      let r2 = await e2.poll();
      const epB2 = e2.watcher.getState().episode;
      check(r2.action === 'blocked-by-dialog' && epB2 && epB2.gateBlocked === true && !!e2.watcher.getState().gateWait, 'R2-6 结束场景：对话框阻塞使 episode gateBlocked/gateWait 置位', r2);
      e2.state.windowsExtra = [];
      e2.setTitlePath(e2.pathA); // 标题恢复为状态工程 A（同工程）
      e2.clock.t += 21000;
      r2 = await e2.poll();
      check(r2.action === 'title-restore-wait' && !!e2.watcher.getState().episode && e2.watcher.getState().episode.gateBlocked === true &&
        (e2.log().match(/\[gate\] cleared /g) || []).length === 0,
        'R2-6 结束场景：标题恢复 A 第 1 次采样（未稳定）暂不 resolve、不提前清 gate', { r2, log: e2.log().slice(-200) });
      e2.clock.t += 21000;
      r2 = await e2.poll();
      const lgB = e2.log();
      const clearedB = (lgB.match(/\[gate\] cleared /g) || []).length;
      check(r2.action === 'resolved' && r2.reason === 'title-restored' && e2.watcher.getState().episode === null &&
        e2.watcher.getState().gateWait === null && clearedB === 1 &&
        /\[gate\] cleared pid=32164 episode=1 reason=dialog-32770 waitedMs=42000 skipCount=1 phase=confirm why=episode-resolved note=probe-cache-restored/.test(lgB) &&
        /\[resolved\] reason=title-restored pid=32164 attempts=0/.test(lgB),
        'R2-6 resolveEpisode 路径（标题恢复 A 稳定）：走 clearGateWait(why=episode-resolved) 输出 1 条 [gate] cleared（waitedMs=42000 skipCount=1）', { r2, clearedB, log: lgB.slice(-340) });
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
        w.getState().mode === 'active' &&
        logs.some(l => /\[start\].*mode=active.*injectMinStatusAgeMs=200000.*titleStableMs=12000.*processMinUptimeMs=45000.*verifyMs=25000.*rejectBackoffMs=60000.*maxAttempts=2.*maxAttemptsPerPidWindow=4.*pidAttemptWindowMs=600000.*maxIoFailures=2.*ioBackoffMs=15000/.test(l)) &&
        logs.some(l => /\[stop\]/.test(l)),
        'watcher start/stop 幂等、注册/清理轮询定时器并记录 mode 与 200s/PID 预算/IO 退避配置', { intervals: intervals.length, cleared: cleared.length, start: logs.find(l => /\[start\]/.test(l)) });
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
