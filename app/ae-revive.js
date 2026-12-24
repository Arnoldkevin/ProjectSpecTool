'use strict';

/* ae-revive.js — RC45（第 3 轮复核后修订）：AE 面板心跳失联的只读检测与受限外部唤醒。
 *
 * 真机事实（2026-12-24 复核）：
 *   - AE 停靠面板关闭不会触发 onClose/stopEngineeringStatus，_qnStatusActive 仍为 true；只能靠状态文件是否继续推进判断。
 *   - 状态文件 current_engineering_ae[.<instance>].json 每 60s 心跳才写一次 updatedAtMs（tick 2s 但多为 skip-heartbeat）。
 *   - 桌面端 open-engineering-status.js 在 180s TTL 后删除 AE 实例状态文件，只留旧固定名镜像 current_engineering_ae.json；
 *     episode 身份不得绑定状态文件字面值，镜像回落（同一工程）只切换文件引用，不重置 attempts/退避。
 *   - 镜像是旧语义写时间戳（T_sw ≤ T0，T0=最后心跳），TTL 删除实例文件后直接按镜像计时会让有效门槛塌缩到 180s；
 *     watcher 因此按 AE 进程身份 (pid,startMs) 维护「年龄锚点」：见过实例文件时锚点=实例 updatedAtMs T0（或更新的状态写），
 *     镜像回落时用 max(镜像年龄, 锚点) 计龄；首次只有镜像、从未见过实例锚点则锚点=首次观察时刻（等满 200s，安全优先）。
 *   - tasklist / PowerShell 重定向输出为 OEM 代码页（中文系统 GBK/CP936），必须按字节解码后再解析中文标题。
 *   - 磁盘上常态残留旧固定名镜像/旧实例文件；本进程是否“拥有”状态文件必须用 AE 进程 StartTime 做归属判断。
 *   - AE 26.0x67 在原生模态框后可能进入 modal-wait 状态：脚本被拒并弹一次错误框；之后第二次重开面板可恢复。
 *
 * 自动注入（AfterFX.exe -r）只允许一种强信号：
 *   状态文件属于当前 AE 进程（updatedAtMs >= StartTime - 余量）
 *   + 状态文件年龄 >= 200s（从最后一次心跳起算；>= 3 个 60s 心跳周期 + 余量；最坏心跳相位 x=60s 时
 *     首次 attempt 最早在 T_open + 200 + 4.5 - 60 = T_open + 144.5s，晚于实测 70–133s 的 4K 加载）
 *   + 窗口标题工程名与状态文件工程名不一致且标题在多次采样中稳定 >= 12s
 *   + 主窗 AE_CApplication_* 存在且可见、标题非空 + Responding=true + 无 #32770（含隐藏）/主窗禁用模态态 + 单 AE 实例
 *   （processMinUptimeMs=45s 启动保护保留为冗余防御：默认门槛下被“归属 + 200s 状态年龄”蕴含；
 *     仅当外部覆盖注入阈值时才会实际生效。）
 *   仅“心跳过期但标题一致”（或状态 unsaved:true）只记 [observe] title-match-log-only，绝不自动注入
 *   （这是明确功能边界：同工程失联不会自动恢复，只有切到其他工程导致标题与状态文件不一致时才可能自愈）。
 *   残留旧状态文件（不属于当前进程）只记 [skip] stale-orphan，不注入。
 *
 * 运行模式：环境变量 AE_REVIVE_MODE=observe|active（非 PST_ 前缀，避免被测试模式判断误杀）。
 *   默认 active；observe 时 watcher 只读探测并记 [observe] would-suspect / would-attempt，
 *   不写 launcher、不 spawn（供真机观察用）。
 *
 * 恢复脚本已彻底去掉 $.evalFile/浮动面板兜底：无外部 API 只记 mode=no-external-api；不创建任何窗口。
 * 注入后通过 launcher 自己写的 %TEMP%\pst-ae-revive.log 中唯一 `[enter] tag=<tag>` 判断脚本是否真的进入 AE：
 *   - 25s 验证窗内没见到 enter 判 rejected，进入 60s 退避；每 episode 最多 2 次，避免弹窗风暴；
 *   - 同一 PID 另有 10 分钟滚动预算最多 4 次 attempt（防止 title-changed 等重置绕过 episode 上限）；
 *   - 日志 stat/写 launcher 失败（launcher-log-unavailable / write-failed）计数后退避，达上限 exhausted，不每 poll 重试；
 *   - 若观察到错误弹窗出现后又消失（主人点了确定），退避可缩短到弹窗消失后 12s 再试；
 *   - 状态文件推进 / 标题恢复一致并稳定 / PID 变化 / 标题工程名变化都会重置 episode，不会永久卡死。
 *
 * 约束：不新增依赖；生产由 main.js 在非测试模式启动；测试全部走注入桩与临时目录，不启动 AE、不弹任何窗、不写真实目录。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const AE_IMAGE = 'afterfx.exe';
const STATUS_RE = /^current_engineering_ae(?:\.[A-Za-z0-9_-]+)?\.json$/i;
const LAUNCHER_LOG_NAME = 'pst-ae-revive.log';
const REVIVE_MODE_ENV = 'AE_REVIVE_MODE';

const DEFAULTS = {
  pollMs: 3500,
  confirmMs: 4000,
  observeMs: 15000,               // 仅用于日志观察（observe），绝不作为动作阈值
  processCheckAfterMs: 75000,     // 状态文件超过该年龄才查询 AE 进程（健康 60s 心跳通常不达到）
  processPollMs: 20000,           // stale 评估期的进程/标题采样间隔
  observeProcessPollMs: 300000,   // 健康期仅用于 observe 日志的降频采样间隔（5 分钟）
  injectMinStatusAgeMs: 200000,   // 动作门槛：从最后心跳起算，>= 3 个 60s 心跳周期 + 余量（最坏相位 x=60s：attempt 最早 T_open+144.5s）
  titleStableMs: 12000,           // 标题工程名需在多次 stale 采样中稳定 >= 12s
  processMinUptimeMs: 45000,      // AE 启动保护（默认 200s 门槛下被“归属+门槛”蕴含，属冗余防御）
  ownershipSkewMs: 3000,          // StartTime 与文件 updatedAtMs 的时钟余量
  verifyMs: 25000,                // 注入后等待 [enter] / 状态推进的验证窗
  rejectBackoffMs: 60000,         // 被拒（无 [enter]）后的长退避
  retryBackoffMs: 60000,          // 已进入但未恢复 / spawn 失败后的退避
  dialogDismissBackoffMs: 12000,  // 观察到错误弹窗出现又消失后，最短再试等待
  maxAttemptsPerEpisode: 2,       // 每 episode 自动注入上限（另有同一 PID 滚动窗口预算）
  maxAttemptsPerPidWindow: 4,     // 同一 PID 在滚动窗口内最多注入次数（防 title-changed 等重置绕过）
  pidAttemptWindowMs: 600000,     // 同一 PID 滚动窗口：10 分钟
  maxIoFailures: 2,               // launcher 日志 stat / 写 launcher 连续失败上限（达到后 exhausted，不每 poll 重试）
  ioBackoffMs: 15000,             // 日志写失败后的首次退避（再失败即 exhausted）
  tasklistTimeoutMs: 4000,
  probeTimeoutMs: 12000,
  probeCacheMs: 5000,             // 探测结果缓存，避免每 3.5s 起 PowerShell
  spawnExitTimeoutMs: 8000,
  spawnPostCheckMs: 1500,         // 子进程退出后复查 AE 进程数未增加
  logMaxBytes: 512 * 1024
};

/* ------------------------------------------------------------------ */
/* 纯函数工具                                                          */
/* ------------------------------------------------------------------ */

function hasPstTestEnv(env) {
  const e = env || process.env;
  try {
    return Object.keys(e || {}).some(k => /^PST_/i.test(String(k)));
  } catch (err) {
    return true;
  }
}

/* 正常启动才允许自动唤醒；任意 PST_* 测试环境变量或显式禁用一律跳过。 */
function shouldAutoStart(env) {
  const e = env || process.env;
  if (String(e.PST_AE_REVIVE_DISABLE || '').trim() === '1') return false;
  return !hasPstTestEnv(e);
}

/* 运行模式开关（非 PST_ 前缀，生产可用）：AE_REVIVE_MODE=observe|active；默认 active。 */
function resolveReviveMode(env, override) {
  let raw = override;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    const e = env || process.env;
    raw = e ? e[REVIVE_MODE_ENV] : '';
  }
  return String(raw === undefined || raw === null ? '' : raw).trim().toLowerCase() === 'observe' ? 'observe' : 'active';
}

/* 进程列表返回值归一：兼容数组（测试注入）、{ok:true,procs}（默认实现）与失败对象/null。 */
function normalizeProcListResult(raw) {
  if (Array.isArray(raw)) return { ok: true, procs: raw };
  if (raw && typeof raw === 'object' && raw.ok === true && Array.isArray(raw.procs)) return { ok: true, procs: raw.procs };
  return { ok: false, error: String((raw && raw.error) || 'proc-list-not-ok') };
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  const s = String(line || '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/* 按系统 OEM 代码页解码 tasklist 等原生控制台输出（中文 Windows 为 GBK/CP936）。 */
function decodeOemBuffer(buffer, encoding) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
  if (!buf.length) return '';
  let ascii = true;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] >= 0x80) { ascii = false; break; }
  }
  if (ascii) return buf.toString('ascii');
  // 生产编码覆写用非 PST_ 前缀（AE_REVIVE_OEM_ENCODING）；PST_ 旧名仅测试环境生效
  const enc = String(encoding || process.env.AE_REVIVE_OEM_ENCODING || process.env.PST_AE_REVIVE_OEM_ENCODING || 'gbk').trim() || 'gbk';
  try {
    if (typeof TextDecoder === 'function') return new TextDecoder(enc).decode(buf);
  } catch (e) {}
  try { return buf.toString('utf8'); } catch (e2) { return ''; }
}

/* 解析 tasklist /V /FO CSV /NH /FI "imagename eq AfterFX.exe" 输出（已解码为正确 Unicode）。 */
function parseTasklistV(text) {
  const list = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t[0] !== '"') continue;
    const cols = parseCsvLine(t);
    if (!cols.length) continue;
    const image = String(cols[0] || '').trim();
    if (image.toLowerCase() !== AE_IMAGE) continue;
    const pid = parseInt(cols[1], 10);
    if (!pid || pid <= 0) continue;
    const title = cols.length >= 9 ? String(cols[8] || '') : String(cols[cols.length - 1] || '');
    list.push({ pid, image, title });
  }
  return list;
}

