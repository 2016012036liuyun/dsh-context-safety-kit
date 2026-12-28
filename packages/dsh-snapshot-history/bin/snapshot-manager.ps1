#requires -Version 5.1
# Standalone graphical manager for DSH snapshots. It does not call DSH Host/API;
# it reads snapshot files directly and runs the bundled snapshot.ps1 helper.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName Microsoft.VisualBasic
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false)

$script:UserHome = [Environment]::GetFolderPath('UserProfile')
if ([string]::IsNullOrWhiteSpace($script:UserHome)) { $script:UserHome = $env:USERPROFILE }
if ([string]::IsNullOrWhiteSpace($script:UserHome)) { throw 'Cannot resolve the current user profile. Set DSH_HOME and DSH_SNAPSHOT_ROOT explicitly.' }
$script:Root = if (-not [string]::IsNullOrWhiteSpace($env:DSH_SNAPSHOT_ROOT)) { [IO.Path]::GetFullPath($env:DSH_SNAPSHOT_ROOT.Trim()) } else { Join-Path $script:UserHome '.dsh-snapshots' }
$script:DshHome = if (-not [string]::IsNullOrWhiteSpace($env:DSH_HOME)) { [IO.Path]::GetFullPath($env:DSH_HOME.Trim()) } else { Join-Path $script:UserHome '.dsh' }
$script:SnapshotScript = Join-Path $PSScriptRoot 'snapshot.ps1'
$script:DshExe = if (-not [string]::IsNullOrWhiteSpace($env:DSH_EXE)) { $env:DSH_EXE.Trim() } else { '' }
if ([string]::IsNullOrWhiteSpace($script:DshExe)) {
  $runningDsh = Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1
  if ($null -ne $runningDsh) { $script:DshExe = $runningDsh.Path }
}
New-Item -ItemType Directory -Force -Path $script:Root | Out-Null
$script:Snapshots = @()
$script:Selected = $null
$script:Busy = $false

$colBg = [System.Drawing.Color]::FromArgb(15,23,42)
$colPanel = [System.Drawing.Color]::FromArgb(30,41,59)
$colPanel2 = [System.Drawing.Color]::FromArgb(23,33,50)
$colBorder = [System.Drawing.Color]::FromArgb(51,65,85)
$colText = [System.Drawing.Color]::FromArgb(226,232,240)
$colMuted = [System.Drawing.Color]::FromArgb(148,163,184)
$colAccent = [System.Drawing.Color]::FromArgb(59,130,246)
$colAccent2 = [System.Drawing.Color]::FromArgb(37,99,235)
$colDanger = [System.Drawing.Color]::FromArgb(185,28,28)
$colDanger2 = [System.Drawing.Color]::FromArgb(220,38,38)
$fontMain = New-Object System.Drawing.Font('Microsoft YaHei UI', 10)
$fontSmall = New-Object System.Drawing.Font('Microsoft YaHei UI', 9)
$fontTitle = New-Object System.Drawing.Font('Microsoft YaHei UI', 20, [System.Drawing.FontStyle]::Bold)
$fontHeading = New-Object System.Drawing.Font('Microsoft YaHei UI', 11, [System.Drawing.FontStyle]::Bold)

function Format-Size([long]$Bytes) {
  $units = @('B','KB','MB','GB','TB')
  $v = [double]$Bytes
  $i = 0
  while ($v -ge 1024 -and $i -lt ($units.Count - 1)) { $v /= 1024; $i++ }
  if ($i -eq 0) { return ('{0:N0} {1}' -f $v,$units[$i]) }
  return ('{0:N2} {1}' -f $v,$units[$i])
}

