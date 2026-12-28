import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { makeTempDir, makeWindowsShortcut, readShortcuts, runHelper } from './helpers.mjs'

test('the hidden PowerShell helper round-trips a Unicode shortcut path and icon location', { timeout: 60000 }, async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only helper test')
    return
  }
  const root = await makeTempDir('dsh-icon-unicode-test-')
  try {
    const directory = path.join(root, '桌面 与 开始菜单')
    await fs.mkdir(directory, { recursive: true })
    const linkPath = path.join(directory, '启动 DeepSeek Harness 图标.lnk')
    const originalIcon = 'C:\\Windows\\System32\\shell32.dll,3'
    makeWindowsShortcut(linkPath, {
      targetPath: 'C:\\Windows\\System32\\notepad.exe',
      arguments: '',
      iconLocation: originalIcon,
    })
    const before = (await readShortcuts([directory])).find(link => link.path === linkPath)
    assert.ok(before)
    assert.equal(before.iconLocation, originalIcon)

    const iconPath = path.join(root, '图标 存储', 'current.ico')
    const customLocation = `"${iconPath}",0`
    const setResult = runHelper('set-shortcut-icons', {
      entries: [{ path: linkPath, iconLocation: customLocation }],
    })
    assert.equal(setResult.results.length, 1)
    assert.equal(setResult.results[0].ok, true)
    const afterSet = (await readShortcuts([directory]))[0]
    assert.equal(afterSet.path, linkPath)
    assert.equal(afterSet.iconLocation, customLocation)
    assert.equal(afterSet.targetPath, 'C:\\Windows\\System32\\notepad.exe')

    const restoreResult = runHelper('set-shortcut-icons', {
      entries: [{ path: linkPath, iconLocation: before.iconLocation }],
    })
    assert.equal(restoreResult.results[0].ok, true)
    const afterRestore = (await readShortcuts([directory]))[0]
    assert.equal(afterRestore.iconLocation, originalIcon)
  } finally {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
