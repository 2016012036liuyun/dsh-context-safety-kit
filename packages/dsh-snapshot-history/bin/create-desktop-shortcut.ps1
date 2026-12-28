#requires -Version 5.1
<#
Create a desktop shortcut to the standalone snapshot manager.
The default name is the author's shortcut name, "回滚大肥鱼快照".
Use -Name to choose any other name.
#>
param(
  [string]$Name = '回滚大肥鱼快照',
  [string]$Desktop = '',
  [switch]$AllUsers
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($Name)) { throw 'Shortcut name must not be empty.' }
if ($Name -match '[\\/:*?"<>|]') { throw 'Shortcut name contains a character that is not allowed in a Windows filename.' }
if ([string]::IsNullOrWhiteSpace($Desktop)) {
  $Desktop = if ($AllUsers) { [Environment]::GetFolderPath('CommonDesktopDirectory') } else { [Environment]::GetFolderPath('Desktop') }
}
if ([string]::IsNullOrWhiteSpace($Desktop) -or -not (Test-Path -LiteralPath $Desktop -PathType Container)) { throw 'Could not locate the desktop directory.' }
$manager = Join-Path $PSScriptRoot 'snapshot-manager.ps1'
if (-not (Test-Path -LiteralPath $manager -PathType Leaf)) { throw "Snapshot manager not found: $manager" }

$shortcutPath = Join-Path $Desktop ($Name.Trim() + '.lnk')
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$shortcut.Arguments = '-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $manager + '"'
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = '独立快照管理器：创建、查看、回滚 DSH 快照，不依赖 DSH 运行'
$shortcut.Save()
Write-Host "Created shortcut: $shortcutPath"
Write-Host 'Double-click it to open the standalone snapshot manager, even when DSH is not running.'
