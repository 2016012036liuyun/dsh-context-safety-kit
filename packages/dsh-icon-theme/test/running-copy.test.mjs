import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createIconTheme } from '../lib/icon-theme.js'
import { inspectPe } from '../lib/pe.js'
import { hashFile, makePng, makePngIco, makeTempDir, upload } from './helpers.mjs'

test('apply and restore can rename a running executable copy aside without touching the live DSH', { timeout: 120000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only integration test')
    return
  }
  const systemPing = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ping.exe')
  let sourceInfo
  try {
    sourceInfo = await inspectPe(systemPing)
  } catch {}
  if (!sourceInfo || !sourceInfo.isX64) {
    t.skip('A small x64 ping.exe copy is not available for the running-image test.')
    return
  }

  const root = await makeTempDir('dsh-icon-running-copy-test-')
  let child = null
  try {
    const installDir = path.join(root, 'running app copy')
    const resourcesDir = path.join(installDir, 'resources')
    await fs.mkdir(resourcesDir, { recursive: true })
    const exePath = path.join(installDir, 'DeepSeek Harness.exe')
    await fs.copyFile(systemPing, exePath)
    const originalHash = await hashFile(exePath)
    const originalTray = makePngIco([{ width: 16, height: 16, png: makePng(16, 16, [5, 20, 40]) }])
    const originalPng = makePng(16, 16, [5, 20, 40])
    await fs.writeFile(path.join(resourcesDir, 'tray.ico'), originalTray)
    await fs.writeFile(path.join(resourcesDir, 'icon.png'), originalPng)

    child = spawn(exePath, ['-n', '90', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' })
    const spawnError = await new Promise(resolve => {
      child.once('error', resolve)
      setTimeout(() => resolve(null), 300)
    })
    if (spawnError) throw spawnError
    assert.equal(child.exitCode, null, 'the temporary ping copy should still be running')
    const pid = child.pid

    const engine = createIconTheme({ home: path.join(root, 'home'), dshExe: exePath, shortcutRoots: [] })
    const ico = makePngIco([{ width: 32, height: 32, png: makePng(32, 32, [12, 150, 180]) }])
    const applied = await engine.apply(upload('running-copy.ico', ico))
    assert.equal(applied.customized, true, JSON.stringify(applied.reason || applied.warnings))
    assert.equal(child.exitCode, null, 'the running temp process must survive its image being renamed aside')
    assert.notEqual(await hashFile(exePath), originalHash)
    assert.equal((await inspectPe(exePath)).hasIconResources, true)
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'home', 'backup', 'manifest.json'), 'utf8'))
    assert.equal(manifest.retiredExeFiles.length, 1)
    assert.equal(await hashFile(manifest.retiredExeFiles[0]), originalHash)

    const restored = await engine.restore()
    assert.equal(restored.customized, false)
    assert.equal(restored.state, 'restored')
    assert.equal(child.exitCode, null, 'the running temp process must also survive restore')
    assert.equal(await hashFile(exePath), originalHash)
    assert.deepEqual(await fs.readFile(path.join(resourcesDir, 'tray.ico')), originalTray)
    assert.deepEqual(await fs.readFile(path.join(resourcesDir, 'icon.png')), originalPng)
    assert.equal(await hashFile(path.join(root, 'home', 'backup', 'exe')), originalHash)
    assert.ok(pid > 0)
    // Release handles on old renamed images before cleanup. This is only the
    // temporary ping copy launched above, never a real DSH process.
    child.kill()
    await new Promise(resolve => {
      if (child.exitCode !== null) { resolve(); return }
      child.once('close', resolve)
      setTimeout(resolve, 3000)
    })
    child = null
  } finally {
    if (child && child.exitCode === null) {
      child.kill()
      await new Promise(resolve => {
        child.once('close', resolve)
        setTimeout(resolve, 2000)
      })
    }
    await fs.rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
  }
})
