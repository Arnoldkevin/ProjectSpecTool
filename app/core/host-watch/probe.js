'use strict';
/* 常驻的只读 AE 窗口探测。脚本经标准输入交给一个隐藏的 PowerShell 进程，
 * 不落盘、不依赖执行策略；桌面端进程消失后自行退出。 */
const path = require('path');
const childProcess = require('child_process');

const CS = `
using System; using System.Text; using System.IO; using System.Threading; using System.Diagnostics;
using System.Collections.Generic; using System.Runtime.InteropServices;
public static class PstHostWatch {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(CB c, IntPtr l);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  static Dictionary<int, long> starts = new Dictionary<int, long>();
  static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  static string Txt(IntPtr h) { var s = new StringBuilder(2048); GetWindowText(h, s, 2048); return s.ToString(); }
  static string B(bool b) { return b ? "true" : "false"; }
  static string Q(string s) {
    var b = new StringBuilder("\\"");
    foreach (char c in s) {
      if (c == '"' || c == '\\\\') b.Append('\\\\').Append(c);
      else if (c < 32 || c > 126) b.Append("\\\\u").Append(((int)c).ToString("x4"));
      else b.Append(c);
    }
    return b.Append('"').ToString();
  }
  static long Ms(DateTime d) { return (long)(d.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }
  public static void Run(int parent, int fast, int idle) {
    Process owner = Process.GetProcessById(parent);
    var w = new StreamWriter(Console.OpenStandardOutput(), Encoding.ASCII); w.AutoFlush = true;
    while (!owner.HasExited) {
      Process[] ps = Process.GetProcessesByName("AfterFX");
      var ids = new HashSet<uint>();
      foreach (var p in ps) ids.Add((uint)p.Id);
      var main = new Dictionary<uint, IntPtr>();
      var dlgs = new Dictionary<uint, List<string>>();
      uint fg = 0;
      if (ids.Count > 0) {
        GetWindowThreadProcessId(GetForegroundWindow(), out fg);
        EnumWindows((h, l) => {
          uint id; GetWindowThreadProcessId(h, out id);
          if (!ids.Contains(id)) return true;
          string c = Cls(h);
          if (c.StartsWith("AE_CApplication")) {
            IntPtr cur;
            if (!main.TryGetValue(id, out cur) || (!IsWindowVisible(cur) && IsWindowVisible(h))) main[id] = h;
          } else if (c == "#32770" && IsWindowVisible(h)) {
            List<string> d; if (!dlgs.TryGetValue(id, out d)) dlgs[id] = d = new List<string>();
            d.Add(Q(Txt(h)));
          }
          return true;
        }, IntPtr.Zero);
      }
      var items = new List<string>();
      var live = new Dictionary<int, long>();
      foreach (var p in ps) {
        long st;
        if (!starts.TryGetValue(p.Id, out st)) { try { st = Ms(p.StartTime); } catch { st = 0; } }
        live[p.Id] = st;
        uint id = (uint)p.Id; IntPtr h; List<string> d;
        bool has = main.TryGetValue(id, out h);
        string head = "{\\"pid\\":" + id + ",\\"startMs\\":" + st;
        if (!has) items.Add(head + ",\\"noWindow\\":true,\\"title\\":\\"\\",\\"responding\\":true,\\"foreground\\":false,\\"visible\\":false}");
        else items.Add(head + ",\\"title\\":" + Q(Txt(h)) + ",\\"responding\\":" + B(!IsHungAppWindow(h)) + ",\\"foreground\\":" + B(fg == id) +
          ",\\"visible\\":" + B(IsWindowVisible(h)) + ",\\"enabled\\":" + B(IsWindowEnabled(h)) +
          ",\\"dialogs\\":[" + (dlgs.TryGetValue(id, out d) ? string.Join(",", d.ToArray()) : "") + "]}");
        p.Dispose();
      }
      starts = live;
      w.WriteLine("{\\"t\\":" + Ms(DateTime.UtcNow) + ",\\"procs\\":[" + string.Join(",", items.ToArray()) + "]}");
      Thread.Sleep(items.Count > 0 ? fast : idle);
    }
  }
}`;

function buildScript(parent, fast, idle) {
  return `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'${CS}\n'@\n[PstHostWatch]::Run(${parent},${fast},${idle})\n`;
}
function backoffDelay(n, base) { return Math.min(60000, (base || 1000) * Math.pow(2, Math.max(0, n - 1))); }

function createProbe(opts) {
  const o = opts || {};
  const spawn = o.spawn || childProcess.spawn;
  const fast = o.intervalMs || 1000, idle = o.idleMs || 5000;
  const silence = o.silenceMs || 30000;
  const log = o.log || (() => {});
  let child = null, running = false, fails = 0, timer = null, guard = null, lastAt = 0;

  function retry() {
    if (!running) return;
    fails++;
    const d = backoffDelay(fails, o.backoffMs);
    log('AE 探测进程退出，' + d + 'ms 后重启');
    timer = setTimeout(launch, d);
    if (timer.unref) timer.unref();
  }
  function launch() {
    timer = null;
    if (!running) return;
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const boot = "$s=[Console]::In.ReadToEnd(); & ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s))))";
    let c;
    try { c = spawn(exe, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', boot], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { log(String(e.message || e)); retry(); return; }
    child = c; lastAt = Date.now();
    const born = lastAt;
    let buf = '', err = '', done = false;
    const end = () => {
      if (done) return;
      done = true;
      if (child === c) child = null;
      if (err) log(err.slice(0, 300));
      retry();
    };
    c.on('error', (e) => { err = String(e.message || e); end(); });
    c.on('exit', end);
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      if (child !== c) return;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line[0] !== '{') continue;
        let s; try { s = JSON.parse(line); } catch (e) { continue; }
        if (!s || !Array.isArray(s.procs)) continue;
        lastAt = Date.now();
        if (lastAt - born > 10000) fails = 0;
        try { o.onSample(s); } catch (e) { log(String(e.message || e)); }
      }
      if (buf.length > 1e6) buf = '';
    });
    c.stderr.on('data', (d) => { if (err.length < 600) err += d; });
    c.stdin.on('error', () => {});
    c.stdin.end(Buffer.from(buildScript(process.pid, fast, idle)).toString('base64'));
  }
  return {
    start() {
      if (running) return;
      running = true; fails = 0;
      launch();
      let tick = Date.now();
      guard = setInterval(() => {
        const t = Date.now();
        if (t - tick > 15000) lastAt = t; // 系统休眠后重新计时
        tick = t;
        if (child && t - lastAt > silence) { log('AE 探测进程无输出'); child.kill(); }
      }, 5000);
      if (guard.unref) guard.unref();
    },
    stop() {
      running = false;
      clearTimeout(timer); clearInterval(guard);
      const c = child; child = null;
      if (c) try { c.kill(); } catch (e) { /* 已退出 */ }
    }
  };
}

module.exports = { createProbe, backoffDelay };
