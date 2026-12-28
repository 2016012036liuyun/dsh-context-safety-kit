import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { zstdCompressSync } from 'node:zlib'

import {
  DSH_HOME, PACKAGE_NAME, ROUTE_BASE, SNAPSHOT_ROOT,
  createSnapshotHistory, defaultDshHome, defaultSnapshotRoot,
} from '../lib/snapshot-history.js'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

// A fake snapshot script that lives in a temp folder. It records the arguments
// it received, then writes only inside the SnapshotRoot it was given. It never
// reads a real DSH home and never stops a process.
function fakeSnapshotScript({ delayMs = 0, failLabel = 'TRIGGER_CREATE_FAILURE' } = {}) {
  return [
    'param(',
    '  [Parameter(Position=0)][string]$Action,',
    '  [string]$Label,',
    '  [string]$SnapshotRoot,',
    '  [string]$DshHome,',
    '  [string]$DshExe',
    ')',
    "$ErrorActionPreference = 'Stop'",
    "if ($Action -ne 'new') { [Console]::Error.WriteLine('fake script supports new only'); exit 9 }",
    "if ([string]::IsNullOrWhiteSpace($SnapshotRoot) -or -not (Test-Path -LiteralPath $SnapshotRoot -PathType Container)) { [Console]::Error.WriteLine('fake root missing'); exit 8 }",
    `if ($Label -eq ${psQuote(failLabel)}) { [Console]::Error.WriteLine('fake creation failure'); exit 7 }`,
    `$record = [pscustomobject]@{ label = $Label; snapshotRoot = $SnapshotRoot; dshHome = $DshHome; dshExe = $DshExe } | ConvertTo-Json -Compress`,
    "[IO.File]::WriteAllText((Join-Path $SnapshotRoot 'create-args.json'), $record, (New-Object Text.UTF8Encoding($false)))",
    delayMs > 0 ? `Start-Sleep -Milliseconds ${Number(delayMs)}` : '',
    "$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'",
    "$suffix = [guid]::NewGuid().ToString('N').Substring(0, 6)",
    '$id = "$stamp-$suffix-created"',
    '$dest = Join-Path $SnapshotRoot $id',
    "New-Item -ItemType Directory -Path (Join-Path $dest 'dsh') -Force | Out-Null",
    "$manifest = [pscustomobject]@{ formatVersion = 1; id = $id; createdAt = (Get-Date).ToString('o'); label = $Label; kind = 'snapshot'; dshHome = $DshHome; dshFiles = 1; dshBytes = 123; includes = @() }",
    '$json = $manifest | ConvertTo-Json -Depth 6',
    "[IO.File]::WriteAllText((Join-Path $dest 'manifest.json'), $json, (New-Object Text.UTF8Encoding($false)))",
    'Write-Output "Created snapshot: $id"',
    'exit 0',
  ].filter(Boolean).join('\r\n')
}