function basenameWin(p) {
  const parts = String(p || '').split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

/* 从 AE 主窗口标题提取 .aep/.aepx 文件名。
 * 兼容：带完整/截断路径、无路径仅文件名、未保存星号 *、(Modified)/(已修改)、[兼容性] 等前后缀标记。 */
function extractTitleAep(title) {
  let s = String(title || '').trim();
  if (!s) return '';
  // 去掉 Adobe After Effects <版本> - 前缀（无路径标题时避免把整串当文件名）
  s = s.replace(/^Adobe After Effects(?:\s+[^-\r\n]*)?\s+-\s+/i, '').trim();
  let prev = null;
  let guard = 0;
  while (s && s !== prev && guard++ < 8) {
    prev = s;
    s = s.replace(/\s*\*+\s*$/, '');
    s = s.replace(/\s*\((?:Modified|已修改|未保存|Unsaved)\)\s*$/i, '');
    s = s.replace(/\s*\[[^\]\r\n]{1,40}\]\s*$/, '');
    s = s.replace(/^\s*\[[^\]\r\n]{1,40}\]\s*/, '');
    s = s.trim();
  }
  if (!s || !/\.aepx?$/i.test(s)) return '';
  const m = /([^\\/:*?"<>|]+\.aepx?)$/i.exec(s);
  if (!m) return '';
  let name = String(m[1]).trim();
  name = name.replace(/\s*\*+\s*$/, '').trim();
  return name;
}

function normalizeProbeResult(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    try { obj = JSON.parse(s); } catch (e) { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  if (obj.ok !== true) {
    return { ok: false, error: String(obj.error || 'probe-not-ok'), procs: [], windows: [] };
  }
  const arr = (v) => {
    if (Array.isArray(v)) return v;
    if (v === null || v === undefined) return [];
    return [v];
  };
  const procs = arr(obj.procs).map(p => ({
    id: Number(p && (p.id !== undefined ? p.id : p.Id)) || 0,
    responding: !!(p && (p.responding === true || p.Responding === true)),
    title: String((p && (p.title !== undefined ? p.title : p.MainWindowTitle)) || ''),
    path: String((p && (p.path !== undefined ? p.path : p.Path)) || ''),
    startMs: Number(p && (p.startMs !== undefined ? p.startMs : p.StartMs)) || 0,
    mainHwnd: Number(p && (p.mainHwnd !== undefined ? p.mainHwnd : p.MainWindowHandle)) || 0
  })).filter(p => p.id > 0);
  const windows = arr(obj.windows).map(w => ({
    hwnd: w && w.hwnd !== undefined ? Number(w.hwnd) || 0 : 0,
    pid: Number(w && w.pid) || 0,
    cls: String((w && w.cls) || ''),
    title: String((w && w.title) || ''),
    owner: !!(w && w.owner),
    visible: !!(w && w.visible === true),
    enabled: !!(w && w.enabled === true)
  }));
  return { ok: true, procs, windows };
}

/* 主窗口：类名 AE_CApplication_*。 */
function findMainWindow(windows, pid) {
  let best = null;
  for (const w of windows || []) {
    if (!w || (pid && w.pid !== pid)) continue;
    if (!/^AE_CApplication/i.test(String(w.cls || ''))) continue;
    if (!best) best = w;
    else if (!best.title && w.title) best = w;
    else if (best.visible !== true && w.visible === true) best = w;
  }
  return best;
}

/* 模态判据（只认明确证据，枚举所有顶层窗口含隐藏窗口）：
 *   - 任意 #32770 标准对话框（不要求 visible）
 *   - AE 主窗 IsWindowEnabled == false（被模态框禁用）
 * 不把任意 owned 带标题浮窗当对话框（避免误判浮动工具面板）。 */
function findDialogWindows(windows, pid) {
  const out = [];
  for (const w of windows || []) {
    if (!w || (pid && w.pid !== pid)) continue;
    const cls = String(w.cls || '');
    if (cls === '#32770') { out.push(w); continue; }
    if (/^AE_CApplication/i.test(cls) && w.enabled === false) {
      out.push({
        hwnd: w.hwnd || 0, pid: w.pid || pid, cls: 'main-disabled',
        title: String(w.title || '') || 'AE main window disabled', owner: false,
        visible: w.visible === true, enabled: false, synthetic: true
      });
    }
  }
  return out;
}

function readAeStatusEntries(statusDir, fsImpl) {
  const f = fsImpl || fs;
  const out = [];
  let names = [];
  try { names = f.readdirSync(statusDir); } catch (e) { return out; }
  for (const name of names) {
    if (!STATUS_RE.test(name)) continue;
    try {
      const full = path.join(statusDir, name);
      const raw = f.readFileSync(full, 'utf8');
      const text = raw && raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
      const obj = JSON.parse(text);
      if (!obj || typeof obj !== 'object') continue;
      if (obj.host && String(obj.host).toLowerCase() !== 'ae') continue;
      const updatedAtMs = Number(obj.updatedAtMs) || 0;
      let mtimeMs = 0;
      try { mtimeMs = (f.statSync(full).mtimeMs || 0); } catch (e) {}
      const effectiveAtMs = updatedAtMs > 0 ? updatedAtMs : mtimeMs;
      out.push({
        file: name,
        isMirror: name.toLowerCase() === 'current_engineering_ae.json',
        fullPath: full,
        updatedAtMs,
        mtimeMs,
        effectiveAtMs,
        docFilePath: String(obj.filePath || ''),
        unsaved: !!obj.unsaved,
        title: String(obj.title || obj.projectName || ''),
        instanceId: String(obj.instanceId || ''),
        entry: obj
      });
    } catch (e) {}
  }
  out.sort((a, b) => b.effectiveAtMs - a.effectiveAtMs);
  return out;
}

function pickEffectiveStatus(entries) {
  if (!entries || !entries.length) return null;
  let best = null;
  for (const it of entries) {
    if (!best || it.effectiveAtMs > best.effectiveAtMs) best = it;
  }
  return best;
}

/* 只认「属于当前 AE 进程」的状态文件：effectiveAtMs >= startMs - skew 且 <= now + 60s。 */
function pickOwnedStatus(entries, startMs, skewMs, nowMs) {
  if (!(startMs > 0) || !entries || !entries.length) return null;
  const skew = Number(skewMs) || 0;
  const minT = startMs - skew;
  const maxT = (Number(nowMs) || Date.now()) + 60000;
  let best = null;
  for (const it of entries) {
    if (!(it.effectiveAtMs >= minT) || !(it.effectiveAtMs <= maxT)) continue;
    if (!best || it.effectiveAtMs > best.effectiveAtMs) best = it;
  }
  return best;
}

function hasOwnedStatus(entries, startMs, skewMs, nowMs) {
  return !!pickOwnedStatus(entries, startMs, skewMs, nowMs);
}

/* 把任意字符串写成纯 ASCII 的 ES3 字符串字面量（非 ASCII 转 \uXXXX，避免 ExtendScript 编码坑）。 */
function jsStringLiteral(value) {
  let out = '"';
  const str = String(value === undefined || value === null ? '' : value);
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const code = str.charCodeAt(i);
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20 || code > 0x7e) out += '\\u' + ('0000' + code.toString(16)).slice(-4);
    else out += ch;
  }
  return out + '"';
}

/* 生成经 AfterFX.exe -r 送进 AE 的恢复脚本（ES3，纯 ASCII，~1MB 日志轮转，无 evalFile/不建任何窗口）。 */
function buildReviveScript(opts) {
  const o = opts || {};
  const tag = jsStringLiteral(o.tag || 'desktop');
  return [
    '// RC45 AE revive launcher (generated by ProjectSpecTool desktop; ES3, state-only)',
    '(function () {',
    '    var TAG = ' + tag + ';',
    '    function _rl(tag, text) {',
    '        try {',
    '            var tf = Folder.temp;',
    '            if (!tf || !tf.fsName) return;',
    '            var f = new File(String(tf.fsName) + "/pst-ae-revive.log");',
    '            var rotate = false;',
    '            try { rotate = !!(f.exists && f.length > 1048576); } catch (eLen) { rotate = false; }',
    '            f.encoding = "UTF-8";',
    '            if (!f.open(rotate ? "w" : "a")) return;',
    '            f.write((rotate ? "--- rotated ---\\n" : "") + (new Date()).getTime() + " [" + String(tag) + "] " + String(text) + "\\n");',
    '            f.close();',
    '        } catch (e) {}',
    '    }',
    '    function _err(e) {',
    '        try {',
    '            if (!e) return "";',
    '            if (e.message !== undefined && e.message !== null && String(e.message) !== "") return String(e.message);',
    '            return String(e);',
    '        } catch (e2) { return "err"; }',
    '    }',
    '    function _vis(st) {',
    '        try {',
    '            if (!st) return "none";',
    '            var v = st.visible;',
    '            if (v === true || v === "true") return "true";',
    '            if (v === false || v === "false") return "false";',
    '            return "unknown";',
    '        } catch (e) { return "unknown"; }',
    '    }',
    '    function _fresh(st, maxAge) {',
    '        try {',
    '            return !!(st && st.ok && st.active && typeof st.tickAgeMs === "number" && st.tickAgeMs >= 0 && st.tickAgeMs <= maxAge);',
    '        } catch (e) { return false; }',
    '    }',
    '    function _state() {',
    '        try {',
    '            if (typeof $.global.__pstQnStatusExternalState === "function") {',
    '                return $.global.__pstQnStatusExternalState();',
    '            }',
    '        } catch (e) {}',
    '        return null;',
    '    }',
    '    try {',
    '        var appVer = "";',
    '        try { if (typeof app !== "undefined" && app && app.version) appVer = String(app.version); } catch (eVer) {}',
    '        var hasStateFn = typeof $.global.__pstQnStatusExternalState === "function";',
    '        var hasReviveFn = typeof $.global.__pstQnStatusExternalRevive === "function";',
    '        _rl("enter", "tag=" + TAG + " appVersion=" + appVer + " stateFn=" + (hasStateFn ? 1 : 0) + " reviveFn=" + (hasReviveFn ? 1 : 0));',
    '        if (!hasStateFn) {',
    '            _rl("skip", "no-external-api stateFn=0 reviveFn=" + (hasReviveFn ? 1 : 0));',
    '            _rl("result", "mode=no-external-api");',
    '            return;',
    '        }',
    '        var st = _state();',
    '        if (!st || !st.ok) {',
    '            _rl("state", "err=" + (st ? _err(st.err) : "state-null"));',
    '            _rl("result", "mode=state-failed");',
    '            return;',
    '        }',
    '        _rl("state", "active=" + (st.active ? 1 : 0) + " visible=" + _vis(st) + " tickAgeMs=" + st.tickAgeMs +',
    '            " gen=" + st.gen + " busy=" + (st.busy ? 1 : 0));',
    '        if (!st.active) {',
    '            _rl("result", "mode=inactive-skip");',
    '            return;',
    '        }',
    '        if (_vis(st) !== "true") {',
    '            _rl("result", "mode=visible-skip visible=" + _vis(st));',
    '            return;',
    '        }',
    '        if (_fresh(st, 5000)) {',
    '            _rl("result", "mode=healthy-skip tickAgeMs=" + st.tickAgeMs);',
    '            return;',
    '        }',
    '        if (st.busy) {',
    '            _rl("result", "mode=busy-skip");',
    '            return;',
    '        }',
    '        var revOk = false;',
    '        try {',
    '            if (hasReviveFn) {',
    '                revOk = !!$.global.__pstQnStatusExternalRevive("external-cli");',
    '            } else {',
    '                _rl("soft", "reviveFn=missing");',
    '            }',
    '        } catch (eSoft) {',
    '            _rl("soft", "revive-err=" + _err(eSoft));',
    '        }',
    '        var st2 = _state();',
    '        _rl("soft", "revOk=" + (revOk ? 1 : 0) + " tickAgeMsAfter=" + (st2 ? st2.tickAgeMs : "none") +',
    '            " activeAfter=" + (st2 && st2.active ? 1 : 0) + " visibleAfter=" + _vis(st2) + " genAfter=" + (st2 ? st2.gen : ""));',
    '        if (_fresh(st2, 4000)) {',
    '            _rl("result", "mode=soft-revive ok=1 tickAgeMs=" + st2.tickAgeMs);',
    '            return;',
    '        }',
    '        if (st2 && st2.busy) {',
    '            _rl("result", "mode=soft-busy-skip");',
    '            return;',
    '        }',
    '        _rl("result", "mode=soft-failed tickAgeMsAfter=" + (st2 ? st2.tickAgeMs : "none"));',
    '    } catch (eMain) {',
    '        _rl("err", _err(eMain));',
    '    }',
    '})();',
    ''
  ].join('\n');
}

/* 只读探测脚本：PowerShell 统一 UTF-8 输出（无乱码），返回 AfterFX 进程（含 StartTime/Responding/Title/Path）
 * 与全部 AE 进程顶层窗口（含隐藏，含 visible/enabled），失败时 ok=false（fail-closed）。 */