function Get-SnapshotRows {
  $rows = @()
  if (-not (Test-Path -LiteralPath $script:Root)) { return $rows }
  foreach ($d in @(Get-ChildItem -LiteralPath $script:Root -Directory -ErrorAction SilentlyContinue)) {
    if ($d.Name -in @('bin','logs','shortcut-backups')) { continue }
    $mp = Join-Path $d.FullName 'manifest.json'
    if (-not (Test-Path -LiteralPath $mp)) { continue }
    try {
      $m = Get-Content -Raw -Encoding UTF8 -LiteralPath $mp | ConvertFrom-Json
      $bytes = [long]$m.dshBytes
      if ($null -ne $m.includes) {
        foreach ($inc in @($m.includes)) { if ($inc.existed -and $null -ne $inc.bytes) { $bytes += [long]$inc.bytes } }
      }
      $dt = [DateTimeOffset]::Parse([string]$m.createdAt).LocalDateTime
      $label = [string]$m.label
      if ([string]::IsNullOrWhiteSpace($label)) { $label = [string]$d.Name }
      $kind = '手动快照'
      if ($label -match '^pre-restore-') { $kind = '自动回滚备份' }
      elseif ($label -match '^baseline' -or [string]$m.kind -eq 'baseline') { $kind = '基线快照' }
      $sessRoot = Join-Path $d.FullName 'dsh\sessions'
      $cnt = 0
      if (Test-Path -LiteralPath $sessRoot) {
        $cnt = @(Get-ChildItem -LiteralPath $sessRoot -Recurse -File -Filter 'session.*.jsonl.zstd' -ErrorAction SilentlyContinue).Count
      }
      $restorable = ($kind -ne '' -and (Test-Path -LiteralPath (Join-Path $d.FullName 'dsh')))
      $rows += [pscustomobject]@{
        Id = [string]$m.id
        Name = [string]$d.Name
        Label = $label
        Kind = $kind
        CreatedRaw = $dt
        CreatedText = $dt.ToString('yyyy-MM-dd HH:mm:ss')
        SizeBytes = $bytes
        SizeText = Format-Size $bytes
        SessionCount = $cnt
        Directory = $d.FullName
        Restorable = $restorable
      }
    } catch {
      # A broken snapshot entry is still shown so the user can find it.
      try {
        $rows += [pscustomobject]@{
          Id = [string]$d.Name; Name = [string]$d.Name; Label = ([string]$d.Name) + '  （清单损坏）'; Kind = '清单损坏'
          CreatedRaw = $d.LastWriteTime; CreatedText = $d.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')
          SizeBytes = [long]0; SizeText = '—'; SessionCount = 0; Directory = $d.FullName; Restorable = $false
        }
      } catch {}
    }
  }
  return @($rows | Sort-Object CreatedRaw -Descending)
}

function Get-SnapshotSessions([string]$Dir) {
  $out = @()
  $sessionsRoot = Join-Path $Dir 'dsh\sessions'
  if (-not (Test-Path -LiteralPath $sessionsRoot)) { return $out }
  $cacheRoot = Join-Path $Dir 'dsh\storages\session_projcache\sessions'
  foreach ($ws in @(Get-ChildItem -LiteralPath $sessionsRoot -Directory -ErrorAction SilentlyContinue)) {
    foreach ($sd in @(Get-ChildItem -LiteralPath $ws.FullName -Directory -ErrorAction SilentlyContinue)) {
      $log = @(Get-ChildItem -LiteralPath $sd.FullName -File -Filter 'session.*.jsonl.zstd' -ErrorAction SilentlyContinue) | Select-Object -First 1
      if ($null -eq $log) { continue }
      $title = $null
      $subLabel = $null
      $last = $log.LastWriteTime
      $cachePath = Join-Path $cacheRoot ($sd.Name + '.json')
      if (Test-Path -LiteralPath $cachePath) {
        try {
          $c = Get-Content -Raw -Encoding UTF8 -LiteralPath $cachePath | ConvertFrom-Json
          $rows = $c.record.rows
          try { if ($rows.titleSnapshot.val.title) { $title = [string]$rows.titleSnapshot.val.title } } catch {}
          try { if (-not $title -and $rows.title.val) { $title = [string]$rows.title.val } } catch {}
          try { if ($rows.subagent.val.identity.label) { $subLabel = [string]$rows.subagent.val.identity.label } } catch {}
          try {
            if ($rows.sessionListMetadata.val.lastPromptAt) {
              $ms = [double]$rows.sessionListMetadata.val.lastPromptAt
              $cand = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$ms).LocalDateTime
              if ($cand -gt $last) { $last = $cand }
            }
          } catch {}
        } catch {}
      }
      if ([string]::IsNullOrWhiteSpace($title) -and -not [string]::IsNullOrWhiteSpace($subLabel)) { $title = $subLabel }
      if ([string]::IsNullOrWhiteSpace($title)) { $title = '未命名会话' }
      $out += [pscustomobject]@{ Title = $title.Trim(); Last = $last; LastText = $last.ToString('yyyy-MM-dd HH:mm'); Id = $sd.Name }
    }
  }
  return @($out | Sort-Object Last -Descending)
}

