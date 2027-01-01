// 클릭하는 순간의 창 화면과 누른 항목을 알아내 한 줄짜리 JSON으로 알려 주는 도우미.
// 키보드 입력과 입력칸의 값은 읽지 않는다.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

static class Native
{
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEHOOK { public POINT pt; public uint data, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] public struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public POINT pt; }
    public delegate IntPtr HookProc(int code, IntPtr w, ref MOUSEHOOK l);

    [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")] public static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr w, ref MOUSEHOOK l);
    [DllImport("user32.dll")] public static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT pt);
    [DllImport("user32.dll")] public static extern uint GetDoubleClickTime();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
    [DllImport("user32.dll")] public static extern bool PostThreadMessage(uint thread, uint message, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
    [DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll")] public static extern bool GetTokenInformation(IntPtr token, int kind, out int value, int size, out int needed);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out RECT rect, int size);
}

// 누른 항목에 대해 알아낸 것. 이름은 화면에 보이는 버튼·칸의 이름이며 입력한 값이 아니다.
class Item
{
    public string Control = "", Name = "", Id = "";
    public bool Password;
    public Rectangle Box = Rectangle.Empty;
}

class Job
{
    public string Event = "click";
    public Native.POINT Down, Up;
    public IntPtr Root;
    public uint Pid;
    public double Scale = 1;
    public long GrabTime;
    public Rectangle Region;
    public Bitmap Image;
    public Item Item;
    public int DownTick, Session;
    public volatile int UpTick;
    public ManualResetEventSlim Looked = new ManualResetEventSlim(false);
    public ManualResetEventSlim Released = new ManualResetEventSlim(false);
}

static partial class Program
{
    static readonly object outputLock = new object();
    static StreamWriter output;
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    static readonly BlockingCollection<Job> lookups = new BlockingCollection<Job>();
    static readonly BlockingCollection<Job> finished = new BlockingCollection<Job>();
    static readonly HashSet<uint> excluded = new HashSet<uint>();
    static Native.HookProc hookProc;    // 가비지 수집으로 사라지지 않게 붙잡아 둔다.
    static IntPtr hook, target, lastRoot;
    static uint targetPid, contentPid, hookThread;
    static bool sharedFrame;             // 스토어 앱의 창틀은 여러 앱이 한 프로세스를 함께 쓴다.
    static volatile int hookTick;
    static volatile bool recording, paused;
    static bool testing;
    static volatile int session;
    static string folder;
    static int counter;
    static Job pressed;

    static void Main(string[] args)
    {
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.AutoFlush = true;
        // 창 목록만 물을 때는 마우스를 감지하지 않고 바로 끝낸다.
        if (args.Length > 0 && args[0] == "windows")
        {
            var skip = new HashSet<uint>();
            for (int i = 1; i < args.Length; i++) skip.Add(Convert.ToUInt32(args[i]));
            Send(new Dictionary<string, object> { { "type", "windows" }, { "windows", Windows(skip) } });
            return;
        }
        Start("uia", Lookup, ApartmentState.MTA, ThreadPriority.Normal);
        Start("save", Save, ApartmentState.MTA, ThreadPriority.Normal);
        Start("auto", Auto, ApartmentState.MTA, ThreadPriority.Normal);
        Start("hook", Hook, ApartmentState.STA, ThreadPriority.Highest);
        var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        testing = Environment.GetEnvironmentVariable("SWALLOW_MANUAL_TEST") == "1";
        string line;
        // 본 프로그램이 끝나면 입력이 닫히므로 도우미도 함께 끝난다.
        while ((line = input.ReadLine()) != null)
        {
            if (line.Trim().Length == 0) continue;
            try { Run(json.Deserialize<Dictionary<string, object>>(line)); }
            catch (Exception error) { Fail(error.Message); }
        }
        if (hook != IntPtr.Zero) Native.UnhookWindowsHookEx(hook);
        Environment.Exit(0);
    }

    static void Start(string name, ThreadStart body, ApartmentState state, ThreadPriority priority)
    {
        var thread = new Thread(body) { IsBackground = true, Name = name, Priority = priority };
        thread.SetApartmentState(state);
        thread.Start();
    }

    static void Run(Dictionary<string, object> command)
    {
        switch (Convert.ToString(command["cmd"]))
        {
            case "start":
                folder = Convert.ToString(command["dir"]);
                Directory.CreateDirectory(folder);
                lock (excluded)
                {
                    excluded.Clear();
                    excluded.Add((uint)Process.GetCurrentProcess().Id);
                    foreach (var pid in (System.Collections.IEnumerable)command["exclude"]) excluded.Add(Convert.ToUInt32(pid));
                }
                target = new IntPtr(Convert.ToInt64(command["hwnd"]));
                targetPid = 0;
                if (target != IntPtr.Zero)
                {
                    if (!Native.IsWindow(target)) { Fail("고른 창이 닫혔습니다. 창을 다시 골라 주세요."); return; }
                    Native.GetWindowThreadProcessId(target, out targetPid);
                    if (Elevated(targetPid) && !Elevated((uint)Process.GetCurrentProcess().Id))
                    {
                        Fail("관리자 권한으로 실행된 프로그램이라 Windows가 기록을 막습니다. 그 프로그램을 일반 권한으로 다시 열거나, 길눈이를 관리자 권한으로 실행하세요.");
                        return;
                    }
                    if (Desktop.IsHungAppWindow(target)) { Fail("고른 프로그램이 응답하지 않습니다. 잠시 뒤 다시 골라 주세요."); return; }
                    Raise(command.ContainsKey("focus") && Convert.ToBoolean(command["focus"]));
                    sharedFrame = ClassOf(target) == "ApplicationFrameWindow";
                    contentPid = 0;
                    if (sharedFrame) Native.GetWindowThreadProcessId(Native.FindWindowEx(target, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null), out contentPid);
                }
                lastRoot = target;
                hookTick = Environment.TickCount;
                pressed = null;
                session++;
                paused = false;
                recording = true;
                Send(new Dictionary<string, object> { { "type", "started" }, { "hook", hook != IntPtr.Zero } });
                break;
            case "scan": case "act": case "type": orders.Add(command); break;
            case "pause": paused = true; break;
            case "resume": paused = false; break;
            case "snap": Snap(); break;
            case "stop":
                recording = false;
                // 앞서 누른 단계가 모두 나간 뒤에 끝났다고 알린다.
                lookups.Add(new Job { Event = "stop", Session = session });
                break;
            case "elevated": if (testing) Send(new Dictionary<string, object> { { "type", "elevated" }, { "value", Elevated(Convert.ToUInt32(command["pid"])) } }); break;
            case "unhook": if (testing) Native.UnhookWindowsHookEx(hook); break;
            case "click":
                if (!testing) throw new InvalidOperationException("시험용 명령입니다.");
                var at = new Native.POINT { X = Convert.ToInt32(command["x"]), Y = Convert.ToInt32(command["y"]) };
                var to = at;
                if (command.ContainsKey("toX")) to = new Native.POINT { X = Convert.ToInt32(command["toX"]), Y = Convert.ToInt32(command["toY"]) };
                string kind = command.ContainsKey("button") ? Convert.ToString(command["button"]) : "click";
                Down(at, kind);
                Up(to);
                break;
        }
    }

    // 권한이 높은 프로그램은 정보를 물어보는 것부터 거절되므로, 거절도 관리자 권한으로 본다.
    static bool Elevated(uint pid)
    {
        IntPtr process = Native.OpenProcess(0x1000, false, pid), token = IntPtr.Zero;
        if (process == IntPtr.Zero) return true;
        try
        {
            int value, needed;
            return !Native.OpenProcessToken(process, 8, out token) || !Native.GetTokenInformation(token, 20, out value, 4, out needed) || value != 0;
        }
        finally { if (token != IntPtr.Zero) Native.CloseHandle(token); Native.CloseHandle(process); }
    }

    static void Send(Dictionary<string, object> message)
    {
        lock (outputLock) output.WriteLine(json.Serialize(message));
    }

    static void Fail(string message)
    {
        Send(new Dictionary<string, object> { { "type", "error" }, { "message", message } });
    }

    // ---- 마우스 ----

    const uint Rehook = 0x8001;

    // 화면 찍기가 여러 번 늦어지면 Windows가 알리지 않고 감지를 끊는다. 마우스는 움직이는데 소식이 없으면 다시 건다.
    static Native.POINT watched;
    static int moves;
    static void Watch(Native.POINT now)
    {
        if (now.X == watched.X && now.Y == watched.Y) return;
        watched = now;
        if (unchecked(Environment.TickCount - hookTick) < 1000) { moves = 0; return; }
        if (++moves < 5) return;
        moves = 0;
        hookTick = Environment.TickCount;
        Native.PostThreadMessage(hookThread, Rehook, IntPtr.Zero, IntPtr.Zero);
    }

    static void Hook()
    {
        hookThread = Native.GetCurrentThreadId();
        hookProc = OnMouse;
        hook = Native.SetWindowsHookEx(14, hookProc, Native.GetModuleHandle(null), 0);
        if (hook == IntPtr.Zero) Fail("마우스 클릭을 감지할 수 없습니다. (" + Marshal.GetLastWin32Error() + ")");
        Send(new Dictionary<string, object> { { "type", "ready" }, { "hook", hook != IntPtr.Zero } });
        Native.MSG message;
        while (Native.GetMessage(out message, IntPtr.Zero, 0, 0) > 0)
        {
            if (message.message != Rehook) continue;
            Native.UnhookWindowsHookEx(hook);
            hook = Native.SetWindowsHookEx(14, hookProc, Native.GetModuleHandle(null), 0);
            if (hook == IntPtr.Zero) Fail("마우스 클릭을 더 감지할 수 없습니다. 끝내기를 누르고 다시 기록하세요.");
            else if (testing) Send(new Dictionary<string, object> { { "type", "rehooked" } });
        }
    }

    static IntPtr OnMouse(int code, IntPtr w, ref Native.MOUSEHOOK data)
    {
        hookTick = Environment.TickCount;
        if (code >= 0 && (data.flags & 1) == 0) humanTick = Environment.TickCount;   // 프로그램이 만든 움직임이 아니다.
        if (code >= 0 && recording)
        {
            try
            {
                int message = w.ToInt32();
                if (message == 0x0201) Down(data.pt, "click");
                else if (message == 0x0204) Down(data.pt, "right");
                else if (message == 0x0202 || message == 0x0205) Up(data.pt);
            }
            catch { }   // 여기서 멈추면 PC 전체의 마우스가 느려진다.
        }
        return Native.CallNextHookEx(hook, code, w, ref data);
    }

    // 클릭이 프로그램에 전달되기 전에 불린다. 메뉴가 닫히기 전 화면을 여기서 찍는다.
    static void Down(Native.POINT pt, string kind)
    {
        // 손을 뗀 신호를 놓쳤어도 다음 단계가 밀리지 않게 앞의 것을 끝낸다.
        if (pressed != null) Up(pressed.Down);
        if (!recording || paused) { pressed = null; return; }
        var last = pressed;
        if (last != null && kind == "click" && last.Event == "click" && last.Session == session
            && unchecked(Environment.TickCount - last.DownTick) < Native.GetDoubleClickTime()
            && Math.Abs(pt.X - last.Down.X) < 6 && Math.Abs(pt.Y - last.Down.Y) < 6)
        {
            last.Event = "double";
            return;
        }
        IntPtr root = RootAt(pt);
        uint pid;
        if (!Allowed(root, out pid))
        {
            pressed = null;
            if (testing) Send(new Dictionary<string, object> { { "type", "skipped" }, { "x", pt.X }, { "y", pt.Y }, { "root", root.ToInt64() }, { "pid", pid } });
            return;
        }
        var job = new Job { Event = kind, Down = pt, Up = pt, DownTick = Environment.TickCount, Root = root, Pid = pid, Session = session };
        var known = aimed;
        if (known != null && known.Box.Contains(pt.X, pt.Y)) job.Item = known;
        var watch = Stopwatch.StartNew();
        Grab(job);
        job.GrabTime = watch.ElapsedMilliseconds;
        lastRoot = root;
        pressed = job;
        lookups.Add(job);
    }

    static void Up(Native.POINT pt)
    {
        var job = pressed;
        if (job == null || job.Released.IsSet) return;
        job.Up = pt;
        job.UpTick = Environment.TickCount;
        job.Released.Set();
    }

    static bool Allowed(IntPtr root, out uint pid)
    {
        pid = 0;
        if (root == IntPtr.Zero) return false;
        Native.GetWindowThreadProcessId(root, out pid);
        lock (excluded) if (excluded.Contains(pid)) return false;
        if (target == IntPtr.Zero) return true;
        if (!sharedFrame) return pid == targetPid;
        if (contentPid != 0 && pid == contentPid) return true;
        for (int i = 0; i < 8 && root != IntPtr.Zero; i++, root = Native.GetWindow(root, 4)) if (root == target) return true;
        return false;
    }

    // 클릭 없이 지금 화면을 한 단계로 남긴다. 메뉴를 펼친 모습이나 결과 화면에 쓴다.
    static void Snap()
    {
        if (!recording) return;
        IntPtr root = Native.GetAncestor(Native.GetForegroundWindow(), 2);
        uint pid;
        if (!Allowed(root, out pid) || Native.IsIconic(root)) root = target != IntPtr.Zero ? target : lastRoot;
        if (!Allowed(root, out pid) || Native.IsIconic(root) || !Native.IsWindow(root))
        {
            Fail("찍을 창을 찾지 못했습니다. 설명할 창을 한 번 누른 뒤 다시 시도하세요.");
            return;
        }
        var job = new Job { Event = "screen", Root = root, Pid = pid, Session = session };
        Grab(job);
        job.Released.Set();
        lookups.Add(job);
    }

    // ---- 화면 ----

    static Rectangle Bounds(IntPtr hwnd)
    {
        Native.RECT r;
        // GetWindowRect에는 보이지 않는 테두리가 들어 있어 실제로 그려진 범위를 먼저 묻는다.
        if (Native.DwmGetWindowAttribute(hwnd, 9, out r, Marshal.SizeOf(typeof(Native.RECT))) != 0 || r.Right <= r.Left) Native.GetWindowRect(hwnd, out r);
        // 창 테두리 한 줄은 반투명이라 뒤에 있는 다른 창이 비친다.
        return r.Right - r.Left > 8 && r.Bottom - r.Top > 8 ? Rectangle.FromLTRB(r.Left + 1, r.Top + 1, r.Right - 1, r.Bottom - 1) : Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
    }

    static Rectangle Include(Rectangle area, IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero || !Native.IsWindowVisible(hwnd) || Native.IsIconic(hwnd)) return area;
        var other = Bounds(hwnd);
        return other.Width > 1 && other.Height > 1 && other.IntersectsWith(area) ? Rectangle.Union(area, other) : area;
    }

    // 메뉴나 대화 상자를 눌렀으면 그것을 띄운 창까지 함께 찍어 어디인지 알 수 있게 한다.
    static void Grab(Job job)
    {
        var area = Bounds(job.Root);
        IntPtr owner = job.Root;
        for (int i = 0; i < 8 && (owner = Native.GetWindow(owner, 4)) != IntPtr.Zero; i++) area = Include(area, owner);
        IntPtr front = Native.GetAncestor(Native.GetForegroundWindow(), 2);
        uint frontPid;
        if (front != IntPtr.Zero && front != job.Root && Allowed(front, out frontPid) && frontPid == job.Pid) area = Include(area, front);
        area.Intersect(new Rectangle(Native.GetSystemMetrics(76), Native.GetSystemMetrics(77), Native.GetSystemMetrics(78), Native.GetSystemMetrics(79)));
        if (area.Width < 1 || area.Height < 1) return;
        var image = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(image)) g.CopyFromScreen(area.Location, Point.Empty, area.Size);
        job.Region = area;
        job.Image = image;
        uint dpi = Native.GetDpiForWindow(job.Root);
        job.Scale = dpi > 0 ? dpi / 96.0 : 1;
    }

    // ---- 누른 항목 알아내기 ----

    static readonly HashSet<ControlType> useful = new HashSet<ControlType> {
        ControlType.Button, ControlType.SplitButton, ControlType.MenuItem, ControlType.TabItem, ControlType.Hyperlink,
        ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox, ControlType.Edit, ControlType.ListItem,
        ControlType.DataItem, ControlType.TreeItem, ControlType.HeaderItem, ControlType.Spinner, ControlType.Slider,
        ControlType.ScrollBar, ControlType.Thumb, ControlType.TitleBar
    };

    static IntPtr RootAt(Native.POINT pt) { return Native.GetAncestor(Native.WindowFromPoint(pt), 2); }

    // 묻는 사이에 창이 닫히거나 다른 창이 올라오면 엉뚱한 프로그램의 글자를 읽게 되므로, 그 자리의 창이 그대로일 때만 쓴다.
    static Item LookIn(IntPtr root, Native.POINT pt)
    {
        if (RootAt(pt) != root) return null;
        var item = Look(pt);
        return RootAt(pt) == root ? item : null;
    }

    static Item Look(Native.POINT pt)
    {
        try
        {
            var request = new CacheRequest { AutomationElementMode = AutomationElementMode.Full };
            foreach (var property in new[] { AutomationElement.ControlTypeProperty, AutomationElement.NameProperty, AutomationElement.AutomationIdProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty, AutomationElement.ProcessIdProperty })
                request.Add(property);
            using (request.Activate())
            {
                var found = AutomationElement.FromPoint(new System.Windows.Point(pt.X, pt.Y));
                if (found == null) return null;
                // 버튼 안의 글자나 그림을 눌렀으면 그 버튼을 찾아 올라간다.
                var best = found;
                var walk = found;
                for (int i = 0; i < 6 && walk != null; i++)
                {
                    if (useful.Contains(walk.Cached.ControlType)) { best = walk; break; }
                    walk = TreeWalker.RawViewWalker.GetParent(walk, request);
                }
                // 목록 줄 안의 버튼처럼 겹쳐 있을 때는 안쪽 것이 먼저 잡힌다. 콤보 상자 안의 칸만 바깥을 쓴다.
                // 스크롤 막대와 조절 막대의 손잡이·화살표도 막대 전체로 본다.
                var kind = best.Cached.ControlType;
                if (kind == ControlType.Edit || kind == ControlType.Button || kind == ControlType.Thumb)
                {
                    var parent = TreeWalker.RawViewWalker.GetParent(best, request);
                    var outer = parent == null ? null : parent.Cached.ControlType;
                    if (outer == ControlType.ComboBox || outer == ControlType.ScrollBar || outer == ControlType.Slider) best = parent;
                }
                var info = best.Cached;
                var item = new Item
                {
                    Control = info.ControlType.ProgrammaticName.Replace("ControlType.", ""),
                    Name = info.Name ?? "",
                    Id = info.AutomationId ?? "",
                    Password = info.IsPassword
                };
                var r = info.BoundingRectangle;
                if (!r.IsEmpty && !double.IsInfinity(r.Width)) item.Box = Rectangle.FromLTRB((int)Math.Floor(r.Left), (int)Math.Floor(r.Top), (int)Math.Ceiling(r.Right), (int)Math.Ceiling(r.Bottom));
                return item;
            }
        }
        catch { return null; }   // 응답하지 않는 프로그램은 누른 위치만 남긴다.
    }

    static void Lookup()
    {
        Item hover = null;
        Native.POINT hoverAt = new Native.POINT { X = int.MinValue };
        int hoverTick = 0;
        IntPtr hoverRoot = IntPtr.Zero;
        while (true)
        {
            Job job;
            if (lookups.TryTake(out job, 70))
            {
                if (job.Event != "stop" && job.Event != "screen" && job.Item == null)
                {
                    // 누르면 사라지는 메뉴는 클릭 뒤에 물으면 늦다. 직전에 마우스 아래에서 알아 둔 것을 먼저 쓴다.
                    bool known = hover != null && hoverRoot == job.Root && !hover.Box.IsEmpty && hover.Box.Contains(job.Down.X, job.Down.Y)
                        && Math.Abs(hoverAt.X - job.Down.X) < 3 && Math.Abs(hoverAt.Y - job.Down.Y) < 3
                        && unchecked(job.DownTick - hoverTick) < 700;
                    job.Item = known ? hover : LookIn(job.Root, job.Down);
                }
                hover = null;
                job.Looked.Set();
                finished.Add(job);
                continue;
            }
            if (!recording || paused) { hover = null; continue; }
            Native.POINT now;
            if (!Native.GetCursorPos(out now)) continue;
            Watch(now);
            if (hover != null && now.X == hoverAt.X && now.Y == hoverAt.Y && unchecked(Environment.TickCount - hoverTick) < 350) continue;
            uint pid;
            hoverRoot = RootAt(now);
            if (!Allowed(hoverRoot, out pid)) { hover = null; continue; }
            hover = LookIn(hoverRoot, now);
            hoverAt = now;
            hoverTick = Environment.TickCount;
        }
    }

    // ---- 내보내기 ----

    static void Save()
    {
        foreach (var job in finished.GetConsumingEnumerable())
        {
            try
            {
                if (job.Event == "stop") { Send(new Dictionary<string, object> { { "type", "stopped" } }); continue; }
                if (job.Event != "screen") Settle(job);
                if (job.Image == null) continue;
                Write(job);
            }
            catch (Exception error) { Fail("화면을 저장하지 못했습니다. " + error.Message); }
            finally { if (job.Image != null) job.Image.Dispose(); }
        }
    }

    // 손을 떼고 두 번 누르기가 아님이 확실해질 때까지 기다린다.
    static void Settle(Job job)
    {
        if (!job.Released.Wait(15000)) return;
        if (Math.Abs(job.Up.X - job.Down.X) > 12 || Math.Abs(job.Up.Y - job.Down.Y) > 12) { job.Event = "drag"; return; }
        if (job.Event != "click") return;
        int wait = (int)Native.GetDoubleClickTime() - unchecked(Environment.TickCount - job.DownTick);
        if (wait > 0) Thread.Sleep(wait);
    }

    static Dictionary<string, object> Box(Rectangle r)
    {
        return new Dictionary<string, object> { { "x", r.X }, { "y", r.Y }, { "w", r.Width }, { "h", r.Height } };
    }

    static void Write(Job job)
    {
        string name = DateTime.Now.ToString("yyyyMMdd-HHmmss-") + (++counter).ToString("000") + ".png";
        job.Image.Save(Path.Combine(folder, name), ImageFormat.Png);
        var message = new Dictionary<string, object> {
            { "type", "step" }, { "image", name }, { "event", job.Event }, { "scale", job.Scale },
            { "w", job.Region.Width }, { "h", job.Region.Height }, { "box", null }, { "control", "" }, { "name", "" }, { "id", "" }, { "password", false }
        };
        if (testing) message["grab"] = job.GrabTime;
        try { message["app"] = Process.GetProcessById((int)job.Pid).ProcessName; } catch { message["app"] = ""; }
        if (job.Event != "screen")
        {
            var region = job.Region;
            message["point"] = new Dictionary<string, object> { { "x", job.Down.X - region.X }, { "y", job.Down.Y - region.Y } };
            if (job.Event == "drag") message["to"] = new Dictionary<string, object> { { "x", job.Up.X - region.X }, { "y", job.Up.Y - region.Y } };
            if (job.Item != null)
            {
                message["control"] = job.Item.Control;
                message["name"] = job.Item.Name.Length > 200 ? job.Item.Name.Substring(0, 200) : job.Item.Name;
                message["id"] = job.Item.Id;
                message["password"] = job.Item.Password;
                var box = Rectangle.Intersect(job.Item.Box, region);
                if (box.Width > 2 && box.Height > 2 && box.Contains(job.Down.X, job.Down.Y))
                {
                    box.Offset(-region.X, -region.Y);
                    message["box"] = Box(box);
                }
            }
        }
        Send(message);
    }
}
