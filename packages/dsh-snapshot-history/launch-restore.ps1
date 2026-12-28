#requires -Version 5.1
<#
Detached bridge used by Snapshot history after the user confirms a rollback.

The Host starts this file through a short-lived hidden PowerShell launcher's
Start-Process, so it survives the close step performed by the packaged
snapshot.ps1. The UI has already made the user type ROLLBACK; the Host route
checked that value before starting this bridge. This bridge waits briefly for
the HTTP response to reach the page, then runs the packaged snapshot.ps1
restore with -Unattended and with the exact paths and DSH process identity it
was given. It never looks for a process by display name and never locates the
snapshot script inside the user's snapshot library.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*$')]
  [string]$SnapshotId,
  [string]$SnapshotRoot = '',
  [string]$DshHome = '',
  [string]$DshExe = '',
  [ValidateRange(0, 2147483647)]
  [int]$DshPid = 0,
  [string]$SnapshotScript = '',
  [ValidateRange(0, 15000)]
  [int]$StartDelayMs = 1200
)

$ErrorActionPreference = 'Stop'

# Quote one argv element for a child powershell.exe process. Paths that have
# spaces or embedded quotes remain a single argument; the values are never
# evaluated as PowerShell code.
function ConvertTo-QuotedArgument([string]$Value) {
  if ($null -eq $Value) { return '""' }
  if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
  $result = '"'
  $backslashes = 0
  foreach ($ch in $Value.ToCharArray()) {
    if ($ch -eq [char]'\') { $backslashes++; continue }
    if ($ch -eq [char]'"') {
      $result += ('\' * ($backslashes * 2 + 1)) + '"'
      $backslashes = 0
      continue
    }
    if ($backslashes -gt 0) { $result += ('\' * $backslashes); $backslashes = 0 }
    $result += [string]$ch
  }
  if ($backslashes -gt 0) { $result += ('\' * ($backslashes * 2)) }
  $result += '"'
  return $result
}

try {
  $scriptPath = $SnapshotScript
  if ([string]::IsNullOrWhiteSpace($scriptPath)) { $scriptPath = Join-Path $PSScriptRoot 'bin\snapshot.ps1' }
  if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { exit 2 }

  $root = $SnapshotRoot
  if ([string]::IsNullOrWhiteSpace($root)) {
    $root = $env:DSH_SNAPSHOT_ROOT
    if ([string]::IsNullOrWhiteSpace($root)) {
      $userHome = $env:USERPROFILE
      if ([string]::IsNullOrWhiteSpace($userHome)) { $userHome = [Environment]::GetFolderPath('UserProfile') }
      if ([string]::IsNullOrWhiteSpace($userHome)) { exit 3 }
      $root = Join-Path $userHome '.dsh-snapshots'
    }
  }

  # Let the HTTP response reach the page before snapshot.ps1 closes DSH.
  Start-Sleep -Milliseconds $StartDelayMs

  $argumentList = @(
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', $scriptPath,
    'restore', $SnapshotId,
    '-SnapshotRoot', $root,
    '-Unattended'
  )
  if (-not [string]::IsNullOrWhiteSpace($DshHome)) { $argumentList += @('-DshHome', $DshHome) }
  if (-not [string]::IsNullOrWhiteSpace($DshExe)) { $argumentList += @('-DshExe', $DshExe) }
  if ($DshPid -gt 0) { $argumentList += @('-DshPid', [string]$DshPid) }

  $arguments = ($argumentList | ForEach-Object { ConvertTo-QuotedArgument ([string]$_) }) -join ' '

  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = 'powershell.exe'
  $startInfo.Arguments = $arguments
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden

  $child = [System.Diagnostics.Process]::Start($startInfo)
  if ($null -eq $child) { exit 4 }
  try {
    $child.WaitForExit()
    exit $child.ExitCode
  } finally {
    $child.Dispose()
  }
} catch {
  try { [Console]::Error.WriteLine($_.Exception.Message) } catch {}
  exit 4
}
