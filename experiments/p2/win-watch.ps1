# Logs top-level windows that appear after start. Stops when <Out>.stop exists.
param([Parameter(Mandatory = $true)][string]$Out, [int]$Seconds = 600)
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class P2Watch {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(CB c, IntPtr l);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  static HashSet<IntPtr> seen = new HashSet<IntPtr>();
  public static List<string> Poll() {
    var o = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || seen.Contains(h)) return true;
      seen.Add(h);
      uint p; GetWindowThreadProcessId(h, out p);
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      var t = new StringBuilder(512); GetWindowText(h, t, 512);
      o.Add(p + "\t" + c + "\t" + t);
      return true;
    }, IntPtr.Zero);
    return o;
  }
}
'@
[P2Watch]::Poll() | Out-Null
$w = New-Object System.IO.StreamWriter($Out, $false, (New-Object System.Text.UTF8Encoding($false)))
$w.AutoFlush = $true
$end = [DateTime]::UtcNow.AddSeconds($Seconds)
try {
  while ([DateTime]::UtcNow -lt $end -and -not (Test-Path "$Out.stop")) {
    foreach ($x in [P2Watch]::Poll()) {
      $name = (Get-Process -Id ([int]$x.Split("`t")[0]) -ErrorAction SilentlyContinue).ProcessName
      $w.WriteLine("$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())`t$name`t$x")
    }
    Start-Sleep -Milliseconds 20
  }
} finally { $w.Close() }
