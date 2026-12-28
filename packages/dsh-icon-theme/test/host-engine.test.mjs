import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createIconTheme } from '../lib/icon-theme.js'
import { inspectPng } from '../lib/ico.js'
import { inspectPe } from '../lib/pe.js'
import {
  findX64Exe, hashFile, makeDibIco, makePng, makePngIco, makeTempDir, makeWindowsShortcut,
  readJson, readShortcuts, sha256, upload, writeJson,
} from './helpers.mjs'

const NO_ICON_COLOR = [22, 118, 146]

async function exists(target) {
  try { await fs.lstat(target); return true } catch { return false }
}

function key(target) {
  return path.resolve(target).toLowerCase()
}

function byPath(links) {
  return new Map(links.map(link => [key(link.path), link]))
}

async function expectRejection(promise, code, status) {
  await assert.rejects(promise, error => {
    assert.equal(error.name, 'IconThemeError')
    assert.equal(error.code, code)
    if (status !== undefined) assert.equal(error.status, status)
    return true
  })
}

function fakePeHeader(machine, magic) {
  const buffer = Buffer.alloc(64 + 24 + 240)
  buffer.write('MZ', 0, 'latin1')
  buffer.writeUInt32LE(64, 0x3c)
  buffer.write('PE\0\0', 64, 'latin1')
  buffer.writeUInt16LE(machine, 68)
  buffer.writeUInt16LE(0, 70)
  buffer.writeUInt16LE(240, 84)
  buffer.writeUInt16LE(magic, 88)
  return buffer
}

async function makeFixture(sourceExe, { withShortcuts = true } = {}) {
  const root = await makeTempDir()
  const installDir = path.join(root, 'Installed App With Spaces')
  const resourcesDir = path.join(installDir, 'resources')
  await fs.mkdir(resourcesDir, { recursive: true })
  const exePath = path.join(installDir, 'DeepSeek Harness.exe')
  await fs.copyFile(sourceExe, exePath)
  const initialTray = makePngIco([
    { width: 16, height: 16, png: makePng(16, 16, [90, 90, 90]) },
    { width: 32, height: 32, png: makePng(32, 32, [90, 90, 90]) },
  ])
  const initialPng = makePng(256, 256, [15, 55, 95])
  const trayPath = path.join(resourcesDir, 'tray.ico')
  const pngPath = path.join(resourcesDir, 'icon.png')
  await fs.writeFile(trayPath, initialTray)
  await fs.writeFile(pngPath, initialPng)
  const home = path.join(root, 'Plugin Home With Spaces')
  const currentIco = path.join(home, 'current.ico')
  const metadataPath = path.join(home, 'metadata.json')
  const backupDir = path.join(home, 'backup')
  const manifestPath = path.join(backupDir, 'manifest.json')
  const shortcutRoots = [path.join(root, 'Test Desktop'), path.join(root, 'Test Start Menu')]
  await fs.mkdir(shortcutRoots[0], { recursive: true })
  await fs.mkdir(shortcutRoots[1], { recursive: true })
  const links = {}
  if (withShortcuts) {
    links.direct = {
      path: path.join(shortcutRoots[0], 'DeepSeek Harness.lnk'),
      targetPath: exePath,
      arguments: '',
      iconLocation: 'C:\\Windows\\System32\\shell32.dll,3',
    }
    links.arguments = {
      path: path.join(shortcutRoots[1], 'DSH launcher with arguments.lnk'),
      targetPath: 'C:\\Windows\\System32\\cmd.exe',
      arguments: `/c "${exePath}" --launch`,
      iconLocation: ',0',
    }
    links.unrelated = {
      path: path.join(shortcutRoots[0], 'Unrelated notes.lnk'),
      targetPath: 'C:\\Windows\\System32\\notepad.exe',
      arguments: '',
      iconLocation: 'C:\\Windows\\System32\\notepad.exe,0',
    }
    links.otherLauncher = {
      path: path.join(shortcutRoots[1], 'Different program.lnk'),
      targetPath: 'C:\\Windows\\System32\\cmd.exe',
      arguments: '"/c" "C:\\Windows\\System32\\notepad.exe"',
      iconLocation: ',0',
    }
    for (const spec of Object.values(links)) makeWindowsShortcut(spec.path, spec)
    const actual = byPath(await readShortcuts(shortcutRoots))
    for (const [name, spec] of Object.entries(links)) {
      spec.iconLocation = actual.get(key(spec.path)).iconLocation
      spec.originalBytes = await fs.readFile(spec.path)
      spec.originalSha256 = sha256(spec.originalBytes)
      spec.name = name
    }
  }
  return {
    root, installDir, resourcesDir, exePath, home, currentIco, metadataPath,
    backupDir, manifestPath, shortcutRoots, links, trayPath, pngPath, initialTray, initialPng,
    originalExeHash: await hashFile(exePath),
  }
}

