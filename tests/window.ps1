# 시험용 데스크톱 창. 누를 곳의 화면 좌표를 JSON으로 알려 준다. 사용 중인 창의 초점을 빼앗지 않는다.
param([int]$X = 2400, [int]$Y = 300, [switch]$Active, [switch]$Front, [switch]$Minimized, [string]$Title = '이용자 관리 (시험용)')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Windows.Forms; using System.Runtime.InteropServices;
public class QuietForm : Form {
  public static int Style = 0x08000008;
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= Style; return p; } }
}
public static class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
'@
[void][Dpi]::SetProcessDPIAware()
# 관리자 권한 프로그램이 앞에 있으면 Windows가 커서 이동을 막으므로, 실제로 누르는 검사는 창을 앞으로 가져온다.
if ($Front) { $Active = $true }
if ($Active) { [QuietForm]::Style = 8 }     # 눌렀을 때 앞으로 나와야 글자를 입력할 수 있다.
$form = New-Object QuietForm
$form.Text = $Title; $form.StartPosition = 'Manual'; $form.Location = "$X,$Y"; $form.ClientSize = '620,420'; $form.Font = New-Object Drawing.Font('맑은 고딕', 10)
function Add($type, $text, $x, $y, $w, $h, $name) { $c = New-Object "Windows.Forms.$type"; $c.Text = $text; $c.SetBounds($x, $y, $w, $h); if ($name) { $c.AccessibleName = $name }; $form.Controls.Add($c); $c }
$parts = [ordered]@{}
[void](Add 'Label' '이름' 20 24 60 24)
$parts.name = Add 'TextBox' '' 90 20 200 28 '이름'
[void](Add 'Label' '비밀번호' 20 64 70 24)
$parts.password = Add 'TextBox' '' 90 60 200 28 '비밀번호'; $parts.password.UseSystemPasswordChar = $true
$parts.agree = Add 'CheckBox' '개인정보 동의' 90 100 200 28
$parts.kind = Add 'ComboBox' '' 90 140 200 28 '이용 구분'; [void]$parts.kind.Items.AddRange(@('재가', '방문'))
$parts.list = Add 'ListBox' '' 330 20 260 200 '이용자 목록'; [void]$parts.list.Items.AddRange(@('홍길동 010-1234-5678', '김철수'))
$parts.scroll = Add 'VScrollBar' '' 594 20 20 200
$parts.zoom = Add 'TrackBar' '' 330 240 260 40 '글자 크기'
$parts.save = Add 'Button' '저장(&S)' 90 200 100 36
$parts.save.Add_Click({ $form.Text = "저장됨: $($parts.name.Text) / $($parts.kind.Text) / $($parts.agree.Checked)" })
$parts.remove = Add 'Button' '삭제' 200 200 100 36
$menu = New-Object Windows.Forms.ContextMenuStrip; [void]$menu.Items.Add('상세 보기'); [void]$menu.Items.Add('인쇄'); $parts.list.ContextMenuStrip = $menu
$form.Add_Shown({
  if ($Front) { $form.Activate() }
  $out = [ordered]@{ hwnd = $form.Handle.ToInt64(); pid = $PID }
  foreach ($k in $parts.Keys) { $c = $parts[$k]; $r = $c.RectangleToScreen($c.ClientRectangle); $out[$k] = @{ x = $r.X + 12; y = $r.Y + [Math]::Min(12, [int]($r.Height / 2)); w = $r.Width; h = $r.Height } }
  $out.blank = @{ x = $form.PointToScreen('400,350').X; y = $form.PointToScreen('400,350').Y }
  $out.title = @{ x = $form.Left + 200; y = $form.Top + 12 }
  [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress)); [Console]::Out.Flush()
})
if ($Minimized) { $form.WindowState = 'Minimized' }
$timer = New-Object Windows.Forms.Timer; $timer.Interval = 900000; $timer.Add_Tick({ $form.Close() }); $timer.Start()
[Windows.Forms.Application]::Run($form)
