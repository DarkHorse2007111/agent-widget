# Agent 额度小组件 · Windows 卸载脚本
$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}

Get-Process -Name AgentWidget | Stop-Process -Force
Start-Sleep -Milliseconds 600
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'AgentWidget'
Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA 'AgentWidget')
Remove-Item -Recurse -Force (Join-Path $env:USERPROFILE '.agent-widget')

Write-Host '已卸载：删除了小组件、开机启动项和 .agent-widget 数据文件夹。' -ForegroundColor Green
Write-Host '（iCloud 云盘里的 AgentWidget 文件夹没有动，iPhone 小组件不需要的话可以自己删掉。）'
