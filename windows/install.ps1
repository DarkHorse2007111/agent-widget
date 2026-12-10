# Agent 额度小组件 · Windows 安装脚本
# 用 Windows 自带的 .NET Framework 编译器编译，不需要装任何东西。
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}

$src = Join-Path $PSScriptRoot 'AgentWidget.cs'
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
if (-not (Test-Path (Join-Path $fw 'csc.exe'))) { $fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319' }
$csc = Join-Path $fw 'csc.exe'
if (-not (Test-Path $csc)) {
    Write-Host '没有找到 .NET Framework 4 的编译器（csc.exe）。' -ForegroundColor Red
    Write-Host 'Windows 10 / 11 一般都自带。请在“启用或关闭 Windows 功能”里打开 .NET Framework 4.8 后重试。'
    exit 1
}

$dest = Join-Path $env:LOCALAPPDATA 'AgentWidget'
$exe = Join-Path $dest 'AgentWidget.exe'
New-Item -ItemType Directory -Force -Path $dest | Out-Null

Write-Host '1/3 编译小组件…'
Get-Process -Name AgentWidget -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 600
& $csc /nologo /target:winexe /optimize+ /codepage:65001 "/out:$exe" `
    /reference:System.Management.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
    $src
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host '编译失败。请把上面的报错截图发到 GitHub Issues。' -ForegroundColor Red
    exit 1
}

Write-Host '2/3 设置开机启动…'
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Set-ItemProperty -Path $run -Name 'AgentWidget' -Value ('"' + $exe + '"')

Write-Host '3/3 启动小组件…'
Start-Process -FilePath $exe

Write-Host ''
Write-Host '安装完成。桌面右上角会出现小组件：按住可以拖动，右键可以刷新或退出。' -ForegroundColor Green
Write-Host '没装任何 agent、只想看效果：双击“演示数据.bat”。'
Write-Host '圆环一直显示“—”的话，双击文件夹里的“排查问题.bat”，把弹出的日志发到 GitHub Issues。'
