import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSnapshotHistory } from '../lib/snapshot-history.js'

// This smoke test never touches a real snapshot folder, the real DSH home or
// the real snapshot.ps1. It makes the default Host launcher start its real,
// packaged launch-restore.ps1 with a temporary recording fake snapshot script.
// The fake script only records its arguments and exits; it cannot stop or
// restore anything.
const base = await mkdtemp(join(tmpdir(), 'dsh-snapshot-launcher-smoke-'))
const root = join(base, 'snap root with spaces')
const home = join(base, 'dsh home with spaces')
const exe = join(base, 'fake app', 'DSH test.exe')
const id = '20260101-000000-launcher-smoke'
try {
  await mkdir(join(root, id, 'dsh'), { recursive: true })
  await mkdir(join(root, 'bin'), { recursive: true })
  await mkdir(home, { recursive: true })
  await writeFile(join(root, id, 'manifest.json'), JSON.stringify({
    formatVersion: 1, id, createdAt: '2026-01-01T00:00:00Z', label: 'launcher-smoke',
    kind: 'snapshot', dshHome: home, dshFiles: 0, dshBytes: 1, includes: [],
  }))
  await writeFile(join(root, 'bin', 'snapshot.ps1'), [
    'param(',
    '  [Parameter(Position=0)][string]$Action,',
    '  [Parameter(Position=1)][string]$IdOrLabel,',
    '  [string]$SnapshotRoot,',
    '  [string]$DshHome,',
    '  [string]$DshExe,',
    '  [int]$DshPid,',
    '  [switch]$Unattended',
    ')',
    "$ErrorActionPreference = 'Stop'",
    "$lines = @(",
    "  ('Action=' + $Action),",
    "  ('Id=' + $IdOrLabel),",
    "  ('SnapshotRoot=' + $SnapshotRoot),",
    "  ('DshHome=' + $DshHome),",
    "  ('DshExe=' + $DshExe),",
    "  ('DshPid=' + $DshPid),",
    "  ('Unattended=' + [string]$Unattended.isPresent)",
    ')',
    "[IO.File]::WriteAllLines((Join-Path $PSScriptRoot 'received.txt'), [string[]]$lines, (New-Object Text.UTF8Encoding($false)))",
    'exit 0',
  ].join('\r\n'))

  const history = createSnapshotHistory({
    root,
    dshHome: home,
    dshExe: exe,
    dshPid: 424242,
    scriptPath: join(root, 'bin', 'snapshot.ps1'),
    // No launch override: exercise the real hidden launcher and the packaged
    // launch-restore.ps1 bridge.
  })
  const accepted = await history.restore({ id, confirm: 'ROLLBACK' })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.id, id)

  let text = null
  for (let attempt = 0; attempt < 80; attempt++) {
    await new Promise(resolveWait => setTimeout(resolveWait, 250))
    try { text = await readFile(join(root, 'bin', 'received.txt'), 'utf8'); break } catch {}
  }
  assert.ok(text !== null, 'the hidden launcher did not reach the fake snapshot script')
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/)
  assert.deepEqual(lines, [
    'Action=restore',
    `Id=${id}`,
    `SnapshotRoot=${root}`,
    `DshHome=${home}`,
    `DshExe=${exe}`,
    'DshPid=424242',
    'Unattended=True',
  ])
  console.log('launcher-smoke: ok (real packaged launcher, temporary fake script only)')
} finally {
  await new Promise(resolveWait => setTimeout(resolveWait, 250))
  await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
