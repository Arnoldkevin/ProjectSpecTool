'use strict';

/* ae-revive.js — RC45：AE 面板心跳失联时由桌面端外部唤醒。
 *
 * 背景（RC45 排查）：
 *   - AE 2026 在打开大工程 / 原生模态对话框后，可能出现 ScriptUI 面板脚本上下文连同定时器一起失联：
 *     面板还在屏幕上但不再 tick、按钮也点不动（诊断日志里没有任何 JS 异常/回调报错）。
 *   - After Effects 官方脚本指南：afterfx.exe -r <脚本路径> 会把脚本直接送进已打开的 AE 实例执行，
 *     不新开实例；同一 AE 进程内 ExtendScript 全局环境（$.global）跨脚本共享。
 *   - 桌面端轮询 AE 状态文件（current_engineering_ae*.json）+ AE 进程窗口标题：
 *       1) 窗口标题已切到别的工程、但状态文件迟迟不更新（或心跳整体超时），且 AE 进程可响应、无模态弹窗时，
 *          生成一个最小恢复脚本经 AfterFX.exe -r 送进 AE；
 *       2) 恢复脚本先调用 $.global.__pstQnStatusExternalState / __pstQnStatusExternalRevive（RC45 插件提供）：
 *          面板会话还活着但心跳停了 → 整轮重挂定时器并立即写状态文件；
 *       3) 若外部入口不存在或重挂无效 → $.evalFile 重新加载已部署面板脚本，在共享引擎里创建独立浮动面板
 *          （顶层 this 不是 Panel，buildUI 会走 Window palette 分支）。
 *   - 已知边界：AE 若处于「modal dialog waiting」阻塞态（社区已报：原生模态框打开时 app.scheduleTask 被拒并弹
 *     “Cannot run a script while a modal dialog is waiting for response”），任何脚本（含 -r）都可能被拒
 *     并弹一次错误对话框。本机主人实测：关闭面板不弹；第一次重开面板时弹「在行 29 无法执行脚本 / 当模式
 *     对话框正在等待回应时，无法运行脚本」，点确定后面板不加载；再关开一次才正常加载。
 *     所以：触发前先探测 AE 是否 Responding 以及是否存在 #32770 模态窗口；有对话框 / 无响应 / 多开 AE 时
 *     只记日志、不发脚本；每轮默认只注入 1 次（maxAttemptsPerEpisode），且通过 Launcher 自己写的
 *     %TEMP%\pst-ae-revive.log 的 `[enter] tag=...` 判断脚本是否真的被执行：若启动脚本根本没进入
 *     AE（被拒/弹窗），立刻标记 rejected 并停止本轮自动注入，避免反复弹窗打扰主人；绝不自动点掉模态框。
 *
 * 约束：不新增依赖；生产由 main.js 在非测试模式启动；测试全部走注入桩与临时目录，不启动 AE、不弹任何窗。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const AE_IMAGE = 'afterfx.exe';
const STATUS_RE = /^current_engineering_ae(?:\.[A-Za-z0-9_-]+)?\.json$/i;
const LAUNCHER_LOG_NAME = 'pst-ae-revive.log';

const DEFAULTS = {
  pollMs: 3500,
  confirmMs: 4000,
  // 本机实测切 4K 工程时健康 tick 会自然停顿 7.7–9.1 秒，标题差异要等过这段再判疑似，避免误注入
  detectMissMs: 15000,
  staleHeartbeatMs: 90000,
  cooldownMs: 30000,
  verifyMs: 12000,
  maxAttemptsPerEpisode: 1,
  tasklistTimeoutMs: 4000,
  probeTimeoutMs: 9000,
  spawnSettleMs: 300,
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

/* 解析 tasklist /V /FO CSV /NH /FI "imagename eq AfterFX.exe" 输出。 */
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

