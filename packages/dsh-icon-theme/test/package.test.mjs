import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { sha256 } from './helpers.mjs'

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('manifest declares the community plugin contract and complete files', async () => {
  const pkg = JSON.parse(await readFile(path.join(PACKAGE_DIR, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-icon-theme')
  assert.equal(pkg.version, '1.1.0')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.repository.url, 'https://github.com/2016012036liuyun/dsh-context-safety-kit')
  assert.equal(pkg.repository.directory, 'packages/dsh-icon-theme')
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.5 || ^0.4.0-rc.1')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.devDependencies, undefined)
  assert.equal(pkg.exports['.'], './index.js')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  for (const entry of pkg.files) {
    const info = await stat(path.join(PACKAGE_DIR, entry))
    assert.ok(info.isFile() || info.isDirectory(), `files entry must exist: ${entry}`)
  }
  for (const required of ['index.js', 'client.js', 'bin/rcedit-x64.exe', 'bin/rcedit-LICENSE.txt',
    'bin/icon-tools.ps1', 'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg',
    'README.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(required), `manifest files must include ${required}`)
  }
})

test('vendored rcedit is the inspected 5.0.2 x64 binary with its own license', async () => {
  const binary = await readFile(path.join(PACKAGE_DIR, 'bin/rcedit-x64.exe'))
  assert.ok(binary.length > 1000000)
  assert.equal(binary.toString('latin1', 0, 2), 'MZ')
  assert.equal(sha256(binary), '3e7801db1a5edbec91b49a24a094aad776cb4515488ea5a4ca2289c400eade2a')
  const license = await readFile(path.join(PACKAGE_DIR, 'bin/rcedit-LICENSE.txt'), 'utf8')
  assert.match(license, /Copyright \(c\) 2013 GitHub, Inc\./)
  assert.match(license, /Permission is hereby granted, free of charge/)
})

test('display metadata and artwork are original, localized, and self-contained', async () => {
  const en = JSON.parse(await readFile(path.join(PACKAGE_DIR, 'locale/en.json'), 'utf8'))
  const zh = JSON.parse(await readFile(path.join(PACKAGE_DIR, 'locale/zh.json'), 'utf8'))
  assert.equal(en.meta.title, 'Icon theme')
  assert.equal(zh.meta.title, '图标主题')
  for (const locale of [en, zh]) {
    assert.ok(locale.meta.description.length > 80)
    assert.match(locale.meta.description, /x64/i)
  }
  assert.match(en.meta.description, /digital signature/i)
  assert.match(en.meta.description, /Chat data is not touched/i)
  assert.match(zh.meta.description, /数字签名会失效/)
  assert.match(zh.meta.description, /聊天数据/)

  const icon = await readFile(path.join(PACKAGE_DIR, 'icon.svg'), 'utf8')
  assert.match(icon, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="36" height="36" viewBox="0 0 36 36">/)
  assert.doesNotMatch(icon, /<script|<style|<image|foreignObject|onload=/i)
  assert.ok(Buffer.byteLength(icon) < 256 * 1024)
  const patch = await readFile(path.join(PACKAGE_DIR, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id: 'dsh-icon-theme:plugin'/)
  assert.match(patch, /name: 'dsh-icon-theme'/)
})