async function makeFakeRoot(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-snapshot-create-test-'))
  const dshHome = join(root, 'fake-dsh-home')
  await mkdir(join(root, 'bin'), { recursive: true })
  await mkdir(dshHome, { recursive: true })
  await writeFile(join(root, 'bin', 'snapshot.ps1'), fakeSnapshotScript(options))
  return { root, dshHome, scriptPath: join(root, 'bin', 'snapshot.ps1'), cleanup: () => rm(root, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------------
// Manifest and static client checks
// ---------------------------------------------------------------------------

assert.equal(pkg.name, 'dsh-snapshot-history')
assert.equal(PACKAGE_NAME, 'dsh-snapshot-history')
assert.equal(pkg.version, '1.2.0')
assert.equal(pkg.private, false)
assert.equal(pkg.license, 'MIT')
assert.equal(pkg.type, 'module')
assert.deepEqual(pkg.repository, {
  type: 'git',
  url: 'https://github.com/2016012036liuyun/dsh-context-safety-kit',
  directory: 'packages/dsh-snapshot-history',
})
assert.equal(pkg.engines.dsh, '^0.3.0-rc.5 || ^0.4.0-rc.1')
assert.equal(pkg.dependencies, undefined)
assert.equal(pkg.devDependencies, undefined)
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
assert.deepEqual(pkg.dsh.client.inject, [
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-sidebar',
])
for (const file of [
  'index.js', 'client.js', 'lib/snapshot-history.js', 'bin/snapshot.ps1', 'launch-restore.ps1',
  'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg', 'README.md',
  'README.zh-CN.md', 'docs/DETAIL.md', 'LICENSE',
]) {
  assert.ok(pkg.files.includes(file), `package.json files is missing ${file}`)
}
assert.deepEqual(pkg.exports, {
  '.': './index.js',
  './client': './client.js',
  './locale/*.json': './locale/*.json',
  './icon': './icon.svg',
})
assert.equal(ROUTE_BASE, '/dsh-plugin/dsh-snapshot-history')

// Default path helpers are pure functions over the supplied environment.
assert.equal(defaultSnapshotRoot({}), join(homedir(), '.dsh-snapshots'))
assert.equal(defaultDshHome({}), join(homedir(), '.dsh'))
assert.equal(defaultSnapshotRoot({ DSH_SNAPSHOT_ROOT: '  ' }), join(homedir(), '.dsh-snapshots'))
assert.equal(defaultDshHome({ DSH_HOME: '' }), join(homedir(), '.dsh'))
assert.throws(() => defaultSnapshotRoot({ DSH_SNAPSHOT_ROOT: 'relative-snapshots' }), /DSH_SNAPSHOT_ROOT must be an absolute path/)
assert.throws(() => defaultDshHome({ DSH_HOME: 'relative-home' }), /DSH_HOME must be an absolute path/)
assert.equal(SNAPSHOT_ROOT, defaultSnapshotRoot(process.env))
assert.equal(DSH_HOME, defaultDshHome(process.env))

const envTemp = await mkdtemp(join(tmpdir(), 'dsh-snapshot-env-test-'))
try {
  const envRoot = join(envTemp, 'snapshots')
  const envHome = join(envTemp, 'home')
  await mkdir(envRoot, { recursive: true })
  await mkdir(envHome, { recursive: true })
  const savedRoot = process.env.DSH_SNAPSHOT_ROOT
  const savedHome = process.env.DSH_HOME
  process.env.DSH_SNAPSHOT_ROOT = envRoot
  process.env.DSH_HOME = envHome
  try {
    const isolated = await import(new URL(`../lib/snapshot-history.js?env-test=${Date.now()}`, import.meta.url).href)
    assert.equal(isolated.SNAPSHOT_ROOT, resolve(envRoot))
    assert.equal(isolated.DSH_HOME, resolve(envHome))
    const envList = await isolated.createSnapshotHistory({ launch: async () => {} }).list()
    assert.equal(envList.root, resolve(envRoot))
    assert.equal(envList.rootExists, true)
    assert.deepEqual(envList.snapshots, [])
  } finally {
    if (savedRoot === undefined) delete process.env.DSH_SNAPSHOT_ROOT
    else process.env.DSH_SNAPSHOT_ROOT = savedRoot
    if (savedHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = savedHome
  }
} finally {
  await rm(envTemp, { recursive: true, force: true })
}

const clientSource = await readFile(join(packageRoot, 'client.js'), 'utf8')
let definition
const loaderWindow = { __ModuleLoader__: { load(value) { definition = value } } }
vm.runInNewContext(clientSource, { window: loaderWindow }, { filename: join(packageRoot, 'client.js') })
assert.equal(definition.id, pkg.name)
assert.equal(typeof definition.factory, 'function')
assert.ok(clientSource.includes(`id: '${pkg.name}'`))
assert.ok(clientSource.includes(`const PACKAGE_NAME = '${pkg.name}'`))
assert.ok(clientSource.includes('const PANEL_ID = PACKAGE_NAME'))
assert.ok(clientSource.includes(`const NS = PACKAGE_NAME`))
assert.ok(clientSource.includes(`const API_BASE = '/dsh-plugin/${pkg.name}'`))

const fakeReact = {
  createElement(...args) { return args },
  useState() {}, useEffect() {}, useMemo() {}, useRef() {}, useCallback() {},
}
const client = definition.factory(name => {
  if (name === 'react') return fakeReact
  throw new Error(`unexpected require: ${name}`)
})
assert.deepEqual(Array.from(client.inject), ['slots', 'layout', 'locale'])

function createClientHarness() {
  const registrations = []
  const effects = []
  const dicts = {}
  const panelCalls = []
  let active = 'zh'
  let activePanelId = 'plugins'
  const ctx = {
    effect(callback, label) {
      const result = callback()
      effects.push({ label, dispose: result })
      return result
    },
    locale: {
      register(ns, locale, dict) { dicts[locale] = dict; return () => {} },
      bind() {
        return (key, params) => {
          let text = dicts[active][key] ?? key
          if (params) {
            for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value))
          }
          return text
        }
      },
      getLocale() { return { active } },
    },
    slots: {
      inject(slotName, callback) { return callback() },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
    layout: {
      panelInfo: { getSnapshot: () => ({ activePanelId }) },
      selectPanel(id) { panelCalls.push(id); activePanelId = id },
    },
  }
  return {
    ctx, registrations, effects, dicts, panelCalls,
    setActive(value) { active = value },
    setPanel(value) { activePanelId = value },
  }
}

const clientHarness = createClientHarness()
client.apply(clientHarness.ctx)
assert.deepEqual(Object.keys(clientHarness.dicts).sort(), ['en', 'zh'])
assert.deepEqual(Object.keys(clientHarness.dicts.zh).sort(), Object.keys(clientHarness.dicts.en).sort())
const usedKeys = new Set([...clientSource.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]))
for (const key of usedKeys) {
  assert.ok(Object.prototype.hasOwnProperty.call(clientHarness.dicts.zh, key), `missing zh key: ${key}`)
  assert.ok(Object.prototype.hasOwnProperty.call(clientHarness.dicts.en, key), `missing en key: ${key}`)
}
assert.ok(usedKeys.size > 40)
assert.equal(clientHarness.registrations.length, 2)
const main = clientHarness.registrations.find(entry => entry.options.name === 'main')
const sidebar = clientHarness.registrations.find(entry => entry.options.name === 'sidebar.panellist')
assert.ok(main && sidebar)
assert.equal(main.options.key, pkg.name)
assert.equal(main.options.locale, pkg.name)
assert.equal(sidebar.options.id, pkg.name)
assert.equal(sidebar.options.locale, pkg.name)
assert.equal(sidebar.options.label(), '快照历史')
clientHarness.setActive('en')
assert.equal(sidebar.options.label(), 'Snapshot history')
const mainInjected = main.options.inject()
assert.equal(mainInjected.getLocaleId(), 'en')
mainInjected.onBack()
assert.deepEqual(clientHarness.panelCalls, [null])

for (const key of [
  'confirmation-required', 'restore-in-progress', 'restore-blocked-by-create', 'snapshot-not-found',
  'snapshot-not-restorable', 'snapshot-script-missing', 'restore-helper-missing', 'restore-launch-failed',
  'create-in-progress', 'invalid-label', 'create-timeout', 'create-failed', 'forbidden',
]) {
  assert.ok(clientSource.includes(`'${key}':`), `missing error mapping: ${key}`)
}
const errorKeyTargets = [...clientSource.matchAll(/'(error[A-Z][A-Za-z]+)'/g)].map(match => match[1])
for (const target of new Set(errorKeyTargets)) {
  assert.ok(Object.prototype.hasOwnProperty.call(clientHarness.dicts.en, target), `missing error locale key: ${target}`)
  assert.ok(Object.prototype.hasOwnProperty.call(clientHarness.dicts.zh, target), `missing error zh locale key: ${target}`)
}

// The client shows the configured root returned by the Host; its initial
// placeholder is profile-relative rather than a concrete drive or user path.
assert.ok(clientSource.includes("const DEFAULT_ROOT = '~/.dsh-snapshots'"))

clientHarness.setPanel(pkg.name)
for (const effect of [...clientHarness.effects].reverse()) if (typeof effect.dispose === 'function') effect.dispose()
assert.deepEqual(clientHarness.panelCalls.at(-1), null)
const unrelatedHarness = createClientHarness()
unrelatedHarness.setPanel('plugins')
client.apply(unrelatedHarness.ctx)
for (const effect of [...unrelatedHarness.effects].reverse()) if (typeof effect.dispose === 'function') effect.dispose()
assert.equal(unrelatedHarness.panelCalls.length, 0)
assert.equal(unrelatedHarness.ctx.layout.panelInfo.getSnapshot().activePanelId, 'plugins')

const cssMatch = clientSource.match(/const CSS = `([\s\S]*?)`\n/)
assert.ok(cssMatch)
const css = cssMatch[1]
assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length)
const variables = [...css.matchAll(/var\((--[a-zA-Z0-9-]+)/g)].map(match => match[1])
for (const variable of variables) {
  assert.ok(variable.startsWith('--dsw-alias-') || variable === '--dsh-frame-top-clearance', `unexpected CSS variable: ${variable}`)
}
assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(clientSource), false, 'literal colours in client runtime')

for (const locale of ['en', 'zh']) {
  const meta = JSON.parse(await readFile(join(packageRoot, 'locale', `${locale}.json`), 'utf8'))
  assert.equal(typeof meta.meta.title, 'string')
  assert.ok(meta.meta.title.length > 0)
  assert.equal(typeof meta.meta.description, 'string')
  assert.ok(meta.meta.description.length > 40)
  assert.equal('detail' in meta.meta, false)
  assert.ok(meta.meta.description.includes('DSH_SNAPSHOT_ROOT'))
  assert.ok(meta.meta.description.includes('.dsh-snapshots'))
}
const icon = await readFile(join(packageRoot, 'icon.svg'), 'utf8')
assert.match(icon, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="36" height="36" viewBox="0 0 36 36">/)
assert.ok(Buffer.byteLength(icon) < 256 * 1024)
const patch = await readFile(join(packageRoot, 'cordis.patch.yml'), 'utf8')
assert.ok(patch.trimStart().startsWith('- insert:'))
assert.ok(patch.includes(`id: '${pkg.name}:plugin'`))
assert.ok(patch.includes(`name: '${pkg.name}'`))
assert.equal(/group:|!!js|&[a-z]|\*[a-z]|include:/.test(patch), false)
const documentedFiles = ['README.md', 'README.zh-CN.md', 'docs/DETAIL.md', 'bin/snapshot.ps1', 'launch-restore.ps1']
for (const name of documentedFiles) {
  const text = await readFile(join(packageRoot, name), 'utf8')
  assert.ok(text.includes('DSH_SNAPSHOT_ROOT'), `expected path override documentation in ${name}`)
}
for (const name of ['README.md', 'README.zh-CN.md']) {
  const text = await readFile(join(packageRoot, name), 'utf8')
  assert.ok(text.includes('snapshot.ps1'))
  assert.ok(text.includes('ROLLBACK'))
  assert.ok(text.includes('DSH_SNAPSHOT_ROOT'))
  assert.ok(text.includes('DSH_HOME'))
}

// ---------------------------------------------------------------------------
// Host fixture: invalid, incomplete and restorable snapshots
// ---------------------------------------------------------------------------

const fixture = await mkdtemp(join(tmpdir(), 'dsh-snapshot-history-test-'))
const fixtureHome = join(fixture, 'fake-dsh-home')
const fixtureSnapshots = join(fixture, 'snapshots')
const fixtureExtra = join(fixture, 'extra-data')
const badId = '20260101-000000-bad'
const goodId = '20260102-000000-good'
const backupId = '20260103-000000-pre-restore-20260102-000000-good'
const baselineId = '20251231-000000-baseline'
try {
  await mkdir(fixtureHome, { recursive: true })
  await mkdir(fixtureExtra, { recursive: true })
  await mkdir(join(fixtureSnapshots, badId), { recursive: true })
  await mkdir(join(fixtureSnapshots, goodId), { recursive: true })
  await mkdir(join(fixtureSnapshots, backupId, 'dsh'), { recursive: true })
  await mkdir(join(fixtureSnapshots, baselineId, 'dsh'), { recursive: true })
  await writeFile(join(fixtureSnapshots, badId, 'manifest.json'), '{ not json')
  await writeFile(join(fixtureSnapshots, goodId, 'manifest.json'), JSON.stringify({
    formatVersion: 1, id: goodId, createdAt: '2026-01-02T00:00:00Z', label: 'good', kind: 'snapshot',
    dshHome: fixtureHome, dshBytes: 20, includes: [],
  }))
  await writeFile(join(fixtureSnapshots, baselineId, 'manifest.json'), JSON.stringify({
    formatVersion: 1, id: baselineId, createdAt: '2025-12-31T00:00:00Z', label: 'baseline', kind: 'baseline',
    dshHome: fixtureHome, dshBytes: 10, includes: [],
  }))
  await writeFile(join(fixtureSnapshots, backupId, 'manifest.json'), JSON.stringify({
    formatVersion: 1, id: backupId, createdAt: '2026-01-03T00:00:00Z', label: 'pre-restore-good', kind: 'snapshot',
    dshHome: fixtureHome, dshBytes: 30, includes: [{ path: fixtureExtra, existed: true, backup: 'external-0', files: 1, bytes: 5 }],
  }))

  // Two session log files and one projection cache: one cached title, one
  // title recovered from the compressed log, and one untitled session.
  const cachedId = 'session-aaaaaaaa-1111-4111-8111-111111111111'
  const fallbackId = 'session-bbbbbbbb-2222-4222-8222-222222222222'
  const untitledId = 'session-cccccccc-3333-4333-8333-333333333333'
  for (const id of [cachedId, fallbackId, untitledId]) {
    await mkdir(join(fixtureSnapshots, backupId, 'dsh', 'sessions', 'workspace-one', id), { recursive: true })
  }
  const writeLog = (id, lines) => writeFile(
    join(fixtureSnapshots, backupId, 'dsh', 'sessions', 'workspace-one', id, 'session.test.jsonl.zstd'),
    zstdCompressSync(Buffer.from(lines.join('\n'))),
  )
  await writeLog(cachedId, ['{"type":"session/title","data":{"title":"Log title that the cache overrides"},"time":10}'])
  await writeLog(fallbackId, [
    '{"type":"session/title","data":{"title":"Fallback title from log"},"time":20}',
    '{"type":"subagent/descriptor","data":{"label":"Fallback subagent"},"time":30}',
  ])
  await writeLog(untitledId, ['{"type":"other","time":40}'])
  const cacheDir = join(fixtureSnapshots, backupId, 'dsh', 'storages', 'session_projcache', 'sessions')
  await mkdir(cacheDir, { recursive: true })
  await writeFile(join(cacheDir, `${cachedId}.json`), JSON.stringify({
    record: {
      identity: { createdAt: 1000 },
      rows: {
        title: { val: 'Cached title' },
        subagent: { val: { label: 'Cached subagent' } },
        sessionListMetadata: { val: { lastPromptAt: 5000 } },
        titleSnapshot: { val: { title: 'Old title', updatedAt: 4000 } },
      },
    },
  }))

  const tempLaunches = []
  const fixturePassedExe = 'X:\\fixture\\not-a-real-dsh.exe'
  const fixtureHistory = createSnapshotHistory({
    root: fixtureSnapshots,
    dshHome: fixtureHome,
    dshExe: fixturePassedExe,
    dshPid: 424242,
    launch: async input => { tempLaunches.push(input) },
  })
  const fixtureList = await fixtureHistory.list()
  assert.equal(fixtureList.root, resolve(fixtureSnapshots))
  assert.equal(fixtureList.rootExists, true)
  assert.equal(fixtureList.snapshots.length, 4)
  assert.deepEqual(fixtureList.snapshots.map(entry => entry.id), [backupId, goodId, baselineId, badId])

  const backup = fixtureList.snapshots.find(entry => entry.id === backupId)
  assert.equal(backup.automaticBackup, true)
  assert.equal(backup.baseline, false)
  assert.equal(backup.restorable, true)
  assert.equal(backup.sizeBytes, 35)
  assert.equal(backup.sessionCount, 3)
  assert.equal(backup.label, 'pre-restore-good')

  const good = fixtureList.snapshots.find(entry => entry.id === goodId)
  assert.equal(good.restorable, false)
  assert.equal(good.invalid, false)
  assert.equal(good.sizeBytes, 20)

  const bad = fixtureList.snapshots.find(entry => entry.id === badId)
  assert.equal(bad.invalid, true)
  assert.equal(bad.invalidCode, 'manifest-invalid')
  assert.equal(bad.restorable, false)
  assert.equal(bad.label, badId)

  const baseline = fixtureList.snapshots.find(entry => entry.id === baselineId)
  assert.equal(baseline.baseline, true)
  assert.equal(baseline.restorable, true)
  assert.equal(baseline.createdAtMs, Date.parse('2025-12-31T00:00:00Z'))

  const summaries = await fixtureHistory.sessions(backupId)
  assert.equal(summaries.id, backupId)
  assert.equal(summaries.sessions.length, 3)
  const cached = summaries.sessions.find(entry => entry.id === cachedId)
  assert.equal(cached.title, 'Cached title')
  assert.equal(cached.subagentLabel, 'Cached subagent')
  assert.ok(Number.isFinite(cached.lastActivityAt))
  const fallback = summaries.sessions.find(entry => entry.id === fallbackId)
  assert.equal(fallback.title, 'Fallback title from log')
  assert.equal(fallback.subagentLabel, 'Fallback subagent')
  assert.ok(Number.isFinite(fallback.lastActivityAt))
  const untitled = summaries.sessions.find(entry => entry.id === untitledId)
  assert.equal(untitled.title, null)
  assert.equal(untitled.subagentLabel, null)
  for (let index = 1; index < summaries.sessions.length; index++) {
    assert.ok(summaries.sessions[index - 1].lastActivityAt >= summaries.sessions[index].lastActivityAt)
  }
  await assert.rejects(fixtureHistory.sessions('../outside'), error => error.code === 'invalid-snapshot-id' && error.status === 400)
  await assert.rejects(fixtureHistory.sessions('missing'), error => error.code === 'snapshot-not-found' && error.status === 404)

  await assert.rejects(
    fixtureHistory.restore({ id: goodId, confirm: 'ROLLBACK' }),
    error => error.code === 'snapshot-not-restorable' && error.status === 422,
  )
  assert.equal(tempLaunches.length, 0)
  const restored = await fixtureHistory.restore({ id: backupId, confirm: 'ROLLBACK' })
  assert.equal(restored.accepted, true)
  assert.equal(restored.id, backupId)
  assert.equal(tempLaunches.length, 1)
  assert.equal(tempLaunches[0].id, backupId)
  assert.equal(tempLaunches[0].root, resolve(fixtureSnapshots))
  assert.equal(tempLaunches[0].dshHome, resolve(fixtureHome))
  assert.equal(tempLaunches[0].dshExe, fixturePassedExe)
  assert.equal(tempLaunches[0].dshPid, 424242)
  assert.equal(tempLaunches[0].scriptPath, join(packageRoot, 'bin', 'snapshot.ps1'))
  assert.equal(tempLaunches[0].launcherPath, join(packageRoot, 'launch-restore.ps1'))
  await assert.rejects(
    fixtureHistory.restore({ id: backupId, confirm: 'ROLLBACK' }),
    error => error.code === 'restore-in-progress' && error.status === 409,
  )
  assert.equal(tempLaunches.length, 1)

  async function httpHarness(history, peerKind = 'owner') {
    const routes = history.routes()
    assert.equal(routes.length, 4)
    for (const route of routes) {
      assert.equal(route.kind, 'exact')
      assert.equal(route.auth, 'required')
      assert.ok(route.path.startsWith(`${ROUTE_BASE}/`))
    }
    const server = createServer(async (request, response) => {
      const route = routes.find(candidate => candidate.path === new URL(request.url, 'http://test').pathname)
      if (!route) {
        response.statusCode = 404
        response.end('not found')
        return
      }
      await route.handler(request, response, { principal: { kind: peerKind } })
    })
    await new Promise((resolvePromise, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolvePromise)
    })
    const address = server.address()
    const base = `http://127.0.0.1:${address.port}`
    return {
      base,
      close: () => new Promise((resolvePromise, reject) => server.close(error => error ? reject(error) : resolvePromise())),
    }
  }

  const routeLaunches = []
  const routeHistory = createSnapshotHistory({
    root: fixtureSnapshots,
    dshHome: fixtureHome,
    launch: async input => { routeLaunches.push(input) },
  })
  const owner = await httpHarness(routeHistory)
  try {
    let response = await fetch(`${owner.base}${ROUTE_BASE}/snapshots`)
    let body = await response.json()
    assert.equal(response.status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.root, resolve(fixtureSnapshots))
    assert.equal(body.rootExists, true)
    assert.equal(body.snapshots.length, 4)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')

    response = await fetch(`${owner.base}${ROUTE_BASE}/sessions?id=${encodeURIComponent(backupId)}`)
    body = await response.json()
    assert.equal(response.status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.id, backupId)
    assert.equal(body.sessions.length, 3)

    response = await fetch(`${owner.base}${ROUTE_BASE}/sessions?id=..%2Foutside`)
    body = await response.json()
    assert.equal(response.status, 400)
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'invalid-snapshot-id')

    response = await fetch(`${owner.base}${ROUTE_BASE}/create`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 42 }),
    })
    body = await response.json()
    assert.equal(response.status, 400)
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'invalid-label')

    response = await fetch(`${owner.base}${ROUTE_BASE}/create`)
    body = await response.json()
    assert.equal(response.status, 405)
    assert.equal(body.error.code, 'method-not-allowed')

    response = await fetch(`${owner.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: backupId, confirm: 'rollback' }),
    })
    body = await response.json()
    assert.equal(response.status, 400)
    assert.equal(body.error.code, 'confirmation-required')
    assert.equal(routeLaunches.length, 0)

    response = await fetch(`${owner.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'missing-snapshot', confirm: 'ROLLBACK' }),
    })
    body = await response.json()
    assert.equal(response.status, 404)
    assert.equal(body.error.code, 'snapshot-not-found')
    assert.equal(routeLaunches.length, 0)

    response = await fetch(`${owner.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: goodId, confirm: 'ROLLBACK' }),
    })
    body = await response.json()
    assert.equal(response.status, 422)
    assert.equal(body.error.code, 'snapshot-not-restorable')
    assert.equal(routeLaunches.length, 0)

    response = await fetch(`${owner.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: backupId, confirm: 'ROLLBACK' }),
    })
    body = await response.json()
    assert.equal(response.status, 202)
    assert.equal(body.ok, true)
    assert.equal(body.accepted, true)
    assert.equal(body.id, backupId)
    assert.equal(routeLaunches.length, 1)
    assert.equal(routeLaunches[0].id, backupId)
    assert.equal(routeLaunches[0].root, resolve(fixtureSnapshots))
    assert.equal(routeLaunches[0].dshHome, resolve(fixtureHome))
    assert.equal(routeLaunches[0].launcherPath, join(packageRoot, 'launch-restore.ps1'))
    assert.equal(routeLaunches[0].scriptPath, join(packageRoot, 'bin', 'snapshot.ps1'))
    assert.equal(routeLaunches[0].dshExe, (process.env.DSH_EXE && process.env.DSH_EXE.trim()) || process.execPath)
    assert.equal(routeLaunches[0].dshPid, process.pid)

    response = await fetch(`${owner.base}${ROUTE_BASE}/create`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'after-restore' }),
    })
    body = await response.json()
    assert.equal(response.status, 409)
    assert.equal(body.error.code, 'restore-in-progress')

    response = await fetch(`${owner.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: backupId, confirm: 'ROLLBACK' }),
    })
    body = await response.json()
    assert.equal(response.status, 409)
    assert.equal(body.error.code, 'restore-in-progress')
    assert.equal(routeLaunches.length, 1)

    response = await fetch(`${owner.base}${ROUTE_BASE}/snapshots`, { method: 'POST' })
    body = await response.json()
    assert.equal(response.status, 405)
    assert.equal(body.error.code, 'method-not-allowed')

    response = await fetch(`${owner.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{broken',
    })
    body = await response.json()
    assert.equal(response.status, 400)
    assert.equal(body.error.code, 'invalid-json')
  } finally {
    await owner.close()
  }

  const guest = await httpHarness(createSnapshotHistory({
    root: fixtureSnapshots, dshHome: fixtureHome, launch: async () => {},
  }), 'guest')
  try {
    let response = await fetch(`${guest.base}${ROUTE_BASE}/snapshots`)
    let body = await response.json()
    assert.equal(response.status, 403)
    assert.equal(body.error.code, 'forbidden')
    response = await fetch(`${guest.base}${ROUTE_BASE}/create`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: 'guest' }),
    })
    body = await response.json()
    assert.equal(response.status, 403)
    assert.equal(body.error.code, 'forbidden')
    response = await fetch(`${guest.base}${ROUTE_BASE}/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: backupId, confirm: 'ROLLBACK' }),
    })
    body = await response.json()
    assert.equal(response.status, 403)
    assert.equal(body.error.code, 'forbidden')
  } finally {
    await guest.close()
  }
} finally {
  await rm(fixture, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------
// Creation against temporary fake script roots only
// ---------------------------------------------------------------------------

const createFixture = await makeFakeRoot()
const createHistory = createSnapshotHistory({
  root: createFixture.root,
  dshHome: createFixture.dshHome,
  scriptPath: createFixture.scriptPath,
  launch: async () => {},
})
try {
  for (const badInput of [
    { label: 42 },
    { label: 'first line\nsecond line' },
    { label: '长'.repeat(81) },
  ]) {
    await assert.rejects(createHistory.create(badInput), error => error.code === 'invalid-label' && error.status === 400)
  }

  const first = await createHistory.create({ label: ' 创建测试-中文备注 ' })
  assert.match(first.id, /^\d{8}-\d{6}-\d{3}-[a-f0-9]{6}-created$/)
  assert.equal(first.snapshot.id, first.id)
  assert.equal(first.snapshot.label, '创建测试-中文备注')
  assert.equal(first.snapshot.restorable, true)
  assert.equal(first.snapshot.invalid, false)
  assert.equal(first.snapshot.automaticBackup, false)
  assert.equal(first.snapshot.baseline, false)
  assert.equal(first.snapshot.sessionCount, 0)
  assert.equal(first.snapshot.sizeBytes, 123)
  const recordedArgs = JSON.parse(await readFile(join(createFixture.root, 'create-args.json'), 'utf8'))
  assert.equal(recordedArgs.label, '创建测试-中文备注')
  assert.equal(recordedArgs.snapshotRoot, resolve(createFixture.root))
  assert.equal(recordedArgs.dshHome, resolve(createFixture.dshHome))
  assert.equal(recordedArgs.dshExe, (process.env.DSH_EXE && process.env.DSH_EXE.trim()) || process.execPath)

  let listed = await createHistory.list()
  assert.equal(listed.rootExists, true)
  assert.equal(listed.snapshots.length, 1)
  assert.equal(listed.snapshots[0].id, first.id)
  assert.equal(listed.snapshots[0].label, '创建测试-中文备注')
  assert.equal(listed.snapshots[0].restorable, true)
  assert.deepEqual((await createHistory.sessions(first.id)).sessions, [])

  const second = await createHistory.create({ label: '   ' })
  assert.equal(second.snapshot.label, 'Manual snapshot')
  assert.equal(second.snapshot.restorable, true)
  assert.notEqual(second.id, first.id)
  listed = await createHistory.list()
  assert.equal(listed.snapshots.length, 2)
  assert.ok(listed.snapshots.some(snapshot => snapshot.id === first.id && snapshot.restorable))
  assert.ok(listed.snapshots.some(snapshot => snapshot.id === second.id && snapshot.restorable && snapshot.label === 'Manual snapshot'))
  await assert.rejects(createHistory.create({ label: 42 }), error => error.code === 'invalid-label')
} finally {
  await createFixture.cleanup()
}

const slowFixture = await makeFakeRoot({ delayMs: 600 })
const slowHistory = createSnapshotHistory({
  root: slowFixture.root, dshHome: slowFixture.dshHome, scriptPath: slowFixture.scriptPath,
})
try {
  const firstCreate = slowHistory.create({ label: 'first-slow-create' })
  await assert.rejects(
    slowHistory.create({ label: 'second-overlapping' }),
    error => error.code === 'create-in-progress' && error.status === 409,
  )
  await assert.rejects(
    slowHistory.restore({ id: 'anything', confirm: 'ROLLBACK' }),
    error => error.code === 'restore-blocked-by-create' && error.status === 409,
  )
  const first = await firstCreate
  assert.equal(first.snapshot.label, 'first-slow-create')
  const second = await slowHistory.create({ label: 'second-after-finish' })
  assert.equal(second.snapshot.label, 'second-after-finish')
  assert.equal((await slowHistory.list()).snapshots.length, 2)
} finally {
  await slowFixture.cleanup()
}

const failFixture = await makeFakeRoot({ failLabel: 'TRIGGER_CREATE_FAILURE' })
const failHistory = createSnapshotHistory({
  root: failFixture.root, dshHome: failFixture.dshHome, scriptPath: failFixture.scriptPath,
})
try {
  await assert.rejects(
    failHistory.create({ label: 'TRIGGER_CREATE_FAILURE' }),
    error => error.code === 'create-failed' && error.status === 500 && /exited with code 7/.test(error.message),
  )
  assert.equal((await failHistory.list()).snapshots.length, 0)
  const recovered = await failHistory.create({ label: 'after-failure' })
  assert.equal(recovered.snapshot.label, 'after-failure')
} finally {
  await failFixture.cleanup()
}

const timeoutFixture = await makeFakeRoot({ delayMs: 5000 })
const timeoutHistory = createSnapshotHistory({
  root: timeoutFixture.root, dshHome: timeoutFixture.dshHome, scriptPath: timeoutFixture.scriptPath, createTimeoutMs: 200,
})
try {
  const started = Date.now()
  await assert.rejects(
    timeoutHistory.create({ label: 'too-slow' }),
    error => error.code === 'create-timeout' && error.status === 504,
  )
  assert.ok(Date.now() - started < 5000, 'timeout should return promptly')
  await assert.rejects(timeoutHistory.create({ label: 'still-too-slow' }), error => error.code === 'create-timeout')
  assert.equal((await timeoutHistory.list()).snapshots.length, 0)
} finally {
  await timeoutFixture.cleanup()
}

const missingRoot = join(tmpdir(), `dsh-snapshot-history-missing-${Date.now()}-${Math.random().toString(16).slice(2)}`)
const missingList = await createSnapshotHistory({ root: missingRoot }).list()
assert.equal(missingList.root, resolve(missingRoot))
assert.equal(missingList.rootExists, false)
assert.deepEqual(missingList.snapshots, [])

console.log('smoke: ok')
