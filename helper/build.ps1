# 화면 기록 도우미를 Windows에 들어 있는 컴파일러로 만든다. 별도 SDK가 필요 없다.
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw '.NET Framework 4.8 is required.' }
$output = Join-Path $PSScriptRoot 'bin'
New-Item -ItemType Directory -Path $output -Force | Out-Null
# 옛 리소스 컴파일러가 한글 경로를 읽지 못하는 일이 있어 임시 폴더에서 만든다.
$work = Join-Path ([IO.Path]::GetTempPath()) ('swallow-manual-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'app.manifest'), (Join-Path $PSScriptRoot 'Recorder.cs'), (Join-Path $PSScriptRoot 'Auto.cs'), (Join-Path $PSScriptRoot 'Windows.cs') -Destination $work
    & $compiler /nologo /target:exe /platform:x64 /optimize+ /utf8output /codepage:65001 "/out:$work\Recorder.exe" "/win32manifest:$work\app.manifest" "/lib:$framework\WPF" /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:WindowsBase.dll /reference:UIAutomationClient.dll /reference:UIAutomationTypes.dll "$work\Recorder.cs" "$work\Auto.cs" "$work\Windows.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    Copy-Item -LiteralPath (Join-Path $work 'Recorder.exe') -Destination $output -Force
}
finally {
    Get-ChildItem -LiteralPath $work -File | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }
    Remove-Item -LiteralPath $work
}
Write-Output "Built: $output\Recorder.exe"