async function cleanupFixture(fixture) {
  if (fixture) await fs.rm(fixture.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

test('real rcedit apply, repeated apply, shortcut backup merge, restore, and simulated restart', { timeout: 300000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const sourceExe = await findX64Exe()
  const fixture = await makeFixture(sourceExe)
  try {
    const options = {
      home: fixture.home,
      dshExe: fixture.exePath,
      shortcutRoots: fixture.shortcutRoots,
      hostStartedAt: new Date(Date.now() - 60000),
    }
    const engine = createIconTheme(options)
    const initial = await engine.status()
    assert.equal(initial.available, true, JSON.stringify(initial.reason))
    assert.equal(initial.customized, false)
    assert.equal(initial.backup.exists, false)
    assert.equal(initial.icon, null)
    assert.equal(initial.state, 'default')
    assert.equal(initial.installation.exeName, 'DeepSeek Harness.exe')

    const icoA = makePngIco([
      { width: 16, height: 16, png: makePng(16, 16, [200, 80, 40]) },
      { width: 32, height: 32, png: makePng(32, 32, NO_ICON_COLOR) },
    ])
    const appliedA = await engine.apply(upload('My Avatar.ICO', icoA))
    assert.equal(appliedA.ok, undefined) // engine results contain status fields; routes add ok
    assert.equal(appliedA.customized, true)
    assert.equal(appliedA.state, 'applied')
    assert.equal(appliedA.icon.fileName, 'My Avatar.ICO')
    assert.equal(appliedA.icon.width, 32)
    assert.equal(appliedA.icon.height, 32)
    assert.equal(appliedA.icon.sizeBytes, icoA.length)
    assert.deepEqual(appliedA.icon.dimensions, [{ width: 32, height: 32 }, { width: 16, height: 16 }])
    assert.equal(appliedA.backup.exists, true)
    assert.equal(appliedA.backup.valid, true)
    assert.equal(appliedA.backup.shortcutCount, 2)
    assert.equal(appliedA.restartRequired, true)

    assert.notEqual(await hashFile(fixture.exePath), fixture.originalExeHash)
    const patchedPe = await inspectPe(fixture.exePath)
    assert.equal(patchedPe.isX64, true)
    assert.equal(patchedPe.hasIconResources, true)
    assert.deepEqual(await fs.readFile(fixture.trayPath), icoA)
    const converted = await fs.readFile(fixture.pngPath)
    assert.deepEqual(inspectPng(converted), { width: 256, height: 256 })
    assert.equal(converted.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.deepEqual(await fs.readFile(fixture.currentIco), icoA)
    const metadata = await readJson(fixture.metadataPath)
    assert.equal(metadata.fileName, 'My Avatar.ICO')
    assert.equal(metadata.width, 32)
    assert.equal(metadata.sizeBytes, icoA.length)

    const manifestA = await readJson(fixture.manifestPath)
    assert.equal(manifestA.state, 'applied')
    assert.equal(manifestA.schemaVersion, 1)
    assert.equal(manifestA.original.exe.sha256, fixture.originalExeHash)
    assert.equal(manifestA.applied.fileName, 'My Avatar.ICO')
    assert.equal(manifestA.applied.installed.exe.sha256, await hashFile(fixture.exePath))
    assert.equal(manifestA.shortcuts.length, 2)
    assert.equal(await hashFile(path.join(fixture.backupDir, 'exe')), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(path.join(fixture.backupDir, 'tray.ico')), fixture.initialTray)
    assert.deepEqual(await fs.readFile(path.join(fixture.backupDir, 'icon.png')), fixture.initialPng)
    for (const record of manifestA.shortcuts) {
      const saved = await fs.readFile(path.join(fixture.backupDir, ...record.backupFile.split('/')))
      assert.equal(sha256(saved), record.backupSha256)
      assert.equal(saved.length, record.backupSizeBytes)
    }
    const retiredA = (await fs.readdir(fixture.installDir))
      .filter(name => name.includes('.icon-old-apply-'))
    assert.equal(retiredA.length, 1)
    assert.equal(await hashFile(path.join(fixture.installDir, retiredA[0])), fixture.originalExeHash)
    assert.equal((await fs.readdir(fixture.installDir)).filter(name => name.includes('.icon-candidate-')).length, 0)

    let currentLinks = byPath(await readShortcuts(fixture.shortcutRoots))
    for (const name of ['direct', 'arguments']) {
      const spec = fixture.links[name]
      const now = currentLinks.get(key(spec.path))
      assert.equal(now.iconLocation, `${fixture.currentIco},0`)
      assert.equal(now.targetPath, spec.targetPath)
      assert.equal(now.arguments, spec.arguments)
    }
    for (const name of ['unrelated', 'otherLauncher']) {
      const spec = fixture.links[name]
      assert.equal(sha256(await fs.readFile(spec.path)), spec.originalSha256, `${name} shortcut must stay byte-identical`)
      assert.equal(currentLinks.get(key(spec.path)).iconLocation, spec.iconLocation)
    }

    const added = {
      path: path.join(fixture.shortcutRoots[0], 'Added after first apply.lnk'),
      targetPath: fixture.exePath,
      arguments: '',
      iconLocation: 'C:\\Windows\\System32\\shell32.dll,5',
    }
    makeWindowsShortcut(added.path, added)
    const addedActual = byPath(await readShortcuts(fixture.shortcutRoots)).get(key(added.path))
    const addedBytes = await fs.readFile(added.path)

    const png256 = makePng(256, 256, [180, 75, 110])
    const icoB = makePngIco([{ width: 256, height: 256, png: png256 }])
    const appliedB = await engine.apply(upload('second icon.ico', icoB))
    assert.equal(appliedB.customized, true)
    assert.equal(appliedB.icon.fileName, 'second icon.ico')
    assert.equal(appliedB.icon.width, 256)
    assert.equal(appliedB.icon.height, 256)
    assert.equal(appliedB.backup.shortcutCount, 3)
    assert.deepEqual(await fs.readFile(fixture.currentIco), icoB)
    assert.deepEqual(await fs.readFile(fixture.trayPath), icoB)
    assert.deepEqual(await fs.readFile(fixture.pngPath), png256, 'an exact embedded 256×256 PNG is preserved')
    const manifestB = await readJson(fixture.manifestPath)
    assert.equal(manifestB.original.exe.sha256, fixture.originalExeHash, 'the first backup never changes on re-apply')
    assert.equal(await hashFile(path.join(fixture.backupDir, 'exe')), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(path.join(fixture.backupDir, 'tray.ico')), fixture.initialTray)
    const addedRecord = manifestB.shortcuts.find(record => key(record.path) === key(added.path))
    assert.ok(addedRecord)
    assert.equal(addedRecord.iconLocation, addedActual.iconLocation)
    assert.equal(await hashFile(path.join(fixture.backupDir, ...addedRecord.backupFile.split('/'))), sha256(addedBytes))
    assert.equal((await fs.readdir(fixture.installDir)).filter(name => name.includes('.icon-old-apply-')).length, 2)
    currentLinks = byPath(await readShortcuts(fixture.shortcutRoots))
    for (const spec of [fixture.links.direct, fixture.links.arguments, added]) {
      assert.equal(currentLinks.get(key(spec.path)).iconLocation, `${fixture.currentIco},0`)
    }
    for (const name of ['unrelated', 'otherLauncher']) {
      const spec = fixture.links[name]
      assert.equal(sha256(await fs.readFile(spec.path)), spec.originalSha256)
    }

    const restored = await engine.restore()
    assert.equal(restored.customized, false)
    assert.equal(restored.icon, null)
    assert.equal(restored.state, 'restored')
    assert.equal(restored.backup.exists, true)
    assert.equal(restored.backup.valid, true)
    assert.equal(restored.restartRequired, true)
    assert.deepEqual(restored.warnings, [])
    assert.equal(await hashFile(fixture.exePath), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(fixture.trayPath), fixture.initialTray)
    assert.deepEqual(await fs.readFile(fixture.pngPath), fixture.initialPng)
    assert.equal(await exists(fixture.currentIco), false)
    assert.equal(await exists(fixture.metadataPath), false)
    assert.equal(await hashFile(path.join(fixture.backupDir, 'exe')), fixture.originalExeHash)
    const manifestRestored = await readJson(fixture.manifestPath)
    assert.equal(manifestRestored.state, 'restored')
    assert.equal(manifestRestored.applied, null)
    assert.ok(manifestRestored.retiredExeFiles.length >= 3)
    assert.equal((await fs.readdir(fixture.installDir)).filter(name => name.includes('.icon-old-restore-')).length, 1)
    assert.equal((await fs.readdir(fixture.installDir)).filter(name => name.includes('.icon-restore-candidate-')).length, 0)

    const restoredLinks = byPath(await readShortcuts(fixture.shortcutRoots))
    for (const name of ['direct', 'arguments']) {
      const spec = fixture.links[name]
      assert.equal(restoredLinks.get(key(spec.path)).iconLocation, spec.iconLocation)
      assert.equal(restoredLinks.get(key(spec.path)).targetPath, spec.targetPath)
      assert.equal(restoredLinks.get(key(spec.path)).arguments, spec.arguments)
    }
    assert.equal(restoredLinks.get(key(added.path)).iconLocation, addedActual.iconLocation)
    for (const name of ['unrelated', 'otherLauncher']) {
      const spec = fixture.links[name]
      assert.equal(sha256(await fs.readFile(spec.path)), spec.originalSha256, `${name} stays untouched after restore`)
    }

    const restarted = createIconTheme({ ...options, hostStartedAt: new Date() })
    const afterRestart = await restarted.status()
    assert.equal(afterRestart.restartRequired, false)
    assert.equal(afterRestart.customized, false)
    assert.equal(afterRestart.state, 'restored')

    await new Promise(resolveDelay => setTimeout(resolveDelay, 20))
    const appliedAgain = await restarted.apply(upload('again.ico', icoA))
    assert.equal(appliedAgain.customized, true)
    assert.equal(appliedAgain.restartRequired, true)
    assert.equal(appliedAgain.backup.createdAt, manifestA.createdAt)
    assert.equal(await hashFile(path.join(fixture.backupDir, 'exe')), fixture.originalExeHash)
    const restoredAgain = await restarted.restore()
    assert.equal(restoredAgain.customized, false)
    assert.equal(await hashFile(fixture.exePath), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(fixture.trayPath), fixture.initialTray)
    assert.deepEqual(await fs.readFile(fixture.pngPath), fixture.initialPng)
    for (const name of ['direct', 'arguments']) {
      const spec = fixture.links[name]
      assert.equal(byPath(await readShortcuts(fixture.shortcutRoots)).get(key(spec.path)).iconLocation, spec.iconLocation)
    }
  } finally {
    await cleanupFixture(fixture)
  }
})

test('invalid uploads and missing backups fail readably without touching files', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const fixture = await makeFixture(await findX64Exe(), { withShortcuts: false })
  try {
    const engine = createIconTheme({ home: fixture.home, dshExe: fixture.exePath, shortcutRoots: fixture.shortcutRoots })
    const good = makePngIco([{ width: 32, height: 32, png: makePng(32, 32) }])
    await expectRejection(engine.restore(), 'backup-missing', 404)
    await expectRejection(engine.apply(upload('x.png', good)), 'invalid-filename', 400)
    await expectRejection(engine.apply(upload('../escape.ico', good)), 'invalid-filename', 400)
    await expectRejection(engine.apply(upload('bad\u0000.ico', good)), 'invalid-filename', 400)
    await expectRejection(engine.apply({ fileName: 'x.ico', icoBase64: 'not base64!' }), 'invalid-base64', 400)
    await expectRejection(engine.apply({ fileName: 'x.ico', icoBase64: 'AAAA' }), 'invalid-ico', 400)
    const reserved = Buffer.from(good)
    reserved.writeUInt16LE(1, 0)
    await expectRejection(engine.apply(upload('x.ico', reserved)), 'invalid-ico', 400)
    const wrongType = Buffer.from(good)
    wrongType.writeUInt16LE(2, 2)
    await expectRejection(engine.apply(upload('x.ico', wrongType)), 'invalid-ico', 400)
    const empty = Buffer.from(good)
    empty.writeUInt16LE(0, 4)
    await expectRejection(engine.apply(upload('x.ico', empty)), 'invalid-ico', 400)
    const truncated = Buffer.from(good.subarray(0, 28))
    await expectRejection(engine.apply(upload('x.ico', truncated)), 'invalid-ico', 400)
    const huge = Buffer.alloc(1024 * 1024 + 1)
    await expectRejection(engine.apply(upload('huge.ico', huge)), 'ico-too-large', 413)
    await expectRejection(engine.apply(null), 'invalid-request', 400)
    assert.equal(await hashFile(fixture.exePath), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(fixture.trayPath), fixture.initialTray)
    assert.deepEqual(await fs.readFile(fixture.pngPath), fixture.initialPng)
    assert.equal(await exists(fixture.backupDir), false)
    assert.equal(await exists(fixture.home), false)
    assert.equal((await fs.readdir(fixture.installDir)).filter(name => name.includes('.icon-')).length, 0)
  } finally {
    await cleanupFixture(fixture)
  }
})

test('non-Windows and non-x64 installations are rejected before backup or modification', async () => {
  const root = await makeTempDir()
  try {
    const linux = createIconTheme({ platform: 'linux', home: path.join(root, 'linux-home'), dshExe: path.join(root, 'linux-dsh') })
    const linuxStatus = await linux.status()
    assert.equal(linuxStatus.available, false)
    assert.equal(linuxStatus.reason.code, 'unsupported-platform')
    const ico = makePngIco([{ width: 16, height: 16, png: makePng(16, 16) }])
    await expectRejection(linux.apply(upload('x.ico', ico)), 'unsupported-platform', 501)
    await expectRejection(linux.restore(), 'unsupported-platform', 501)
    assert.equal(await exists(path.join(root, 'linux-home')), false)

    const x86Dir = path.join(root, 'x86 install')
    const resourcesDir = path.join(x86Dir, 'resources')
    await fs.mkdir(resourcesDir, { recursive: true })
    const fakeExe = path.join(x86Dir, 'DeepSeek Harness.exe')
    await fs.writeFile(fakeExe, fakePeHeader(0x014c, 0x010b))
    await fs.writeFile(path.join(resourcesDir, 'tray.ico'), makeDibIco())
    await fs.writeFile(path.join(resourcesDir, 'icon.png'), makePng(32, 32))
    const x86Home = path.join(root, 'x86-home')
    const x86 = createIconTheme({ platform: 'win32', home: x86Home, dshExe: fakeExe, shortcutRoots: [path.join(root, 'no-shortcuts')] })
    const x86Status = await x86.status()
    assert.equal(x86Status.available, false)
    assert.equal(x86Status.reason.code, 'unsupported-architecture')
    await expectRejection(x86.apply(upload('x.ico', ico)), 'unsupported-architecture', 422)
    assert.equal(await exists(x86Home), false)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('a failing rcedit rolls back resources and leaves the backed-up installation usable', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const fixture = await makeFixture(await findX64Exe())
  try {
    const ico = makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [200, 100, 50]) }])
    const failing = createIconTheme({
      home: fixture.home,
      dshExe: fixture.exePath,
      shortcutRoots: fixture.shortcutRoots,
      rceditRunner: async () => { throw new Error('simulated rcedit failure') },
    })
    await expectRejection(failing.apply(upload('rollback.ico', ico)), 'icon-patch-failed', 500)
    assert.equal(await hashFile(fixture.exePath), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(fixture.trayPath), fixture.initialTray)
    assert.deepEqual(await fs.readFile(fixture.pngPath), fixture.initialPng)
    assert.equal(await exists(fixture.currentIco), false)
    assert.equal(await exists(fixture.metadataPath), false)
    assert.equal((await fs.readdir(fixture.installDir)).filter(name => name.includes('.icon-')).length, 0)
    for (const spec of Object.values(fixture.links)) {
      assert.equal(sha256(await fs.readFile(spec.path)), spec.originalSha256)
    }
    const manifest = await readJson(fixture.manifestPath)
    assert.equal(manifest.state, 'backup')
    assert.equal(manifest.applied, null)
    assert.equal(manifest.lastError.code, 'icon-patch-failed')
    assert.equal(await hashFile(path.join(fixture.backupDir, 'exe')), fixture.originalExeHash)
    const status = await failing.status()
    assert.equal(status.customized, false)
    assert.equal(status.backup.exists, true)
    assert.equal(status.backup.valid, true)
    assert.equal(status.lastError.code, 'icon-patch-failed')
    // The extra backup and failed work folder do not prevent a later clean apply.
    const healthy = createIconTheme({ home: fixture.home, dshExe: fixture.exePath, shortcutRoots: fixture.shortcutRoots })
    const applied = await healthy.apply(upload('retry.ico', ico))
    assert.equal(applied.customized, true)
    assert.equal(applied.backup.createdAt, manifest.createdAt)
    assert.equal((await fs.readdir(fixture.home)).filter(name => name.startsWith('.work-')).length, 0)
  } finally {
    await cleanupFixture(fixture)
  }
})