/* 从 AE 主窗口标题里提取 .aep/.aepx 文件名（标题结尾）；未保存工程或无法识别返回 ''。 */
function extractTitleAep(title) {
  const s = String(title || '').trim();
  if (!s) return '';
  const m = /([^\\/:*?"<>|]+\.aepx?)\s*\*?\s*$/i.exec(s);
  return m ? String(m[1]).trim() : '';
}

function normalizeProbeResult(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    try { obj = JSON.parse(s); } catch (e) { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const arr = (v) => {
    if (Array.isArray(v)) return v;
    if (v === null || v === undefined) return [];
    return [v];
  };
  const procs = arr(obj.procs).map(p => ({
    id: Number(p && (p.id !== undefined ? p.id : p.Id)) || 0,
    responding: p && (p.responding === true || p.Responding === true),
    title: String((p && (p.title !== undefined ? p.title : p.MainWindowTitle)) || ''),
    path: String((p && (p.path !== undefined ? p.path : p.Path)) || '')
  })).filter(p => p.id > 0);
  const windows = arr(obj.windows).map(w => ({
    hwnd: w && w.hwnd !== undefined ? Number(w.hwnd) : 0,
    pid: Number(w && w.pid) || 0,
    cls: String((w && w.cls) || ''),
    title: String((w && w.title) || ''),
    owner: !!(w && w.owner)
  }));
  return { ok: obj.ok !== false, procs, windows };
}

/* 找出 AE 的模态/对话框窗口线索：#32770 标准对话框，或挂在主窗口下带标题的 owned 窗口。 */
function findDialogWindows(windows, pid) {
  const out = [];
  for (const w of windows || []) {
    if (!w || (pid && w.pid !== pid)) continue;
    const cls = String(w.cls || '');
    if (cls === '#32770') { out.push(w); continue; }
    if (w.owner && w.title && !/^AE_CApplication/i.test(cls)) out.push(w);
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
      out.push({ file: name, filePath: full, updatedAtMs, mtimeMs, entry: obj });
    } catch (e) {}
  }
  out.sort((a, b) => Math.max(b.updatedAtMs, b.mtimeMs) - Math.max(a.updatedAtMs, a.mtimeMs));
  return out;
}

function pickEffectiveStatus(entries) {
  if (!entries || !entries.length) return null;
  let best = null;
  let bestKey = -1;
  for (const it of entries) {
    const key = it.updatedAtMs > 0 ? it.updatedAtMs : it.mtimeMs;
    if (key > bestKey) { bestKey = key; best = it; }
  }
  return best;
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

/* 生成经 AfterFX.exe -r 送进 AE 的恢复脚本（ES3，纯 ASCII）。 */
function buildReviveScript(opts) {
  const o = opts || {};
  const panelPath = jsStringLiteral(o.panelPath || '');
  const statusDir = jsStringLiteral(o.statusDir || '');
  const tag = jsStringLiteral(o.tag || 'desktop');
  return [
    '// RC45 AE revive launcher (generated by ProjectSpecTool desktop; ES3)',
    '(function () {',
    '    var PANEL_PATH = ' + panelPath + ';',
    '    var STATUS_DIR = ' + statusDir + ';',
    '    var TAG = ' + tag + ';',
    '    function _rl(tag, text) {',
    '        try {',
    '            var tf = Folder.temp;',
    '            if (!tf || !tf.fsName) return;',
    '            var f = new File(String(tf.fsName) + "/pst-ae-revive.log");',
    '            if (f.exists && f.length > 1048576) return;',
    '            f.encoding = "UTF-8";',
    '            if (!f.open("a")) return;',
    '            f.write((new Date()).getTime() + " [" + String(tag) + "] " + String(text) + "\\n");',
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
    '    function _state() {',
    '        try {',
    '            if (typeof $.global.__pstQnStatusExternalState === "function") {',
    '                return $.global.__pstQnStatusExternalState();',
    '            }',
    '        } catch (e) {}',
    '        return null;',
    '    }',
    '    function _fresh(st, maxAge) {',
    '        try {',
    '            return !!(st && st.ok && st.active && typeof st.tickAgeMs === "number" && st.tickAgeMs >= 0 && st.tickAgeMs <= maxAge);',
    '        } catch (e) { return false; }',
    '    }',
    '    function _newestStatusAge() {',
    '        try {',
    '            var dir = new Folder(STATUS_DIR);',
    '            if (!dir.exists) return -1;',
    '            var files = dir.getFiles("current_engineering_ae*.json");',
    '            if (!files || !files.length) return -1;',
    '            var now = (new Date()).getTime();',
    '            var best = -1;',
    '            for (var i = 0; i < files.length; i++) {',
    '                var raw = "";',
    '                try {',
    '                    var f = new File(files[i].fsName);',
    '                    f.encoding = "UTF-8";',
    '                    if (!f.open("r")) continue;',
    '                    raw = f.read();',
    '                    f.close();',
    '                } catch (eRead) { continue; }',
    '                var m = /"updatedAtMs"\\s*:\\s*(\\d+)/.exec(String(raw || ""));',
    '                if (m) {',
    '                    var ts = Number(m[1]);',
    '                    if (ts > 0 && ts <= now + 60000) {',
    '                        var age = now - ts;',
    '                        if (best < 0 || age < best) best = age;',
    '                    }',
    '                }',
    '            }',
    '            return best;',
    '        } catch (eAge) { return -1; }',
    '    }',
    '    try {',
    '        var appVer = "";',
    '        try { if (typeof app !== "undefined" && app && app.version) appVer = String(app.version); } catch (eVer) {}',
    '        _rl("enter", "tag=" + TAG + " appVersion=" + appVer +',
    '            " stateFn=" + (typeof $.global.__pstQnStatusExternalState === "function" ? 1 : 0) +',
    '            " reviveFn=" + (typeof $.global.__pstQnStatusExternalRevive === "function" ? 1 : 0) +',
    '            " panelExists=" + ((new File(PANEL_PATH)).exists ? 1 : 0));',
    '        var st = _state();',
    '        if (st) {',
    '            _rl("state", "ok=" + (st.ok ? 1 : 0) + " active=" + (st.active ? 1 : 0) +',
    '                " tickAgeMs=" + st.tickAgeMs + " gen=" + st.gen + " busy=" + (st.busy ? 1 : 0));',
    '            if (!st.active) {',
    '                _rl("result", "mode=inactive-skip");',
    '                return;',
    '            }',
    '            if (_fresh(st, 5000)) {',
    '                _rl("result", "mode=healthy-skip tickAgeMs=" + st.tickAgeMs);',
    '                return;',
    '            }',
    '            if (st.busy) {',
    '                _rl("result", "mode=busy-skip");',
    '                return;',
    '            }',
    '            var revOk = false;',
    '            try {',
    '                if (typeof $.global.__pstQnStatusExternalRevive === "function") {',
    '                    revOk = !!$.global.__pstQnStatusExternalRevive("external-cli");',
    '                } else {',
    '                    _rl("soft", "reviveFn=missing");',
    '                }',
    '            } catch (eSoft) {',
    '                _rl("soft", "revive-err=" + _err(eSoft));',
    '            }',
    '            var st2 = _state();',
    '            _rl("soft", "revOk=" + (revOk ? 1 : 0) + " tickAgeMsAfter=" + (st2 ? st2.tickAgeMs : "none") +',
    '                " activeAfter=" + (st2 && st2.active ? 1 : 0) + " genAfter=" + (st2 ? st2.gen : ""));',
    '            if (_fresh(st2, 4000)) {',
    '                _rl("result", "mode=soft-revive ok=1 tickAgeMs=" + st2.tickAgeMs);',
    '                return;',
    '            }',
    '            if (st2 && st2.busy) {',
    '                _rl("result", "mode=soft-busy-skip");',
    '                return;',
    '            }',
    '            _rl("soft", "not-revived stage2=1");',
    '        } else {',
    '            var age = _newestStatusAge();',
    '            _rl("state", "missing-api statusAgeMs=" + age);',
    '            if (age >= 0 && age < 20000) {',
    '                _rl("result", "mode=legacy-fresh-skip ageMs=" + age);',
    '                return;',
    '            }',
    '        }',
    '        var pf = new File(PANEL_PATH);',
    '        if (!pf.exists) {',
    '            _rl("result", "mode=stage2-no-panel");',
    '            return;',
    '        }',
    '        var lastTry = 0;',
    '        try { lastTry = Number($.global.__pstRc45FloatingReviveAt) || 0; } catch (eLt) {}',
    '        var nowMs = (new Date()).getTime();',
    '        if (lastTry > 0 && (nowMs - lastTry) < 120000) {',
    '            _rl("result", "mode=stage2-recent-skip ageMs=" + (nowMs - lastTry));',
    '            return;',
    '        }',
    '        try { $.global.__pstRc45FloatingReviveAt = nowMs; } catch (eSt) {}',
    '        _rl("stage2", "evalFile-start path=" + PANEL_PATH);',
    '        try {',
    '            $.evalFile(pf);',
    '        } catch (eEval) {',
    '            _rl("stage2", "evalFile-err=" + _err(eEval));',
    '            _rl("result", "mode=stage2-failed");',
    '            return;',
    '        }',
    '        var st3 = _state();',
    '        _rl("stage2", "ok tickAgeMsAfter=" + (st3 ? st3.tickAgeMs : "none") +',
    '            " activeAfter=" + (st3 && st3.active ? 1 : 0) + " genAfter=" + (st3 ? st3.gen : ""));',
    '        if (_fresh(st3, 5000)) {',
    '            _rl("result", "mode=floating-panel-fallback tickAgeMs=" + st3.tickAgeMs);',
    '        } else {',
    '            _rl("result", "mode=floating-panel-unverified");',
    '        }',
    '    } catch (eMain) {',
    '        _rl("err", _err(eMain));',
    '    }',
    '})();',
    ''
  ].join('\n');
}

/* 只读探测脚本：返回 AfterFX 进程（id/responding/title/path）和它们的可见顶层窗口列表。 */
const PROBE_PS = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$procs = @(Get-Process -Name AfterFX | ForEach-Object { [pscustomobject]@{ id=[int]$_.Id; responding=[bool]$_.Responding; title=[string]$_.MainWindowTitle; path=[string]$_.Path } })',
  '$wins = @()',
  'if ($procs.Count -gt 0) {',
  "Add-Type -TypeDefinition @'\nusing System;\nusing System.Text;\nusing System.Collections.Generic;\nusing System.Runtime.InteropServices;\npublic static class PstWin {\n  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);\n  [DllImport(\"user32.dll\")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);\n  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);\n  [DllImport(\"user32.dll\")] public static extern bool IsWindowVisible(IntPtr hWnd);\n  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);\n  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);\n  [DllImport(\"user32.dll\")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);\n  public static List<string[]> List(string pidCsv) {\n    var set = new HashSet<uint>();\n    foreach (var s in pidCsv.Split(new char[]{','}, StringSplitOptions.RemoveEmptyEntries)) { uint p; if (uint.TryParse(s, out p)) set.Add(p); }\n    var list = new List<string[]>();\n    EnumWindows(delegate(IntPtr h, IntPtr l) {\n      uint pid; GetWindowThreadProcessId(h, out pid);\n      if (!set.Contains(pid)) return true;\n      if (!IsWindowVisible(h)) return true;\n      var cls = new StringBuilder(256); GetClassName(h, cls, 256);\n      var txt = new StringBuilder(512); GetWindowText(h, txt, 512);\n      bool owner = GetWindow(h, 4) != IntPtr.Zero;\n      list.Add(new string[]{ h.ToInt64().ToString(), pid.ToString(), cls.ToString(), txt.ToString(), owner ? \"1\" : \"0\" });\n      return true;\n    }, IntPtr.Zero);\n    return list;\n  }\n}\n'@",
  '  $pidCsv = (($procs | ForEach-Object { [string]$_.id }) -join \',\')',
  '  foreach ($w in [PstWin]::List($pidCsv)) {',
  '    $wins += [pscustomobject]@{ hwnd=[int64]$w[0]; pid=[int]$w[1]; cls=[string]$w[2]; title=[string]$w[3]; owner=[bool]($w[4] -eq \'1\') }',
  '  }',
  '}',
  '[pscustomobject]@{ ok=$true; procs=$procs; windows=$wins } | ConvertTo-Json -Depth 5 -Compress'
].join('\n');

/* ------------------------------------------------------------------ */
/* 默认真实系统调用（测试会注入桩，不会走到这里）                       */
/* ------------------------------------------------------------------ */

function defaultListAeProcesses(timeoutMs) {
  return new Promise((resolve) => {
    try {
      execFile('tasklist.exe', ['/V', '/FO', 'CSV', '/NH', '/FI', 'imagename eq AfterFX.exe'], {
        windowsHide: true,
        timeout: timeoutMs || DEFAULTS.tasklistTimeoutMs,
        maxBuffer: 1024 * 1024
      }, (err, stdout) => {
        if (err && !stdout) { resolve([]); return; }
        try { resolve(parseTasklistV(stdout)); } catch (e) { resolve([]); }
      });
    } catch (e) {
      resolve([]);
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
        maxBuffer: 2 * 1024 * 1024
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

function defaultSpawnAe(exePath, scriptPath, settleMs) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(exePath, ['-r', scriptPath], { windowsHide: true, detached: true, stdio: 'ignore' });
    } catch (e) {
      resolve({ ok: false, error: String(e && e.message || e) });
      return;
    }
    let settled = false;
    const finish = (r) => { if (settled) return; settled = true; resolve(r); };
    try {
      if (child && typeof child.on === 'function') {
        child.on('error', (err) => finish({ ok: false, error: String(err && err.message || err) }));
        child.on('exit', (code) => finish({ ok: code === 0 || code === null || code === undefined, code: code === null ? -1 : code }));
      }
    } catch (e) {}
    try { if (child && typeof child.unref === 'function') child.unref(); } catch (e) {}
    const t = setTimeout(() => finish({ ok: true, pid: child ? child.pid : 0 }), Math.max(0, Number(settleMs) || DEFAULTS.spawnSettleMs));
    if (t && typeof t.unref === 'function') t.unref();
  });
}

/* 根据运行中 AE 的 exe 路径与 pluginDeploy 状态解析已部署面板 jsx 路径。 */
function resolvePanelPath(probeProc, pluginState) {
  const exePath = String(probeProc && probeProc.path || '');
  if (!exePath) return { panelPath: '', source: 'no-exe-path' };
  const supportDir = path.dirname(exePath);
  const installPath = path.dirname(supportDir);
  const groups = (pluginState && pluginState.groups) || [];
  for (const g of groups) {
    if (!g || g.app !== 'AE') continue;
    for (const t of (g.targets || [])) {
      if (!t || !t.targetFile) continue;
      if (String(t.installPath || '').toLowerCase() === installPath.toLowerCase()) {
        return { panelPath: String(t.targetFile), source: 'plugin-state' };
      }
    }
  }
  return { panelPath: path.join(supportDir, 'Scripts', 'ScriptUI Panels', '项目规范助手.jsx'), source: 'fallback' };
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
  const spawnImpl = o.spawnAe || ((exe, script) => defaultSpawnAe(exe, script, cfg.spawnSettleMs));
  const getPluginState = o.getPluginState || (() => {
    try { return require('./plugin-deploy').getPluginState(); } catch (e) { return null; }
  });
  const statusDir = String(o.statusDir || env.PST_QUICKNOTE_STATUS_DIR || (appRef ? appRef.getPath('userData') : '') || '');
  const userDataDir = String(o.userDataDir || (appRef ? appRef.getPath('userData') : '') || statusDir || '');
  const logPath = o.logPath !== undefined ? o.logPath : (userDataDir ? path.join(userDataDir, 'ae-revive.log') : '');
  const launcherPath = o.launcherPath || (userDataDir ? path.join(userDataDir, 'ae-revive-launch.jsx') : '');
  // 启动脚本（AE 内 Folder.temp/pst-ae-revive.log）写入位置：用来确认脚本是否真的进入 AE。
  const launcherLogPath = o.launcherLogPath !== undefined ? o.launcherLogPath : path.join(os.tmpdir(), LAUNCHER_LOG_NAME);
  const logTail = [];
  const state = {
    timer: null,
    running: false,
    polling: false,
    episode: null,
    lastNoted: '',
    polls: 0,
    lastResult: null
  };

  function appendLog(tag, text) {
    const line = new Date(now()).toISOString() + ' [' + tag + '] ' + String(text === undefined || text === null ? '' : text);
    logTail.push(line);
    if (logTail.length > 120) logTail.shift();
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
    if (state.lastNoted === key) return;
    state.lastNoted = key;
    appendLog(tag, text);
  }

  function clearNote() { state.lastNoted = ''; }

  /* 读取 launcher 日志自 offset 之后的新增内容（失败返回 ''）。 */
  function readLauncherLogChunk(offset) {
    if (!launcherLogPath || offset === null || offset === undefined || offset < 0) return '';
    try {
      const buf = fsImpl.readFileSync(launcherLogPath);
      if (!buf) return '';
      if (typeof buf === 'string') return offset < buf.length ? buf.slice(offset) : '';
      return buf.length > offset ? buf.slice(offset).toString('utf8') : '';
    } catch (e) {
      return '';
    }
  }

  function launcherLogSize() {
    if (!launcherLogPath) return -1;
    try {
      const stt = fsImpl.statSync(launcherLogPath);
      return Number(stt && stt.size) || 0;
    } catch (e) {
      return 0;
    }
  }

  function resetEpisode(why) {
    if (state.episode) appendLog('episode', 'reset reason=' + why + ' pid=' + state.episode.pid + ' attempts=' + state.episode.attempts);
    state.episode = null;
  }

  function makeEpisode(proc, st, nowMs, titleMismatch, statusAgeMs) {
    return {
      pid: proc.pid,
      startedAt: nowMs,
      suspectSince: nowMs,
      baselineUpdatedAtMs: Number(st.updatedAtMs) || 0,
      baselineMtimeMs: Number(st.mtimeMs) || 0,
      attempts: 0,
      lastAttemptAt: 0,
      phase: 'suspect',
      titleMismatch: !!titleMismatch,
      statusAgeAtStart: statusAgeMs,
      dialogKey: '',
      attemptTag: '',
      attemptEntered: false,
      attemptLogOffset: -1,
      spawnFailed: false,
      probeOkLogged: false
    };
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
    const st = pickEffectiveStatus(entries);
    if (!st) {
      if (state.episode) resetEpisode('no-status');
      return { action: 'no-status' };
    }
    let procs = [];
    try { procs = await listProcsImpl(); } catch (e) { procs = []; }
    if (!Array.isArray(procs)) procs = [];
    if (!procs.length) {
      if (state.episode) resetEpisode('ae-not-running');
      return { action: 'no-ae' };
    }
    if (procs.length > 1) {
      noteOnce('multi-ae:' + procs.length, 'skip', 'multi-ae count=' + procs.length + ' pids=' + procs.map(p => p.pid).join(','));
      return { action: 'multi-ae' };
    }
    const proc = procs[0];
    const statusAgeMs = st.updatedAtMs > 0 ? Math.max(0, nowMs - st.updatedAtMs) : Infinity;
    const statusName = basenameWin(st.entry.filePath || '');
    const titleName = extractTitleAep(proc.title);
    const titleMismatch = !!(statusName && titleName && statusName.toLowerCase() !== titleName.toLowerCase());
    const mismatchSuspect = titleMismatch && statusAgeMs >= cfg.detectMissMs;
    const staleSuspect = statusAgeMs >= cfg.staleHeartbeatMs;
    const suspected = mismatchSuspect || staleSuspect;

    let ep = state.episode;
    if (ep && ep.pid !== proc.pid) {
      resetEpisode('ae-pid-changed old=' + ep.pid + ' new=' + proc.pid);
      ep = null;
    }
    if (ep) {
      const statusAdvanced = (Number(st.updatedAtMs) || 0) > ep.baselineUpdatedAtMs ||
        (Number(st.mtimeMs) || 0) > ep.baselineMtimeMs;
      const conditionCleared = !titleMismatch && statusAgeMs < cfg.staleHeartbeatMs && !staleSuspect;
      if (statusAdvanced || conditionCleared) {
        const why = statusAdvanced ? 'status-advanced' : 'condition-cleared';
        appendLog('resolved', 'reason=' + why + ' pid=' + proc.pid + ' attempts=' + ep.attempts +
          ' statusAgeMs=' + (isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1) + ' titleMismatch=' + (titleMismatch ? 1 : 0));
        state.episode = null;
        ep = null;
        clearNote();
        state.lastResult = { action: 'resolved', reason: why };
        return state.lastResult;
      }
    }
    if (!suspected) {
      clearNote();
      if (state.lastResult && state.lastResult.action !== 'healthy') {
        state.lastResult = { action: 'healthy', statusAgeMs: isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1 };
      } else {
        state.lastResult = { action: 'healthy', statusAgeMs: isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1 };
      }
      return state.lastResult;
    }
    if (!ep) {
      ep = makeEpisode(proc, st, nowMs, titleMismatch, statusAgeMs);
      state.episode = ep;
      appendLog('suspect', 'pid=' + proc.pid + ' titleMismatch=' + (titleMismatch ? 1 : 0) +
        ' statusAgeMs=' + (isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1) +
        ' statusFile=' + statusName + ' titleAep=' + (titleName || '-') +
        ' unsaved=' + (st.entry.unsaved ? 1 : 0));
      state.lastResult = { action: 'suspect' };
      return state.lastResult;
    }
    if (ep.phase === 'gave-up' || ep.phase === 'rejected-gave-up') {
      return { action: ep.phase === 'rejected-gave-up' ? 'rejected' : 'gave-up', attempts: ep.attempts };
    }
    if (ep.attempts > 0) {
      const sinceAttempt = nowMs - ep.lastAttemptAt;
      if (ep.attemptTag && !ep.attemptEntered) {
        const chunk = readLauncherLogChunk(ep.attemptLogOffset);
        if (chunk && chunk.indexOf('[enter] tag=' + ep.attemptTag + ' ') !== -1) {
          ep.attemptEntered = true;
          appendLog('launcher', 'attempt=' + ep.attempts + ' entered tag=' + ep.attemptTag);
        }
      }
      if (sinceAttempt < cfg.verifyMs) {
        return { action: 'verify-wait', sinceAttempt, entered: ep.attemptEntered };
      }
      // 启动脚本在验证窗内根本没进入 AE：多半被 AE 的 modal-dialog-wait 拒绝（会弹一次错误框）。
      // 立即停止本轮自动注入，避免反复弹窗；等状态恢复/换工程后下一轮再评估。
      if (!ep.attemptEntered && !ep.spawnFailed) {
        ep.phase = 'rejected-gave-up';
        appendLog('rejected', 'attempt=' + ep.attempts + ' pid=' + proc.pid +
          ' waitedMs=' + Math.round(sinceAttempt) +
          ' reason=launcher-not-entered note=AE-likely-modal-wait-or-script-error; stop-auto-inject' +
          ' statusAgeMs=' + (isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1));
        state.lastResult = { action: 'rejected', attempt: ep.attempts };
        return state.lastResult;
      }
      // 上次尝试后状态文件仍未推进：记一次无效（同一次尝试只记一次）
      const key = 'ineffective:' + ep.attempts + ':' + ep.lastAttemptAt;
      if (state.lastNoted !== key) {
        noteOnce(key, 'ineffective', 'attempt=' + ep.attempts + ' pid=' + proc.pid +
          ' entered=' + (ep.attemptEntered ? 1 : 0) + (ep.spawnFailed ? ' spawnFailed=1' : '') +
          ' waitedMs=' + Math.round(sinceAttempt) + ' statusAgeMs=' + (isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1));
      }
      if (ep.attempts >= cfg.maxAttemptsPerEpisode) {
        ep.phase = 'gave-up';
        appendLog('gave-up', 'pid=' + proc.pid + ' attempts=' + ep.attempts +
          ' note=status-not-advanced; check AE modal dialog or restart AE');
        return { action: 'gave-up', attempts: ep.attempts };
      }
      if (sinceAttempt < cfg.cooldownMs) {
        return { action: 'cooldown-wait', waitMs: cfg.cooldownMs - sinceAttempt };
      }
    }
    if (nowMs - ep.suspectSince < cfg.confirmMs) {
      return { action: 'confirm-wait' };
    }
    if (ep.lastAttemptAt && nowMs - ep.lastAttemptAt < cfg.cooldownMs) {
      return { action: 'cooldown-wait', waitMs: cfg.cooldownMs - (nowMs - ep.lastAttemptAt) };
    }

    // 触发前只读探测：确认进程可响应 / 无模态弹窗 / 拿到 exe 路径
    let probe = null;
    try { probe = await probeImpl(); } catch (e) { probe = null; }
    if (!probe || probe.ok === false) {
      if (!ep.probeFailLogged) {
        ep.probeFailLogged = true;
        appendLog('probe', 'failed pid=' + proc.pid);
      }
      return { action: 'probe-failed' };
    }
    const pInfo = (probe.procs || []).find(p => p && p.id === proc.pid) || null;
    if (!pInfo) {
      resetEpisode('probe-pid-missing');
      return { action: 'probe-pid-missing' };
    }
    if (!pInfo.responding) {
      if (!ep.notRespLogged) {
        ep.notRespLogged = true;
        appendLog('probe', 'not-responding pid=' + proc.pid + ' (wait; do not inject script while busy)');
      }
      return { action: 'not-responding' };
    }
    const dialogs = findDialogWindows(probe.windows, proc.pid);
    if (dialogs.length) {
      const key = dialogs.map(d => (d.cls || '') + '|' + (d.title || '')).join('||');
      if (ep.dialogKey !== key) {
        ep.dialogKey = key;
        const shown = dialogs.slice(0, 4).map(d => (d.cls || '?') + ':' + ((d.title || '').slice(0, 60) || '-')).join(' ; ');
        appendLog('blocked', 'dialog pid=' + proc.pid + ' count=' + dialogs.length + ' windows=' + shown +
          ' note=skip-inject-to-avoid-modal-alert');
      }
      return { action: 'blocked-by-dialog', count: dialogs.length };
    }
    ep.dialogKey = '';
    if (!ep.probeOkLogged) {
      ep.probeOkLogged = true;
      appendLog('probe', 'ok pid=' + proc.pid + ' responding=1 windows=' + ((probe.windows || []).length) +
        ' dialogs=0 title="' + String(pInfo.title || '').slice(0, 80) + '"');
    }
    const exePath = String(pInfo.path || '');
    if (!exePath || basenameWin(exePath).toLowerCase() !== AE_IMAGE) {
      noteOnce('bad-exe:' + exePath, 'skip', 'bad-exe path=' + (exePath || '-'));
      return { action: 'bad-exe' };
    }
    let panelState = null;
    try { panelState = getPluginState(); } catch (e) { panelState = null; }
    const resolved = resolvePanelPath({ path: exePath }, panelState);
    const panelPath = resolved.panelPath;
    let panelExists = false;
    try { panelExists = !!(panelPath && fsImpl.statSync(panelPath).isFile()); } catch (e) { panelExists = false; }
    if (!panelPath || !panelExists) {
      noteOnce('no-panel:' + panelPath, 'skip', 'no-panel path=' + (panelPath || '-') + ' tries=' + resolved.source);
      return { action: 'no-panel' };
    }
    if (!launcherPath) {
      noteOnce('no-launcher-path', 'skip', 'launcherPath-empty');
      return { action: 'no-launcher-path' };
    }
    const attemptNo = ep.attempts + 1;
    const script = buildReviveScript({ panelPath, statusDir, tag: 'auto-' + attemptNo });
    try {
      fsImpl.mkdirSync(path.dirname(launcherPath), { recursive: true });
      fsImpl.writeFileSync(launcherPath, '\ufeff' + script, 'utf8');
    } catch (eWrite) {
      appendLog('err', 'write-launcher-err=' + String(eWrite && eWrite.message || eWrite));
      return { action: 'write-failed' };
    }
    ep.attempts = attemptNo;
    ep.lastAttemptAt = nowMs;
    ep.baselineUpdatedAtMs = Number(st.updatedAtMs) || 0;
    ep.baselineMtimeMs = Number(st.mtimeMs) || 0;
    ep.phase = 'attempted';
    ep.notRespLogged = false;
    ep.probeFailLogged = false;
    ep.attemptTag = 'auto-' + attemptNo;
    ep.attemptEntered = false;
    ep.spawnFailed = false;
    ep.attemptLogOffset = launcherLogSize();
    clearNote();
    appendLog('attempt', 'no=' + attemptNo + ' pid=' + proc.pid + ' exe=' + exePath +
      ' panel=' + panelPath + ' panelSrc=' + resolved.source +
      ' statusAgeMs=' + (isFinite(statusAgeMs) ? Math.round(statusAgeMs) : -1) +
      ' titleMismatch=' + (titleMismatch ? 1 : 0) + ' launcher=' + launcherPath +
      ' launcherLog=' + launcherLogPath + ' logOffset=' + ep.attemptLogOffset);
    let sp = null;
    try { sp = await spawnImpl(exePath, launcherPath); } catch (eSpawn) { sp = { ok: false, error: String(eSpawn && eSpawn.message || eSpawn) }; }
    if (!sp || !sp.ok) {
      ep.spawnFailed = true;
      appendLog('attempt', 'no=' + attemptNo + ' spawn-failed err=' + String(sp && sp.error || 'unknown') +
        (sp && sp.code !== undefined ? (' code=' + sp.code) : ''));
      state.lastResult = { action: 'spawn-failed', attempt: attemptNo };
      return state.lastResult;
    }
    appendLog('attempt', 'no=' + attemptNo + ' spawned pid=' + (sp.pid || 0) + ' waitMs=' + cfg.verifyMs);
    state.lastResult = { action: 'attempted', attempt: attemptNo, pid: sp.pid || 0 };
    return state.lastResult;
  }

  function start() {
    if (state.running) return;
    if (!statusDir) { appendLog('skip', 'statusDir-empty'); return; }
    state.running = true;
    appendLog('start', 'statusDir=' + statusDir + ' pollMs=' + cfg.pollMs +
      ' detectMissMs=' + cfg.detectMissMs + ' staleHeartbeatMs=' + cfg.staleHeartbeatMs +
      ' cooldownMs=' + cfg.cooldownMs + ' maxAttempts=' + cfg.maxAttemptsPerEpisode);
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
      polls: state.polls,
      episode: state.episode ? Object.assign({}, state.episode) : null,
      lastResult: state.lastResult,
      statusDir,
      userDataDir,
      logPath,
      launcherPath
    }),
    getLogTail: () => logTail.slice(),
    _config: cfg
  };
}

module.exports = {
  DEFAULTS,
  PROBE_PS,
  shouldAutoStart,
  hasPstTestEnv,
  parseCsvLine,
  parseTasklistV,
  basenameWin,
  extractTitleAep,
  normalizeProbeResult,
  findDialogWindows,
  readAeStatusEntries,
  pickEffectiveStatus,
  jsStringLiteral,
  buildReviveScript,
  resolvePanelPath,
  defaultListAeProcesses,
  defaultProbeAe,
  defaultSpawnAe,
  createAeReviveWatcher
};
