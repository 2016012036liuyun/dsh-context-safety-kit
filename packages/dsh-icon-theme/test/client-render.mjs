/**
 * Optional rendered-client smoke test.
 *
 * React is deliberately not a package dependency. To run this check, install
 * react@19.3.1 and react-test-renderer@19.3.1 into
 * %TEMP%/dsh-icon-theme-react-test (or set DSH_ICON_THEME_REACT_TEST_DIR), then
 * run `node test/client-render.mjs`. All responses below are synthetic and no
 * Windows file or DSH profile is touched.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'

const reactDir = process.env.DSH_ICON_THEME_REACT_TEST_DIR || path.join(os.tmpdir(), 'dsh-icon-theme-react-test')
if (!existsSync(path.join(reactDir, 'node_modules', 'react', 'package.json'))
  || !existsSync(path.join(reactDir, 'node_modules', 'react-test-renderer', 'package.json'))) {
  console.log('client-render: skipped (optional React test prefix is not installed)')
  process.exit(0)
}

const requireFromTemp = createRequire(path.join(reactDir, 'package.json'))
const React = requireFromTemp('react')
const TestRenderer = requireFromTemp('react-test-renderer')
const { act } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const icoBytes = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0, 1, 0, 0, 0, 22, 0, 0, 0, 7])
const fixtureStatus = {
  ok: true,
  plugin: 'dsh-icon-theme',
  version: '1.1.0',
  platform: 'win32',
  available: true,
  reason: null,
  customized: false,
  canRestore: false,
  icon: null,
  state: 'default',
  restartRequired: false,
  backup: { exists: false, valid: false, createdAt: null, shortcutCount: 0, error: null },
  installation: { exePath: 'D:\\Fixture Apps\\DeepSeek Harness.exe', exeName: 'DeepSeek Harness.exe', resourcesDir: 'D:\\Fixture Apps\\resources', exeSizeBytes: 123456 },
  lastError: null,
  warnings: [],
}
let currentStatus = fixtureStatus
const calls = []
const listeners = new Map()
const fakeWindow = {
  __ModuleLoader__: {
    load(definition) { fakeWindow.definition = definition },
  },
  setTimeout,
  clearTimeout,
  addEventListener(name, callback) { listeners.set(name, callback) },
  removeEventListener(name) { listeners.delete(name) },
}
const sandbox = {
  window: fakeWindow,
  fetch: fakeFetch,
  URL: {
    createObjectURL() { return 'blob:dsh-icon-theme-fixture' },
    revokeObjectURL() {},
  },
  AbortController,
  Response,
  btoa,
  setTimeout,
  clearTimeout,
  console,
}
const clientSource = await readFile(new URL('../client.js', import.meta.url), 'utf8')
await vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })

const dictionaries = {}
const registrations = []
const fakeCtx = {
  effect(callback) { const dispose = callback(); if (typeof dispose === 'function') fakeCtx.disposers.push(dispose) },
  disposers: [],
  locale: {
    register(namespace, language, dictionary) { dictionaries[language] = dictionary; return () => {} },
    bind() { return () => '' },
    getLocale() { return { active: 'en' } },
  },
  slots: {
    inject(_name, callback) { return callback() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  layout: { selectPanel() {}, panelInfo: { getSnapshot() { return { activePanelId: null } } } },
}
const plugin = fakeWindow.definition.factory(name => {
  assert.equal(name, 'react')
  return React
})
plugin.apply(fakeCtx)
const Page = registrations.find(registration => registration.options.name === 'main').component

function translator(language) {
  const dictionary = dictionaries[language]
  return (key, params) => String(dictionary[key] ?? key).replace(/\{(\w+)\}/g, (_match, name) => params && name in params ? String(params[name]) : `{${name}}`)
}

async function fakeFetch(target, options = {}) {
  const url = String(target)
  calls.push({ url, method: options.method || 'GET', body: options.body })
  if (url === '/dsh-plugin/dsh-icon-theme/status') return jsonResponse(currentStatus)
  if (url === '/dsh-plugin/dsh-icon-theme/apply') {
    const input = JSON.parse(options.body)
    assert.equal(input.fileName, 'fixture.ico')
    assert.deepEqual(Buffer.from(input.icoBase64, 'base64'), icoBytes)
    const now = new Date().toISOString()
    currentStatus = {
      ...currentStatus,
      customized: true,
      canRestore: true,
      state: 'applied',
      restartRequired: true,
      backup: { exists: true, valid: true, createdAt: now, shortcutCount: 2, error: null },
      icon: { fileName: input.fileName, width: 16, height: 16, dimensions: [{ width: 16, height: 16 }], sizeBytes: icoBytes.length, sha256: 'a'.repeat(64), appliedAt: now },
      warnings: [],
    }
    return jsonResponse({ ...currentStatus, warnings: [] })
  }
  if (url === '/dsh-plugin/dsh-icon-theme/restore') {
    currentStatus = {
      ...currentStatus,
      customized: false,
      canRestore: true,
      icon: null,
      state: 'restored',
      restartRequired: true,
      warnings: [],
    }
    return jsonResponse({ ...currentStatus, warnings: [] })
  }
  throw new Error(`unexpected fetch: ${url}`)
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })
}

function textOf(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(textOf).join('')
  if (value.type === 'style') return ''
  if (value.children) return textOf(value.children)
  return ''
}

function button(root, label) {
  return root.findAllByType('button').find(candidate => textOf(candidate.children).trim() === label)
}

async function flush(ms = 35) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
}

async function render(language) {
  const t = translator(language)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(Page, { t, onBack() {}, getLocaleId: () => language }))
  })
  await flush()
  return renderer
}

// English: load, choose a file, validate the POST body, apply, and restore.
let renderer = await render('en')
let tree = textOf(renderer.toJSON())
assert.match(tree, /Icon theme/)
assert.match(tree, /Current status/)
assert.match(tree, /Default icon/)
assert.match(tree, /No backup yet/)
assert.equal(renderer.root.findAllByType('input').filter(input => input.props.type === 'file').length, 1)
assert.equal(renderer.root.findByProps({ type: 'file' }).props.accept, '.ico,image/x-icon')

// Invalid extension is rejected locally without a request.
const input = renderer.root.findByProps({ type: 'file' })
await act(async () => {
  input.props.onChange({ currentTarget: { files: [{ name: 'wrong.png', size: 12, arrayBuffer: async () => new ArrayBuffer(12) }], value: 'x' } })
})
await flush()
assert.match(textOf(renderer.toJSON()), /Choose a file ending in \.ico\./)

await act(async () => {
  input.props.onChange({
    currentTarget: {
      files: [{
        name: 'fixture.ico',
        size: icoBytes.length,
        arrayBuffer: async () => icoBytes.buffer.slice(icoBytes.byteOffset, icoBytes.byteOffset + icoBytes.byteLength),
      }],
      value: 'fixture.ico',
    },
  })
})
await flush()
tree = textOf(renderer.toJSON())
assert.match(tree, /fixture\.ico/)
const preview = renderer.root.findAllByType('img')
assert.equal(preview.length, 1)
assert.equal(preview[0].props.alt, 'Preview of the selected icon')
assert.equal(preview[0].props.src, 'blob:dsh-icon-theme-fixture')
const applyButton = button(renderer.root, 'Apply icon')
assert.ok(applyButton, 'Apply icon button should be present after selecting a file')
await act(async () => { applyButton.props.onClick() })
await flush(80)
tree = textOf(renderer.toJSON())
assert.match(tree, /Icon applied\. Quit and reopen DSH completely/)
assert.match(tree, /Restart DSH to see the change/)
assert.match(tree, /Custom icon active/)
assert.match(tree, /Backup ready/)
assert.equal(calls.filter(call => call.url.endsWith('/apply')).length, 1)
assert.equal(calls.filter(call => call.url.endsWith('/apply'))[0].method, 'POST')

let restoreButton = button(renderer.root, 'Restore default icons')
assert.ok(restoreButton, 'Restore button should be enabled when backup is valid')
await act(async () => { restoreButton.props.onClick() })
await flush()
tree = textOf(renderer.toJSON())
assert.match(tree, /Restore default icons\?/)
assert.match(tree, /Restore defaults/)
let confirm = button(renderer.root, 'Restore defaults')
assert.ok(confirm)
await act(async () => { confirm.props.onClick() })
await flush(80)
tree = textOf(renderer.toJSON())
assert.match(tree, /Default icons restored\. Quit and reopen DSH completely/)
assert.match(tree, /Default icon/)
assert.equal(calls.filter(call => call.url.endsWith('/restore')).length, 1)
assert.equal(calls.filter(call => call.url.endsWith('/restore'))[0].method, 'POST')
assert.equal(renderer.root.findAllByType('dialog').length, 0)
await act(async () => { renderer.unmount() })

// Chinese: the same page is localized and the unavailable explanation is shown.
currentStatus = {
  ...fixtureStatus,
  available: false,
  reason: { code: 'unsupported-architecture', message: 'fixture: not x64' },
}
renderer = await render('zh')
tree = textOf(renderer.toJSON())
assert.match(tree, /图标主题/)
assert.match(tree, /当前状态/)
assert.match(tree, /不可用/)
assert.match(tree, /当前环境无法使用图标主题/)
assert.match(tree, /仅支持 Windows x64 桌面版/)
assert.match(tree, /应用前请了解/)
assert.equal(renderer.root.findAllByType('input').find(item => item.props.type === 'file').props.disabled, true)
assert.equal(button(renderer.root, '恢复默认图标').props.disabled, true)
await act(async () => { renderer.unmount() })

for (const dispose of fakeCtx.disposers) dispose()
console.log('client-render: passed (English apply/restore flow, validation, Chinese unavailable state)')