test('a tampered backup is rejected before restore changes any installed file', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const fixture = await makeFixture(await findX64Exe(), { withShortcuts: false })
  try {
    const engine = createIconTheme({ home: fixture.home, dshExe: fixture.exePath, shortcutRoots: fixture.shortcutRoots })
    const ico = makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [88, 170, 130]) }])
    await engine.apply(upload('valid.ico', ico))
    const exeAfterApply = await hashFile(fixture.exePath)
    await fs.writeFile(path.join(fixture.backupDir, 'icon.png'), makePng(256, 256, [1, 2, 3]))
    const status = await engine.status()
    assert.equal(status.customized, true)
    assert.equal(status.backup.valid, false)
    assert.match(status.backup.error, /invalid|different size/i)
    await expectRejection(engine.restore(), 'backup-invalid', 409)
    assert.equal(await hashFile(fixture.exePath), exeAfterApply)
    assert.deepEqual(await fs.readFile(fixture.trayPath), ico)
    assert.equal(await exists(fixture.currentIco), true)
    const manifest = await readJson(fixture.manifestPath)
    assert.equal(manifest.state, 'applied')
  } finally {
    await cleanupFixture(fixture)
  }
})

test('restore recovers a missing program or resources file from the intact backup', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const fixture = await makeFixture(await findX64Exe(), { withShortcuts: false })
  try {
    const engine = createIconTheme({ home: fixture.home, dshExe: fixture.exePath, shortcutRoots: fixture.shortcutRoots })
    const ico = makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [90, 140, 190]) }])
    await engine.apply(upload('recover.ico', ico))
    const movedAside = path.join(fixture.installDir, 'simulated-missing-program.bin')
    await fs.rename(fixture.exePath, movedAside)
    // A resources file may also be absent when recovering from an interrupted apply.
    await fs.rm(fixture.pngPath, { force: true })
    const broken = await engine.status()
    assert.equal(broken.available, false)
    assert.equal(broken.reason.code, 'installation-missing')
    assert.equal(broken.backup.exists, true)
    assert.equal(broken.backup.valid, true)
    assert.equal(broken.canRestore, true)

    const restored = await engine.restore()
    assert.equal(restored.available, true)
    assert.equal(restored.customized, false)
    assert.equal(restored.state, 'restored')
    assert.equal(restored.canRestore, true)
    assert.deepEqual(restored.warnings, [])
    assert.equal(await hashFile(fixture.exePath), fixture.originalExeHash)
    assert.deepEqual(await fs.readFile(fixture.trayPath), fixture.initialTray)
    assert.deepEqual(await fs.readFile(fixture.pngPath), fixture.initialPng)
    assert.equal(await exists(fixture.currentIco), false)
    assert.equal(await exists(fixture.metadataPath), false)
    const manifest = await readJson(fixture.manifestPath)
    assert.equal(manifest.state, 'restored')
    assert.ok(manifest.retiredExeFiles.every(entry => typeof entry === 'string'))
  } finally {
    await cleanupFixture(fixture)
  }
})