function New-AppButton([string]$Text, [int]$Width = 120, [string]$Kind = 'normal') {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $Text
  $b.Width = $Width
  $b.Height = 36
  $b.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $b.Font = $fontMain
  $b.ForeColor = $colText
  $b.Cursor = [System.Windows.Forms.Cursors]::Hand
  if ($Kind -eq 'primary') {
    $b.BackColor = $colAccent2; $b.FlatAppearance.BorderColor = $colAccent
    $b.FlatAppearance.MouseOverBackColor = $colAccent
  } elseif ($Kind -eq 'danger') {
    $b.BackColor = $colDanger; $b.FlatAppearance.BorderColor = $colDanger2
    $b.FlatAppearance.MouseOverBackColor = $colDanger2
  } else {
    $b.BackColor = $colPanel; $b.FlatAppearance.BorderColor = $colBorder
    $b.FlatAppearance.MouseOverBackColor = [System.Drawing.Color]::FromArgb(51,65,85)
  }
  $b.FlatAppearance.BorderSize = 1
  $b.Margin = New-Object System.Windows.Forms.Padding(0,0,10,0)
  return $b
}

function Set-Busy([bool]$Busy, [string]$Text) {
  $script:Busy = $Busy
  $btnCreate.Enabled = -not $Busy
  $btnRefresh.Enabled = -not $Busy
  $btnRestore.Enabled = (-not $Busy) -and ($null -ne $script:Selected) -and $script:Selected.Restorable
  $btnDelete.Enabled = (-not $Busy) -and ($null -ne $script:Selected)
  $btnReveal.Enabled = (-not $Busy) -and ($null -ne $script:Selected)
  if ([string]::IsNullOrWhiteSpace($Text)) { $statusLabel.Text = '就绪' } else { $statusLabel.Text = $Text }
  try { $form.Cursor = if ($Busy) { [System.Windows.Forms.Cursors]::WaitCursor } else { [System.Windows.Forms.Cursors]::Default } } catch {}
  [System.Windows.Forms.Application]::DoEvents()
}

function Update-Details {
  $lvSessions.BeginUpdate()
  try { $lvSessions.Items.Clear() } finally { $lvSessions.EndUpdate() }
  if ($null -eq $script:Selected) {
    $lblSnapshot.Text = '请选择一份快照'
    $lblSnapshotSub.Text = '左边是历史版本；选中一份后，这里会列出它保存了哪些对话。'
    $btnRestore.Enabled = $false; $btnDelete.Enabled = $false; $btnReveal.Enabled = $false
    return
  }
  $s = $script:Selected
  $lblSnapshot.Text = ('快照：' + $s.Label)
  $lblSnapshotSub.Text = ($s.CreatedText + '   ·   ' + $s.SizeText + '   ·   ' + $s.SessionCount + ' 个对话   ·   ' + $s.Kind)
  $lvSessions.BeginUpdate()
  try {
    foreach ($sess in @(Get-SnapshotSessions $s.Directory)) {
      $it = New-Object System.Windows.Forms.ListViewItem($sess.Title)
      [void]$it.SubItems.Add($sess.LastText)
      $lvSessions.Items.Add($it) | Out-Null
    }
  } finally { $lvSessions.EndUpdate() }
  $btnRestore.Enabled = (-not $script:Busy) -and $s.Restorable
  $btnDelete.Enabled = -not $script:Busy
  $btnReveal.Enabled = -not $script:Busy
}

