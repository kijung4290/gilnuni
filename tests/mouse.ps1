# 실제 마우스를 움직이고 누른다. 지정한 프로세스의 창이 아닌 곳은 누르지 않는다.
param([int]$Owner)
Add-Type -TypeDefinition @'
using System; using System.Threading; using System.Runtime.InteropServices;
public static class Mouse {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  static P home;
  public static void Begin() { SetProcessDPIAware(); GetCursorPos(out home); }
  public static void End() { SetCursorPos(home.X, home.Y); }
  public static void Nudge() { for (int i = 0; i < 24; i++) { mouse_event(1, i < 12 ? 3 : -3, 0, 0, IntPtr.Zero); Thread.Sleep(120); } }
  public static string Click(int x, int y, bool right, uint owner) {
    SetCursorPos(x, y); mouse_event(1, 1, 0, 0, IntPtr.Zero); mouse_event(1, -1, 0, 0, IntPtr.Zero); Thread.Sleep(450);
    P p; GetCursorPos(out p); uint pid; GetWindowThreadProcessId(WindowFromPoint(p), out pid);
    if (Math.Abs(p.X - x) > 3 || Math.Abs(p.Y - y) > 3) return "moved";   // 사람이 마우스를 움직였다.
    if (pid != owner) return "blocked " + System.Diagnostics.Process.GetProcessById((int)pid).ProcessName + " cursor " + p.X + "," + p.Y + " wanted " + x + "," + y;
    mouse_event(right ? 8u : 2u, 0, 0, 0, IntPtr.Zero); Thread.Sleep(60); mouse_event(right ? 16u : 4u, 0, 0, 0, IntPtr.Zero);
    return "ok";
  }
}
'@
[Mouse]::Begin(); [Console]::Out.WriteLine('ready')
try {
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    $a = $line.Split(' ')
    $r = switch ($a[0]) { 'nudge' { [Mouse]::Nudge(); 'ok' } 'left' { [Mouse]::Click($a[1], $a[2], $false, $Owner) } 'right' { [Mouse]::Click($a[1], $a[2], $true, $Owner) } }
    [Console]::Out.WriteLine($r)
  }
} finally { [Mouse]::End() }