test('status distinguishes a replaced DSH installation from an active custom icon', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const fixture = await makeFixture(await findX64Exe(), { withShortcuts: false })
  try {
    const engine = createIconTheme({ home: fixture.home, dshExe: fixture.exePath, shortcutRoots: fixture.shortcutRoots })
    const ico = makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [40, 100, 180]) }])
    const applied = await engine.apply(upload('will-be-replaced.ico', ico))
    assert.equal(applied.customized, true)
    // Simulate a DSH update replacing the program and both resources with
    // defaults while the plugin's current.ico and manifest remain in place.
    await fs.copyFile(path.join(fixture.backupDir, 'exe'), fixture.exePath)
    await fs.writeFile(fixture.trayPath, fixture.initialTray)
    await fs.writeFile(fixture.pngPath, fixture.initialPng)
    const replaced = await engine.status()
    assert.equal(replaced.available, true)
    assert.equal(replaced.customized, false)
    assert.equal(replaced.icon, null)
    assert.ok(replaced.warnings.some(warning => warning.code === 'installed-files-changed'))
    assert.equal(replaced.canRestore, true)
    const reapplied = await engine.apply(upload('reapplied.ico', ico))
    assert.equal(reapplied.customized, true)
    assert.equal(reapplied.icon.fileName, 'reapplied.ico')
    assert.ok(!reapplied.warnings.some(warning => warning.code === 'installed-files-changed'))
    const restored = await engine.restore()
    assert.equal(restored.customized, false)
    assert.equal(await hashFile(fixture.exePath), fixture.originalExeHash)
  } finally {
    await cleanupFixture(fixture)
  }
})

