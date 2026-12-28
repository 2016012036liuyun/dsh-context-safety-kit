import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSnapshotHistory } from '../lib/snapshot-history.js'

// Exercises the real packaged snapshot.ps1 only for new/list/show against a
// temporary fake DSH home and temporary snapshot roots. Restore is invoked
// only for cases that must be refused during validation, before any process or
// filesystem change. No real DSH home, snapshot folder or rollback is touched.
if (process.platform !== 'win32') {
  console.log('script-smoke: skipped (Windows PowerShell 5.1 is required)')
  process.exit(0)
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const scriptPath = join(packageRoot, 'bin', 'snapshot.ps1')
const windowsPowerShell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const powerShell = existsSync(windowsPowerShell) ? windowsPowerShell : 'powershell.exe'

const base = await mkdtemp(join(tmpdir(), 'dsh-snapshot-script-smoke-'))
const envRoot = join(base, 'env snap root')
const envHome = join(base, 'env dsh home')
const explicitRoot = join(base, 'explicit snap root')
const explicitHome = join(base, 'explicit dsh home')
const extraDir = join(base, 'extra include data')
const otherHome = join(base, 'other dsh home')
const unusedRoot = join(base, 'unused snap root')
const hostRoot = join(base, 'host integration snap root')
const hostHome = join(base, 'host integration dsh home')

function runScript(args, envOverrides = {}) {
  const env = { ...process.env, ...envOverrides }
  if (env.DSH_SNAPSHOT_ROOT === '') delete env.DSH_SNAPSHOT_ROOT
  if (env.DSH_HOME === '') delete env.DSH_HOME
  const result = spawnSync(powerShell, [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args,
  ], { env, encoding: 'utf8', timeout: 60000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
  return {
    status: result.status,
    signal: result.signal,
    error: result.error,
    output: `${result.stdout || ''}\n${result.stderr || ''}`.trim(),
  }
}

function expectOk(result, label) {
  assert.equal(result.error, undefined, `${label}: ${result.error}`)
  assert.equal(result.status, 0, `${label} failed: ${result.output}`)
  return result.output
}

function expectRefused(result, pattern, label) {
  assert.equal(result.error, undefined, `${label}: ${result.error}`)
  assert.notEqual(result.status, 0, `${label} unexpectedly succeeded: ${result.output}`)
  assert.match(result.output, pattern, `${label} diagnostic: ${result.output}`)
}

function parseJson(text) {
  return JSON.parse(text.replace(/^\uFEFF/, ''))
}

async function writeHome(home, label) {
  await mkdir(join(home, 'nested'), { recursive: true })
  const files = [
    ['settings.json', `{"label":${JSON.stringify(label)}}\n`],
    ['nested', 'notes.txt', `notes for ${label}\n`],
  ]
  let bytes = 0
  for (const parts of files) {
    const content = parts[parts.length - 1]
    const target = join(home, ...parts.slice(0, -1))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
    bytes += Buffer.byteLength(content)
  }
  return { files: files.length, bytes }
}

const envSizes = await writeHome(envHome, 'env-defaults')
const explicitSizes = await writeHome(explicitHome, 'explicit')
await writeHome(otherHome, 'other')
await mkdir(extraDir, { recursive: true })
const extraContent = 'extra directory content\n'
await writeFile(join(extraDir, 'extra.txt'), extraContent)

// Run the script with only DSH_HOME / DSH_SNAPSHOT_ROOT in the environment.
const envOverrides = {
  DSH_SNAPSHOT_ROOT: envRoot,
  DSH_HOME: envHome,
  DSH_EXE: '',
  DSH_PID: '',
}
try {
  const help = expectOk(runScript(['help'], envOverrides), 'help')
  assert.match(help, /DSH_SNAPSHOT_ROOT/)
  assert.match(help, /DSH_HOME/)
  assert.match(help, /-Unattended/)

  const envCreate = expectOk(runScript(['new', '-Label', 'env-defaults'], envOverrides), 'env new')
  const envId = envCreate.match(/Created snapshot:\s*([A-Za-z0-9][A-Za-z0-9._-]*)/)?.[1]
  assert.ok(envId, `missing created id in: ${envCreate}`)
  const envManifest = parseJson(await readFile(join(envRoot, envId, 'manifest.json'), 'utf8'))
  assert.equal(envManifest.formatVersion, 1)
  assert.equal(envManifest.id, envId)
  assert.equal(envManifest.label, 'env-defaults')
  assert.equal(envManifest.kind, 'snapshot')
  assert.equal(envManifest.dshHome.toLowerCase(), resolve(envHome).toLowerCase())
  assert.equal(envManifest.dshFiles, envSizes.files)
  assert.equal(envManifest.dshBytes, envSizes.bytes)
  assert.ok(Array.isArray(envManifest.includes), 'includes must be an array even when empty')
  assert.equal(envManifest.includes.length, 0, 'new snapshots must not add implicit extra directories')
  assert.equal(await readFile(join(envRoot, envId, 'dsh', 'settings.json'), 'utf8'), await readFile(join(envHome, 'settings.json'), 'utf8'))
  assert.equal(await readFile(join(envRoot, envId, 'dsh', 'nested', 'notes.txt'), 'utf8'), await readFile(join(envHome, 'nested', 'notes.txt'), 'utf8'))
  assert.deepEqual((await readdir(join(envRoot, envId))).sort(), ['dsh', 'manifest.json'])

  const envList = expectOk(runScript(['list'], envOverrides), 'env list')
  assert.ok(envList.includes(envId), envList)
  assert.ok(envList.toLowerCase().includes(resolve(envRoot).toLowerCase()), envList)
  const envShow = expectOk(runScript(['show', envId], envOverrides), 'env show')
  assert.ok(envShow.includes(envId), envShow)
  assert.ok(envShow.includes('env-defaults'), envShow)

  // Host -> packaged snapshot.ps1 integration: createSnapshotHistory with its
  // default packaged scriptPath writes into the explicitly configured root
  // and copies the explicitly configured fake DSH home.
  const hostSizes = await writeHome(hostHome, 'host-integration')
  const hostHistory = createSnapshotHistory({ root: hostRoot, dshHome: hostHome })
  const hostCreated = await hostHistory.create({ label: 'host-integrated' })
  assert.equal(hostCreated.snapshot.label, 'host-integrated')
  assert.equal(hostCreated.snapshot.restorable, true)
  assert.equal(hostCreated.snapshot.sizeBytes, hostSizes.bytes)
  const hostManifest = parseJson(await readFile(join(hostRoot, hostCreated.id, 'manifest.json'), 'utf8'))
  assert.equal(hostManifest.id, hostCreated.id)
  assert.equal(hostManifest.dshFiles, hostSizes.files)
  assert.equal(hostManifest.dshBytes, hostSizes.bytes)
  assert.equal(hostManifest.dshHome.toLowerCase(), resolve(hostHome).toLowerCase())
  assert.equal(hostManifest.includes.length, 0)
  assert.equal(await readFile(join(hostRoot, hostCreated.id, 'dsh', 'settings.json'), 'utf8'), await readFile(join(hostHome, 'settings.json'), 'utf8'))
  assert.ok((await hostHistory.list()).snapshots.some(snapshot => snapshot.id === hostCreated.id))

  // Explicit arguments must win over the environment, and -Include must add
  // only the requested directory.
  const explicitCreate = expectOk(runScript([
    'new', '-Label', 'explicit test',
    '-SnapshotRoot', explicitRoot,
    '-DshHome', explicitHome,
    '-Include', extraDir,
  ], envOverrides), 'explicit new')
  const explicitId = explicitCreate.match(/Created snapshot:\s*([A-Za-z0-9][A-Za-z0-9._-]*)/)?.[1]
  assert.ok(explicitId, `missing created id in: ${explicitCreate}`)
  assert.notEqual(explicitId, envId)
  assert.equal(existsSync(join(envRoot, explicitId)), false, 'explicit root argument should win over DSH_SNAPSHOT_ROOT')
  const explicitManifest = parseJson(await readFile(join(explicitRoot, explicitId, 'manifest.json'), 'utf8'))
  assert.equal(explicitManifest.id, explicitId)
  assert.equal(explicitManifest.label, 'explicit test')
  assert.equal(explicitManifest.dshHome.toLowerCase(), resolve(explicitHome).toLowerCase())
  assert.equal(explicitManifest.dshFiles, explicitSizes.files)
  assert.equal(explicitManifest.dshBytes, explicitSizes.bytes)
  assert.ok(Array.isArray(explicitManifest.includes))
  assert.equal(explicitManifest.includes.length, 1)
  assert.equal(explicitManifest.includes[0].path.toLowerCase(), resolve(extraDir).toLowerCase())
  assert.equal(explicitManifest.includes[0].existed, true)
  assert.equal(explicitManifest.includes[0].backup, 'external-0')
  assert.equal(explicitManifest.includes[0].files, 1)
  assert.equal(explicitManifest.includes[0].bytes, Buffer.byteLength(extraContent))
  assert.equal(await readFile(join(explicitRoot, explicitId, 'external-0', 'extra.txt'), 'utf8'), extraContent)
  assert.equal(existsSync(join(explicitRoot, explicitId, 'external-1')), false)
  assert.equal(existsSync(join(explicitRoot, explicitId, 'dsh', '.dsh-snapshots')), false)
  assert.ok((await stat(join(explicitRoot, explicitId, 'dsh', 'settings.json'))).isFile())

  const explicitList = expectOk(runScript(['list', '-SnapshotRoot', explicitRoot, '-DshHome', explicitHome], envOverrides), 'explicit list')
  assert.ok(explicitList.includes(explicitId), explicitList)
  assert.ok(explicitList.toLowerCase().includes(resolve(explicitRoot).toLowerCase()), explicitList)
  const explicitShow = expectOk(runScript(['show', explicitId, '-SnapshotRoot', explicitRoot, '-DshHome', explicitHome], envOverrides), 'explicit show')
  assert.ok(explicitShow.includes(explicitId), explicitShow)
  assert.ok(explicitShow.includes('explicit test'), explicitShow)
  assert.ok(explicitShow.includes(extraDir), explicitShow)

  const beforeRestoreEntries = (await readdir(explicitRoot, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  const settingsBefore = await readFile(join(explicitHome, 'settings.json'), 'utf8')
  const extraBefore = await readFile(join(extraDir, 'extra.txt'), 'utf8')

  // Fake restore guard: the manifest belongs to explicitHome, but the caller
  // names another DSH home. This must be refused before process handling or
  // any pre-restore snapshot. No DshPid / DshExe is supplied either.
  expectRefused(runScript([
    'restore', explicitId,
    '-SnapshotRoot', explicitRoot,
    '-DshHome', otherHome,
    '-Unattended',
  ], envOverrides), /Refusing to restore/, 'mismatched DSH home restore')
  const afterRestoreEntries = (await readdir(explicitRoot, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  assert.deepEqual(afterRestoreEntries, beforeRestoreEntries, 'refused restore must not create a pre-restore snapshot or log')
  assert.equal(existsSync(join(explicitRoot, 'logs')), false)
  assert.equal(await readFile(join(explicitHome, 'settings.json'), 'utf8'), settingsBefore)
  assert.equal(await readFile(join(extraDir, 'extra.txt'), 'utf8'), extraBefore)

  // Overlap guard: a snapshot root inside the DSH home is refused before any
  // snapshot directory could be created.
  expectRefused(runScript([
    'new', '-Label', 'overlap',
    '-SnapshotRoot', join(explicitHome, '.dsh-snapshots'),
    '-DshHome', explicitHome,
  ], envOverrides), /Refusing overlapping paths/, 'overlapping snapshot root')
  assert.equal(existsSync(join(explicitHome, '.dsh-snapshots')), false)

  // Include guard: the DSH home itself is not a safe extra directory. Paths
  // are validated before the snapshot root or destination is created.
  expectRefused(runScript([
    'new', '-Label', 'unsafe-include',
    '-SnapshotRoot', unusedRoot,
    '-DshHome', explicitHome,
    '-Include', explicitHome,
  ], envOverrides), /Refusing an include path that contains the DSH home/, 'unsafe include')
  assert.equal(existsSync(unusedRoot), false)

  console.log('script-smoke: ok (real packaged snapshot.ps1, temporary fake roots, no rollback)')
} finally {
  await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
