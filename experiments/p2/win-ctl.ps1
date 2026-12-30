# Window control used only against an AE process started by the experiment.
param([int]$ProcId, [string]$Action)
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class P2Ctl {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(CB c, IntPtr l);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  public static IntPtr Find(uint pid, bool main) {
    IntPtr r = IntPtr.Zero;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid || !IsWindowVisible(h)) return true;
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      bool isMain = c.ToString().StartsWith("AE_CApplication");
      if (isMain == main && (main || IsWindowEnabled(h))) { r = h; return false; }
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
'@
$h = [P2Ctl]::Find($ProcId, $true)
switch ($Action) {
  'quit' { [P2Ctl]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
  'min' { [P2Ctl]::ShowWindow($h, 6) | Out-Null }
  'restore' { [P2Ctl]::ShowWindow($h, 9) | Out-Null }
  'focus' { [P2Ctl]::ShowWindow($h, 6) | Out-Null; Start-Sleep -Milliseconds 300; [P2Ctl]::ShowWindow($h, 9) | Out-Null; [P2Ctl]::SetForegroundWindow($h) }
  'close' { $d = [P2Ctl]::Find($ProcId, $false); if ($d -ne [IntPtr]::Zero) { [P2Ctl]::PostMessage($d, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; 'closed' } else { 'none' } }
}
