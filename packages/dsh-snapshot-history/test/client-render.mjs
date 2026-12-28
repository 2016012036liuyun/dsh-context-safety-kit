import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import vm from 'node:vm'

// Optional local UI smoke. React is not a package dependency. The harness uses
// react@19.3.1 and react-test-renderer@19.3.1 from an isolated temp prefix.
// All data below is synthetic fixture data: no snapshot root, session store or
// DSH process is read or changed.
const temp = join(tmpdir(), 'dsh-react-ui-smoke')
if (!existsSync(join(temp, 'node_modules', 'react', 'package.json'))
  || !existsSync(join(temp, 'node_modules', 'react-test-renderer', 'package.json'))) {
  console.log('client-render: skipped; install react@19.3.1 and react-test-renderer@19.3.1 into %TEMP%/dsh-react-ui-smoke to run this optional check')
  process.exit(0)
}
const req = createRequire(join(temp, 'package.json'))
const React = req('react')
const TestRenderer = req('react-test-renderer')
const { act } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const flush = () => act(async () => { await new Promise(resolveWait => setTimeout(resolveWait, 60)) })

const backupId = '20260103-000000-pre-restore-20260102-000000-good'
const goodId = '20260102-000000-good'
const baselineId = '20251231-000000-baseline'
const badId = '20260101-000000-bad'
const fixtureRoot = 'D:\\fixture-only-snapshots'
let currentSnapshots = [
  {
    id: backupId, label: 'pre-restore-good', createdAt: '2026-01-03T00:00:00Z', createdAtMs: Date.parse('2026-01-03T00:00:00Z'),
    sizeBytes: 35, kind: 'snapshot', automaticBackup: true, baseline: false, invalid: false, invalidCode: null, restorable: true, sessionCount: 1,
  },
  {
    id: goodId, label: 'before-settings', createdAt: '2026-01-02T00:00:00Z', createdAtMs: Date.parse('2026-01-02T00:00:00Z'),
    sizeBytes: 2 * 1024 * 1024 * 1024, kind: 'snapshot', automaticBackup: false, baseline: false, invalid: false, invalidCode: null, restorable: true, sessionCount: 3,
  },
  {
    id: baselineId, label: 'baseline', createdAt: '2025-12-31T00:00:00Z', createdAtMs: Date.parse('2025-12-31T00:00:00Z'),
    sizeBytes: 1024, kind: 'baseline', automaticBackup: false, baseline: true, invalid: false, invalidCode: null, restorable: true, sessionCount: 0,
  },
  {
    id: badId, label: badId, createdAt: null, createdAtMs: null, sizeBytes: null, kind: null,
    automaticBackup: false, baseline: false, invalid: true, invalidCode: 'manifest-invalid', restorable: false, sessionCount: 0,
  },
]
const fixtureSessions = new Map([
  [backupId, [{ id: 'session-a', title: '自动备份中的会话', subagentLabel: null, lastActivityAt: Date.parse('2026-01-03T01:00:00Z') }]],
  [goodId, [
    { id: 'session-b', title: '修复设置的问题', subagentLabel: null, lastActivityAt: Date.parse('2026-01-02T03:00:00Z') },
    { id: 'session-c', title: null, subagentLabel: '资料摘要子代理', lastActivityAt: Date.parse('2026-01-02T02:00:00Z') },
    { id: 'session-d', title: null, subagentLabel: null, lastActivityAt: Date.parse('2026-01-02T01:00:00Z') },
  ]],
  [baselineId, []],
  [badId, []],
])
let createCounter = 0
const calls = []
async function fakeFetch(url, options = {}) {
  const target = String(url)
  calls.push({ target, method: options.method || 'GET', body: options.body })
  if (target.endsWith('/snapshots')) {
    return new Response(JSON.stringify({ ok: true, root: fixtureRoot, rootExists: true, scannedAt: new Date().toISOString(), snapshots: currentSnapshots }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (target.includes('/sessions?id=')) {
    const id = decodeURIComponent(target.split('/sessions?id=')[1])
    const sessions = fixtureSessions.get(id)
    if (sessions === undefined) return new Response(JSON.stringify({ ok: false, error: { code: 'snapshot-not-found', message: 'missing' } }), { status: 404, headers: { 'content-type': 'application/json' } })
    return new Response(JSON.stringify({ ok: true, id, sessions }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (target.endsWith('/restore')) {
    const input = JSON.parse(options.body)
    assert.equal(input.confirm, 'ROLLBACK')
    return new Response(JSON.stringify({ ok: true, accepted: true, id: input.id, requestedAt: new Date().toISOString() }), { status: 202, headers: { 'content-type': 'application/json' } })
  }
  if (target.endsWith('/create')) {
    const input = JSON.parse(options.body)
    createCounter += 1
    const now = Date.now()
    const created = {
      id: `20260104-00000${createCounter}-fixture-created-${createCounter}`,
      label: input.label,
      createdAt: new Date(now).toISOString(),
      createdAtMs: now,
      sizeBytes: 1024 * 1024,
      kind: 'snapshot',
      automaticBackup: false,
      baseline: false,
      invalid: false,
      invalidCode: null,
      restorable: true,
      sessionCount: 0,
    }
    currentSnapshots = [created, ...currentSnapshots]
    fixtureSessions.set(created.id, [])
    return new Response(JSON.stringify({ ok: true, id: created.id, snapshot: created }), { status: 201, headers: { 'content-type': 'application/json' } })
  }
  throw new Error(`unexpected fetch: ${target}`)
}

let definition
const listeners = new Map()
const intervals = new Map()
let nextInterval = 1
const fakeWindow = {
  __ModuleLoader__: { load(value) { definition = value } },
  setTimeout,
  clearTimeout,
  setInterval(callback, delay) { const id = nextInterval++; intervals.set(id, { callback, delay }); return id },
  clearInterval(id) { intervals.delete(id) },
  addEventListener(name, callback) { listeners.set(name, callback) },
  removeEventListener(name) { listeners.delete(name) },
}
const sandbox = {
  window: fakeWindow,
  document: { baseURI: 'http://127.0.0.1:8548/' },
  fetch: fakeFetch,
  setTimeout,
  clearTimeout,
  setInterval: fakeWindow.setInterval,
  clearInterval: fakeWindow.clearInterval,
  URL,
  AbortController,
  console,
}
const clientSource = await readFile(new URL('../client.js', import.meta.url), 'utf8')
vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })
assert.equal(definition.id, 'dsh-snapshot-history')

const registrations = []
const dictionaries = {}
const ctx = {
  effect(callback) { return callback() },
  locale: {
    register(ns, locale, dict) { dictionaries[locale] = dict; return () => {} },
    bind() { return (key, params) => { let text = dictionaries.zh[key] ?? key; if (params) for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value)); return text } },
    getLocale() { return { active: 'zh' } },
  },
  slots: {
    inject(name, callback) { return callback() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  layout: { panelInfo: { getSnapshot: () => ({ activePanelId: 'plugins' }) }, selectPanel() {} },
}
const client = definition.factory(name => { if (name === 'react') return React; throw new Error(name) })
client.apply(ctx)
const main = registrations.find(entry => entry.options.name === 'main')
assert.ok(main)
const t = ctx.locale.bind()
const injected = main.options.inject()
const dialogMock = { open: false, showModal() { this.open = true }, close() { this.open = false }, setAttribute() {} }
const createNodeMock = element => element.type === 'dialog' ? dialogMock : null

let renderer
try {
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(main.component, { t, ...injected }), { createNodeMock })
  })
  await flush()

  function textOf(node) {
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (!node || !node.children) return ''
    return node.children.map(textOf).join('')
  }
  const pageText = () => textOf(renderer.root)
  assert.ok(pageText().includes('快照历史'))
  assert.ok(pageText().includes('pre-restore-good'))
  assert.ok(pageText().includes('before-settings'))
  assert.ok(pageText().includes('自动回滚备份'))
  assert.ok(pageText().includes('基线快照'))
  assert.ok(pageText().includes('清单损坏'))
  const initialCount = currentSnapshots.length
  assert.ok(pageText().includes(`共 ${initialCount} 份快照`))
  assert.equal(renderer.root.findAllByType('article').length, initialCount)
  assert.equal(calls.filter(call => call.target.endsWith('/snapshots')).length, 1)
  assert.ok(intervals.size > 0)
  assert.equal(pageText().includes('I:'), false)

  // Create from the primary header button with a Chinese label.
  let createButtons = renderer.root.findAll(node => node.type === 'button' && textOf(node).trim() === '创建快照')
  assert.equal(createButtons.length, 1)
  await act(async () => { createButtons[0].props.onClick() })
  await flush()
  assert.equal(dialogMock.open, true)
  assert.ok(pageText().includes('创建手动快照'))
  assert.ok(pageText().includes('备注名（可选）'))
  assert.ok(pageText().includes('留空将使用“手动快照”'))
  let createDialog = renderer.root.findByType('dialog')
  let createInput = createDialog.findByType('input')
  assert.equal(createInput.props.maxLength, 80)
  await act(async () => { createInput.props.onChange({ target: { value: '中文创建测试' } }) })
  await flush()
  createDialog = renderer.root.findByType('dialog')
  createInput = createDialog.findByType('input')
  const createConfirm = createDialog.findAll(node => node.type === 'button' && textOf(node).trim() === '创建快照')[0]
  assert.ok(createConfirm)
  assert.equal(createConfirm.props.disabled, false)
  await act(async () => { createConfirm.props.onClick() })
  await flush()
  assert.equal(dialogMock.open, false)
  const firstCreateCall = calls.find(call => call.target.endsWith('/create'))
  assert.ok(firstCreateCall)
  assert.equal(firstCreateCall.method, 'POST')
  assert.deepEqual(JSON.parse(firstCreateCall.body), { label: '中文创建测试' })
  assert.ok(pageText().includes('已创建快照“中文创建测试”'))
  assert.ok(pageText().includes('新创建'))
  assert.ok(pageText().includes(`共 ${initialCount + 1} 份快照`))
  assert.equal(renderer.root.findAllByType('article').length, initialCount + 1)
  assert.ok(textOf(renderer.root.findAllByType('article')[0]).includes('中文创建测试'))

  // Leaving the note blank sends the localized default label.
  createButtons = renderer.root.findAll(node => node.type === 'button' && textOf(node).trim() === '创建快照')
  assert.equal(createButtons.length, 1)
  await act(async () => { createButtons[0].props.onClick() })
  await flush()
  createDialog = renderer.root.findByType('dialog')
  const createConfirmDefault = createDialog.findAll(node => node.type === 'button' && textOf(node).trim() === '创建快照')[0]
  await act(async () => { createConfirmDefault.props.onClick() })
  await flush()
  const createCalls = calls.filter(call => call.target.endsWith('/create'))
  assert.equal(createCalls.length, 2)
  assert.deepEqual(JSON.parse(createCalls[1].body), { label: '手动快照' })
  assert.ok(pageText().includes('已创建快照“手动快照”'))
  assert.ok(pageText().includes(`共 ${initialCount + 2} 份快照`))
  const currentTopId = currentSnapshots[0].id

  // Expand a synthetic snapshot and read its fixture sessions.
  const expandButtons = renderer.root.findAll(node => node.type === 'button' && node.props['aria-expanded'] !== undefined)
  assert.equal(expandButtons.length, initialCount + 2)
  const targetExpand = expandButtons.find(button => button.props['aria-label'] === '展开 before-settings 中的会话')
  assert.ok(targetExpand)
  await act(async () => { targetExpand.props.onClick() })
  await flush()
  assert.equal(targetExpand.props['aria-expanded'], 'true')
  const expandedText = pageText()
  assert.ok(expandedText.includes('修复设置的问题'))
  assert.ok(expandedText.includes('资料摘要子代理'))
  assert.ok(expandedText.includes('未命名会话'))
  assert.ok(expandedText.includes('最后活动'))
  assert.equal(renderer.root.findAll(node => node.props.className === 'dsh-snaph-session').length, 3)
  assert.ok(calls.some(call => call.target.includes(`/sessions?id=${goodId}`)))

  // Restore requires typing ROLLBACK and submits only the fixture id.
  const restoreButtons = renderer.root.findAll(node => node.type === 'button' && textOf(node).includes('回滚到此快照'))
  assert.equal(restoreButtons.length, initialCount + 2)
  await act(async () => { restoreButtons[0].props.onClick() })
  await flush()
  assert.equal(dialogMock.open, true)
  assert.ok(pageText().includes('回滚到这份快照？'))
  assert.ok(pageText().includes('输入 ROLLBACK 以确认'))
  assert.ok(pageText().includes('这会替换当前的 DSH 数据'))
  let input = renderer.root.findByType('input')
  let confirmButton = renderer.root.findAll(node => node.type === 'button' && textOf(node).trim() === '确认回滚')[0]
  assert.ok(input && confirmButton)
  assert.equal(confirmButton.props.disabled, true)
  await act(async () => { input.props.onChange({ target: { value: 'ROLLBACK' } }) })
  await flush()
  input = renderer.root.findByType('input')
  confirmButton = renderer.root.findAll(node => node.type === 'button' && textOf(node).trim() === '确认回滚')[0]
  assert.equal(input.props.value, 'ROLLBACK')
  assert.equal(confirmButton.props.disabled, false)
  await act(async () => { confirmButton.props.onClick() })
  await flush()
  const acceptedText = pageText()
  assert.ok(acceptedText.includes('回滚已开始'))
  assert.equal(dialogMock.open, true)
  const restoreCall = calls.find(call => call.target.endsWith('/restore'))
  assert.ok(restoreCall)
  assert.equal(restoreCall.method, 'POST')
  assert.equal(JSON.parse(restoreCall.body).id, currentTopId)
  assert.equal(JSON.parse(restoreCall.body).confirm, 'ROLLBACK')
  const restoreDialog = renderer.root.findByType('dialog')
  const closeButton = restoreDialog.findAll(node => node.type === 'button' && textOf(node).trim() === '关闭')[0]
  assert.ok(closeButton)
  await act(async () => { closeButton.props.onClick() })
  await flush()
  assert.equal(dialogMock.open, false)
  assert.ok(!pageText().includes('回滚已开始'))

  const collapseButton = renderer.root.findAll(node => node.type === 'button' && node.props['aria-expanded'] === 'true')[0]
  await act(async () => { collapseButton.props.onClick() })
  await flush()
  assert.equal(renderer.root.findAll(node => node.props.className === 'dsh-snaph-session').length, 0)

  // Every request in this optional test is answered by fakeFetch; no server
  // and no Host snapshot service was started.
  assert.ok(calls.every(call => call.target.startsWith('/dsh-plugin/dsh-snapshot-history/')))
  console.log('client-render: ok (synthetic fixture data; React renderer without a Host)')
} finally {
  if (renderer) await act(async () => { renderer.unmount() })
  assert.equal(intervals.size, 0, 'all panel timers should be released on unmount')
}