function Refresh-SnapshotList([string]$SelectName = '') {
  $prev = ''
  if ($null -ne $script:Selected) { $prev = $script:Selected.Name }
  if ([string]::IsNullOrWhiteSpace($SelectName)) { $SelectName = $prev }
  $rows = @(Get-SnapshotRows)
  $script:Snapshots = $rows
  $lv.BeginUpdate()
  try {
    $lv.Items.Clear()
    foreach ($r in $rows) {
      $it = New-Object System.Windows.Forms.ListViewItem($r.Label)
      [void]$it.SubItems.Add($r.Kind)
      [void]$it.SubItems.Add($r.CreatedText)
      [void]$it.SubItems.Add($r.SizeText)
      [void]$it.SubItems.Add([string]$r.SessionCount)
      $it.Tag = $r
      $lv.Items.Add($it) | Out-Null
    }
  } finally { $lv.EndUpdate() }
  if ($rows.Count -gt 0) {
    $lblCount.Text = ('共 ' + $rows.Count + ' 份快照 · 最新：' + $rows[0].Label)
    $idx = 0
    if (-not [string]::IsNullOrWhiteSpace($SelectName)) {
      for ($i=0; $i -lt $rows.Count; $i++) { if ($rows[$i].Name -eq $SelectName) { $idx = $i; break } }
    }
    $lv.SelectedIndices.Clear()
    $lv.SelectedIndices.Add($idx)
    $lv.Items[$idx].Focused = $true
    $lv.EnsureVisible($idx)
    $script:Selected = $rows[$idx]
  } else {
    $lblCount.Text = '还没有快照'
    $script:Selected = $null
  }
  Update-Details
}

function Invoke-SnapshotHelper([string]$ArgumentLine) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'powershell.exe'
  $psi.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $script:SnapshotScript + '" ' + $ArgumentLine
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.WorkingDirectory = $script:Root
  $psi.EnvironmentVariables['DSH_SNAPSHOT_ROOT'] = $script:Root
  $psi.EnvironmentVariables['DSH_HOME'] = $script:DshHome
  if (-not [string]::IsNullOrWhiteSpace($script:DshExe)) { $psi.EnvironmentVariables['DSH_EXE'] = $script:DshExe }
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
  $p = [System.Diagnostics.Process]::Start($psi)
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  while (-not $p.HasExited) {
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 100
    if ($sw.Elapsed.TotalSeconds -gt 240) {
      try { $p.Kill() } catch {}
      throw '操作超过 240 秒，已中止。'
    }
  }
  $outText = ''
  $errText = ''
  try { $outText = $outTask.Result } catch {}
  try { $errText = $errTask.Result } catch {}
  return [pscustomobject]@{ Code = $p.ExitCode; Output = $outText; Error = $errText }
}

function Show-CreateDialog {
  $dlg = New-Object System.Windows.Forms.Form
  $dlg.Text = '创建手动快照'
  $dlg.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
  $dlg.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterParent
  $dlg.ClientSize = New-Object System.Drawing.Size(520, 250)
  $dlg.MaximizeBox = $false; $dlg.MinimizeBox = $false
  $dlg.BackColor = $colBg; $dlg.ForeColor = $colText; $dlg.Font = $fontMain
  $lbl = New-Object System.Windows.Forms.Label
  $lbl.Text = '给这份快照起个容易认的名字（可留空）'
  $lbl.AutoSize = $false; $lbl.Left = 24; $lbl.Top = 22; $lbl.Width = 470; $lbl.Height = 26
  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = '留空将使用“手动快照”。中文、数字都行，最多 80 个字符。'
  $hint.Left = 24; $hint.Top = 54; $hint.Width = 470; $hint.Height = 24
  $hint.ForeColor = $colMuted; $hint.Font = $fontSmall
  $txt = New-Object System.Windows.Forms.TextBox
  $txt.Left = 24; $txt.Top = 90; $txt.Width = 470; $txt.Height = 34
  $txt.BackColor = $colPanel; $txt.ForeColor = $colText; $txt.Font = $fontMain
  $txt.MaxLength = 80
  $btnOk = New-AppButton '创建快照' 120 'primary'
  $btnOk.Left = 254; $btnOk.Top = 180
  $btnCancel = New-AppButton '取消' 90
  $btnCancel.Left = 384; $btnCancel.Top = 180
  $dlg.Controls.AddRange(@($lbl,$hint,$txt,$btnOk,$btnCancel))
  $dlg.AcceptButton = $btnOk; $dlg.CancelButton = $btnCancel
  $dlg.Add_Shown({ $txt.Focus() | Out-Null })
  $script:DialogLabel = $null
  $btnOk.Add_Click({ $script:DialogLabel = $txt.Text.Trim(); $dlg.DialogResult = [System.Windows.Forms.DialogResult]::OK; $dlg.Close() })
  $btnCancel.Add_Click({ $script:DialogLabel = $null; $dlg.DialogResult = [System.Windows.Forms.DialogResult]::Cancel; $dlg.Close() })
  $r = $dlg.ShowDialog($form)
  $dlg.Dispose()
  if ($r -ne [System.Windows.Forms.DialogResult]::OK) { return $null }
  $label = $script:DialogLabel
  if ([string]::IsNullOrWhiteSpace($label)) { $label = '手动快照' }
  $label = ($label -replace '["\r\n]', ' ').Trim()
  if ($label.Length -gt 80) { $label = $label.Substring(0,80) }
  return $label
}