const PROBE_PS = [
  "$ErrorActionPreference='Stop'",
  'try {',
  '  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
  '  $procs = @()',
  '  foreach ($p in @(Get-Process -Name AfterFX -ErrorAction SilentlyContinue)) {',
  "    $title = ''; try { $title = [string]$p.MainWindowTitle } catch {}",
  "    $path = ''; try { $path = [string]$p.Path } catch {}",
  '    $startMs = [int64]0; try { $startMs = [int64]([DateTimeOffset]$p.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds() } catch {}',
  '    $resp = $false; try { $resp = [bool]$p.Responding } catch {}',
  '    $hwnd = [int64]0; try { $hwnd = [int64]$p.MainWindowHandle } catch {}',
  '    $procs += [pscustomobject]@{ id=[int]$p.Id; responding=$resp; title=$title; path=$path; startMs=$startMs; mainHwnd=$hwnd }',
  '  }',
  '  $wins = @()',
  '  if ($procs.Count -gt 0) {',
  "Add-Type -TypeDefinition @'\nusing System;\nusing System.Text;\nusing System.Collections.Generic;\nusing System.Runtime.InteropServices;\npublic static class PstWin {\n  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);\n  [DllImport(\"user32.dll\")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);\n  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);\n  [DllImport(\"user32.dll\")] public static extern bool IsWindowVisible(IntPtr hWnd);\n  [DllImport(\"user32.dll\")] public static extern bool IsWindowEnabled(IntPtr hWnd);\n  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);\n  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);\n  [DllImport(\"user32.dll\")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);\n  public static List<string[]> List(string pidCsv) {\n    var set = new HashSet<uint>();\n    foreach (var s in pidCsv.Split(new char[]{','}, StringSplitOptions.RemoveEmptyEntries)) { uint p; if (uint.TryParse(s, out p)) set.Add(p); }\n    var list = new List<string[]>();\n    EnumWindows(delegate(IntPtr h, IntPtr l) {\n      uint pid; GetWindowThreadProcessId(h, out pid);\n      if (!set.Contains(pid)) return true;\n      var cls = new StringBuilder(256); GetClassName(h, cls, 256);\n      var txt = new StringBuilder(512); GetWindowText(h, txt, 512);\n      bool owner = GetWindow(h, 4) != IntPtr.Zero;\n      bool vis = IsWindowVisible(h);\n      bool en = IsWindowEnabled(h);\n      list.Add(new string[]{ h.ToInt64().ToString(), pid.ToString(), cls.ToString(), txt.ToString(), owner ? \"1\" : \"0\", vis ? \"1\" : \"0\", en ? \"1\" : \"0\" });\n      return true;\n    }, IntPtr.Zero);\n    return list;\n  }\n}\n'@",
  "    $pidCsv = (($procs | ForEach-Object { [string]$_.id }) -join ',')",
  '    foreach ($w in [PstWin]::List($pidCsv)) {',
  '      $wins += [pscustomobject]@{ hwnd=[int64]$w[0]; pid=[int]$w[1]; cls=[string]$w[2]; title=[string]$w[3]; owner=($w[4] -eq \'1\'); visible=($w[5] -eq \'1\'); enabled=($w[6] -eq \'1\') }',
  '    }',
  '  }',
  '  [pscustomobject]@{ ok=$true; procs=$procs; windows=$wins } | ConvertTo-Json -Depth 5 -Compress',
  '} catch {',
  "  $msg = ''; try { $msg = [string]$_.Exception.Message } catch {}",
  '  [pscustomobject]@{ ok=$false; error=$msg; procs=@(); windows=@() } | ConvertTo-Json -Depth 5 -Compress',
  '}'
].join('\n');

/* ------------------------------------------------------------------ */
/* 默认真实系统调用（测试会注入桩，不会走到这里）                       */
/* ------------------------------------------------------------------ */

/* 返回 {ok:true, procs:[...]}（确定无 AE 时 procs 为空数组）或 {ok:false, error}（tasklist 失败/超时）。
 * 不再把失败吞成 []，避免 watcher 误判 no-ae 重置 episode / spawn 复查误报。 */
function defaultListAeProcesses(timeoutMs, opts) {
  const o = opts || {};
  const execFileImpl = typeof o.execFileImpl === 'function' ? o.execFileImpl : execFile;
  return new Promise((resolve) => {
    try {
      execFileImpl('tasklist.exe', ['/V', '/FO', 'CSV', '/NH', '/FI', 'imagename eq AfterFX.exe'], {
        windowsHide: true,
        timeout: timeoutMs || DEFAULTS.tasklistTimeoutMs,
        maxBuffer: 1024 * 1024,
        encoding: 'buffer'
      }, (err, stdout) => {
        const buf = Buffer.isBuffer(stdout) ? stdout : (stdout ? Buffer.from(stdout) : Buffer.alloc(0));
        if (err) {
          let detail = '';
          try { detail = buf.length ? decodeOemBuffer(buf).slice(0, 60).trim() : ''; } catch (eDetail) { detail = ''; }
          resolve({ ok: false, error: 'tasklist:' + String(err.code || err.signal || (err.killed ? 'killed' : '') || err.message || err), detail });
          return;
        }
        try {
          const text = decodeOemBuffer(buf);
          resolve({ ok: true, procs: parseTasklistV(text) });
        } catch (e) {
          resolve({ ok: false, error: 'parse:' + String(e && e.message || e) });
        }
      });
    } catch (e) {
      resolve({ ok: false, error: 'spawn:' + String(e && e.message || e) });
    }
  });
}

function defaultProbeAe(timeoutMs) {
  return new Promise((resolve) => {
    try {
      const encoded = Buffer.from(PROBE_PS, 'utf16le').toString('base64');
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
        windowsHide: true,
        timeout: timeoutMs || DEFAULTS.probeTimeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        encoding: 'utf8'
      }, (err, stdout) => {
        if (err && !stdout) { resolve(null); return; }
        const parsed = normalizeProbeResult(stdout);
        resolve(parsed && parsed.ok ? parsed : null);
      });
    } catch (e) {
      resolve(null);
    }
  });
}

/* 启动 AfterFX.exe -r：等子进程退出（带超时），再等 1–2s 复查 AE 进程数没有增加（防止意外起第二个实例）。 */
function defaultSpawnAe(exePath, scriptPath, opts) {
  const o = opts || {};
  const exitTimeoutMs = Number(o.exitTimeoutMs) || DEFAULTS.spawnExitTimeoutMs;
  const postCheckMs = Number(o.postCheckDelayMs) || DEFAULTS.spawnPostCheckMs;
  const listProcesses = typeof o.listProcesses === 'function' ? o.listProcesses : defaultListAeProcesses;
  const spawnImpl = typeof o.spawnImpl === 'function' ? o.spawnImpl : spawn;
  const setTimeoutFn = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
  const clearTimeoutFn = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (done) return; done = true; resolve(r); };
    Promise.resolve()
      .then(() => listProcesses())
      .catch((eBefore) => ({ ok: false, error: String(eBefore && eBefore.message || eBefore) }))
      .then((beforeRaw) => {
        const beforeRes = normalizeProcListResult(beforeRaw);
        if (!beforeRes.ok) {
          finish({ ok: false, error: 'list-failed', detail: beforeRes.error, phase: 'before-list' });
          return;
        }
        const beforePids = new Set(beforeRes.procs.map(p => Number(p && p.pid)).filter(n => n > 0));
        let child;
        try {
          child = spawnImpl(exePath, ['-r', scriptPath], { windowsHide: true, stdio: 'ignore' });
        } catch (e) {
          finish({ ok: false, error: 'spawn:' + String(e && e.message || e), phase: 'spawn' });
          return;
        }
        let exited = null;
        const afterChild = () => {
          const postTimer = setTimeoutFn(() => {
            Promise.resolve()
              .then(() => listProcesses())
              .catch((eAfter) => ({ ok: false, error: String(eAfter && eAfter.message || eAfter) }))
              .then((afterRaw) => {
                const afterRes = normalizeProcListResult(afterRaw);
                if (!afterRes.ok) {
                  finish({ ok: false, error: 'postcheck-list-failed', detail: afterRes.error, phase: 'postcheck' });
                  return;
                }
                const after = afterRes.procs;
                const newPids = after.map(p => Number(p && p.pid)).filter(n => n > 0 && !beforePids.has(n));
                if (newPids.length) { finish({ ok: false, error: 'new-ae-process', newPids, phase: 'postcheck' }); return; }
                if (exited && exited.error) { finish({ ok: false, error: exited.error, phase: 'exit' }); return; }
                if (exited && exited.timedOut) { finish({ ok: false, error: 'child-not-exited', phase: 'exit-timeout' }); return; }
                if (exited && exited.code !== 0) { finish({ ok: false, error: 'exit-code-' + exited.code, code: exited.code, phase: 'exit' }); return; }
                finish({ ok: true, code: exited ? exited.code : 0, pid: child && child.pid ? child.pid : 0 });
              })
              .catch((eAfter) => finish({ ok: false, error: 'postcheck:' + String(eAfter && eAfter.message || eAfter), phase: 'postcheck' }));
          }, postCheckMs);
          if (postTimer && typeof postTimer.unref === 'function') postTimer.unref();
        };
        let waitTimer = setTimeoutFn(() => {
          if (exited) return;
          exited = { timedOut: true };
          afterChild();
        }, exitTimeoutMs);
        if (waitTimer && typeof waitTimer.unref === 'function') waitTimer.unref();
        const onExit = (code, signal) => {
          if (exited) return;
          exited = { code: Number(code) || 0, signal: signal || '' };
          try { clearTimeoutFn(waitTimer); } catch (e1) {}
          afterChild();
        };
        const onError = (err) => {
          if (exited) return;
          exited = { error: String(err && err.message || err) };
          try { clearTimeoutFn(waitTimer); } catch (e2) {}
          afterChild();
        };
        try {
          if (child && typeof child.on === 'function') {
            child.on('error', onError);
            child.on('exit', onExit);
          } else {
            onExit(0, '');
          }
        } catch (eBind) {
          onError(eBind);
        }
      });
  });
}

/* ------------------------------------------------------------------ */
/* 看门狗                                                              */
/* ------------------------------------------------------------------ */

