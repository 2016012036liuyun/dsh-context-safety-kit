#requires -Version 5.1
<#
DSH snapshot helper (Windows PowerShell 5.1). Usage:
  snapshot.ps1 new -Label "before-something" [-Include "D:\some-folder"]
  snapshot.ps1 list
  snapshot.ps1 show <snapshot-id-or-prefix>
  snapshot.ps1 restore [<snapshot-id-or-prefix>] [-DshPid <pid>] [-DshExe <path>] [-Unattended]

A snapshot contains the DSH home (default %USERPROFILE%\.dsh) and any
explicitly requested -Include directories. DSH_HOME overrides the DSH home.
The snapshot library defaults to %USERPROFILE%\.dsh-snapshots and
DSH_SNAPSHOT_ROOT overrides it. -SnapshotRoot and -DshHome take precedence over
the environment.

Restore replaces the entire DSH home and makes an automatic pre-restore snapshot
first. It stops and reopens only the DSH process tree identified by -DshPid /
-DshExe (or the DSH_EXE environment variable); it never searches for a process
by display name. With neither an owner PID nor an executable, no process is
closed or reopened: use that mode only when DSH is already stopped.

WARNING: snapshots contain your conversations, settings and possibly credentials.
Keep the snapshot library private.
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [ValidateSet('new', 'list', 'show', 'restore', 'help')]
  [string]$Action = 'list',
  [Parameter(Position = 1)]
  [string]$IdOrLabel = '',
  [string]$Label = '',
  [string[]]$Include = @(),
  [string]$SnapshotRoot = '',
  [string]$DshHome = '',
  [string]$DshExe = '',
  [ValidateRange(0, 2147483647)]
  [int]$DshPid = 0,
  [switch]$Unattended
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$script:TargetProcessIds = @()
$script:RestartExe = ''
$script:DshWasRunning = $false