test('a changed executable build blocks restoring an old icon backup and Apply rotates it', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const fixture = await makeFixture(await findX64Exe(), { withShortcuts: false })
  try {
    const engine = createIconTheme({ home: fixture.home, dshExe: fixture.exePath, shortcutRoots: fixture.shortcutRoots })
    const ico = makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [40, 100, 180]) }])
    await engine.apply(upload('old-build.ico', ico))
    // Simulate an in-place DSH update: the released original replaces the
    // patched exe, then one harmless DOS-header byte differs in the new build.
    await fs.copyFile(path.join(fixture.backupDir, 'exe'), fixture.exePath)
    const newBuild = await fs.readFile(fixture.exePath)
    newBuild[3] ^= 0xff
    await fs.writeFile(fixture.exePath, newBuild)
    const newBuildHash = await hashFile(fixture.exePath)
    const blocked = await engine.status()
    assert.equal(blocked.customized, false)
    assert.equal(blocked.canRestore, false)
    assert.ok(blocked.warnings.some(warning => warning.code === 'installed-files-changed'))
    assert.ok(blocked.warnings.some(warning => warning.code === 'backup-stale'))
    await expectRejection(engine.restore(), 'backup-stale', 409)
    assert.equal(await hashFile(fixture.exePath), newBuildHash)
    const reapplied = await engine.apply(upload('new-build.ico', ico))
    assert.equal(reapplied.customized, true)
    assert.equal(reapplied.icon.fileName, 'new-build.ico')
    const superseded = (await fs.readdir(fixture.home)).filter(name => name.startsWith('backup.superseded-'))
    assert.equal(superseded.length, 1)
    const freshManifest = await readJson(fixture.manifestPath)
    assert.equal(freshManifest.original.exe.sha256, newBuildHash)
    const restored = await engine.restore()
    assert.equal(restored.customized, false)
    assert.equal(await hashFile(fixture.exePath), newBuildHash)
  } finally {
    await cleanupFixture(fixture)
  }
})