$form = New-Object System.Windows.Forms.Form
$form.Text = '大肥鱼快照管理器'
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$form.Size = New-Object System.Drawing.Size(1280, 850)
$form.MinimumSize = New-Object System.Drawing.Size(980, 650)
$form.BackColor = $colBg; $form.ForeColor = $colText; $form.Font = $fontMain

$rootLayout = New-Object System.Windows.Forms.TableLayoutPanel
$rootLayout.Dock = [System.Windows.Forms.DockStyle]::Fill
$rootLayout.ColumnCount = 1; $rootLayout.RowCount = 4
[void]$rootLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
[void]$rootLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
[void]$rootLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 100)))
[void]$rootLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))

$header = New-Object System.Windows.Forms.Panel
$header.Dock = [System.Windows.Forms.DockStyle]::Fill; $header.Height = 86; $header.BackColor = $colBg
$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = '快照历史'; $lblTitle.Font = $fontTitle; $lblTitle.ForeColor = $colText
$lblTitle.AutoSize = $true; $lblTitle.Left = 26; $lblTitle.Top = 14
$lblSub = New-Object System.Windows.Forms.Label
$lblSub.Text = '独立快照管理器 · ' + $script:Root + ' · 不依赖 DSH 运行'
$lblSub.Font = $fontSmall; $lblSub.ForeColor = $colMuted; $lblSub.AutoSize = $true; $lblSub.Left = 28; $lblSub.Top = 56
$header.Controls.AddRange(@($lblTitle,$lblSub))

$toolbar = New-Object System.Windows.Forms.FlowLayoutPanel
$toolbar.Dock = [System.Windows.Forms.DockStyle]::Fill; $toolbar.Height = 48; $toolbar.Padding = New-Object System.Windows.Forms.Padding(24,0,24,6); $toolbar.BackColor = $colBg
$btnCreate = New-AppButton '＋ 创建快照' 130 'primary'
$btnRefresh = New-AppButton '刷新' 80
$btnFolder = New-AppButton '打开快照文件夹' 135
$lblCount = New-Object System.Windows.Forms.Label
$lblCount.AutoSize = $true; $lblCount.ForeColor = $colMuted; $lblCount.Font = $fontSmall; $lblCount.Margin = New-Object System.Windows.Forms.Padding(16,9,0,0); $lblCount.Text = ''
[void]$toolbar.Controls.AddRange(@($btnCreate,$btnRefresh,$btnFolder,$lblCount))

$body = New-Object System.Windows.Forms.SplitContainer
$body.Dock = [System.Windows.Forms.DockStyle]::Fill; $body.Orientation = [System.Windows.Forms.Orientation]::Horizontal
$body.SplitterWidth = 7; $body.BackColor = $colBg
$body.Panel1.BackColor = $colBg; $body.Panel2.BackColor = $colBg
$body.Panel1.Padding = New-Object System.Windows.Forms.Padding(24,0,24,0)
$body.Panel2.Padding = New-Object System.Windows.Forms.Padding(24,0,24,6)

$lblList = New-Object System.Windows.Forms.Label
$lblList.Text = '历史版本'; $lblList.Font = $fontHeading; $lblList.ForeColor = $colText; $lblList.Dock = [System.Windows.Forms.DockStyle]::Top; $lblList.Height = 28
$lv = New-Object System.Windows.Forms.ListView
$lv.Dock = [System.Windows.Forms.DockStyle]::Fill; $lv.View = [System.Windows.Forms.View]::Details; $lv.FullRowSelect = $true; $lv.HideSelection = $false; $lv.MultiSelect = $false
$lv.BackColor = $colPanel; $lv.ForeColor = $colText; $lv.BorderStyle = [System.Windows.Forms.BorderStyle]::FixedSingle; $lv.GridLines = $false; $lv.Font = $fontMain
[void]$lv.Columns.Add('备注名', 395); [void]$lv.Columns.Add('类型', 120); [void]$lv.Columns.Add('创建时间', 155); [void]$lv.Columns.Add('大小', 90); [void]$lv.Columns.Add('对话', 55)
$body.Panel1.Controls.Add($lv); $body.Panel1.Controls.Add($lblList)

