// AI가 고른 항목을 실제 마우스와 키보드로 누르고 입력한다. 고른 창과 그 창이 띄운 창만 다룬다.
// 화면의 글이나 입력칸의 내용은 내보내지 않고, 누를 수 있는 것의 종류·이름·상태만 알려 준다.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

static partial class Program
{
    static class Input
    {
        public delegate bool EnumProc(IntPtr hwnd, IntPtr l);
        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc proc, IntPtr l);
        [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hwnd, int index);
        [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, IntPtr extra);
        [StructLayout(LayoutKind.Sequential)] public struct KEY { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
        // 마우스 구조체가 더 커서 그 크기에 맞춰야 Windows가 받아들인다.
        [StructLayout(LayoutKind.Explicit, Size = 40)] public struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEY key; }
        [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint count, INPUT[] inputs, int size);

        public static void Key(ushort vk, ushort scan, uint flags)
        {
            var input = new[] { new INPUT { type = 1, key = new KEY { vk = vk, scan = scan, flags = flags } } };
            if (SendInput(1, input, Marshal.SizeOf(typeof(INPUT))) != 1) throw new InvalidOperationException("글자를 입력하지 못했습니다.");
        }
    }

    static readonly BlockingCollection<Dictionary<string, object>> orders = new BlockingCollection<Dictionary<string, object>>();
    static volatile int humanTick = Environment.TickCount - 60000;
    static volatile Item aimed;         // 지금 누르려는 항목. 기록할 때 다시 묻지 않고 그대로 쓴다.
    static List<Found> scanned = new List<Found>();

    class Found { public AutomationElement Element; public string Control, Name; public bool Offscreen, Password, Row; public Rectangle Box; }

    static void Auto()
    {
        foreach (var order in orders.GetConsumingEnumerable())
        {
            var reply = new Dictionary<string, object> { { "type", "reply" }, { "id", order["id"] } };
            try
            {
                switch (Convert.ToString(order["cmd"]))
                {
                    case "scan": reply["items"] = Scan(); break;
                    case "act": reply["result"] = Act(Convert.ToInt32(order["n"]), order.ContainsKey("mark") && Convert.ToBoolean(order["mark"]), order.ContainsKey("open") && Convert.ToBoolean(order["open"])); break;
                    case "type": reply["result"] = Type(Convert.ToInt32(order["n"]), Convert.ToString(order["text"]), Convert.ToBoolean(order["replace"])); break;
                }
            }
            catch (Exception error) { reply["error"] = error.Message; }
            Send(reply);
        }
    }

    static string ClassOf(IntPtr hwnd)
    {
        var type = new StringBuilder(128);
        Native.GetClassName(hwnd, type, 128);
        return type.ToString();
    }

    // 탭과 책갈피가 있는 프로그램인지 본다. 이름을 모르는 브라우저도 창 종류로 알아보며, 웹 기술로 만든 데스크톱 앱도 여기에 든다.
    static bool Browser()
    {
        string type = ClassOf(target);
        if (type.StartsWith("Chrome_WidgetWin") || type.StartsWith("Mozilla")) return true;
        try { return new[] { "chrome", "msedge", "whale", "brave", "vivaldi", "opera", "firefox" }.Contains(Process.GetProcessById((int)targetPid).ProcessName.ToLowerInvariant()); }
        catch { return false; }
    }

    // 고른 창이거나 그 창이 띄운 창인지 본다. 브라우저는 다른 창도 한 프로세스라 띄운 관계가 있을 때만 인정한다.
    static bool Related(IntPtr root, bool browser)
    {
        if (root == IntPtr.Zero || target == IntPtr.Zero) return false;
        uint pid;
        if (!Allowed(root, out pid)) return false;
        IntPtr walk = root;
        for (int i = 0; i < 8 && walk != IntPtr.Zero; i++, walk = Native.GetWindow(walk, 4)) if (walk == target) return true;
        if (browser || sharedFrame) return false;
        // 띄운 관계가 남지 않는 메뉴와 펼친 목록만 더 인정한다. 같은 프로그램의 다른 문서 창이나 작업 표시줄은 건드리지 않는다.
        string type = ClassOf(root);
        if (type == "#32768" || type == "ComboLBox") return true;
        uint unused;
        int style = Input.GetWindowLong(root, -16);
        return Native.GetWindowThreadProcessId(root, out unused) == Native.GetWindowThreadProcessId(target, out unused)
            && (style & unchecked((int)0x80000000)) != 0 && (style & 0x00C00000) != 0x00C00000 && !type.StartsWith("Shell_") && type != "Progman" && type != "WorkerW";
    }

    static readonly Condition clickable = new OrCondition(new[] {
        ControlType.Button, ControlType.SplitButton, ControlType.MenuItem, ControlType.TabItem, ControlType.Hyperlink, ControlType.CheckBox,
        ControlType.RadioButton, ControlType.ComboBox, ControlType.Edit, ControlType.ListItem, ControlType.DataItem, ControlType.TreeItem
    }.Select(t => (Condition)new PropertyCondition(AutomationElement.ControlTypeProperty, t)).ToArray());

    static Rectangle Rect(System.Windows.Rect r)
    {
        return r.IsEmpty || double.IsInfinity(r.Width) ? Rectangle.Empty : Rectangle.FromLTRB((int)Math.Floor(r.Left), (int)Math.Floor(r.Top), (int)Math.Ceiling(r.Right), (int)Math.Ceiling(r.Bottom));
    }

    static bool Center(Rectangle inside, Rectangle outside) { return outside.Contains(inside.X + inside.Width / 2, inside.Y + inside.Height / 2); }

    static List<object> Scan()
    {
        if (!Native.IsWindow(target)) throw new InvalidOperationException("고른 창이 닫혔습니다.");
        bool browser = Browser();
        var windows = new List<IntPtr>();
        Input.EnumWindows((h, l) =>
        {
            if (Native.IsWindowVisible(h) && !Native.IsIconic(h) && Input.IsWindowEnabled(h) && Related(h, browser)) windows.Add(h);
            return true;
        }, IntPtr.Zero);
        var found = new List<Found>();
        var result = new List<object>();
        var request = new CacheRequest { AutomationElementMode = AutomationElementMode.Full };
        foreach (var p in new[] { AutomationElement.ControlTypeProperty, AutomationElement.NameProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty, AutomationElement.IsOffscreenProperty })
            request.Add(p);
        using (request.Activate())
        {
            foreach (var window in windows) try
            {
                var root = AutomationElement.FromHandle(window);
                bool dropdown = ClassOf(window) == "ComboLBox";
                Condition wanted = clickable;
                if (browser)
                {
                    // 주소창·탭·책갈피에는 다른 일의 이름이 보이므로 웹페이지 안만 본다. 띄운 창에서는 확인·취소 같은 버튼만 본다.
                    if (window == target)
                    {
                        AutomationElement page = null;
                        long size = 0;
                        foreach (AutomationElement d in root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document)))
                        {
                            var r = Rect(d.Cached.BoundingRectangle);
                            if ((long)r.Width * r.Height > size) { size = (long)r.Width * r.Height; page = d; }
                        }
                        if (page == null) continue;
                        root = page;
                    }
                    else wanted = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button);
                }
                wanted = new AndCondition(wanted, new PropertyCondition(AutomationElement.IsEnabledProperty, true));
                // 창의 닫기 버튼과 스크롤 화살표는 사용법이 아니므로 뺀다.
                var frames = new List<Rectangle>();
                if (!browser) foreach (AutomationElement f in root.FindAll(TreeScope.Descendants, new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TitleBar), new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ScrollBar))))
                    frames.Add(Rect(f.Cached.BoundingRectangle));
                var here = new List<Found>();
                foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, wanted)) try
                {
                    var item = new Found { Element = e, Control = e.Cached.ControlType.ProgrammaticName.Replace("ControlType.", ""), Name = e.Cached.Name ?? "", Offscreen = e.Cached.IsOffscreen, Password = e.Cached.IsPassword, Box = Rect(e.Cached.BoundingRectangle) };
                    if (item.Box.Width < 3 || item.Box.Height < 3 || item.Offscreen && !browser || frames.Any(f => Center(item.Box, f))) continue;
                    if (item.Control == "ListItem" && (dropdown || Option(e, request)))
                    {
                        if (item.Offscreen) continue;       // 펼치지 않은 선택 상자의 항목
                        item.Control = "Option";
                    }
                    here.Add(item);
                }
                catch (ElementNotAvailableException) { }
                // 표의 줄 안에 있는 링크와 버튼에는 이용자 이름이 들어 있을 수 있다.
                var rows = here.Where(i => i.Control == "DataItem").Select(i => i.Box).ToList();
                foreach (var item in here) item.Row = item.Control != "DataItem" && rows.Any(r => Center(item.Box, r));
                // 선택 상자 안의 화살표와 칸은 선택 상자 하나로 본다.
                var combos = here.Where(i => i.Control == "ComboBox").Select(i => i.Box).ToList();
                found.AddRange(here.Where(i => !((i.Control == "Button" || i.Control == "Edit") && combos.Any(c => Center(i.Box, c)))));
            }
            catch (ElementNotAvailableException) { }     // 읽는 사이에 닫힌 창
            catch (COMException) { }
        }
        // 자리가 모자라면 지금 화면에 보이는 것을 먼저 담는다.
        scanned = found.OrderBy(i => i.Offscreen).Take(200).ToList();
        for (int n = 0; n < scanned.Count; n++)
        {
            var item = scanned[n];
            var line = new Dictionary<string, object> { { "n", n }, { "control", item.Control }, { "name", item.Name.Length > 200 ? item.Name.Substring(0, 200) : item.Name }, { "password", item.Password }, { "row", item.Row }, { "box", Box(item.Box) } };
            object pattern;
            try
            {
            // 칸이 비었는지만 알려 주고 내용은 내보내지 않는다.
            if ((item.Control == "Edit" || item.Control == "ComboBox") && !item.Password && item.Element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern))
            {
                var value = ((ValuePattern)pattern).Current;
                line["filled"] = !string.IsNullOrEmpty(value.Value);
                line["readonly"] = value.IsReadOnly;
            }
            if ((item.Control == "CheckBox" || item.Control == "RadioButton") && item.Element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern)) line["on"] = ((TogglePattern)pattern).Current.ToggleState == ToggleState.On;
            else if (item.Control == "RadioButton" && item.Element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)) line["on"] = ((SelectionItemPattern)pattern).Current.IsSelected;
            }
            catch (Exception) { }       // 상태를 모르는 채로 둔다. 입력칸이면 쓰기 전에 사람에게 묻는다.
            result.Add(line);
        }
        return result;
    }

    static bool Option(AutomationElement e, CacheRequest request)
    {
        var walk = e;
        for (int i = 0; i < 3; i++)
        {
            walk = TreeWalker.RawViewWalker.GetParent(walk, request);
            if (walk == null) return false;
            if (walk.Cached.ControlType == ControlType.ComboBox) return true;
        }
        return false;
    }

    static bool Human() { return unchecked(Environment.TickCount - humanTick) < 900; }

    // 일시정지나 끝내기를 누르면 이미 시작한 동작도 멈춘다.
    static bool Halted() { return paused || !recording; }

    // mark이면 누르지 않고 그 자리를 단계로만 남긴다.
    static string Act(int n, bool mark, bool open)
    {
        if (n < 0 || n >= scanned.Count) return "gone";
        var item = scanned[n];
        bool browser = Browser();
        Rectangle box;
        try
        {
            object scroll;
            if (item.Offscreen && item.Element.TryGetCurrentPattern(ScrollItemPattern.Pattern, out scroll)) { ((ScrollItemPattern)scroll).ScrollIntoView(); Thread.Sleep(450); }
            box = Rect(item.Element.Current.BoundingRectangle);
        }
        catch (ElementNotAvailableException) { return "gone"; }
        if (box.Width < 3 || box.Height < 3) return "gone";
        // 가운데가 다른 것에 덮여 있으면 왼쪽 끝을 눌러 본다.
        foreach (var at in new[] { new Native.POINT { X = box.X + box.Width / 2, Y = box.Y + box.Height / 2 }, new Native.POINT { X = box.X + Math.Min(12, box.Width / 4 + 1), Y = box.Y + box.Height / 2 } })
        {
            if (Halted()) return "stopped";
            if (Human()) return "human";
            if (!Related(RootAt(at), browser)) continue;
            if (!Glide(at)) return Halted() ? "stopped" : "human";
            // 관리자 권한 프로그램이 앞에 있으면 Windows가 커서 이동을 거절한다. 그대로 누르면 엉뚱한 곳이 눌린다.
            if (!Arrived(at)) return Human() ? "human" : "blocked";
            string control = item.Control == "Option" ? "ListItem" : item.Control;
            bool right = false;
            // 크롬은 먼저 직전의 답을 돌려주고 그 자리의 진짜 답을 뒤늦게 준비하므로, 다르면 잠시 뒤 다시 묻는다.
            for (int i = 0; i < 8 && !right; i++)
            {
                Thread.Sleep(i == 0 ? 200 : 150);
                var root = RootAt(at);
                if (!Related(root, browser)) continue;
                var seen = Look(at);
                right = seen != null && seen.Name == item.Name && seen.Control == control;
                // 브라우저가 펼친 선택 목록은 접근성 정보가 없는 별도 창이라 뒤쪽 웹페이지가 대답한다. 이때는 목록에서 읽어 둔 자리를 믿는다.
                if (!right && item.Control == "Option" && browser && root != target) right = seen == null || seen.Control == "Document" || seen.Control == "Pane";
            }
            if (!right) continue;
            if (Human()) return "human";
            if (Halted()) return "stopped";
            if (!Arrived(at)) return "blocked";
            aimed = new Item { Control = control, Name = item.Name, Box = box };
            if (mark) { Down(at, "click"); Up(at); aimed = null; return "ok"; }
            // 왼손잡이용으로 단추를 바꿔 쓰는 PC에서는 반대쪽이 기본 단추다.
            bool swapped = Native.GetSystemMetrics(23) != 0;
            Input.mouse_event(swapped ? 8u : 2u, 0, 0, 0, IntPtr.Zero);
            Thread.Sleep(70);
            Input.mouse_event(swapped ? 16u : 4u, 0, 0, 0, IntPtr.Zero);
            Thread.Sleep(60);
            aimed = null;
            if (open && !browser && item.Control == "ComboBox") Expand(item.Element);     // 브라우저는 누르면 펼쳐지는데도 닫혔다고 답하는 때가 있다.
            return "ok";
        }
        return "covered";
    }

    // 글자도 쓸 수 있는 선택 상자는 가운데를 눌러도 펼쳐지지 않는다.
    static void Expand(AutomationElement combo)
    {
        try
        {
            Thread.Sleep(350);
            object pattern;
            if (combo.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out pattern) && ((ExpandCollapsePattern)pattern).Current.ExpandCollapseState == ExpandCollapseState.Collapsed) ((ExpandCollapsePattern)pattern).Expand();
        }
        catch { }   // 펼치지 못하면 다음 차례에 AI나 사람이 다시 한다.
    }

    static bool Arrived(Native.POINT at)
    {
        Native.POINT now;
        return Native.GetCursorPos(out now) && Math.Abs(now.X - at.X) <= 2 && Math.Abs(now.Y - at.Y) <= 2;
    }

    // 보는 사람이 따라올 수 있게 커서를 부드럽게 옮긴다. 그사이 사람이 마우스를 움직이면 멈춘다.
    static bool Glide(Native.POINT to)
    {
        Native.POINT from;
        if (!Native.GetCursorPos(out from)) from = to;
        for (int i = 1; i <= 24; i++)
        {
            double t = i / 24.0, ease = t * t * (3 - 2 * t);
            Input.SetCursorPos((int)Math.Round(from.X + (to.X - from.X) * ease), (int)Math.Round(from.Y + (to.Y - from.Y) * ease));
            Thread.Sleep(16);
            if (Human() || Halted()) return false;
        }
        return true;
    }

    // 방금 누른 칸에 초점이 있을 때만 쓴다. 누른 뒤 다른 칸이나 검색 창으로 초점이 옮겨 가는 화면이 있다.
    static string Focused(Found item)
    {
        try
        {
            var focus = AutomationElement.FocusedElement;
            if (focus == null) return "gone";
            var info = focus.Current;
            if (info.IsPassword) return "password";
            if (info.ControlType != ControlType.Edit && info.ControlType != ControlType.ComboBox && info.ControlType != ControlType.Spinner) return "gone";
            return Automation.Compare(focus, item.Element) || Center(Rect(info.BoundingRectangle), Rect(item.Element.Current.BoundingRectangle)) ? "ok" : "gone";
        }
        catch (Exception) { return "gone"; }
    }

    static string Type(int n, string text, bool replace)
    {
        if (n < 0 || n >= scanned.Count) return "gone";
        var item = scanned[n];
        bool browser = Browser();
        if (!Related(Native.GetAncestor(Native.GetForegroundWindow(), 2), browser)) return "covered";
        string state = "gone";
        for (int i = 0; i < 5 && state == "gone"; i++) { if (i > 0) Thread.Sleep(150); state = Focused(item); }
        if (state != "ok") return state;
        if (Halted()) return "stopped";
        if (replace)
        {
            Input.Key(0x11, 0, 0); Input.Key(0x41, 0, 0); Input.Key(0x41, 0, 2); Input.Key(0x11, 0, 2);
            Thread.Sleep(80);
        }
        int count = 0;
        foreach (char c in text)
        {
            if (char.IsControl(c)) continue;        // 줄바꿈은 저장 단추처럼 동작할 수 있다.
            if (Halted()) return "stopped";
            if (Human()) return "human";
            if (!Related(Native.GetAncestor(Native.GetForegroundWindow(), 2), browser)) return "covered";
            if (++count % 6 == 0 && (state = Focused(item)) != "ok") return "moved";
            Input.Key(0, c, 4); Input.Key(0, c, 6);
            Thread.Sleep(35);
        }
        return "ok";
    }
}