test('a backup from another executable path is not reused or restored', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const source = await findX64Exe()
  const first = await makeFixture(source, { withShortcuts: false })
  const second = await makeFixture(source, { withShortcuts: false })
  try {
    const engineA = createIconTheme({ home: first.home, dshExe: first.exePath, shortcutRoots: first.shortcutRoots })
    await engineA.apply(upload('first.ico', makePngIco([{ width: 32, height: 32, png: makePng(32, 32) }])))
    const firstHashAfterApply = await hashFile(first.exePath)
    const engineB = createIconTheme({ home: first.home, dshExe: second.exePath, shortcutRoots: second.shortcutRoots })
    const statusB = await engineB.status()
    assert.equal(statusB.customized, false)
    assert.equal(statusB.backup.exists, true)
    assert.equal(statusB.backup.valid, false)
    assert.match(statusB.backup.error, /different DSH installation/i)
    const secondHash = await hashFile(second.exePath)
    await expectRejection(engineB.apply(upload('second.ico', makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [5, 6, 7]) }]))), 'backup-target-mismatch', 409)
    await expectRejection(engineB.restore(), 'backup-target-mismatch', 409)
    assert.equal(await hashFile(second.exePath), secondHash)
    assert.equal(await hashFile(first.exePath), firstHashAfterApply)
  } finally {
    await cleanupFixture(first)
    await cleanupFixture(second)
  }
})