function createAeReviveWatcher(opts) {
  const o = opts || {};
  const cfg = Object.assign({}, DEFAULTS, o.options || {});
  const env = o.env || process.env;
  const appRef = o.app || null;
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const fsImpl = o.fs || fs;
  const setIntervalFn = o.setInterval || setInterval;
  const clearIntervalFn = o.clearInterval || clearInterval;
  const listProcsImpl = o.listAeProcesses || (() => defaultListAeProcesses(cfg.tasklistTimeoutMs));
  const probeImpl = o.probeAe || (() => defaultProbeAe(cfg.probeTimeoutMs));
  const spawnImpl = o.spawnAe || ((exe, script) => defaultSpawnAe(exe, script, {
    listProcesses: listProcsImpl,
    exitTimeoutMs: cfg.spawnExitTimeoutMs,
    postCheckDelayMs: cfg.spawnPostCheckMs
  }));
  const statusDir = String(o.statusDir || env.PST_QUICKNOTE_STATUS_DIR || (appRef ? appRef.getPath('userData') : '') || '');
  const userDataDir = String(o.userDataDir || (appRef ? appRef.getPath('userData') : '') || statusDir || '');
  const logPath = o.logPath !== undefined ? o.logPath : (userDataDir ? path.join(userDataDir, 'ae-revive.log') : '');
  const launcherPath = o.launcherPath || (userDataDir ? path.join(userDataDir, 'ae-revive-launch.jsx') : '');
  const launcherLogPath = o.launcherLogPath !== undefined ? o.launcherLogPath : path.join(os.tmpdir(), LAUNCHER_LOG_NAME);
  const rawMode = (o.mode !== undefined && o.mode !== null && String(o.mode).trim() !== '') ? o.mode : (env ? env[REVIVE_MODE_ENV] : '');
  const rawModeStr = String(rawMode === undefined || rawMode === null ? '' : rawMode).trim();
  const mode = resolveReviveMode(env, o.mode);   // 'active'（默认，真机自动恢复）| 'observe'（只记 would-*，不写 launcher/不 spawn）
  const modeUnknown = rawModeStr !== '' && rawModeStr.toLowerCase() !== 'observe' && rawModeStr.toLowerCase() !== 'active';
  const logTail = [];
  const state = {
    timer: null,
    running: false,
    polling: false,
    mode,
    episode: null,
    episodeSeq: 0,
    notedKeys: new Set(),
    polls: 0,
    lastResult: null,
    procCache: null,        // { at, procs }
    probeCache: null,       // { at, pid, result }
    procStart: null,        // { pid, startMs } 由 probe 学到的当前进程启动时间
    staleWatch: null,       // { pid, title, titleAep, since, lastSampleAt, samples }
    dialogTrack: { pid: 0, key: '', seenAt: 0, dismissedAt: 0 },
    pidAttempts: { pid: 0, times: [] },   // 同一 PID 滚动窗口内的实际注入时间（R2-P3-4 全局预算）
    ageAnchor: null         // R3-P2-1 年龄锚点 { pid, startMs, anchorAtMs, lastInstanceUpdatedAtMs, sawInstance, mirrorOnly, initializedAt }
  };

  function appendLog(tag, text) {
    const line = new Date(now()).toISOString() + ' [' + tag + '] ' + String(text === undefined || text === null ? '' : text);
    logTail.push(line);
    if (logTail.length > 200) logTail.shift();
    if (typeof o.onLog === 'function') {
      try { o.onLog(line); } catch (e) {}
    }
    if (!logPath || o.noFileLog) return;
    try {
      fsImpl.mkdirSync(path.dirname(logPath), { recursive: true });
      try {
        const stt = fsImpl.statSync(logPath);
        if (stt && stt.size > cfg.logMaxBytes) fsImpl.writeFileSync(logPath, '', 'utf8');
      } catch (eS) {}
      fsImpl.appendFileSync(logPath, line + '\n', 'utf8');
    } catch (eLog) {}
  }

  function noteOnce(key, tag, text) {
    if (state.notedKeys.has(key)) return;
    if (state.notedKeys.size >= 128) state.notedKeys.clear();
    state.notedKeys.add(key);
    appendLog(tag, text);
  }

  function clearNote() { state.notedKeys.clear(); }

  if (modeUnknown) appendLog('warn', 'unknown AE_REVIVE_MODE=' + rawModeStr + ' treat=' + mode);

  /* R3-P2-1 年龄锚点：桌面端 180s TTL 删除实例文件后落回旧固定名镜像（updatedAtMs = 最后一次语义写 T_sw ≤ T0），
   * 若直接用镜像自身更新时间，镜像年龄瞬间 = 180s + (T0−T_sw)，Δ 大时刚过 TTL 就 ≥200s，绕过 200s 门槛。
   * 锚点按 AE 进程身份（pid + startMs）记录：
   *   - 见到属于该进程的实例文件（非镜像）→ lastInstanceUpdatedAtMs/anchorAtMs 取 max(updatedAtMs)；
   *   - 见到属于该进程的任意状态文件（含镜像）updatedAtMs 比锚点更新（新语义写）→ 推进锚点；
   *   - 镜像回落 → 年龄与 effectiveAtMs 基线用 max(file.updatedAtMs, 锚点)；
   *   - 首次只有镜像、从未见过实例文件 → 锚点初始化为首次观察时刻 now（等满 200s 再 suspect，安全优先），记一条
   *     [observe] mirror-only-no-anchor … note=wait-full-threshold。
   * 锚点随进程身份（pid/startMs 变化）重建，并在 episode 清理/无 AE/多开时一并清理。 */
  function anchorMatches(pid, startMs) {
    const a = state.ageAnchor;
    return !!(a && a.pid === pid && a.startMs === startMs);
  }

  function effectiveAtFor(entry, pid, startMs) {
    if (!entry) return 0;
    const a = state.ageAnchor;
    if (a && a.anchorAtMs > 0 && anchorMatches(pid, startMs)) return Math.max(entry.effectiveAtMs, a.anchorAtMs);
    return entry.effectiveAtMs;
  }

  function syncAgeAnchor(proc, startMs, entries, nowMs) {
    if (!(startMs > 0)) return null;
    let a = state.ageAnchor;
    if (!a || a.pid !== proc.pid || a.startMs !== startMs) {
      a = {
        pid: proc.pid, startMs, anchorAtMs: 0, lastInstanceUpdatedAtMs: 0,
        sawInstance: false, mirrorOnly: false, initializedAt: nowMs
      };
      state.ageAnchor = a;
    }
    const minT = startMs - cfg.ownershipSkewMs;
    const maxT = nowMs + 60000;
    const owned = (entries || []).filter(e => e && e.effectiveAtMs >= minT && e.effectiveAtMs <= maxT);
    const tsOf = (e) => (e.updatedAtMs > 0 ? e.updatedAtMs : e.effectiveAtMs);
    let instMax = 0;
    let anyMax = 0;
    let hasInst = false;
    let firstFile = '';
    let firstTs = 0;
    for (const e of owned) {
      const ts = tsOf(e);
      if (ts > anyMax) anyMax = ts;
      if (!firstFile) { firstFile = e.file || ''; firstTs = ts; }
      if (!e.isMirror) {
        hasInst = true;
        if (ts > instMax) instMax = ts;
      }
    }
    if (!a.sawInstance && !a.mirrorOnly) {
      if (hasInst) {
        a.sawInstance = true;
        a.mirrorOnly = false;
        a.lastInstanceUpdatedAtMs = instMax;
        a.anchorAtMs = Math.max(anyMax, instMax);
      } else if (owned.length) {
        // 首次只有镜像、从未见过实例文件：不信任旧镜像时间戳，锚点 = 首次观察时刻 now
        a.mirrorOnly = true;
        a.anchorAtMs = nowMs;
        a.lastInstanceUpdatedAtMs = 0;
        noteOnce('mirror-only-no-anchor:' + proc.pid + ':' + startMs, 'observe',
          'mirror-only-no-anchor pid=' + proc.pid + ' startMs=' + startMs +
          ' statusFile=' + firstFile + ' mirrorUpdatedAtMs=' + firstTs +
          ' anchorAtMs=' + nowMs + ' note=wait-full-threshold');
      }
      return a;
    }
    if (hasInst) {
      a.sawInstance = true;
      a.mirrorOnly = false;
      if (instMax > a.lastInstanceUpdatedAtMs) a.lastInstanceUpdatedAtMs = instMax;
    }
    if (anyMax > a.anchorAtMs) a.anchorAtMs = anyMax;
    return a;
  }

  function ageOf(entry, nowMs) {
    if (!entry || !(entry.effectiveAtMs > 0)) return Infinity;
    return Math.max(0, nowMs - entry.effectiveAtMs);
  }

  function fmtAge(age) {
    return isFinite(age) ? Math.round(age) : -1;
  }

  function resetEpisode(why, nowMs) {
    const ep = state.episode;
    if (!ep) return;
    appendLog('episode', 'reset reason=' + why + ' pid=' + ep.pid + ' attempts=' + ep.attempts +
      ' ageMs=' + (nowMs !== undefined ? Math.round(nowMs - ep.suspectSince) : -1));
    state.episode = null;
    state.ageAnchor = null;   // R3-P2-1：episode 清理时一并清理年龄锚点
    clearNote();
  }

  function resolveEpisode(ep, reason, nowMs, extra) {
    appendLog('resolved', 'reason=' + reason + ' pid=' + ep.pid + ' attempts=' + ep.attempts +
      ' suspectAgeMs=' + Math.max(0, Math.round(nowMs - ep.suspectSince)) + (extra ? ' ' + extra : ''));
    state.episode = null;
    state.ageAnchor = null;   // R3-P2-1：episode 清理时一并清理年龄锚点
    clearNote();
    state.lastResult = { action: 'resolved', reason };
    return state.lastResult;
  }

  /* 读取 launcher 日志自 offset 之后的新增内容；若文件被截断/轮转（size < offset）则从头读。 */
  function readLauncherLogChunk(offset) {
    if (!launcherLogPath || offset === null || offset === undefined || offset < 0) return '';
    try {
      const buf = fsImpl.readFileSync(launcherLogPath);
      if (!buf) return '';
      if (typeof buf === 'string') {
        if (offset > buf.length) return buf;
        return buf.slice(offset);
      }
      const start = offset > buf.length ? 0 : offset;
      return buf.slice(start).toString('utf8');
    } catch (e) {
      return '';
    }
  }

  /* offset 获取失败（非 ENOENT）时 fail-closed：宁可不注入，也不在没有可信偏移时误判 [enter]。 */
  function launcherLogSize() {
    if (!launcherLogPath) return { ok: false, error: 'launcherLogPath-empty' };
    try {
      const stt = fsImpl.statSync(launcherLogPath);
      return { ok: true, size: Number(stt && stt.size) || 0 };
    } catch (e) {
      const code = e && e.code ? String(e.code) : '';
      if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: true, size: 0 };
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  async function getProbe(nowMs, pid, force) {
    if (!force && state.probeCache && state.probeCache.pid === pid &&
      (nowMs - state.probeCache.at) < cfg.probeCacheMs) {
      return state.probeCache.result;
    }
    let raw = null;
    try { raw = await probeImpl(); } catch (e) { raw = null; }
    let result = null;
    if (raw && raw.ok !== undefined) result = raw.ok === true ? raw : { ok: false, error: raw.error || 'probe-not-ok', procs: [], windows: [] };
    else if (raw) result = normalizeProbeResult(raw);
    state.probeCache = { at: nowMs, pid, result };
    return result;
  }

  /* 每次 stale 阶段刷新进程列表后更新标题稳定观测。 */
  function updateStaleWatch(procs, nowMs, staleMode) {
    if (!staleMode) return;
    if (!Array.isArray(procs) || procs.length !== 1) {
      state.staleWatch = null;
      return;
    }
    const p = procs[0];
    const t = String(p && p.title || '');
    const ta = extractTitleAep(t);
    const sw = state.staleWatch;
    if (sw && sw.pid === p.pid && sw.title === t && sw.titleAep === ta &&
      sw.lastSampleAt && (nowMs - sw.lastSampleAt) <= cfg.processPollMs * 4) {
      sw.lastSampleAt = nowMs;
      sw.samples += 1;
    } else {
      state.staleWatch = { pid: p.pid, title: t, titleAep: ta, since: nowMs, lastSampleAt: nowMs, samples: 1 };
    }
  }

  function titleStableNow(proc, titleAep, nowMs) {
    const sw = state.staleWatch;
    if (!sw || !sw.pid || sw.pid !== proc.pid) return false;
    if (!titleAep || sw.titleAep !== titleAep) return false;
    if (sw.samples < 2) return false;
    return (nowMs - sw.since) >= cfg.titleStableMs;
  }

  function summarizeDialogs(dialogs) {
    return dialogs.slice(0, 4).map(d => (d.synthetic ? 'main-disabled' : (d.cls || '?')) + ':' + ((d.title || '').slice(0, 60) || '-')).join(' ; ');
  }

  function checkAttemptEntered(ep, nowMs) {
    if (!ep || !ep.attemptTag || ep.attemptEntered) return false;
    const chunk = readLauncherLogChunk(ep.attemptLogOffset);
    if (!chunk) return false;
    if (chunk.indexOf('[enter] tag=' + ep.attemptTag + ' ') === -1) return false;
    ep.attemptEntered = true;
    ep.attemptEnteredAt = nowMs;
    const since = ep.lastAttemptAt > 0 ? (nowMs - ep.lastAttemptAt) : 0;
    const late = since > cfg.verifyMs;
    appendLog('launcher', 'attempt=' + ep.attempts + ' entered' + (late ? '-late' : '') +
      ' tag=' + ep.attemptTag + (late ? ' afterMs=' + Math.round(since) : ''));
    return true;
  }

  async function pollOnce() {
    if (state.polling) return { action: 'busy-poll' };
    state.polling = true;
    try {
      return await pollOnceInner();
    } catch (e) {
      appendLog('err', 'poll-err=' + String(e && e.message || e));
      return { action: 'error', error: String(e && e.message || e) };
    } finally {
      state.polling = false;
      state.polls += 1;
    }
  }

  async function pollOnceInner() {
    if (!statusDir) return { action: 'no-status-dir' };
    const nowMs = now();
    const entries = readAeStatusEntries(statusDir, fsImpl);
    const newest = pickEffectiveStatus(entries);
    if (!newest) {
      if (state.episode) resetEpisode('no-status', nowMs);
      state.ageAnchor = null;
      state.staleWatch = null;
      return { action: 'no-status' };
    }
    let newestAge = ageOf(newest, nowMs);

    // 健康区间（状态文件年龄 < 75s）：不做动作；仅低频 observe 采样（默认 5 分钟一次）
    if (newestAge < cfg.processCheckAfterMs) {
      // R3-P2-1：健康心跳/语义写也要推进已有锚点（每观察到属于该进程的状态文件 updatedAtMs 都取 max），
      // 避免长时间健康后再失联 + TTL 删除时锚点停留在更早的心跳。
      if (state.ageAnchor && state.ageAnchor.anchorAtMs > 0) {
        const aH = state.ageAnchor;
        syncAgeAnchor({ pid: aH.pid }, aH.startMs, entries, nowMs);
      }
      if (state.episode) {
        const ep0 = state.episode;
        const owned0 = pickOwnedStatus(entries, ep0.startMs, cfg.ownershipSkewMs, nowMs);
        if (owned0 && effectiveAtFor(owned0, ep0.pid, ep0.startMs) > ep0.baselineEffectiveAtMs) {
          return resolveEpisode(ep0, 'status-advanced', nowMs,
            'statusAgeMs=' + fmtAge(Math.max(0, nowMs - effectiveAtFor(owned0, ep0.pid, ep0.startMs))) + ' file=' + owned0.file);
        }
        if (!owned0) {
          resetEpisode('status-lost', nowMs);
          return { action: 'observe', reason: 'status-lost' };
        }
      } else if (newestAge >= cfg.observeMs &&
        (!state.procCache || (nowMs - state.procCache.at) >= cfg.observeProcessPollMs)) {
        let obsRaw = null;
        try { obsRaw = await listProcsImpl(); } catch (eObs) { obsRaw = { ok: false, error: String(eObs && eObs.message || eObs) }; }
        const obsRes = normalizeProcListResult(obsRaw);
        if (obsRes.ok) {
          const obsProcs = obsRes.procs;
          state.procCache = { at: nowMs, procs: obsProcs };
          if (obsProcs.length === 1) {
            const tAep = extractTitleAep(obsProcs[0].title);
            const statusName = newest.unsaved ? '' : basenameWin(newest.docFilePath);
            if (tAep && statusName && tAep.toLowerCase() !== statusName.toLowerCase()) {
              noteOnce('observe:' + obsProcs[0].pid + ':' + newest.file + ':' + newest.effectiveAtMs + ':' + tAep,
                'observe', 'pid=' + obsProcs[0].pid + ' titleMismatch=1 statusAgeMs=' + fmtAge(newestAge) +
                ' statusFile=' + newest.file + ' titleAep=' + tAep + ' note=log-only-below-action-threshold');
            }
          }
        } else {
          noteOnce('observe-list-failed:' + newest.file, 'probe', 'proc-list-failed err=' + obsRes.error + ' note=observe-only-skip');
        }
      }
      return { action: 'healthy', statusAgeMs: fmtAge(newestAge), file: newest.file };
    }

    // ===== stale 评估区（状态文件年龄 >= 75s） =====
    let procs = [];
    if (!state.procCache || (nowMs - state.procCache.at) >= cfg.processPollMs) {
      let fetchedRaw = null;
      try { fetchedRaw = await listProcsImpl(); } catch (eProc) { fetchedRaw = { ok: false, error: String(eProc && eProc.message || eProc) }; }
      const fetchedRes = normalizeProcListResult(fetchedRaw);
      if (!fetchedRes.ok) {
        // R2-P3-2：取列表失败（超时/报错）≠ 确定无 AE；保持 episode/状态不重置、不当作 no-ae
        noteOnce('proc-list-failed', 'probe', 'proc-list-failed err=' + fetchedRes.error + ' note=keep-state-no-reset');
        state.lastResult = { action: 'list-failed', error: fetchedRes.error };
        return state.lastResult;
      }
      procs = fetchedRes.procs;
      state.procCache = { at: nowMs, procs };
      updateStaleWatch(procs, nowMs, true);
    } else {
      procs = state.procCache.procs || [];
    }

    if (!procs.length) {
      if (state.episode) resetEpisode('ae-not-running', nowMs);
      state.ageAnchor = null;
      state.staleWatch = null;
      return { action: 'no-ae' };
    }
    if (procs.length > 1) {
      noteOnce('multi-ae:' + procs.map(p => p.pid).join(','), 'skip',
        'multi-ae count=' + procs.length + ' pids=' + procs.map(p => p.pid).join(',') +
        ' note=auto-revive-disabled-when-multiple-ae');
      if (state.episode) resetEpisode('multi-ae', nowMs);
      state.ageAnchor = null;
      state.staleWatch = null;
      return { action: 'multi-ae', count: procs.length };
    }

    const proc = procs[0];
    if (state.procStart && state.procStart.pid !== proc.pid) state.procStart = null;
    if (state.probeCache && state.probeCache.pid !== proc.pid) state.probeCache = null;
    if (state.ageAnchor && state.ageAnchor.pid !== proc.pid) state.ageAnchor = null;
    if (state.ageAnchor && state.procStart && state.procStart.pid === state.ageAnchor.pid &&
      state.procStart.startMs !== state.ageAnchor.startMs) state.ageAnchor = null;
    if (state.dialogTrack && state.dialogTrack.pid && state.dialogTrack.pid !== proc.pid) {
      state.dialogTrack = { pid: 0, key: '', seenAt: 0, dismissedAt: 0 };
    }
    if (state.staleWatch && state.staleWatch.pid !== proc.pid) state.staleWatch = null;

    const procTitle = String(proc.title || '');
    const procTitleAep = extractTitleAep(procTitle);
    const newestStatusName = newest.unsaved ? '' : basenameWin(newest.docFilePath);
    const newestMismatch = !!(procTitleAep && newestStatusName &&
      procTitleAep.toLowerCase() !== newestStatusName.toLowerCase());

    // R3-P2-1 锚点预探测：stale 区若最新状态是「本进程实例文件」且标题不一致，先在 TTL(180s) 删除实例文件之前
    // 用一次只读 probe 学到 startMs 并锚定实例文件 updatedAtMs（只读、不注入）；锚点已覆盖该实例心跳时不重复探测。
    if (!newest.isMirror && newestMismatch) {
      const instTs = newest.updatedAtMs > 0 ? newest.updatedAtMs : newest.effectiveAtMs;
      const anchorForProc = state.ageAnchor && state.ageAnchor.pid === proc.pid ? state.ageAnchor : null;
      if (!anchorForProc || anchorForProc.lastInstanceUpdatedAtMs < instTs) {
        let preProbe = null;
        try { preProbe = await getProbe(nowMs, proc.pid, false); } catch (ePre) { preProbe = null; }
        const preInfo = preProbe && preProbe.ok === true
          ? (preProbe.procs || []).find(p => p && p.id === proc.pid) : null;
        const preStart = preInfo ? (Number(preInfo.startMs) || 0) : 0;
        if (preStart > 0) {
          state.procStart = { pid: proc.pid, startMs: preStart };
          syncAgeAnchor(proc, preStart, entries, nowMs);
        }
      }
    }
    // 锚点已知时：属于该锚点进程的状态文件（尤其镜像回落）年龄按 max(file.effectiveAtMs, 锚点) 计算
    if (state.ageAnchor && state.ageAnchor.pid === proc.pid && state.ageAnchor.anchorAtMs > 0) {
      const a = state.ageAnchor;
      const newestOwned = newest.effectiveAtMs >= (a.startMs - cfg.ownershipSkewMs) && newest.effectiveAtMs <= (nowMs + 60000);
      if (newestOwned) newestAge = Math.max(0, nowMs - Math.max(newest.effectiveAtMs, a.anchorAtMs));
    }

    // observe 日志（仅日志，不作动作依据）
    if (newestAge >= cfg.observeMs && newestMismatch) {
      noteOnce('observe:' + proc.pid + ':' + newest.file + ':' + newest.effectiveAtMs + ':' + procTitleAep,
        'observe', 'pid=' + proc.pid + ' titleMismatch=1 statusAgeMs=' + fmtAge(newestAge) +
        ' statusFile=' + newest.file + ' titleAep=' + procTitleAep + ' note=log-only-below-action-threshold');
    } else if (newestAge >= cfg.processCheckAfterMs && !newestMismatch) {
      // 心跳过期但标题与状态文件一致（无切工程证据）：只记日志，绝不自动注入
      noteOnce('observe-match:' + proc.pid + ':' + newest.file + ':' + newest.effectiveAtMs + ':' + procTitleAep,
        'observe', 'pid=' + proc.pid + ' titleMismatch=0 statusAgeMs=' + fmtAge(newestAge) +
        ' statusFile=' + newest.file + ' titleAep=' + (procTitleAep || '-') +
        ' note=stale-heartbeat-title-match-log-only');
    }

    // ===== episode 重置检查（状态推进 / PID 变化 / 工程名变化 / 标题恢复稳定） =====
    let ep = state.episode;
    if (ep && ep.pid !== proc.pid) {
      resetEpisode('ae-pid-changed old=' + ep.pid + ' new=' + proc.pid, nowMs);
      ep = null;
    }
    if (ep) {
      const ownedNow = pickOwnedStatus(entries, ep.startMs, cfg.ownershipSkewMs, nowMs);
      if (!ownedNow) {
        resetEpisode('status-lost', nowMs);
        ep = null;
      } else if (effectiveAtFor(ownedNow, ep.pid, ep.startMs) > ep.baselineEffectiveAtMs) {
        return resolveEpisode(ep, 'status-advanced', nowMs,
          'statusAgeMs=' + fmtAge(Math.max(0, nowMs - effectiveAtFor(ownedNow, ep.pid, ep.startMs))) + ' file=' + ownedNow.file);
      } else {
        const curName = ownedNow.unsaved ? '' : basenameWin(ownedNow.docFilePath);
        const curMismatch = !!(procTitleAep && curName &&
          procTitleAep.toLowerCase() !== curName.toLowerCase());
        if (ep.statusName && curName && ep.statusName.toLowerCase() !== curName.toLowerCase()) {
          // 状态工程名（basename）变化：只有真正换工程才重置（实例文件→同工程镜像回落不在此列）
          resetEpisode('status-project-changed old=' + ep.statusName + ' new=' + curName +
            ' statusFile=' + ownedNow.file, nowMs);
          ep = null;
        } else if (procTitleAep !== ep.titleAep) {
          if (!curMismatch && procTitleAep) {
            // 标题切回状态文件工程：等采样稳定（>= titleStableMs 且多次采样）后判定恢复
            if (ep.titleMatchAep !== procTitleAep) {
              ep.titleMatchAep = procTitleAep;
              ep.titleMatchSince = nowMs;
            }
            if (titleStableNow(proc, procTitleAep, nowMs)) {
              return resolveEpisode(ep, 'title-restored', nowMs,
                'titleAep=' + procTitleAep + ' statusFile=' + ownedNow.file);
            }
            return { action: 'title-restore-wait', titleAep: procTitleAep };
          }
          resetEpisode('title-changed old=' + (ep.titleAep || '-') + ' new=' + (procTitleAep || '-'), nowMs);
          ep = null;
        } else if (!curMismatch) {
          if (!ep.titleMatchSince) ep.titleMatchSince = nowMs;
          if (nowMs - ep.titleMatchSince >= cfg.confirmMs) {
            if (!titleStableNow(proc, procTitleAep, nowMs)) {
              return { action: 'title-restore-wait', titleAep: procTitleAep, reason: 'wait-title-stable' };
            }
            return resolveEpisode(ep, 'title-restored', nowMs,
              'titleAep=' + procTitleAep + ' statusFile=' + ownedNow.file);
          }
          return { action: 'title-restore-wait', titleAep: procTitleAep };
        } else {
          ep.titleMatchSince = 0;
          ep.titleMatchAep = '';
        }
      }
    }

    // gave-up 后不再反复拉起 PowerShell 探测；仅保留轻量的状态/标题/PID 重置检查
    if (ep && ep.phase === 'exhausted') {
      if (ep.observeOnly || ep.giveUpReason === 'observe-only') {
        state.lastResult = { action: 'would-attempt', reason: 'observe-only', episode: ep.id, observeOnly: true };
        return state.lastResult;
      }
      state.lastResult = { action: 'gave-up', reason: ep.giveUpReason || 'exhausted', attempts: ep.attempts };
      return state.lastResult;
    }

    // ===== 强信号预检 =====
    const strongAge = newestAge >= cfg.injectMinStatusAgeMs;
    if (!strongAge || !newestMismatch) {
      if (ep && !newestMismatch && procTitleAep && ep.titleAep === procTitleAep) {
        if (!ep.titleMatchSince) ep.titleMatchSince = nowMs;
        if (nowMs - ep.titleMatchSince >= cfg.confirmMs) {
          const ownedNow = pickOwnedStatus(entries, ep.startMs, cfg.ownershipSkewMs, nowMs);
          return resolveEpisode(ep, 'title-restored', nowMs,
            'titleAep=' + procTitleAep + ' statusFile=' + (ownedNow ? ownedNow.file : '-'));
        }
        return { action: 'title-restore-wait' };
      }
      return { action: (newestMismatch || newestAge >= cfg.observeMs) ? 'observe' : 'healthy', statusAgeMs: fmtAge(newestAge) };
    }

    // 进程归属快速跳过：已知道当前 PID StartTime，而目录里全部状态文件都早于进程启动 → 残留旧文件
    if (state.procStart && state.procStart.pid === proc.pid) {
      if (!hasOwnedStatus(entries, state.procStart.startMs, cfg.ownershipSkewMs, nowMs)) {
        const key = 'orphan:' + proc.pid + ':' + state.procStart.startMs + ':' + newest.file + ':' + newest.effectiveAtMs + ':' + newest.mtimeMs;
        noteOnce(key, 'skip', 'stale-orphan pid=' + proc.pid + ' startMs=' + state.procStart.startMs +
          ' statusFile=' + newest.file + ' updatedAtMs=' + newest.updatedAtMs + ' statusAgeMs=' + fmtAge(newestAge) +
          ' owned=0 note=residual-from-previous-run');
        if (ep) resetEpisode('stale-orphan', nowMs);
        state.lastResult = { action: 'stale-orphan', statusFile: newest.file };
        return state.lastResult;
      }
    }

    // ===== 只读探测（PowerShell；按 probeCacheMs 缓存） =====
    let probe = await getProbe(nowMs, proc.pid, false);
    if (!probe || probe.ok !== true) {
      noteOnce('probe-failed:' + proc.pid, 'probe', 'failed pid=' + proc.pid);
      state.lastResult = { action: 'probe-failed' };
      return state.lastResult;
    }
    let pInfo = (probe.procs || []).find(p => p && p.id === proc.pid) || null;
    if (!pInfo) {
      noteOnce('probe-pid-missing:' + proc.pid, 'probe', 'pid-missing pid=' + proc.pid);
      if (ep) resetEpisode('probe-pid-missing', nowMs);
      state.lastResult = { action: 'probe-pid-missing' };
      return state.lastResult;
    }
    const startMs = Number(pInfo.startMs) || 0;
    if (!(startMs > 0)) {
      noteOnce('no-start-time:' + proc.pid, 'skip', 'no-start-time pid=' + proc.pid + ' note=fail-closed');
      state.lastResult = { action: 'no-start-time' };
      return state.lastResult;
    }
    state.procStart = { pid: proc.pid, startMs };

    const ownedEntry = pickOwnedStatus(entries, startMs, cfg.ownershipSkewMs, nowMs);
    if (!ownedEntry) {
      const key = 'orphan:' + proc.pid + ':' + startMs + ':' + newest.file + ':' + newest.effectiveAtMs + ':' + newest.mtimeMs;
      noteOnce(key, 'skip', 'stale-orphan pid=' + proc.pid + ' startMs=' + startMs +
        ' statusFile=' + newest.file + ' updatedAtMs=' + newest.updatedAtMs + ' statusAgeMs=' + fmtAge(newestAge) +
        ' owned=0 note=residual-from-previous-run');
      if (ep) resetEpisode('stale-orphan', nowMs);
      state.lastResult = { action: 'stale-orphan', statusFile: newest.file };
      return state.lastResult;
    }
    const anchorNow = syncAgeAnchor(proc, startMs, entries, nowMs);
    const ownedEffectiveAtMs = Math.max(ownedEntry.effectiveAtMs, anchorNow && anchorNow.anchorAtMs > 0 ? anchorNow.anchorAtMs : 0);
    const ownedAge = Math.max(0, nowMs - ownedEffectiveAtMs);
    const ownedStatusName = ownedEntry.unsaved ? '' : basenameWin(ownedEntry.docFilePath);
    const ownedMismatch = !!(procTitleAep && ownedStatusName &&
      procTitleAep.toLowerCase() !== ownedStatusName.toLowerCase());
    if (ownedAge < cfg.injectMinStatusAgeMs || !ownedMismatch) {
      state.lastResult = { action: ownedMismatch ? 'observe' : 'healthy', reason: 'owned-status-below-threshold', statusAgeMs: fmtAge(ownedAge) };
      return state.lastResult;
    }

    // 启动保护
    if ((nowMs - startMs) < cfg.processMinUptimeMs) {
      noteOnce('startup-uptime:' + proc.pid + ':' + startMs, 'skip',
        'startup-guard pid=' + proc.pid + ' uptimeMs=' + fmtAge(nowMs - startMs) + ' minMs=' + cfg.processMinUptimeMs);
      state.lastResult = { action: 'startup-guard', reason: 'uptime' };
      return state.lastResult;
    }
    const mainWin = findMainWindow(probe.windows, proc.pid);
    if (!mainWin) {
      noteOnce('no-main-window:' + proc.pid + ':' + startMs, 'skip', 'no-main-window pid=' + proc.pid + ' note=startup-or-not-ready');
      state.lastResult = { action: 'no-main-window' };
      return state.lastResult;
    }
    if (mainWin.visible !== true) {
      noteOnce('main-not-visible:' + proc.pid + ':' + mainWin.hwnd, 'skip', 'main-not-visible pid=' + proc.pid + ' hwnd=' + (mainWin.hwnd || 0));
      state.lastResult = { action: 'main-not-visible' };
      return state.lastResult;
    }
    const titleText = String(mainWin.title || '').trim();
    const titleAep = extractTitleAep(titleText);
    if (!titleAep) {
      noteOnce('no-title:' + proc.pid + ':' + startMs + ':' + titleText, 'skip',
        'no-title pid=' + proc.pid + ' title="' + titleText.slice(0, 120) + '"');
      state.lastResult = { action: 'no-title' };
      return state.lastResult;
    }
    // 标题在探测时变化：重置稳定观测与 episode，重新计时
    if (titleAep !== procTitleAep) {
      state.staleWatch = { pid: proc.pid, title: titleText, titleAep, since: nowMs, lastSampleAt: nowMs, samples: 1 };
      if (ep && ep.titleAep !== titleAep) {
        resetEpisode('title-changed old=' + (ep.titleAep || '-') + ' new=' + titleAep, nowMs);
        ep = null;
      }
      state.lastResult = { action: 'observe', reason: 'title-changed-during-probe' };
      return state.lastResult;
    }
    const curStatusName = ownedEntry.unsaved ? '' : basenameWin(ownedEntry.docFilePath);
    const curMismatch = !!(titleAep && curStatusName && titleAep.toLowerCase() !== curStatusName.toLowerCase());
    if (!curMismatch) {
      if (ep) {
        if (!ep.titleMatchSince) ep.titleMatchSince = nowMs;
        if (nowMs - ep.titleMatchSince >= cfg.confirmMs) {
          return resolveEpisode(ep, 'title-restored', nowMs, 'titleAep=' + titleAep + ' statusFile=' + ownedEntry.file);
        }
        return { action: 'title-restore-wait' };
      }
      state.lastResult = { action: 'healthy', reason: 'title-matches-status', statusAgeMs: fmtAge(ownedAge) };
      return state.lastResult;
    }

    // 模态框检测（含隐藏 #32770 / 主窗禁用）
    const dialogs = findDialogWindows(probe.windows, proc.pid);
    if (dialogs.length) {
      const dkey = dialogs.map(d => (d.synthetic ? 'main-disabled' : (d.cls || '?')) + '|' + (d.title || '')).join('||');
      if (state.dialogTrack.pid !== proc.pid || state.dialogTrack.key !== dkey) {
        state.dialogTrack = { pid: proc.pid, key: dkey, seenAt: nowMs, dismissedAt: 0 };
        appendLog('blocked', 'dialog pid=' + proc.pid + ' count=' + dialogs.length + ' windows=' + summarizeDialogs(dialogs) +
          ' note=skip-inject-to-avoid-modal-alert');
      }
      if (ep && ep.attempts > 0) {
        ep.dialogSeenAfterAttempt = true;
        ep.dialogDismissedAt = 0;
      }
      state.lastResult = { action: 'blocked-by-dialog', count: dialogs.length };
      return state.lastResult;
    } else if (state.dialogTrack.pid === proc.pid && state.dialogTrack.key) {
      const prev = state.dialogTrack;
      state.dialogTrack = { pid: proc.pid, key: '', seenAt: 0, dismissedAt: nowMs };
      appendLog('dialog', 'dismissed pid=' + proc.pid + ' seenAgoMs=' + Math.max(0, Math.round(nowMs - prev.seenAt)) + ' prev=' + prev.key);
      if (ep && ep.attempts > 0) ep.dialogDismissedAt = nowMs;
    }

    if (pInfo.responding !== true) {
      noteOnce('not-responding:' + proc.pid + ':' + (pInfo.title || ''), 'probe',
        'not-responding pid=' + proc.pid + ' title="' + String(pInfo.title || '').slice(0, 80) + '" note=wait-do-not-inject');
      state.lastResult = { action: 'not-responding' };
      return state.lastResult;
    }
    const exePath = String(pInfo.path || '');
    if (!exePath || basenameWin(exePath).toLowerCase() !== AE_IMAGE) {
      noteOnce('bad-exe:' + proc.pid + ':' + exePath, 'skip', 'bad-exe pid=' + proc.pid + ' path=' + (exePath || '-'));
      state.lastResult = { action: 'bad-exe' };
      return state.lastResult;
    }

    // 标题稳定性（多次 stale 采样，>= titleStableMs）
    if (!titleStableNow(proc, titleAep, nowMs)) {
      const sw = state.staleWatch;
      noteOnce('title-not-stable:' + proc.pid + ':' + titleAep + ':' + (sw ? sw.samples : 0),
        'observe', 'pid=' + proc.pid + ' titleAep=' + titleAep +
        ' stableMs=' + (sw && sw.since ? fmtAge(nowMs - sw.since) : 0) +
        ' samples=' + (sw ? sw.samples : 0) + ' requiredMs=' + cfg.titleStableMs + ' note=wait-title-stable');
      state.lastResult = { action: 'observe', reason: 'title-not-stable' };
      return state.lastResult;
    }

    // ===== 创建 / 匹配 episode（身份 = pid/startMs/titleAep/状态工程名；不含 statusFile 字面值） =====
    // R2-P2-1：桌面端 180s TTL 删除实例状态文件后落回同工程旧固定名镜像（effectiveAtMs <= baseline），
    // 只切换状态文件引用与 name，不重置 attempts/退避/phase；只有状态真正推进（上方已 resolved）或工程/标题/PID 变化才重置。
    if (ep && ep.startMs !== startMs) {
      resetEpisode('start-ms-changed old=' + ep.startMs + ' new=' + startMs, nowMs);
      ep = null;
    }
    if (ep && ep.titleAep !== titleAep) {
      resetEpisode('title-changed old=' + (ep.titleAep || '-') + ' new=' + (titleAep || '-'), nowMs);
      ep = null;
    }
    if (ep && ep.statusName && curStatusName && ep.statusName.toLowerCase() !== curStatusName.toLowerCase()) {
      resetEpisode('status-project-changed old=' + ep.statusName + ' new=' + curStatusName +
        ' statusFile=' + ownedEntry.file, nowMs);
      ep = null;
    }
    // R3-P3-1：状态真正推进已在 reset 检查（effectiveAtFor(ownedNow) > baseline → status-advanced）先行处理，
    // 这里不再重复判断 status-advanced（原分支不可达，已删除）；同一工程的状态文件引用切换（实例文件 → 镜像回落）
    // 只更新 ep.statusFile/statusName，保留 episode（attempts/retryAt/phase 不变）。
    if (ep && ownedEntry.file !== ep.statusFile) {
      const prevFile = ep.statusFile;
      ep.statusFile = ownedEntry.file;
      ep.statusName = curStatusName;
      noteOnce('status-file-switched:' + ep.id + ':' + prevFile + '->' + ownedEntry.file, 'episode',
        'status-file-switched episode=' + ep.id + ' from=' + prevFile + ' to=' + ownedEntry.file +
        ' effectiveAtMs=' + ownedEffectiveAtMs + ' baseline=' + ep.baselineEffectiveAtMs +
        ' attempts=' + ep.attempts + ' phase=' + ep.phase + ' note=same-project-keep-episode');
    }
    if (!ep) {
      ep = {
        id: ++state.episodeSeq,
        pid: proc.pid,
        startMs,
        titleAep,
        statusFile: ownedEntry.file,
        statusName: curStatusName,
        baselineEffectiveAtMs: ownedEffectiveAtMs,
        baselineUpdatedAtMs: ownedEffectiveAtMs,
        baselineMtimeMs: ownedEntry.mtimeMs,
        suspectSince: nowMs,
        attempts: 0,
        lastAttemptAt: 0,
        ioFailures: 0,
        observeOnly: mode === 'observe',
        phase: 'confirm',
        retryAt: 0,
        attemptTag: '',
        attemptEntered: false,
        attemptEnteredAt: 0,
        attemptLogOffset: -1,
        spawnFailed: false,
        dialogSeenAfterAttempt: false,
        dialogDismissedAt: 0,
        titleMatchSince: 0,
        giveUpReason: ''
      };
      state.episode = ep;
      if (mode === 'observe') {
        appendLog('observe', 'would-suspect pid=' + proc.pid + ' episode=' + ep.id + ' titleMismatch=1 statusAgeMs=' + fmtAge(ownedAge) +
          ' statusFile=' + ownedEntry.file + ' titleAep=' + titleAep + ' startAgeMs=' + fmtAge(nowMs - startMs) +
          ' titleStableMs=' + fmtAge(nowMs - state.staleWatch.since) + ' samples=' + state.staleWatch.samples +
          ' attempts=0 launcherWouldBe=' + launcherPath + ' note=observe-mode-no-injection');
        state.lastResult = { action: 'would-suspect', episode: ep.id, observeOnly: true };
        return state.lastResult;
      }
      appendLog('suspect', 'pid=' + proc.pid + ' episode=' + ep.id + ' titleMismatch=1 statusAgeMs=' + fmtAge(ownedAge) +
        ' statusFile=' + ownedEntry.file + ' titleAep=' + titleAep + ' startAgeMs=' + fmtAge(nowMs - startMs) +
        ' titleStableMs=' + fmtAge(nowMs - state.staleWatch.since) + ' samples=' + state.staleWatch.samples +
        ' attempts=0');
      state.lastResult = { action: 'suspect', episode: ep.id };
      return state.lastResult;
    }

    // 已进入但状态仍未推进时，先检查 launcher 是否写入了 [enter]（含迟到 enter）
    if (ep.attempts > 0) checkAttemptEntered(ep, nowMs);

    if (ep.phase === 'exhausted') {
      return { action: 'gave-up', reason: ep.giveUpReason || 'exhausted', attempts: ep.attempts };
    }

    if (ep.phase === 'confirm') {
      if ((nowMs - ep.suspectSince) < cfg.confirmMs) {
        return { action: 'confirm-wait', sinceMs: fmtAge(nowMs - ep.suspectSince) };
      }
      // 确认后强制刷新一次探测（避免用确认前的缓存值去注入）
      const freshProbe = await getProbe(nowMs, proc.pid, true);
      if (!freshProbe || freshProbe.ok !== true) {
        state.lastResult = { action: 'probe-failed' };
        return state.lastResult;
      }
      pInfo = (freshProbe.procs || []).find(p => p && p.id === proc.pid) || null;
      if (!pInfo) { state.lastResult = { action: 'probe-pid-missing' }; return state.lastResult; }
      const freshStart = Number(pInfo.startMs) || 0;
      if (!(freshStart > 0) || freshStart !== ep.startMs) {
        resetEpisode('start-ms-changed', nowMs);
        state.lastResult = { action: 'probe-changed', reason: 'start-ms' };
        return state.lastResult;
      }
      const freshDialogs = findDialogWindows(freshProbe.windows, proc.pid);
      if (freshDialogs.length) {
        const dkey = freshDialogs.map(d => (d.synthetic ? 'main-disabled' : (d.cls || '?')) + '|' + (d.title || '')).join('||');
        if (state.dialogTrack.pid !== proc.pid || state.dialogTrack.key !== dkey) {
          state.dialogTrack = { pid: proc.pid, key: dkey, seenAt: nowMs, dismissedAt: 0 };
          appendLog('blocked', 'dialog pid=' + proc.pid + ' count=' + freshDialogs.length + ' windows=' + summarizeDialogs(freshDialogs) +
            ' note=skip-inject-to-avoid-modal-alert');
        }
        if (ep.attempts > 0) { ep.dialogSeenAfterAttempt = true; ep.dialogDismissedAt = 0; }
        state.lastResult = { action: 'blocked-by-dialog', count: freshDialogs.length };
        return state.lastResult;
      }
      const freshMain = findMainWindow(freshProbe.windows, proc.pid);
      if (!freshMain || freshMain.visible !== true) {
        state.lastResult = { action: 'no-main-window' };
        return state.lastResult;
      }
      if (pInfo.responding !== true) {
        state.lastResult = { action: 'not-responding' };
        return state.lastResult;
      }
      if (mode === 'observe' || ep.observeOnly) {
        // R2-P2-3：observe 模式只记 would-attempt，不写 launcher、不 spawn
        ep.observeOnly = true;
        ep.phase = 'exhausted';
        ep.giveUpReason = 'observe-only';
        appendLog('observe', 'would-attempt no=1 pid=' + proc.pid + ' episode=' + ep.id +
          ' titleMismatch=1 statusAgeMs=' + fmtAge(ownedAge) + ' statusFile=' + ownedEntry.file +
          ' titleAep=' + titleAep + ' launcherWouldBe=' + launcherPath + ' note=observe-mode-no-launcher-no-spawn');
        state.lastResult = { action: 'would-attempt', episode: ep.id, observeOnly: true };
        return state.lastResult;
      }
      return await performAttempt(ep, {
        nowMs, proc, pInfo, ownedEntry, ownedAge, exePath: String(pInfo.path || ''),
        windowCount: (freshProbe.windows || []).length
      });
    }

    if (ep.phase === 'awaiting') {
      const sinceAttempt = nowMs - ep.lastAttemptAt;
      if (sinceAttempt < cfg.verifyMs) {
        return { action: 'verify-wait', entered: ep.attemptEntered, sinceAttempt: fmtAge(sinceAttempt) };
      }
      if (!ep.attemptEntered && !ep.spawnFailed) {
        appendLog('rejected', 'attempt=' + ep.attempts + ' pid=' + proc.pid + ' waitedMs=' + fmtAge(sinceAttempt) +
          ' reason=launcher-not-entered tag=' + ep.attemptTag + ' note=AE-likely-modal-wait-or-script-rejected' +
          ' statusAgeMs=' + fmtAge(ownedAge));
        if (ep.attempts >= cfg.maxAttemptsPerEpisode) {
          ep.phase = 'exhausted';
          ep.giveUpReason = 'rejected';
          appendLog('gave-up', 'reason=rejected pid=' + proc.pid + ' attempts=' + ep.attempts +
            ' note=reached-max-attempts; episode-resets-on-status-advance/title-restored/pid-or-project-change');
          state.lastResult = { action: 'gave-up', reason: 'rejected', attempts: ep.attempts };
          return state.lastResult;
        }
        ep.phase = 'backoff';
        ep.retryAt = nowMs + cfg.rejectBackoffMs;
        // 保留 dialogSeenAfterAttempt/dialogDismissedAt：主人点掉错误框后可提前重试
        state.lastResult = { action: 'rejected', attempt: ep.attempts, backoffMs: cfg.rejectBackoffMs };
        return state.lastResult;
      }
      // 已进入 AE 或 spawn 失败：记录无效，进入退避/耗尽
      noteOnce('ineffective:' + ep.attempts + ':' + ep.lastAttemptAt, 'ineffective',
        'attempt=' + ep.attempts + ' pid=' + proc.pid +
        ' entered=' + (ep.attemptEntered ? 1 : 0) + (ep.spawnFailed ? ' spawnFailed=1' : '') +
        ' waitedMs=' + fmtAge(sinceAttempt) + ' statusAgeMs=' + fmtAge(ownedAge));
      if (ep.attempts >= cfg.maxAttemptsPerEpisode) {
        ep.phase = 'exhausted';
        ep.giveUpReason = ep.spawnFailed ? 'spawn-failed' : 'ineffective';
        appendLog('gave-up', 'reason=' + ep.giveUpReason + ' pid=' + proc.pid + ' attempts=' + ep.attempts +
          ' note=reached-max-attempts; episode-resets-on-status-advance/title-restored/pid-or-project-change');
        state.lastResult = { action: 'gave-up', reason: ep.giveUpReason, attempts: ep.attempts };
        return state.lastResult;
      }
      ep.phase = 'backoff';
      ep.retryAt = nowMs + cfg.retryBackoffMs;
      // 保留 dialogSeenAfterAttempt/dialogDismissedAt：错误弹窗出现后又被点掉可提前重试
      state.lastResult = { action: ep.spawnFailed ? 'spawn-failed-backoff' : 'ineffective', attempt: ep.attempts, backoffMs: cfg.retryBackoffMs };
      return state.lastResult;
    }

    if (ep.phase === 'backoff') {
      let retryAt = ep.retryAt || 0;
      if (ep.dialogSeenAfterAttempt && ep.dialogDismissedAt > 0) {
        const early = ep.dialogDismissedAt + cfg.dialogDismissBackoffMs;
        if (early < retryAt) retryAt = early;
      }
      if (nowMs < retryAt) {
        return { action: 'backoff-wait', waitMs: Math.max(0, Math.round(retryAt - nowMs)), attempts: ep.attempts };
      }
      appendLog('retry', 'attempt-next=' + (ep.attempts + 1) + ' pid=' + proc.pid +
        ' afterLastMs=' + fmtAge(nowMs - ep.lastAttemptAt) +
        ' dialogDismissed=' + (ep.dialogDismissedAt > 0 ? 1 : 0) +
        ' tagPrev=' + ep.attemptTag);
      return await performAttempt(ep, {
        nowMs, proc, pInfo, ownedEntry, ownedAge, exePath, windowCount: (probe.windows || []).length
      });
    }

    return { action: 'observe', reason: 'unknown-phase-' + String(ep.phase || '') };
  }

  /* 同一 PID 滚动窗口预算（R2-P3-4）：返回窗口内仍在有效期的注入时间列表。 */
  function prunePidAttemptTimes(pid, nowMs) {
    if (!state.pidAttempts || state.pidAttempts.pid !== pid) state.pidAttempts = { pid, times: [] };
    const cutoff = nowMs - cfg.pidAttemptWindowMs;
    state.pidAttempts.times = state.pidAttempts.times.filter(t => t > cutoff);
    return state.pidAttempts.times;
  }

  /* launcher 日志 stat / 写 launcher 失败（R2-P3-5）：计数 + 退避，达到 maxIoFailures 后 exhausted，不每 poll 重试。 */
  function handleAttemptIoFailure(ep, nowMs, kind, detailText) {
    ep.ioFailures = (Number(ep.ioFailures) || 0) + 1;
    const maxIo = Math.max(1, Number(cfg.maxIoFailures) || 1);
    const exhausted = ep.ioFailures >= maxIo;
    const backoff = Math.max(1000, Number(cfg.ioBackoffMs) || 15000) * Math.pow(2, ep.ioFailures - 1);
    appendLog('skip', String(detailText || kind) + ' ioFailures=' + ep.ioFailures +
      (exhausted ? ' note=fail-closed; exhausted-after-max-io-failures' : ' backoffMs=' + backoff + ' note=fail-closed-backoff'));
    if (exhausted) {
      ep.phase = 'exhausted';
      ep.giveUpReason = kind;
      appendLog('gave-up', 'reason=' + kind + ' pid=' + ep.pid + ' attempts=' + ep.attempts +
        ' ioFailures=' + ep.ioFailures + ' note=reached-max-io-failures; episode-resets-on-status-advance/title-restored/pid-or-project-change');
      state.lastResult = { action: 'gave-up', reason: kind, attempts: ep.attempts };
      return state.lastResult;
    }
    ep.phase = 'backoff';
    ep.retryAt = nowMs + backoff;
    state.lastResult = { action: kind, ioFailures: ep.ioFailures, backoffMs: backoff };
    return state.lastResult;
  }

  async function performAttempt(ep, ctx) {
    const nowMs = ctx.nowMs;
    const proc = ctx.proc;
    const pInfo = ctx.pInfo;
    const ownedEntry = ctx.ownedEntry;
    const exePath = String(ctx.exePath || (pInfo && pInfo.path) || '');
    const attemptNo = ep.attempts + 1;
    const tag = 'p' + proc.pid + '-e' + ep.id + '-a' + attemptNo + '-' + nowMs.toString(36);
    if (ep.observeOnly || mode === 'observe') {
      ep.observeOnly = true;
      ep.phase = 'exhausted';
      ep.giveUpReason = 'observe-only';
      appendLog('observe', 'would-attempt no=' + attemptNo + ' pid=' + proc.pid + ' episode=' + ep.id +
        ' titleMismatch=1 statusAgeMs=' + fmtAge(ctx.ownedAge) + ' statusFile=' + ownedEntry.file +
        ' launcherWouldBe=' + launcherPath + ' note=observe-mode-no-launcher-no-spawn');
      state.lastResult = { action: 'would-attempt', episode: ep.id, observeOnly: true };
      return state.lastResult;
    }
    const recentTimes = prunePidAttemptTimes(proc.pid, nowMs);
    if (recentTimes.length >= cfg.maxAttemptsPerPidWindow) {
      ep.phase = 'exhausted';
      ep.giveUpReason = 'pid-attempt-budget';
      appendLog('skip', 'pid-attempt-budget pid=' + proc.pid + ' recent=' + recentTimes.length +
        ' windowMs=' + cfg.pidAttemptWindowMs + ' max=' + cfg.maxAttemptsPerPidWindow +
        ' note=no-more-injections-in-window');
      appendLog('gave-up', 'reason=pid-attempt-budget pid=' + proc.pid + ' attempts=' + ep.attempts +
        ' recent=' + recentTimes.length + ' note=reached-pid-window-budget');
      state.lastResult = { action: 'gave-up', reason: 'pid-attempt-budget', attempts: ep.attempts };
      return state.lastResult;
    }
    const ls = launcherLogSize();
    if (!ls.ok) {
      return handleAttemptIoFailure(ep, nowMs, 'log-unavailable',
        'launcher-log-unavailable path=' + (launcherLogPath || '-') + ' err=' + ls.error);
    }
    if (!launcherPath) {
      return handleAttemptIoFailure(ep, nowMs, 'no-launcher-path', 'launcherPath-empty');
    }
    const script = buildReviveScript({ tag });
    try {
      fsImpl.mkdirSync(path.dirname(launcherPath), { recursive: true });
      fsImpl.writeFileSync(launcherPath, '\ufeff' + script, 'utf8');
    } catch (eWrite) {
      return handleAttemptIoFailure(ep, nowMs, 'write-failed',
        'write-launcher-err=' + String(eWrite && eWrite.message || eWrite));
    }
    ep.attempts = attemptNo;
    ep.lastAttemptAt = nowMs;
    ep.attemptTag = tag;
    ep.attemptEntered = false;
    ep.attemptEnteredAt = 0;
    ep.attemptLogOffset = ls.size;
    ep.spawnFailed = false;
    ep.dialogSeenAfterAttempt = false;
    ep.dialogDismissedAt = 0;
    ep.ioFailures = 0;
    ep.phase = 'awaiting';
    ep.retryAt = 0;
    ep.baselineEffectiveAtMs = effectiveAtFor(ownedEntry, ep.pid, ep.startMs);
    ep.baselineUpdatedAtMs = ep.baselineEffectiveAtMs;
    ep.baselineMtimeMs = ownedEntry.mtimeMs;
    state.pidAttempts.times.push(nowMs);
    clearNote();
    appendLog('probe', 'ok pid=' + proc.pid + ' responding=1 windows=' + (ctx.windowCount || 0) +
      ' dialogs=0 title="' + String(pInfo.title || '').slice(0, 80) + '"');
    appendLog('attempt', 'no=' + attemptNo + ' episode=' + ep.id + ' pid=' + proc.pid + ' tag=' + tag +
      ' exe=' + exePath + ' statusAgeMs=' + fmtAge(ctx.ownedAge) + ' titleMismatch=1 statusFile=' + ownedEntry.file +
      ' launcher=' + launcherPath + ' launcherLog=' + launcherLogPath + ' logOffset=' + ls.size);
    let sp = null;
    try {
      sp = await spawnImpl(exePath, launcherPath);
    } catch (eSpawn) {
      sp = { ok: false, error: String(eSpawn && eSpawn.message || eSpawn) };
    }
    if (!sp || !sp.ok) {
      ep.spawnFailed = true;
      appendLog('attempt', 'no=' + attemptNo + ' spawn-failed err=' + String(sp && sp.error || 'unknown') +
        (sp && sp.detail ? ' detail=' + String(sp.detail) : '') +
        (sp && sp.phase ? ' phase=' + sp.phase : '') +
        (sp && sp.code !== undefined ? ' code=' + sp.code : ''));
      state.lastResult = { action: 'spawn-failed', attempt: attemptNo, error: String(sp && sp.error || 'unknown') };
      return state.lastResult;
    }
    state.procCache = null;
    state.probeCache = null;
    appendLog('attempt', 'no=' + attemptNo + ' spawned pid=' + (sp.pid || 0) + ' waitMs=' + cfg.verifyMs);
    state.lastResult = { action: 'attempted', attempt: attemptNo, tag, pid: sp.pid || 0 };
    return state.lastResult;
  }

  function start() {
    if (state.running) return;
    if (!statusDir) { appendLog('skip', 'statusDir-empty'); return; }
    state.running = true;
    appendLog('start', 'statusDir=' + statusDir + ' mode=' + mode + ' pollMs=' + cfg.pollMs +
      ' observeMs=' + cfg.observeMs + ' processCheckAfterMs=' + cfg.processCheckAfterMs +
      ' processPollMs=' + cfg.processPollMs + ' injectMinStatusAgeMs=' + cfg.injectMinStatusAgeMs +
      ' titleStableMs=' + cfg.titleStableMs + ' processMinUptimeMs=' + cfg.processMinUptimeMs +
      ' verifyMs=' + cfg.verifyMs + ' rejectBackoffMs=' + cfg.rejectBackoffMs +
      ' maxAttempts=' + cfg.maxAttemptsPerEpisode + ' maxAttemptsPerPidWindow=' + cfg.maxAttemptsPerPidWindow +
      ' pidAttemptWindowMs=' + cfg.pidAttemptWindowMs + ' maxIoFailures=' + cfg.maxIoFailures + ' ioBackoffMs=' + cfg.ioBackoffMs);
    state.timer = setIntervalFn(() => {
      if (!state.running) return;
      pollOnce().catch(() => {});
    }, cfg.pollMs);
    if (state.timer && typeof state.timer.unref === 'function') state.timer.unref();
  }

  function stop() {
    if (!state.running && !state.timer) return;
    state.running = false;
    if (state.timer) {
      try { clearIntervalFn(state.timer); } catch (e) {}
      state.timer = null;
    }
    appendLog('stop', 'polls=' + state.polls + ' attempts=' + (state.episode ? state.episode.attempts : 0));
  }

  return {
    start,
    stop,
    pollOnce,
    getState: () => ({
      running: state.running,
      mode,
      polls: state.polls,
      episode: state.episode ? Object.assign({}, state.episode) : null,
      lastResult: state.lastResult,
      statusDir,
      userDataDir,
      logPath,
      launcherPath,
      launcherLogPath,
      staleWatch: state.staleWatch ? Object.assign({}, state.staleWatch) : null,
      procStart: state.procStart ? Object.assign({}, state.procStart) : null,
      pidAttempts: state.pidAttempts ? { pid: state.pidAttempts.pid, times: (state.pidAttempts.times || []).slice() } : null,
      ageAnchor: state.ageAnchor ? Object.assign({}, state.ageAnchor) : null
    }),
    getLogTail: () => logTail.slice(),
    _config: cfg
  };
}

module.exports = {
  DEFAULTS,
  PROBE_PS,
  REVIVE_MODE_ENV,
  shouldAutoStart,
  hasPstTestEnv,
  resolveReviveMode,
  normalizeProcListResult,
  parseCsvLine,
  decodeOemBuffer,
  parseTasklistV,
  basenameWin,
  extractTitleAep,
  normalizeProbeResult,
  findMainWindow,
  findDialogWindows,
  readAeStatusEntries,
  pickEffectiveStatus,
  pickOwnedStatus,
  hasOwnedStatus,
  jsStringLiteral,
  buildReviveScript,
  defaultListAeProcesses,
  defaultProbeAe,
  defaultSpawnAe,
  createAeReviveWatcher
};