function ConvertTo-ComparablePath([string]$Path) {
  $full = [IO.Path]::GetFullPath($Path)
  if ($full.Length -gt 3) { $full = $full.TrimEnd([char[]]@('\', '/')) }
  return $full.ToLowerInvariant()
}

function ConvertTo-AbsolutePath([string]$Value, [string]$Description) {
  if ([string]::IsNullOrWhiteSpace($Value)) { throw ("{0} is empty." -f $Description) }
  $expanded = [Environment]::ExpandEnvironmentVariables($Value.Trim())
  if ($expanded -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)') {
    throw ("{0} must be an absolute path: {1}" -f $Description, $Value)
  }
  try {
    $full = [IO.Path]::GetFullPath($expanded)
  } catch {
    throw ("{0} is not a valid path: {1}" -f $Description, $Value)
  }
  if ($full.Length -gt 3) { $full = $full.TrimEnd([char[]]@('\', '/')) }
  return $full
}

function Resolve-ConfiguredPath([string]$Value, [string]$EnvironmentValue, [string]$DefaultPath, [string]$Description) {
  $candidate = $Value
  if ([string]::IsNullOrWhiteSpace($candidate)) { $candidate = $EnvironmentValue }
  if ([string]::IsNullOrWhiteSpace($candidate)) { $candidate = $DefaultPath }
  if ([string]::IsNullOrWhiteSpace($candidate)) { return '' }
  return ConvertTo-AbsolutePath $candidate $Description
}

function Test-IsFilesystemRoot([string]$Path) {
  $rootPath = [IO.Path]::GetPathRoot($Path)
  if ([string]::IsNullOrWhiteSpace($rootPath)) { return $true }
  return ((ConvertTo-ComparablePath $Path) -eq (ConvertTo-ComparablePath $rootPath))
}

# True when Child is Parent itself or lives somewhere beneath Parent. Comparison
# uses normalized absolute paths and a separator boundary, so names such as
# ".dsh-backup" are not mistaken for ".dsh".
function Test-PathWithinOrEqual([string]$Child, [string]$Parent) {
  $childCmp = ConvertTo-ComparablePath $Child
  $parentCmp = ConvertTo-ComparablePath $Parent
  if ($childCmp -eq $parentCmp) { return $true }
  if (-not $parentCmp.EndsWith('\')) { $parentCmp = $parentCmp + '\' }
  return $childCmp.StartsWith($parentCmp, [System.StringComparison]::Ordinal)
}

function Assert-SafeDataLocations {
  if ([string]::IsNullOrWhiteSpace($script:DshHome)) {
    throw 'Cannot resolve the DSH home. Set DSH_HOME or USERPROFILE, or pass -DshHome.'
  }
  if ([string]::IsNullOrWhiteSpace($script:SnapRoot)) {
    throw 'Cannot resolve the snapshot root. Set DSH_SNAPSHOT_ROOT or USERPROFILE, or pass -SnapshotRoot.'
  }
  if (Test-IsFilesystemRoot $script:DshHome) { throw ("Refusing to use a drive or share root as the DSH home: {0}" -f $script:DshHome) }
  if (Test-IsFilesystemRoot $script:SnapRoot) { throw ("Refusing to use a drive or share root as the snapshot root: {0}" -f $script:SnapRoot) }
  if (Test-PathWithinOrEqual $script:UserHome $script:DshHome) {
    throw ("Refusing a DSH home that is the user profile or one of its parents: {0}" -f $script:DshHome)
  }
  if ((ConvertTo-ComparablePath $script:SnapRoot) -eq (ConvertTo-ComparablePath $script:UserHome)) {
    throw ("Refusing to use the user profile itself as the snapshot root: {0}" -f $script:SnapRoot)
  }
  if (-not [string]::IsNullOrWhiteSpace($env:SystemRoot)) {
    if (Test-PathWithinOrEqual $script:DshHome $env:SystemRoot) {
      throw ("Refusing a DSH home inside the Windows directory: {0}" -f $script:DshHome)
    }
    if (Test-PathWithinOrEqual $script:SnapRoot $env:SystemRoot) {
      throw ("Refusing a snapshot root inside the Windows directory: {0}" -f $script:SnapRoot)
    }
  }
  if (Test-PathWithinOrEqual $script:DshHome $script:SnapRoot) {
    throw ("Refusing overlapping paths: the DSH home must not be the snapshot root or inside it. DSH home: {0}; snapshot root: {1}" -f $script:DshHome, $script:SnapRoot)
  }
  if (Test-PathWithinOrEqual $script:SnapRoot $script:DshHome) {
    throw ("Refusing overlapping paths: the snapshot root must not be inside the DSH home. DSH home: {0}; snapshot root: {1}" -f $script:DshHome, $script:SnapRoot)
  }
}

# Validate a directory that the user explicitly wants to back up in addition to
# the DSH home. Restore mirrors these paths, so broad or overlapping paths are
# refused both when creating and when reading a manifest.
function Get-SafeIncludePath([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { throw 'Refusing an empty include path.' }
  $full = ConvertTo-AbsolutePath $Path 'Include path'
  if (Test-IsFilesystemRoot $full) { throw ("Refusing a drive or share root as an include path: {0}" -f $full) }
  if ((ConvertTo-ComparablePath $full) -eq (ConvertTo-ComparablePath $script:UserHome)) {
    throw ("Refusing the user profile itself as an include path: {0}" -f $full)
  }
  if (Test-PathWithinOrEqual $script:UserHome $full) { throw ("Refusing an include path that contains the user profile: {0}" -f $full) }
  if (Test-PathWithinOrEqual $script:DshHome $full) { throw ("Refusing an include path that contains the DSH home: {0}" -f $full) }
  if (Test-PathWithinOrEqual $script:SnapRoot $full) { throw ("Refusing an include path that contains the snapshot root: {0}" -f $full) }
  if (Test-PathWithinOrEqual $full $script:DshHome) { throw ("Refusing an include path inside the DSH home: {0}" -f $full) }
  if (Test-PathWithinOrEqual $full $script:SnapRoot) { throw ("Refusing an include path inside the snapshot root: {0}" -f $full) }
  $protected = @($env:SystemRoot, $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramData)
  foreach ($guard in $protected) {
    if (-not [string]::IsNullOrWhiteSpace($guard) -and (Test-PathWithinOrEqual $full $guard)) {
      throw ("Refusing an include path inside a Windows system directory: {0}" -f $full)
    }
  }
  return $full
}

function Get-OptionalProperty($Object, [string]$Name) {
  if ($null -eq $Object) { return $null }
  $property = $Object.PSObject.Properties[$Name]
  if ($null -eq $property) { return $null }
  return $property.Value
}

# Resolve the current user's profile. Windows normally provides USERPROFILE;
# the shell folder API is a fallback when the variable is absent.
$script:UserHome = $env:USERPROFILE
if ([string]::IsNullOrWhiteSpace($script:UserHome)) {
  $script:UserHome = [Environment]::GetFolderPath('UserProfile')
}
if ([string]::IsNullOrWhiteSpace($script:UserHome)) {
  throw 'Cannot resolve the current user profile. Set USERPROFILE, DSH_HOME and DSH_SNAPSHOT_ROOT explicitly.'
}
$script:UserHome = ConvertTo-AbsolutePath $script:UserHome 'User profile'

# Resolution order: explicit argument, environment variable, profile default.
$script:DshHome = Resolve-ConfiguredPath $DshHome $env:DSH_HOME (Join-Path $script:UserHome '.dsh') 'DSH home'
$script:SnapRoot = Resolve-ConfiguredPath $SnapshotRoot $env:DSH_SNAPSHOT_ROOT (Join-Path $script:UserHome '.dsh-snapshots') 'Snapshot root'

$script:DshOwnerPid = [int]$DshPid
$script:DshExePath = ''
$requestedExe = $DshExe
if ([string]::IsNullOrWhiteSpace($requestedExe)) { $requestedExe = $env:DSH_EXE }
if (-not [string]::IsNullOrWhiteSpace($requestedExe)) {
  $script:DshExePath = ConvertTo-AbsolutePath $requestedExe 'DSH executable'
}

function Write-JsonFile([string]$Path, $Object) {
  $json = $Object | ConvertTo-Json -Depth 8
  [System.IO.File]::WriteAllText($Path, $json + [Environment]::NewLine, $Utf8NoBom)
}

function Read-Manifest([string]$Dir) {
  $p = Join-Path $Dir 'manifest.json'
  if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return $null }
  try { return (Get-Content -Raw -Encoding UTF8 -LiteralPath $p | ConvertFrom-Json) } catch { return $null }
}

function Get-DshRuntimeVersion([string]$ExePath) {
  if ([string]::IsNullOrWhiteSpace($ExePath) -or -not (Test-Path -LiteralPath $ExePath -PathType Leaf)) { return '' }
  try {
    $info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($ExePath)
    foreach ($candidate in @($info.FileVersion, $info.ProductVersion)) {
      if (-not [string]::IsNullOrWhiteSpace($candidate)) { return $candidate.Trim() }
    }
  } catch {}
  return ''
}

function ConvertTo-DshVersionKey([string]$Text) {
  if ([string]::IsNullOrWhiteSpace($Text)) { return $null }
  if ($Text -match '(\d+)\.(\d+)') {
    return [pscustomobject]@{ Major = [int]$Matches[1]; Minor = [int]$Matches[2] }
  }
  return $null
}

function Get-StorageUnitVersion([string]$File) {
  try {
    if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { return $null }
    $json = Get-Content -Raw -Encoding UTF8 -LiteralPath $File | ConvertFrom-Json
    $unit = Get-OptionalProperty $json 'unit'
    $version = Get-OptionalProperty $unit 'version'
    if ($null -eq $version) { return $null }
    return [int]$version
  } catch { return $null }
}

function Get-SnapshotDirs {
  $items = @()
  if (Test-Path -LiteralPath $script:SnapRoot -PathType Container) {
    $items = @(Get-ChildItem -LiteralPath $script:SnapRoot -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -notin @('bin', 'logs') -and (Test-Path -LiteralPath (Join-Path $_.FullName 'manifest.json') -PathType Leaf) } |
      Sort-Object Name -Descending)
  }
  return $items
}

function Resolve-SnapshotDir([string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value)) { throw 'A snapshot id or prefix is required.' }
  if ($Value -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw ("Snapshot id contains unsupported characters: {0}" -f $Value) }
  $dirs = @(Get-SnapshotDirs | Where-Object { $_.Name -match '^[A-Za-z0-9][A-Za-z0-9._-]*$' })
  $exact = @($dirs | Where-Object { $_.Name -eq $Value })
  if ($exact.Count -eq 1) { return $exact[0].FullName }
  if ($exact.Count -gt 1) { throw "Snapshot id is ambiguous: $Value" }
  $prefix = @($dirs | Where-Object { $_.Name.StartsWith($Value, [System.StringComparison]::OrdinalIgnoreCase) })
  if ($prefix.Count -eq 1) { return $prefix[0].FullName }
  if ($prefix.Count -eq 0) { throw "Snapshot not found: $Value" }
  throw "Snapshot id prefix is ambiguous: $Value"
}

function Copy-WithRobocopy([string]$From, [string]$To, [bool]$Mirror) {
  if ([string]::IsNullOrWhiteSpace($From) -or [string]::IsNullOrWhiteSpace($To)) { throw 'Robocopy source and destination are required.' }
  if (-not (Test-Path -LiteralPath $From -PathType Container)) { throw "Backup source missing or not a directory: $From" }
  if ((Test-Path -LiteralPath $To) -and -not (Test-Path -LiteralPath $To -PathType Container)) { throw "Backup destination is not a directory: $To" }
  $roboArgs = @($From, $To)
  if ($Mirror) { $roboArgs += '/MIR' } else { $roboArgs += '/E' }
  $roboArgs += @('/COPY:DAT', '/DCOPY:DAT', '/R:4', '/W:1', '/XJ', '/NP', '/NDL', '/NFL', '/NJH')
  $null = & robocopy.exe @roboArgs 2>&1
  $code = $LASTEXITCODE
  if ($code -ge 8) { throw "robocopy failed ($code): $From -> $To" }
}

function Get-TreeSize([string]$Directory) {
  $files = 0
  $bytes = [long]0
  foreach ($item in @(Get-ChildItem -Force -LiteralPath $Directory -Recurse -File -ErrorAction SilentlyContinue)) {
    $files++
    $bytes += [long]$item.Length
  }
  return [pscustomobject]@{ Files = $files; Bytes = $bytes }
}

function New-Snapshot([string]$LabelText, [string[]]$IncludePaths) {
  if (-not (Test-Path -LiteralPath $script:DshHome -PathType Container)) { throw "DSH home not found or not a directory: $($script:DshHome)" }
  if ([string]::IsNullOrWhiteSpace($LabelText)) { $LabelText = 'manual' }
  $safe = ($LabelText -replace '[^A-Za-z0-9_-]+', '-').Trim('-')
  if ([string]::IsNullOrWhiteSpace($safe)) { $safe = 'snapshot' }
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $id = "$stamp-$safe"
  $n = 2
  while (Test-Path -LiteralPath (Join-Path $script:SnapRoot $id)) { $id = "$stamp-$safe-$n"; $n++ }

  # Validate every requested include before creating the snapshot directory or
  # copying anything. There is no machine-specific default include list.
  $paths = @()
  $seenPaths = @{}
  foreach ($raw in @($IncludePaths)) {
    if ([string]::IsNullOrWhiteSpace($raw)) { continue }
    $full = Get-SafeIncludePath ([string]$raw)
    if ((Test-Path -LiteralPath $full) -and -not (Test-Path -LiteralPath $full -PathType Container)) {
      throw "Include path is not a directory: $full"
    }
    $key = ConvertTo-ComparablePath $full
    if ($seenPaths.ContainsKey($key)) { continue }
    $seenPaths[$key] = $true
    $paths += $full
  }

  if (-not (Test-Path -LiteralPath $script:SnapRoot -PathType Container)) {
    New-Item -ItemType Directory -Path $script:SnapRoot -Force | Out-Null
  }
  $dest = Join-Path $script:SnapRoot $id
  $dshBackup = Join-Path $dest 'dsh'
  New-Item -ItemType Directory -Path $dest -Force | Out-Null

  Copy-WithRobocopy $script:DshHome $dshBackup $false
  $dshSize = Get-TreeSize $dshBackup

  $includes = @()
  $idx = 0
  foreach ($full in $paths) {
    $exists = Test-Path -LiteralPath $full
    $backupName = $null
    $files = 0
    $bytes = [long]0
    if ($exists) {
      $backupName = "external-$idx"
      $b = Join-Path $dest $backupName
      Copy-WithRobocopy $full $b $false
      $size = Get-TreeSize $b
      $files = [int]$size.Files
      $bytes = [long]$size.Bytes
    }
    $includes += [pscustomobject]@{
      path = $full
      existed = [bool]$exists
      backup = $backupName
      files = $files
      bytes = $bytes
    }
    $idx++
  }

  $manifest = [pscustomobject]@{
    formatVersion = 1
    id = $id
    createdAt = (Get-Date).ToString('o')
    label = $LabelText
    kind = 'snapshot'
    dshHome = $script:DshHome
    dshFiles = [int]$dshSize.Files
    dshBytes = [long]$dshSize.Bytes
    includes = @($includes)
  }
  $runtimeVersion = Get-DshRuntimeVersion $script:DshExePath
  $workspaceVersion = Get-StorageUnitVersion (Join-Path $dshBackup 'storages\workspace.json')
  $scheduleVersion = Get-StorageUnitVersion (Join-Path $dshBackup 'storages\schedule.json')
  if (-not [string]::IsNullOrWhiteSpace($runtimeVersion) -or $null -ne $workspaceVersion -or $null -ne $scheduleVersion) {
    $runtime = [pscustomobject]@{
      dshVersion = $runtimeVersion
      workspaceStorageVersion = $workspaceVersion
      scheduleStorageVersion = $scheduleVersion
    }
    $manifest | Add-Member -NotePropertyName runtime -NotePropertyValue $runtime
  }
  Write-JsonFile (Join-Path $dest 'manifest.json') $manifest
  return $id
}

function Show-List {
  $dirs = @(Get-SnapshotDirs)
  if ($dirs.Count -eq 0) { Write-Host 'No snapshots.'; return }
  Write-Host ("Snapshot root: " + $script:SnapRoot)
  $rows = foreach ($d in $dirs) {
    $m = Read-Manifest $d.FullName
    if ($null -eq $m) { continue }
    $total = [long](Get-OptionalProperty $m 'dshBytes')
    $extra = 0
    $includes = Get-OptionalProperty $m 'includes'
    if ($null -ne $includes) {
      foreach ($x in @($includes)) {
        if ([bool](Get-OptionalProperty $x 'existed')) {
          $total += [long](Get-OptionalProperty $x 'bytes')
          $extra++
        }
      }
    }
    [pscustomobject]@{
      id = (Get-OptionalProperty $m 'id')
      created = ([datetime](Get-OptionalProperty $m 'createdAt')).ToString('yyyy-MM-dd HH:mm:ss')
      label = (Get-OptionalProperty $m 'label')
      sizeMB = [math]::Round($total / 1MB, 0)
      extras = $extra
    }
  }
  $rows | Format-Table -AutoSize | Out-String | Write-Host
}

function Show-One([string]$Value) {
  $dir = Resolve-SnapshotDir $Value
  $m = Read-Manifest $dir
  if ($null -eq $m) { throw "Snapshot manifest is missing or invalid: $dir" }
  Write-Host ("Snapshot: " + (Get-OptionalProperty $m 'id'))
  Write-Host ("Created:  " + (Get-OptionalProperty $m 'createdAt'))
  Write-Host ("Label:    " + (Get-OptionalProperty $m 'label'))
  Write-Host ("DSH home: " + (Get-OptionalProperty $m 'dshHome'))
  Write-Host ("DSH:      " + (Get-OptionalProperty $m 'dshFiles') + " files, " + [math]::Round([double](Get-OptionalProperty $m 'dshBytes') / 1MB, 1) + " MB")
  $includes = Get-OptionalProperty $m 'includes'
  if ($null -ne $includes) {
    foreach ($x in @($includes)) {
      Write-Host ("Include:  " + (Get-OptionalProperty $x 'path') + "  existed=" + (Get-OptionalProperty $x 'existed') + "  files=" + (Get-OptionalProperty $x 'files'))
    }
  }
}

function Get-ProcessExecutablePath($Process) {
  $path = [string]$Process.ExecutablePath
  if ([string]::IsNullOrWhiteSpace($path)) { return '' }
  try { return [IO.Path]::GetFullPath($path) } catch { return '' }
}

function Get-ProcessSnapshot {
  $byId = @{}
  foreach ($item in @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)) {
    $byId[[int]$item.ProcessId] = $item
  }
  return $byId
}

# Identify the DSH processes that belong to this instance.
#
# With an owner PID (the Host always supplies its own PID), walk up through
# ancestors that run the same executable to find this DSH instance's root, then
# select only same-executable descendants of that root. This avoids stopping a
# second DSH installation or another profile served by a different process tree.
# Without an owner PID, only an explicitly supplied executable is matched.
function Resolve-DshProcessTargets {
  $script:TargetProcessIds = @()
  $script:RestartExe = ''
  $script:DshWasRunning = $false
  $ownerPid = [int]$script:DshOwnerPid
  $expectedExe = $script:DshExePath
  if ($ownerPid -le 0 -and [string]::IsNullOrWhiteSpace($expectedExe)) { return }

  $byId = Get-ProcessSnapshot
  if ($ownerPid -le 0) {
    $matchingIds = @()
    foreach ($candidate in @($byId.Values)) {
      $candidateExe = Get-ProcessExecutablePath $candidate
      if ([string]::IsNullOrWhiteSpace($candidateExe)) { continue }
      if ((ConvertTo-ComparablePath $candidateExe) -eq (ConvertTo-ComparablePath $expectedExe)) {
        $matchingIds += [int]$candidate.ProcessId
      }
    }
    if ($matchingIds.Count -gt 0) {
      $script:TargetProcessIds = $matchingIds
      $script:RestartExe = $expectedExe
      $script:DshWasRunning = $true
    }
    return
  }

  if (-not $byId.ContainsKey($ownerPid)) {
    throw "The DSH owner process (PID $ownerPid) is no longer running. Nothing was closed or restored."
  }
  $ownerProcess = $byId[$ownerPid]
  $ownerExe = Get-ProcessExecutablePath $ownerProcess
  if ([string]::IsNullOrWhiteSpace($ownerExe)) {
    throw "Cannot read the executable path of the DSH owner process (PID $ownerPid). Nothing was closed or restored."
  }
  if (-not [string]::IsNullOrWhiteSpace($expectedExe)) {
    if ((ConvertTo-ComparablePath $ownerExe) -ne (ConvertTo-ComparablePath $expectedExe)) {
      throw "PID $ownerPid runs '$ownerExe', not the expected DSH executable '$expectedExe'. Nothing was closed or restored."
    }
  }

  $root = $ownerProcess
  $seenAncestors = @{}
  while ($true) {
    $currentId = [int]$root.ProcessId
    $seenAncestors[$currentId] = $true
    $parentId = [int]$root.ParentProcessId
    if ($parentId -le 0 -or $parentId -eq $currentId) { break }
    if ($seenAncestors.ContainsKey($parentId)) { break }
    if (-not $byId.ContainsKey($parentId)) { break }
    $parent = $byId[$parentId]
    $parentExe = Get-ProcessExecutablePath $parent
    if ([string]::IsNullOrWhiteSpace($parentExe)) { break }
    if ((ConvertTo-ComparablePath $parentExe) -ne (ConvertTo-ComparablePath $ownerExe)) { break }
    $root = $parent
  }
  $rootExe = Get-ProcessExecutablePath $root
  if ([string]::IsNullOrWhiteSpace($rootExe)) {
    throw "Cannot verify the executable of the DSH process tree rooted at PID $([int]$root.ProcessId). Nothing was closed or restored."
  }

  $children = @{}
  foreach ($candidate in @($byId.Values)) {
    $parentId = [int]$candidate.ParentProcessId
    if (-not $children.ContainsKey($parentId)) { $children[$parentId] = New-Object System.Collections.ArrayList }
    [void]$children[$parentId].Add($candidate)
  }

  $queue = New-Object System.Collections.Queue
  $queue.Enqueue($root)
  $visited = @{}
  $targetIds = @()
  while ($queue.Count -gt 0) {
    $current = $queue.Dequeue()
    $currentId = [int]$current.ProcessId
    if ($visited.ContainsKey($currentId)) { continue }
    $visited[$currentId] = $true
    $currentExe = Get-ProcessExecutablePath $current
    if ([string]::IsNullOrWhiteSpace($currentExe)) { continue }
    if ((ConvertTo-ComparablePath $currentExe) -ne (ConvertTo-ComparablePath $rootExe)) { continue }
    $targetIds += $currentId
    if ($children.ContainsKey($currentId)) {
      foreach ($child in $children[$currentId]) { $queue.Enqueue($child) }
    }
  }
  if ($targetIds.Count -eq 0) {
    throw "No DSH process in the verified tree could be identified. Nothing was closed or restored."
  }
  $script:TargetProcessIds = $targetIds
  $script:RestartExe = $rootExe
  $script:DshWasRunning = $true
}

function Stop-DshTargets {
  if ($script:TargetProcessIds.Count -eq 0) { return }
  Write-Host ("Closing the verified DSH process tree (PID: " + ($script:TargetProcessIds -join ', ') + ") ...")
  foreach ($processId in $script:TargetProcessIds) {
    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
  }
  $deadline = (Get-Date).AddSeconds(15)
  do {
    Start-Sleep -Milliseconds 300
    $alive = @($script:TargetProcessIds | Where-Object { $null -ne (Get-Process -Id $_ -ErrorAction SilentlyContinue) })
  } while ($alive.Count -gt 0 -and (Get-Date) -lt $deadline)
  if ($alive.Count -gt 0) {
    throw ("Could not close DSH process(es): " + ($alive -join ', ') + ". Close DSH from the tray and run again.")
  }
}

function Restore-Snapshot([string]$Value) {
  $dir = Resolve-SnapshotDir $Value
  $leaf = Split-Path -Leaf $dir
  $m = Read-Manifest $dir
  if ($null -eq $m) { throw "Snapshot manifest is missing or invalid: $dir" }

  $formatVersion = Get-OptionalProperty $m 'formatVersion'
  if ($null -eq $formatVersion -or [int]$formatVersion -ne 1) { throw "Unsupported or missing snapshot manifest formatVersion in $dir" }
  $manifestId = [string](Get-OptionalProperty $m 'id')
  if ($manifestId -cne $leaf) { throw "Manifest id '$manifestId' does not match snapshot directory '$leaf'. Refusing to restore." }

  $dshBackup = Join-Path $dir 'dsh'
  if (-not (Test-Path -LiteralPath $dshBackup -PathType Container)) { throw "Snapshot payload missing: $dshBackup" }

  # Newer DSH storage schemas are not readable by older releases. Refuse a
  # cross-version downgrade before prompting, stopping DSH or touching data.
  # Legacy snapshots have no runtime record, so also inspect workspace schema.
  $runtimeRecord = Get-OptionalProperty $m 'runtime'
  $snapshotDshVersion = [string](Get-OptionalProperty $runtimeRecord 'dshVersion')
  $snapshotWorkspaceVersion = Get-StorageUnitVersion (Join-Path $dshBackup 'storages\workspace.json')
  $currentDshVersion = Get-DshRuntimeVersion $script:DshExePath
  $snapshotKey = ConvertTo-DshVersionKey $snapshotDshVersion
  $currentKey = ConvertTo-DshVersionKey $currentDshVersion
  $needsVersionCheck = ($null -ne $snapshotKey) -or ($null -ne $snapshotWorkspaceVersion -and $snapshotWorkspaceVersion -ge 3)
  if ($needsVersionCheck -and $null -eq $currentKey) {
    throw "Refusing to restore: this snapshot needs a verified DSH runtime version, but the current executable could not be identified. Pass -DshExe pointing at the installed DSH executable."
  }
  if ($null -ne $snapshotKey -and $null -ne $currentKey -and (
      $snapshotKey.Major -gt $currentKey.Major -or
      ($snapshotKey.Major -eq $currentKey.Major -and $snapshotKey.Minor -gt $currentKey.Minor))) {
    throw "Refusing to downgrade DSH data: snapshot runtime is $snapshotDshVersion, current DSH is $currentDshVersion. Install the matching or newer DSH before restoring."
  }
  if ($null -ne $snapshotWorkspaceVersion -and $snapshotWorkspaceVersion -ge 3 -and $null -ne $currentKey -and
      $currentKey.Major -eq 0 -and $currentKey.Minor -lt 4) {
    throw "Refusing to restore: snapshot uses workspace storage v$snapshotWorkspaceVersion, which DSH $currentDshVersion cannot read. Install DSH 0.4 or newer before restoring."
  }

  # A snapshot records the DSH home it came from. Refuse to write it into a
  # different home, which would mix profiles or hit an unintended path.
  $recordedHome = [string](Get-OptionalProperty $m 'dshHome')
  if (-not [string]::IsNullOrWhiteSpace($recordedHome)) {
    $recordedFull = ConvertTo-AbsolutePath $recordedHome 'Manifest dshHome'
    if ((ConvertTo-ComparablePath $recordedFull) -ne (ConvertTo-ComparablePath $script:DshHome)) {
      throw "Refusing to restore: this snapshot was taken from DSH home '$recordedHome', but the configured DSH home is '$($script:DshHome)'. Set DSH_HOME or -DshHome to the source home if that is intentional."
    }
  }

  # Validate every include and its backup reference before prompting, closing
  # DSH or writing anything. Manifest backup names must be direct children of
  # the snapshot directory, never arbitrary paths.
  $includeRecords = @()
  $includeValues = Get-OptionalProperty $m 'includes'
  if ($null -ne $includeValues) {
    foreach ($x in @($includeValues)) {
      $safeInclude = Get-SafeIncludePath ([string](Get-OptionalProperty $x 'path'))
      $existed = [bool](Get-OptionalProperty $x 'existed')
      $backupName = [string](Get-OptionalProperty $x 'backup')
      $backupPath = $null
      if ($existed) {
        if ($backupName -notmatch '^external-[0-9]+$') { throw "Refusing unsafe include backup reference '$backupName' in $dir" }
        $candidate = Join-Path $dir $backupName
        if (-not (Test-PathWithinOrEqual $candidate $dir)) { throw "Refusing include backup outside the snapshot directory: $candidate" }
        if (-not (Test-Path -LiteralPath $candidate -PathType Container)) { throw "Include backup missing: $candidate" }
        $backupPath = $candidate
      }
      $includeRecords += [pscustomobject]@{ path = $safeInclude; existed = $existed; backupPath = $backupPath }
    }
  }

  Write-Host '--- Restore plan ---'
  Show-One $manifestId
  Write-Host ("Configured DSH home: " + $script:DshHome)
  Write-Host ("Snapshot root:       " + $script:SnapRoot)
  Write-Host 'This replaces the entire DSH home, including chats and settings after the snapshot.'
  Write-Host 'A pre-restore snapshot will be saved automatically first.'
  if ($includeRecords.Count -gt 0) {
    Write-Host 'Extra include directories recorded in this snapshot will be mirrored too. A path recorded as absent in the snapshot may be deleted.'
  }

  if (-not $Unattended) {
    $confirm = Read-Host 'Type ROLLBACK to actually restore this snapshot (anything else cancels)'
    if ($confirm -cne 'ROLLBACK') { Write-Host 'Cancelled.'; return }
  } else {
    Write-Host 'Unattended mode: confirmation is the caller''s responsibility.'
  }

  Resolve-DshProcessTargets
  if ($script:DshWasRunning) {
    if (-not $Unattended) {
      Write-Host ("DSH is running (PID: " + ($script:TargetProcessIds -join ', ') + "). It has to be closed during restore.")
      $close = Read-Host 'Type CLOSE to close DSH and continue (anything else cancels)'
      if ($close -cne 'CLOSE') { Write-Host 'Cancelled.'; return }
    } else {
      Write-Host 'DSH is running; closing only its verified process tree for unattended restore.'
    }
    Stop-DshTargets
  } elseif ([int]$script:DshOwnerPid -le 0 -and [string]::IsNullOrWhiteSpace($script:DshExePath)) {
    Write-Host 'No DSH process identity was supplied. No process was closed and none will be reopened; make sure DSH is already stopped.'
  } else {
    Write-Host 'The identified DSH process tree was not running. Nothing to close.'
  }

  if (-not (Test-Path -LiteralPath $script:DshHome -PathType Container)) { throw "DSH home not found or not a directory: $($script:DshHome)" }
  $includePaths = @()
  foreach ($record in $includeRecords) { $includePaths += $record.path }
  $preId = New-Snapshot ('pre-restore-' + $manifestId) $includePaths
  Write-Host ("Saved current state before restoring: " + $preId)

  Copy-WithRobocopy $dshBackup $script:DshHome $true

  foreach ($record in $includeRecords) {
    if ($record.existed) {
      Copy-WithRobocopy $record.backupPath $record.path $true
      Write-Host ("Restored extra path: " + $record.path)
    } elseif (Test-Path -LiteralPath $record.path) {
      Write-Host ("Removing path that did not exist in the snapshot: " + $record.path)
      Remove-Item -LiteralPath $record.path -Recurse -Force
    }
  }

  New-Item -ItemType Directory -Path (Join-Path $script:SnapRoot 'logs') -Force | Out-Null
  $log = Join-Path $script:SnapRoot ('logs\restore-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt')
  ("Restored " + $manifestId + " at " + (Get-Date).ToString('o') + " ; pre-restore snapshot " + $preId) | Set-Content -Encoding UTF8 -LiteralPath $log
  Write-Host ("Restored: " + $manifestId)

  if ($script:DshWasRunning -and -not [string]::IsNullOrWhiteSpace($script:RestartExe)) {
    if (Test-Path -LiteralPath $script:RestartExe -PathType Leaf) {
      Start-Process -FilePath $script:RestartExe
      Write-Host 'DSH was reopened. If an old page is still shown, start a new chat or reload the app.'
    } else {
      Write-Host ("DSH could not be reopened automatically because its executable was not found: " + $script:RestartExe + " Start DSH again manually.")
    }
  }
}

if ($Action -eq 'help') {
  Write-Host 'snapshot.ps1 new -Label "before-change" [-Include "D:\some-folder"] [-SnapshotRoot <dir>] [-DshHome <dir>]'
  Write-Host 'snapshot.ps1 list [-SnapshotRoot <dir>]'
  Write-Host 'snapshot.ps1 show <id-or-prefix> [-SnapshotRoot <dir>]'
  Write-Host 'snapshot.ps1 restore [<id-or-prefix>] [-SnapshotRoot <dir>] [-DshHome <dir>] [-DshExe <path>] [-DshPid <pid>] [-Unattended]'
  Write-Host ''
  Write-Host 'Defaults: DSH home = %DSH_HOME% or %USERPROFILE%\.dsh; snapshot root = %DSH_SNAPSHOT_ROOT% or %USERPROFILE%\.dsh-snapshots.'
  Write-Host 'Only the DSH home is backed up by default. -Include adds extra directories and is not needed for normal snapshots.'
  Write-Host 'Restore needs -DshPid and/or -DshExe to close and reopen a running DSH. Without a supplied process identity it assumes DSH is stopped.'
  Write-Host 'WARNING: restore replaces the entire DSH home. Snapshots can contain credentials; keep them private.'
  exit 0
}

Assert-SafeDataLocations

if ($Action -eq 'new') {
  $id = New-Snapshot $Label $Include
  Write-Host ("Created snapshot: " + $id)
  exit 0
}
if ($Action -eq 'list') { Show-List; exit 0 }
if ($Action -eq 'show') {
  if ([string]::IsNullOrWhiteSpace($IdOrLabel)) { throw 'show needs a snapshot id or prefix' }
  Show-One $IdOrLabel
  exit 0
}
if ($Action -eq 'restore') {
  $target = $IdOrLabel
  if ([string]::IsNullOrWhiteSpace($target)) {
    $dirs = @(Get-SnapshotDirs | Where-Object { $_.Name -match '^[A-Za-z0-9][A-Za-z0-9._-]*$' })
    if ($dirs.Count -eq 0) { Write-Host 'No snapshots.'; exit 0 }
    Write-Host 'Available snapshots (newest first):'
    for ($i = 0; $i -lt $dirs.Count; $i++) {
      $mm = Read-Manifest $dirs[$i].FullName
      Write-Host ("  {0,2}. {1}   {2}" -f ($i + 1), (Get-OptionalProperty $mm 'id'), (Get-OptionalProperty $mm 'label'))
    }
    $pick = Read-Host 'Type the number to restore (blank cancels)'
    if ([string]::IsNullOrWhiteSpace($pick)) { exit 0 }
    if (-not ($pick -match '^\d+$')) { throw 'Please enter a number.' }
    $n = [int]$pick
    if ($n -lt 1 -or $n -gt $dirs.Count) { throw 'Number out of range.' }
    $target = $dirs[$n - 1].Name
  }
  Restore-Snapshot $target
  exit 0
}