$detailLayout = New-Object System.Windows.Forms.TableLayoutPanel
$detailLayout.Dock = [System.Windows.Forms.DockStyle]::Fill; $detailLayout.ColumnCount = 1; $detailLayout.RowCount = 4; $detailLayout.BackColor = $colBg
[void]$detailLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
[void]$detailLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
[void]$detailLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 100)))
[void]$detailLayout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
$lblSnapshot = New-Object System.Windows.Forms.Label
$lblSnapshot.Text = '请选择一份快照'; $lblSnapshot.Font = $fontHeading; $lblSnapshot.ForeColor = $colText; $lblSnapshot.Dock = [System.Windows.Forms.DockStyle]::Top; $lblSnapshot.Height = 28
$lblSnapshotSub = New-Object System.Windows.Forms.Label
$lblSnapshotSub.Text = ''; $lblSnapshotSub.Font = $fontSmall; $lblSnapshotSub.ForeColor = $colMuted; $lblSnapshotSub.Dock = [System.Windows.Forms.DockStyle]::Top; $lblSnapshotSub.Height = 26
$lvSessions = New-Object System.Windows.Forms.ListView
$lvSessions.Dock = [System.Windows.Forms.DockStyle]::Fill; $lvSessions.View = [System.Windows.Forms.View]::Details; $lvSessions.FullRowSelect = $true; $lvSessions.HideSelection = $false; $lvSessions.MultiSelect = $false
$lvSessions.BackColor = $colPanel2; $lvSessions.ForeColor = $colText; $lvSessions.BorderStyle = [System.Windows.Forms.BorderStyle]::FixedSingle; $lvSessions.GridLines = $false
[void]$lvSessions.Columns.Add('当时的对话（标题）', 650); [void]$lvSessions.Columns.Add('最后活动', 180)
$actions = New-Object System.Windows.Forms.FlowLayoutPanel
$actions.Dock = [System.Windows.Forms.DockStyle]::Fill; $actions.Height = 50; $actions.Padding = New-Object System.Windows.Forms.Padding(0,8,0,0); $actions.BackColor = $colBg
$btnRestore = New-AppButton '回滚到此快照' 145 'danger'
$btnReveal = New-AppButton '打开此快照文件夹' 155
$btnDelete = New-AppButton '删除快照' 100
$statusLabel = New-Object System.Windows.Forms.Label
$statusLabel.AutoSize = $true; $statusLabel.ForeColor = $colMuted; $statusLabel.Font = $fontSmall; $statusLabel.Margin = New-Object System.Windows.Forms.Padding(14,10,0,0); $statusLabel.Text = '就绪'
[void]$actions.Controls.AddRange(@($btnRestore,$btnReveal,$btnDelete,$statusLabel))
[void]$detailLayout.Controls.Add($lblSnapshot,0,0); [void]$detailLayout.Controls.Add($lblSnapshotSub,0,1); [void]$detailLayout.Controls.Add($lvSessions,0,2); [void]$detailLayout.Controls.Add($actions,0,3)
$body.Panel2.Controls.Add($detailLayout)

[void]$rootLayout.Controls.Add($header,0,0)
[void]$rootLayout.Controls.Add($toolbar,0,1)
[void]$rootLayout.Controls.Add($body,0,2)
$form.Controls.Add($rootLayout)

