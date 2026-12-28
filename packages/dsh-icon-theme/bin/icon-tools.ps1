[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('convert-icon', 'discover-shortcuts', 'set-shortcut-icons')]
  [string]$Mode
)

# Windows-only helper for the icon theme plugin. It never shows a window and
# speaks JSON over redirected stdin/stdout. Paths and shortcut data are data,
# not PowerShell source; this file is the only script executed.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Result {
  param([Parameter(Mandatory = $true)]$Result, [int]$Code = 0)
  $json = $Result | ConvertTo-Json -Depth 12 -Compress
  $bytes = $utf8.GetBytes($json)
  $stream = [Console]::OpenStandardOutput()
  $stream.Write($bytes, 0, $bytes.Length)
  $stream.Flush()
  exit $Code
}

try {
  $stdin = [Console]::OpenStandardInput()
  $reader = New-Object System.IO.StreamReader($stdin, $utf8, $true)
  $raw = $reader.ReadToEnd()
  if ($raw.Trim().Length -eq 0) { throw 'A JSON request is required on stdin.' }
  $request = ConvertFrom-Json -InputObject $raw

  switch ($Mode) {
    'convert-icon' {
      $icoPath = [string]$request.inputIco
      $pngPath = [string]$request.outputPng
      if ([string]::IsNullOrWhiteSpace($icoPath) -or [string]::IsNullOrWhiteSpace($pngPath)) {
        throw 'inputIco and outputPng are required.'
      }
      if (-not [System.IO.File]::Exists($icoPath)) { throw 'The ICO input does not exist.' }
      Add-Type -AssemblyName System.Drawing
      $bytes = [System.IO.File]::ReadAllBytes($icoPath)
      $isPng = $bytes.Length -ge 8 -and $bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50 -and $bytes[2] -eq 0x4e -and $bytes[3] -eq 0x47 -and $bytes[4] -eq 0x0d -and $bytes[5] -eq 0x0a -and $bytes[6] -eq 0x1a -and $bytes[7] -eq 0x0a
      if ($isPng) {
        $sourceImage = [System.Drawing.Image]::FromFile($icoPath)
        try {
          $native = New-Object System.Drawing.Bitmap($sourceImage)
        } finally {
          $sourceImage.Dispose()
        }
      } else {
        $icon = New-Object System.Drawing.Icon($icoPath, 256, 256)
        try {
          $native = $icon.ToBitmap()
        } finally {
          $icon.Dispose()
        }
      }
      try {
        if ($native.Width -eq 256 -and $native.Height -eq 256) {
          $native.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
        } else {
          $bitmap = New-Object System.Drawing.Bitmap(256, 256, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
          try {
            $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
            try {
              $graphics.Clear([System.Drawing.Color]::Transparent)
              $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
              $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
              $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
              $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
              $graphics.DrawImage($native, (New-Object System.Drawing.Rectangle(0, 0, 256, 256)))
            } finally {
              $graphics.Dispose()
            }
            $bitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
          } finally {
            $bitmap.Dispose()
          }
        }
      } finally {
        $native.Dispose()
      }
      Write-Result -Result @{ ok = $true }
    }

    'discover-shortcuts' {
      $roots = New-Object System.Collections.ArrayList
      if ($null -ne $request.PSObject.Properties['roots'] -and $null -ne $request.roots) {
        foreach ($root in @($request.roots)) {
          if ($null -ne $root -and -not [string]::IsNullOrWhiteSpace([string]$root)) {
            [void]$roots.Add([string]$root)
          }
        }
      } else {
        foreach ($name in @('Desktop', 'CommonDesktopDirectory', 'Programs', 'CommonPrograms')) {
          $folder = [Environment]::GetFolderPath($name)
          if (-not [string]::IsNullOrWhiteSpace($folder)) { [void]$roots.Add($folder) }
        }
      }

      $shell = New-Object -ComObject WScript.Shell
      $links = New-Object System.Collections.ArrayList
      $warnings = New-Object System.Collections.ArrayList
      $seenRoots = @{}
      $seenLinks = @{}
      foreach ($root in $roots) {
        try {
          $fullRoot = [System.IO.Path]::GetFullPath([string]$root)
        } catch {
          [void]$warnings.Add("Invalid shortcut folder: $($_.Exception.Message)")
          continue
        }
        $rootKey = $fullRoot.ToLowerInvariant()
        if ($seenRoots.ContainsKey($rootKey)) { continue }
        $seenRoots[$rootKey] = $true
        if (-not [System.IO.Directory]::Exists($fullRoot)) { continue }

        $pending = New-Object System.Collections.Stack
        $pending.Push($fullRoot)
        while ($pending.Count -gt 0) {
          $current = [string]$pending.Pop()
          try {
            foreach ($child in [System.IO.Directory]::EnumerateDirectories($current)) {
              $pending.Push($child)
            }
          } catch {
            [void]$warnings.Add("Could not scan a shortcut subfolder: $($_.Exception.Message)")
          }
          try {
            foreach ($file in [System.IO.Directory]::EnumerateFiles($current, '*.lnk')) {
              $linkKey = [string]$file
              $linkKey = $linkKey.ToLowerInvariant()
              if ($seenLinks.ContainsKey($linkKey)) { continue }
              $seenLinks[$linkKey] = $true
              try {
                $shortcut = $shell.CreateShortcut([string]$file)
                [void]$links.Add([pscustomobject]@{
                  path = [string]$file
                  targetPath = [string]$shortcut.TargetPath
                  arguments = [string]$shortcut.Arguments
                  iconLocation = [string]$shortcut.IconLocation
                })
              } catch {
                [void]$warnings.Add("Could not read shortcut '$(Split-Path -Leaf $file)': $($_.Exception.Message)")
              }
            }
          } catch {
            [void]$warnings.Add("Could not scan a shortcut folder: $($_.Exception.Message)")
          }
        }
      }
      Write-Result -Result @{
        ok = $true
        shortcuts = @($links.ToArray())
        warnings = @($warnings.ToArray())
      }
    }

    'set-shortcut-icons' {
      if ($null -eq $request.PSObject.Properties['entries'] -or $null -eq $request.entries) {
        throw 'entries are required.'
      }
      $shell = New-Object -ComObject WScript.Shell
      $results = New-Object System.Collections.ArrayList
      foreach ($entry in @($request.entries)) {
        $path = ''
        try {
          $path = [string]$entry.path
          if ([string]::IsNullOrWhiteSpace($path) -or $path -notmatch '(?i)\.lnk$') {
            throw 'Only .lnk shortcut paths are accepted.'
          }
          $fullPath = [System.IO.Path]::GetFullPath($path)
          if (-not [System.IO.File]::Exists($fullPath)) {
            [void]$results.Add([pscustomobject]@{ path = $path; ok = $false; code = 'not-found'; error = 'Shortcut not found.' })
            continue
          }
          $value = [string]$entry.iconLocation
          if ([string]::IsNullOrWhiteSpace($value)) { $value = ',0' }
          $shortcut = $shell.CreateShortcut($fullPath)
          $shortcut.IconLocation = $value
          $shortcut.Save()
          $readBack = $shell.CreateShortcut($fullPath)
          [void]$results.Add([pscustomobject]@{
            path = $fullPath
            ok = $true
            iconLocation = [string]$readBack.IconLocation
          })
        } catch {
          [void]$results.Add([pscustomobject]@{
            path = $path
            ok = $false
            code = 'write-failed'
            error = $_.Exception.Message
          })
        }
      }
      Write-Result -Result @{ ok = $true; results = @($results.ToArray()) }
    }
  }
} catch {
  $message = $_.Exception.Message
  if ([string]::IsNullOrWhiteSpace($message)) { $message = 'The Windows helper failed.' }
  Write-Result -Result @{ ok = $false; error = $message } -Code 1
}
