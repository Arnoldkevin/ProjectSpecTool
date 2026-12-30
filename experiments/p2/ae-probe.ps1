# Read-only AE window probe. Appends one JSON line per sample.
# Usage: powershell -File ae-probe.ps1 -Out <file.jsonl> [-IntervalMs 500] [-Seconds 1800]
param([Parameter(Mandatory = $true)][string]$Out, [int]$IntervalMs = 500, [int]$Seconds = 1800)
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class P2Win {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(CB c, IntPtr l);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static uint Fg() { uint p; GetWindowThreadProcessId(GetForegroundWindow(), out p); return p; }
  public static List<string[]> List(uint pid) {
    var o = new List<string[]>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid) return true;
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      bool vis = IsWindowVisible(h);
      string cls = c.ToString();
      if (!vis && !cls.StartsWith("AE_CApplication")) return true;
      var t = new StringBuilder(4096); GetWindowText(h, t, 4096);
      o.Add(new string[] { cls, t.ToString(), vis ? "1" : "0", IsWindowEnabled(h) ? "1" : "0", IsIconic(h) ? "1" : "0",
        IsHungAppWindow(h) ? "1" : "0", GetWindow(h, 4) != IntPtr.Zero ? "1" : "0" });
      return true;
    }, IntPtr.Zero);
    return o;
  }
}
'@
$enc = New-Object System.Text.UTF8Encoding($false)
$w = New-Object System.IO.StreamWriter($Out, $true, $enc)
$w.AutoFlush = $true
$end = [DateTime]::UtcNow.AddSeconds($Seconds)
$starts = @{}
try {
  while ([DateTime]::UtcNow -lt $end -and -not (Test-Path "$Out.stop")) {
    $fg = [P2Win]::Fg()
    $list = @()
    foreach ($p in @(Get-Process -Name AfterFX -ErrorAction SilentlyContinue)) {
      if (-not $starts.ContainsKey($p.Id)) { $starts[$p.Id] = ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() }
      $main = $null; $others = @()
      foreach ($x in [P2Win]::List([uint32]$p.Id)) {
        $o = [ordered]@{ cls = $x[0]; title = $x[1]; visible = $x[2] -eq '1'; enabled = $x[3] -eq '1'; minimized = $x[4] -eq '1'; hung = $x[5] -eq '1'; owned = $x[6] -eq '1' }
        if ($x[0] -like 'AE_CApplication*' -and -not $main) { $main = $o } else { $others += $o }
      }
      $list += [ordered]@{ pid = $p.Id; startMs = $starts[$p.Id]; responding = [bool]$p.Responding; procTitle = [string]$p.MainWindowTitle; foreground = ($fg -eq $p.Id); main = $main; others = $others }
    }
    $w.WriteLine(([ordered]@{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); fgPid = $fg; ae = $list } | ConvertTo-Json -Depth 6 -Compress))
    Start-Sleep -Milliseconds $IntervalMs
  }
} finally { $w.Close() }