$form.Add_Shown({
  try { $body.SplitterDistance = [int]($body.Height * 0.52) } catch {}
  Refresh-SnapshotList
  [System.Windows.Forms.Application]::DoEvents()
})
$lv.Add_SelectedIndexChanged({
  if ($lv.SelectedItems.Count -gt 0) { $script:Selected = [object]$lv.SelectedItems[0].Tag }
  else { $script:Selected = $null }
  Update-Details
})
$btnRefresh.Add_Click({
  if ($script:Busy) { return }
  Set-Busy $true '正在读取快照…'
  try { Refresh-SnapshotList; Set-Busy $false '已刷新' } catch { Set-Busy $false '刷新失败'; [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'刷新失败',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error) }
})
$btnFolder.Add_Click({ Start-Process -FilePath 'explorer.exe' -ArgumentList @($script:Root) | Out-Null })
$btnReveal.Add_Click({
  if ($null -ne $script:Selected) { Start-Process -FilePath 'explorer.exe' -ArgumentList @($script:Selected.Directory) | Out-Null }
})
$btnCreate.Add_Click({
  if ($script:Busy) { return }
  $label = Show-CreateDialog
  if ($null -eq $label) { return }
  Set-Busy $true ('正在创建快照：' + $label + '…')
  try {
    $escaped = $label.Replace('"',' ')
    $res = Invoke-SnapshotHelper ('new -Label "' + $escaped + '"')
    if ($res.Code -ne 0) { throw ($res.Error + "`n" + $res.Output).Trim() }
    $id = ''
    if ($res.Output -match 'Created snapshot:\s*(\S+)') { $id = $Matches[1].Trim() }
    Refresh-SnapshotList $id
    Set-Busy $false ('已创建快照：' + $label)
    [void][System.Windows.Forms.MessageBox]::Show(('已创建快照：' + $label),'创建成功',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Information)
  } catch {
    Set-Busy $false '创建失败'
    [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'创建快照失败',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error)
  }
})
$btnDelete.Add_Click({
  if ($script:Busy -or $null -eq $script:Selected) { return }
  $s = $script:Selected
  $msg = "删除快照：`n`n$($s.Label)`n$($s.CreatedText) · $($s.SizeText)`n`n只会删除这份快照文件，不会回滚当前数据。此操作不能撤销。"
  $answer = [System.Windows.Forms.MessageBox]::Show($msg,'删除快照',[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Warning,[System.Windows.Forms.MessageBoxDefaultButton]::Button2)
  if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { return }
  try {
    $full = [System.IO.Path]::GetFullPath($s.Directory)
    $rootFull = [System.IO.Path]::GetFullPath($script:Root).TrimEnd('\') + '\'
    if (-not $full.StartsWith($rootFull,[System.StringComparison]::OrdinalIgnoreCase)) { throw '拒绝删除快照根目录之外的路径。' }
    if (-not (Test-Path -LiteralPath (Join-Path $full 'manifest.json'))) { throw '该目录中没有 manifest.json，拒绝删除。' }
    Remove-Item -LiteralPath $full -Recurse -Force
    $script:Selected = $null
    Refresh-SnapshotList
    Set-Busy $false '已删除快照'
  } catch {
    Set-Busy $false '删除失败'
    [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'删除快照失败',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error)
  }
})
$btnRestore.Add_Click({
  if ($script:Busy -or $null -eq $script:Selected) { return }
  $s = $script:Selected
  $msg = "回滚到这份快照？`n`n$($s.Label)`n$($s.CreatedText) · $($s.SizeText) · $($s.SessionCount) 个对话`n`n快照之后的会话、设置和用量记录会被回退。`n回滚前会自动保存当前状态为一份新的自动回滚备份。`n`nDSH 如果正在运行会被关闭；恢复完成后会自动重新打开 DSH。"
  $answer = [System.Windows.Forms.MessageBox]::Show($msg,'确认回滚',[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Warning,[System.Windows.Forms.MessageBoxDefaultButton]::Button2)
  if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { return }
  Set-Busy $true '正在回滚并关闭/重开 DSH，请稍候…'
  try {
    $res = Invoke-SnapshotHelper ('restore "' + $s.Name + '" -Unattended')
    if ($res.Code -ne 0) { throw ($res.Error + "`n" + $res.Output).Trim() }
    if (-not (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)) {
      if (-not [string]::IsNullOrWhiteSpace($script:DshExe) -and (Test-Path -LiteralPath $script:DshExe)) { Start-Process -FilePath $script:DshExe | Out-Null }
    }
    Refresh-SnapshotList
    Set-Busy $false '回滚完成'
    [void][System.Windows.Forms.MessageBox]::Show('回滚完成。当前状态已恢复。','回滚完成',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Information)
  } catch {
    Set-Busy $false '回滚失败'
    [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'回滚失败',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error)
  }
})

[void]$form.ShowDialog()
