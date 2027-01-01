// 기록할 수 있는 창의 목록. Alt+Tab에 나오는 것처럼 최소화한 창도 넣고, 사용자가 쓰는 창이 아닌 것은 뺀다.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

static class Desktop
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hwnd);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref int size);
}

static partial class Program
{
    static List<object> Windows(HashSet<uint> skip)
    {
        var result = new List<object>();
        var programs = new Dictionary<uint, Dictionary<string, object>>();
        bool high = Elevated((uint)Process.GetCurrentProcess().Id);
        Input.EnumWindows((h, l) =>
        {
            uint pid;
            Native.GetWindowThreadProcessId(h, out pid);
            if (skip.Contains(pid) || !Listed(h)) return true;
            var title = new StringBuilder(512);
            Desktop.GetWindowText(h, title, 512);
            if (title.ToString().Trim().Length == 0) return true;
            // 스토어 앱의 창틀은 모두 같은 프로그램이라 안에 든 앱을 찾는다. 최소화하면 창틀에서 떨어져 있으므로 제목으로 찾는다.
            if (ClassOf(h) == "ApplicationFrameWindow")
            {
                var inner = Native.FindWindowEx(h, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
                if (inner == IntPtr.Zero) inner = Native.FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Windows.UI.Core.CoreWindow", title.ToString());
                if (inner != IntPtr.Zero) Native.GetWindowThreadProcessId(inner, out pid); else pid = 0;
            }
            Dictionary<string, object> program;
            if (!programs.TryGetValue(pid, out program)) programs[pid] = program = About(pid, high);
            result.Add(new Dictionary<string, object>(program) { { "hwnd", h.ToInt64() }, { "title", title.ToString().Trim() }, { "minimized", Native.IsIconic(h) } });
            return true;
        }, IntPtr.Zero);
        return result;
    }

    static bool Listed(IntPtr h)
    {
        if (!Native.IsWindowVisible(h)) return false;
        int hidden;
        // 다른 가상 데스크톱에 있거나 Windows가 잠재워 둔 스토어 앱
        if (Desktop.DwmGetWindowAttribute(h, 14, out hidden, 4) == 0 && hidden != 0) return false;
        int style = Input.GetWindowLong(h, -20);
        if ((style & 0x80) != 0 && (style & 0x40000) == 0) return false;     // 작업 표시줄에 나오지 않는 보조 창
        string type = ClassOf(h);
        if (type == "Progman" || type == "WorkerW" || type.StartsWith("Shell_")) return false;
        if (Native.IsIconic(h)) return true;
        var box = Bounds(h);
        return box.Width > 40 && box.Height > 30;
    }

    static Dictionary<string, object> About(uint pid, bool high)
    {
        string path = "", name = "";
        IntPtr process = pid == 0 ? IntPtr.Zero : Native.OpenProcess(0x1000, false, pid);
        if (process != IntPtr.Zero)
        {
            var text = new StringBuilder(1024);
            int size = text.Capacity;
            if (Desktop.QueryFullProcessImageName(process, 0, text, ref size)) path = text.ToString();
            Native.CloseHandle(process);
        }
        if (path != "")
        {
            try { name = (FileVersionInfo.GetVersionInfo(path).FileDescription ?? "").Trim(); } catch { }
            if (name == "") name = Path.GetFileNameWithoutExtension(path);
        }
        return new Dictionary<string, object> { { "path", path }, { "program", name }, { "admin", pid != 0 && !high && Elevated(pid) } };
    }

    // 최소화한 창은 그려진 화면이 없으므로 먼저 올린다. 스토어 앱은 그사이 내용이 창틀에 다시 붙는다.
    static void Raise(bool focus)
    {
        bool low = Native.IsIconic(target);
        if (low) Native.ShowWindow(target, focus ? 9 : 4);
        if (focus) Native.SetForegroundWindow(target);
        if (!low) return;
        bool store = ClassOf(target) == "ApplicationFrameWindow";
        for (int i = 0; i < 20; i++)
        {
            System.Threading.Thread.Sleep(100);
            if (i >= 3 && !Native.IsIconic(target) && (!store || Native.FindWindowEx(target, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null) != IntPtr.Zero)) return;
        }
    }
}
