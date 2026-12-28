import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { apply, inject, name as pluginName } from '../index.js'
import {
  buildTurnRows,
  parseSessionFilter,
  physicalHeaderLine,
  resolveArchiveRoot,
  sessionArchiveDir,
  sessionDirName,
  syncArchive,
} from '../lib/archive-sync.js'

const SYNTHETIC_TIME = Date.UTC(2026, 0, 15, 12, 0, 0)
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-context-archive-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function withEnvironment(t, values) {
  const saved = {}
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

function makeHeader(id, extra = {}) {
  return { version: 4, id, createdAt: SYNTHETIC_TIME, isSeeded: false, ...extra }
}

function turnEvents(turn = 1, seqStart = 0, labels = {}) {
  const prompt = labels.prompt ?? 'Synthetic prompt for turn ' + turn
  const reply = labels.reply ?? 'Synthetic visible reply for turn ' + turn
  const toolName = labels.toolName ?? 'fixture_tool'
  const base = SYNTHETIC_TIME + turn * 60_000
  return [
    { type: 'turn/start', seq: seqStart, time: base, data: { turn } },
    {
      type: 'user/message',
      seq: seqStart + 1,
      time: base + 1000,
      surfaceOp: 'append',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] },
    },
    {
      type: 'assistant/message',
      seq: seqStart + 2,
      time: base + 2000,
      surfaceOp: 'append',
      data: {
        message: {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'SYNTHETIC_REASONING_' + turn },
            { type: 'text', text: reply },
            { type: 'tool-call', id: 'call-synthetic-' + turn, name: toolName, arguments: { fixture: 'SYNTHETIC_TOOL_ARGUMENT_' + turn } },
          ],
        },
      },
    },
    { type: 'turn/end', seq: seqStart + 3, time: base + 3000, data: { turn, reason: { kind: 'completed' } } },
  ]
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function jsonLines(text) {
  return text.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
}

function archiveFiles(dir, relative = '', result = []) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name)
    const rel = relative ? relative + '/' + name : name
    if (fs.statSync(full).isDirectory()) archiveFiles(full, rel, result)
    else result.push(rel)
  }
  return result
}

function assertIntegrity(archiveDir) {
  const manifest = readJson(path.join(archiveDir, 'MANIFEST.json'))
  const actual = archiveFiles(archiveDir).filter(file => file !== 'MANIFEST.json').sort()
  assert.deepEqual(manifest.integrity.allFilesExceptManifest.map(item => item.path).sort(), actual)
  for (const entry of manifest.integrity.allFilesExceptManifest) {
    const bytes = fs.readFileSync(path.join(archiveDir, ...entry.path.split('/')))
    assert.equal(entry.bytes, bytes.length, entry.path + ' byte count')
    assert.equal(entry.sha256, sha256(bytes), entry.path + ' sha256')
  }
}

function createFakeSession(id, initialEvents = [], headerExtra = {}) {
  const session = {
    id,
    header: makeHeader(id, headerExtra),
    events: initialEvents.slice(),
    reads: [],
    pending: [],
    get seq() { return session.events.length },
    readEvents(from = 0, to = session.seq) {
      const snapshot = session.events.slice(from, to)
      session.reads.push({ from, to, count: snapshot.length })
      return new Promise((resolve, reject) => {
        session.pending.push({ resolve: () => resolve(snapshot), reject })
      })
    },
    append(event) {
      const next = { ...event, seq: session.events.length }
      session.events.push(next)
      return next
    },
    releaseAll() {
      const pending = session.pending.splice(0)
      for (const item of pending) item.resolve()
    },
  }
  return session
}

function createHarness(t, { sessions = [], sessionsApi } = {}) {
  const listeners = []
  const cleanups = []
  const warnings = []
  const infos = []
  let listCalls = 0
  const ctx = {
    sessions: sessionsApi === undefined
      ? { list() { listCalls++; return sessions.slice() } }
      : sessionsApi,
    logger: {
      warn(message) { warnings.push(String(message)) },
      info(message) { infos.push(String(message)) },
    },
    on(eventName, listener) {
      assert.equal(eventName, 'session/event')
      listeners.push(listener)
      return () => {}
    },
    effect(factory) {
      const cleanup = factory()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return () => {}
    },
  }
  let closed = false
  const harness = {
    ctx,
    warnings,
    infos,
    get listCalls() { return listCalls },
    emit(session, event) {
      for (const listener of [...listeners]) listener(session, event)
    },
    dispose() {
      if (closed) return
      closed = true
      for (const cleanup of cleanups.splice(0)) cleanup()
    },
  }
  apply(ctx)
  t.after(() => harness.dispose())
  return harness
}

async function waitFor(check, message, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const value = check()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await delay(5)
  }
  throw new Error(message + (lastError ? ': ' + lastError.message : ''))
}

function waitForStatus(archiveDir, predicate, message) {
  return waitFor(() => {
    const status = readJson(path.join(archiveDir, 'SYNC-STATUS.json'))
    return predicate(status) ? status : null
  }, message)
}

test('plugin metadata and configuration helpers are generic and path-safe', () => {
  assert.equal(pluginName, 'dsh-context-archive')
  assert.deepEqual(inject, ['sessions'])

  const defaultRoot = path.join(os.homedir(), '.dsh-context-archives')
  const dshHome = path.join(os.homedir(), '.dsh')
  assert.equal(resolveArchiveRoot({}), path.resolve(defaultRoot))
  assert.ok(!resolveArchiveRoot({}).startsWith(dshHome + path.sep))
  assert.equal(resolveArchiveRoot({ DSH_CONTEXT_ARCHIVE_ROOT: '   ' }), path.resolve(defaultRoot))
  const override = path.join(os.tmpdir(), 'dsh-context-archive-root-probe')
  assert.equal(resolveArchiveRoot({ DSH_CONTEXT_ARCHIVE_ROOT: '  ' + override + '  ' }), path.resolve(override))

  assert.equal(parseSessionFilter(undefined), null)
  assert.equal(parseSessionFilter(null), null)
  assert.equal(parseSessionFilter(''), null)
  assert.equal(parseSessionFilter('  '), null)
  assert.deepEqual([...parseSessionFilter(' alpha, , beta ,gamma ') ], ['alpha', 'beta', 'gamma'])
  assert.equal(parseSessionFilter(',').size, 0)

  const ids = [
    'session-example-a',
    'session-example-b',
    'session-example-a-2',
    '../../outside/evil',
    '..\\..\\outside\\evil',
    'a/b',
    'a?b',
    '会话 示例',
    'CON',
    '__proto__',
  ]
  const names = ids.map(sessionDirName)
  for (const [index, directoryName] of names.entries()) {
    assert.match(directoryName, /^[A-Za-z0-9_-]+$/)
    assert.ok(directoryName.length <= 73)
    assert.equal(directoryName, names[index])
    assert.equal(sessionDirName(ids[index]), directoryName)
    const archiveDir = sessionArchiveDir(override, ids[index])
    assert.equal(path.dirname(archiveDir), path.resolve(override))
    assert.equal(path.basename(archiveDir), directoryName)
  }
  assert.equal(new Set(names).size, ids.length)
  assert.notEqual(sessionDirName('a/b'), sessionDirName('a?b'))
  assert.match(sessionDirName('CON'), /^CON-[a-f0-9]{24}$/)
})

test('first sync creates a complete self-describing archive from synthetic events', t => {
  const root = makeTempDir(t)
  const id = 'session-example-first'
  const header = makeHeader(id)
  const events = turnEvents(1, 0, {
    prompt: 'Synthetic first prompt alpha',
    reply: 'Synthetic first reply alpha',
  })
  const archiveDir = sessionArchiveDir(root, id)
  const trigger = { type: 'turn/end', seq: 3 }
  const result = syncArchive({
    archiveDir,
    headerLine: physicalHeaderLine(header),
    events,
    reason: 'turn-end',
    trigger,
  })

  assert.equal(result.eventCount, 4)
  assert.equal(result.turns, 1)
  assert.equal(result.lastSeq, 3)
  assert.equal(result.capture, null)
  assert.deepEqual(archiveFiles(archiveDir), [
    'INDEX.md',
    'LIVE.md',
    'MANIFEST.json',
    'README.md',
    'SUMMARY.md',
    'SYNC-LOG.jsonl',
    'SYNC-STATUS.json',
    'dialogue.md',
    'raw/session.v4.jsonl',
    'raw/session.v4.jsonl.zstd',
    'turns.jsonl',
  ])

  const raw = fs.readFileSync(path.join(archiveDir, 'raw', 'session.v4.jsonl'))
  const compressed = fs.readFileSync(path.join(archiveDir, 'raw', 'session.v4.jsonl.zstd'))
  assert.deepEqual(zlib.zstdDecompressSync(compressed), raw)
  const rawText = raw.toString('utf8')
  assert.ok(rawText.endsWith('\n'))
  assert.equal(rawText.split('\n').length, 1 + events.length + 1)
  const rawRecords = jsonLines(rawText)
  assert.deepEqual(rawRecords[0], { type: 'session', version: 4, id, createdAt: SYNTHETIC_TIME, isSeeded: false })
  assert.deepEqual(rawRecords.slice(1), events)
  const rawTextCheck = rawText
  assert.ok(rawTextCheck.includes('SYNTHETIC_REASONING_1'))
  assert.ok(rawTextCheck.includes('SYNTHETIC_TOOL_ARGUMENT_1'))

  const rows = jsonLines(fs.readFileSync(path.join(archiveDir, 'turns.jsonl'), 'utf8'))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].turn, 1)
  assert.equal(rows[0].seqStart, 0)
  assert.equal(rows[0].seqEnd, 3)
  assert.equal(rows[0].eventCount, 4)
  assert.equal(rows[0].status, 'completed')
  assert.deepEqual(rows[0].userMessages, ['Synthetic first prompt alpha'])
  assert.deepEqual(rows[0].assistantTexts, ['Synthetic first reply alpha'])
  assert.equal(rows[0].finalAssistantText, 'Synthetic first reply alpha')
  assert.deepEqual(rows[0].toolNames, ['fixture_tool'])
  assert.equal(rows[0].userPreview, 'Synthetic first prompt alpha')
  assert.equal(rows[0].assistantPreview, 'Synthetic first reply alpha')
  assert.deepEqual(buildTurnRows(events), rows)

  const index = fs.readFileSync(path.join(archiveDir, 'INDEX.md'), 'utf8')
  const dialogue = fs.readFileSync(path.join(archiveDir, 'dialogue.md'), 'utf8')
  const live = fs.readFileSync(path.join(archiveDir, 'LIVE.md'), 'utf8')
  const summary = fs.readFileSync(path.join(archiveDir, 'SUMMARY.md'), 'utf8')
  const archiveReadme = fs.readFileSync(path.join(archiveDir, 'README.md'), 'utf8')
  assert.match(index, new RegExp('# Turn index'))
  assert.ok(index.includes('Synthetic first prompt alpha'))
  assert.ok(index.includes('Synthetic first reply alpha'))
  assert.ok(index.includes('fixture_tool'))
  assert.ok(dialogue.includes('Synthetic first prompt alpha'))
  assert.ok(dialogue.includes('Synthetic first reply alpha'))
  assert.ok(!dialogue.includes('SYNTHETIC_REASONING_1'))
  assert.ok(!dialogue.includes('SYNTHETIC_TOOL_ARGUMENT_1'))
  assert.ok(live.includes('turn-end'))
  assert.ok(live.includes('Synthetic first reply alpha'))
  assert.ok(summary.includes('not an automatic semantic summary'))
  assert.ok(summary.includes('never rewritten on later syncs'))
  assert.ok(!summary.includes('Synthetic first prompt alpha'))
  assert.ok(!summary.includes('Synthetic first reply alpha'))
  assert.ok(archiveReadme.includes('optional `dsh-context-archive` Host plugin'))
  assert.ok(archiveReadme.includes('unencrypted copies of private conversation data'))
  assert.ok(archiveReadme.includes('tool calls'))

  const manifest = readJson(path.join(archiveDir, 'MANIFEST.json'))
  assert.equal(manifest.format, 'dsh-context-archive/v1')
  assert.equal(manifest.sessionId, id)
  assert.equal(manifest.archiveName, path.basename(archiveDir))
  assert.equal(manifest.live.syncCount, 1)
  assert.equal(manifest.live.lastReason, 'turn-end')
  assert.deepEqual(manifest.live.lastTrigger, trigger)
  assert.deepEqual(manifest.compactionCaptures, [])
  assert.equal(manifest.coverage.events, 4)
  assert.equal(manifest.coverage.turns, 1)
  assert.equal(manifest.coverage.firstEventSeq, 0)
  assert.equal(manifest.coverage.lastEventSeq, 3)
  assert.equal(manifest.coverage.lastEventType, 'turn/end')
  assert.equal(manifest.coverage.lastTurnStatus, 'completed')
  assert.equal(manifest.coverage.rawDecompressedBytes, raw.length)
  assert.equal(manifest.coverage.rawCompressedBytes, compressed.length)
  assert.equal(manifest.coverage.rawDecompressedSha256, sha256(raw))
  assert.equal(manifest.coverage.rawCompressedSha256, sha256(compressed))
  assert.deepEqual(manifest.initialCoverage, manifest.coverage)
  assertIntegrity(archiveDir)

  const status = readJson(path.join(archiveDir, 'SYNC-STATUS.json'))
  assert.equal(status.ok, true)
  assert.equal(status.archiveDir, path.resolve(archiveDir))
  assert.equal(status.sessionId, id)
  assert.equal(status.eventCount, 4)
  assert.equal(status.turns, 1)
  assert.equal(status.checkpoint, null)
  const log = jsonLines(fs.readFileSync(path.join(archiveDir, 'SYNC-LOG.jsonl'), 'utf8'))
  assert.equal(log.length, 1)
  assert.equal(log[0].ok, true)
  assert.equal(log[0].eventCount, 4)
  assert.equal(log[0].reason, 'turn-end')
})

test('a later sync replaces raw and derived views, preserves initial coverage and human SUMMARY notes', t => {
  const root = makeTempDir(t)
  const id = 'session-example-resync'
  const header = makeHeader(id)
  const headerLine = physicalHeaderLine(header)
  const archiveDir = sessionArchiveDir(root, id)
  const firstTurn = turnEvents(1, 0, {
    prompt: 'Synthetic first prompt retained',
    reply: 'Synthetic first reply retained',
  })
  const first = syncArchive({
    archiveDir,
    headerLine,
    events: firstTurn,
    reason: 'turn-end',
    trigger: { type: 'turn/end', seq: 3 },
  })
  const firstCoverage = structuredClone(first.coverage)
  const summaryPath = path.join(archiveDir, 'SUMMARY.md')
  const manualNote = 'Synthetic manual orientation note kept across syncs.'
  fs.appendFileSync(summaryPath, '\n' + manualNote + '\n')

  const secondTurn = turnEvents(2, 4, {
    prompt: 'Synthetic second prompt beta',
    reply: 'Synthetic second reply beta',
    toolName: 'second_fixture_tool',
  })
  const allEvents = [...firstTurn, ...secondTurn]
  const second = syncArchive({
    archiveDir,
    headerLine,
    events: allEvents,
    reason: 'turn-end',
    trigger: { type: 'turn/end', seq: 7 },
  })

  assert.equal(second.eventCount, 8)
  assert.equal(second.turns, 2)
  assert.equal(second.lastSeq, 7)
  assert.equal(second.capture, null)
  assert.deepEqual(first.coverage, firstCoverage)

  const rawPath = path.join(archiveDir, 'raw', 'session.v4.jsonl')
  const zstdPath = path.join(archiveDir, 'raw', 'session.v4.jsonl.zstd')
  const raw = fs.readFileSync(rawPath)
  const compressed = fs.readFileSync(zstdPath)
  assert.deepEqual(zlib.zstdDecompressSync(compressed), raw)
  assert.deepEqual(jsonLines(raw.toString('utf8')).slice(1), allEvents)
  assert.ok(!raw.toString('utf8').includes(manualNote))

  const rows = jsonLines(fs.readFileSync(path.join(archiveDir, 'turns.jsonl'), 'utf8'))
  assert.equal(rows.length, 2)
  assert.equal(rows[0].userMessages[0], 'Synthetic first prompt retained')
  assert.equal(rows[1].turn, 2)
  assert.equal(rows[1].seqStart, 4)
  assert.equal(rows[1].seqEnd, 7)
  assert.equal(rows[1].eventCount, 4)
  assert.equal(rows[1].status, 'completed')
  assert.deepEqual(rows[1].toolNames, ['second_fixture_tool'])
  assert.equal(rows[1].finalAssistantText, 'Synthetic second reply beta')

  const index = fs.readFileSync(path.join(archiveDir, 'INDEX.md'), 'utf8')
  const dialogue = fs.readFileSync(path.join(archiveDir, 'dialogue.md'), 'utf8')
  const live = fs.readFileSync(path.join(archiveDir, 'LIVE.md'), 'utf8')
  assert.ok(index.includes('Synthetic second prompt beta'))
  assert.ok(index.includes('Synthetic second reply beta'))
  assert.ok(index.includes('second_fixture_tool'))
  assert.ok(dialogue.includes('Synthetic first reply retained'))
  assert.ok(dialogue.includes('Synthetic second reply beta'))
  assert.equal(dialogue.split('Synthetic first prompt retained').length - 1, 1)
  assert.ok(live.includes('Synthetic second prompt beta'))
  assert.ok(live.includes('8 events'))
  assert.ok(live.includes('2 turns'))
  assert.ok(fs.readFileSync(summaryPath, 'utf8').includes(manualNote))

  const manifest = readJson(path.join(archiveDir, 'MANIFEST.json'))
  assert.equal(manifest.live.syncCount, 2)
  assert.equal(manifest.live.lastReason, 'turn-end')
  assert.equal(manifest.live.lastTrigger.seq, 7)
  assert.equal(manifest.coverage.events, 8)
  assert.equal(manifest.coverage.turns, 2)
  assert.equal(manifest.coverage.lastEventSeq, 7)
  assert.deepEqual(manifest.initialCoverage, firstCoverage)
  assert.equal(manifest.initialCoverage.events, 4)
  assert.equal(manifest.initialCoverage.lastEventSeq, 3)
  assert.deepEqual(manifest.integrity.allFilesExceptManifest.find(item => item.path === 'raw/session.v4.jsonl').sha256, sha256(raw))
  assert.deepEqual(manifest.integrity.allFilesExceptManifest.find(item => item.path === 'raw/session.v4.jsonl.zstd').sha256, sha256(compressed))
  assertIntegrity(archiveDir)

  const status = readJson(path.join(archiveDir, 'SYNC-STATUS.json'))
  assert.equal(status.ok, true)
  assert.equal(status.eventCount, 8)
  assert.equal(status.turns, 2)
  assert.equal(status.checkpoint, null)
  const log = jsonLines(fs.readFileSync(path.join(archiveDir, 'SYNC-LOG.jsonl'), 'utf8'))
  assert.deepEqual(log.map(entry => entry.eventCount), [4, 8])
  assert.deepEqual(log.map(entry => entry.ok), [true, true])
})

test('compaction/start captures at the event boundary and later syncs never change the checkpoint', async t => {
  const root = makeTempDir(t)
  withEnvironment(t, {
    DSH_CONTEXT_ARCHIVE_ROOT: root,
    DSH_CONTEXT_ARCHIVE_SESSIONS: undefined,
  })
  const id = 'session-example-compaction'
  const compactionId = 'synthetic-compaction-one'
  const firstTurn = turnEvents(1, 0, {
    prompt: 'Synthetic prompt before compaction',
    reply: 'Synthetic reply before compaction',
  })
  const start = {
    type: 'compaction/start',
    seq: 4,
    time: SYNTHETIC_TIME + 10_000,
    data: { compactionId, turn: 1 },
  }
  const session = createFakeSession(id, [...firstTurn, start])
  const harness = createHarness(t, { sessions: [] })
  assert.equal(harness.listCalls, 1)
  const archiveDir = sessionArchiveDir(root, id)

  harness.emit(session, session.events[4])
  assert.equal(session.reads.length, 1)
  assert.deepEqual(session.reads[0], { from: 0, to: 5, count: 5 })
  assert.equal(fs.existsSync(archiveDir), false, 'no disk work should run before the snapshot resolves')

  const summaryEvent = session.append({
    type: 'user/message',
    time: SYNTHETIC_TIME + 11_000,
    surfaceOp: 'append',
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'SYNTHETIC_POST_COMPACTION_SUMMARY_ONLY' }] },
  })
  const endEvent = session.append({
    type: 'compaction/end',
    time: SYNTHETIC_TIME + 12_000,
    data: { compactionId, turn: 1 },
  })
  harness.emit(session, endEvent)
  assert.equal(session.reads.length, 2)
  assert.deepEqual(session.reads[1], { from: 0, to: 7, count: 7 })
  assert.equal(fs.existsSync(archiveDir), false, 'callback must enqueue, not await or write')
  session.releaseAll()

  await waitForStatus(archiveDir, status => status.ok === true && status.eventCount === 7 && status.reason === 'compaction-end',
    'compaction syncs did not finish')
  session.releaseAll()
  const checkpointRel = 'checkpoints/pre-compaction-4.jsonl.zstd'
  const checkpointPath = path.join(archiveDir, ...checkpointRel.split('/'))
  const checkpointBytes = fs.readFileSync(checkpointPath)
  const checkpointRaw = zlib.zstdDecompressSync(checkpointBytes).toString('utf8')
  const checkpointRecords = jsonLines(checkpointRaw)
  assert.equal(checkpointRecords.length, 1 + 5)
  assert.deepEqual(checkpointRecords.slice(1), session.events.slice(0, 5))
  assert.ok(!checkpointRaw.includes('SYNTHETIC_POST_COMPACTION_SUMMARY_ONLY'))
  assert.ok(checkpointRaw.includes('Synthetic prompt before compaction'))
  assert.ok(checkpointRaw.includes('SYNTHETIC_REASONING_1'))

  const finalRaw = zlib.zstdDecompressSync(fs.readFileSync(path.join(archiveDir, 'raw', 'session.v4.jsonl.zstd'))).toString('utf8')
  assert.ok(finalRaw.includes('SYNTHETIC_POST_COMPACTION_SUMMARY_ONLY'))
  assert.deepEqual(jsonLines(finalRaw).slice(1), session.events)
  assert.notDeepEqual(fs.readFileSync(path.join(archiveDir, 'raw', 'session.v4.jsonl.zstd')), checkpointBytes)

  let manifest = readJson(path.join(archiveDir, 'MANIFEST.json'))
  assert.equal(manifest.compactionCaptures.length, 1)
  assert.equal(manifest.compactionCaptures[0].startSeq, 4)
  assert.equal(manifest.compactionCaptures[0].compactionId, compactionId)
  assert.equal(manifest.compactionCaptures[0].checkpointFile, checkpointRel)
  assert.equal(manifest.compactionCaptures[0].eventCount, 5)
  assert.equal(manifest.compactionCaptures[0].turns, 1)
  assert.equal(manifest.compactionCaptures[0].lastSeq, 4)
  assert.equal(manifest.compactionCaptures[0].bytes, checkpointBytes.length)
  assert.equal(manifest.compactionCaptures[0].sha256, sha256(checkpointBytes))
  assert.equal(manifest.coverage.events, 7)
  assert.equal(manifest.live.syncCount, 2)
  assert.equal(manifest.live.lastReason, 'compaction-end')
  assert.equal(manifest.initialCoverage.events, 5)
  assert.equal(manifest.initialCoverage.turns, 1)
  assert.equal(manifest.initialCoverage.lastEventSeq, 4)
  assert.equal(manifest.initialCoverage.rawDecompressedSha256, sha256(Buffer.from(checkpointRaw)))
  assert.ok(manifest.files['checkpoints/'])
  const initialCaptures = structuredClone(manifest.compactionCaptures)
  const initialCheckpointHash = manifest.initialCoverage.rawDecompressedSha256
  const savedCheckpoint = Buffer.from(checkpointBytes)
  const savedMtime = fs.statSync(checkpointPath).mtimeMs

  const logAfterCompaction = jsonLines(fs.readFileSync(path.join(archiveDir, 'SYNC-LOG.jsonl'), 'utf8'))
  assert.deepEqual(logAfterCompaction.map(entry => entry.reason), ['compaction-start', 'compaction-end'])
  assert.deepEqual(logAfterCompaction.map(entry => entry.eventCount), [5, 7])
  assert.equal(logAfterCompaction[0].checkpoint, checkpointRel)
  assert.equal(logAfterCompaction[1].checkpoint, null)
  assert.ok(fs.readFileSync(path.join(archiveDir, 'LIVE.md'), 'utf8').includes(checkpointRel))

  const laterTurn = turnEvents(2, 7, {
    prompt: 'Synthetic prompt after frozen checkpoint',
    reply: 'Synthetic reply after frozen checkpoint',
    toolName: 'post_checkpoint_tool',
  })
  session.events.push(...laterTurn)
  const laterEnd = session.events[session.events.length - 1]
  harness.emit(session, laterEnd)
  assert.equal(session.reads.length, 3)
  assert.deepEqual(session.reads[2], { from: 0, to: 11, count: 11 })
  session.releaseAll()
  await waitForStatus(archiveDir, status => status.ok === true && status.eventCount === 11 && status.reason === 'turn-end',
    'post-checkpoint turn sync did not finish')

  const checkpointAfter = fs.readFileSync(checkpointPath)
  assert.deepEqual(checkpointAfter, savedCheckpoint)
  assert.equal(fs.statSync(checkpointPath).mtimeMs, savedMtime)
  assert.equal(sha256(checkpointAfter), manifest.compactionCaptures[0].sha256)
  manifest = readJson(path.join(archiveDir, 'MANIFEST.json'))
  assert.deepEqual(manifest.compactionCaptures, initialCaptures)
  assert.equal(manifest.initialCoverage.rawDecompressedSha256, initialCheckpointHash)
  assert.equal(manifest.coverage.events, 11)
  assert.equal(manifest.coverage.turns, 2)
  assert.equal(manifest.live.syncCount, 3)
  const rows = jsonLines(fs.readFileSync(path.join(archiveDir, 'turns.jsonl'), 'utf8'))
  assert.equal(rows.length, 2)
  assert.equal(rows[1].finalAssistantText, 'Synthetic reply after frozen checkpoint')
  const finalRawAfter = zlib.zstdDecompressSync(fs.readFileSync(path.join(archiveDir, 'raw', 'session.v4.jsonl.zstd'))).toString('utf8')
  assert.ok(finalRawAfter.includes('Synthetic prompt after frozen checkpoint'))
  assert.ok(finalRawAfter.includes('SYNTHETIC_POST_COMPACTION_SUMMARY_ONLY'))
  assert.ok(!zlib.zstdDecompressSync(checkpointAfter).toString('utf8').includes('Synthetic prompt after frozen checkpoint'))
  assertIntegrity(archiveDir)
  assert.deepEqual(harness.warnings, [])

  // These are synthetic inputs, not a real session or archive.
  assert.equal(summaryEvent.seq, 5)
  assert.equal(endEvent.seq, 6)
})

test('multiple sessions get separate directories and independently queued activation and live-event syncs', async t => {
  const root = makeTempDir(t)
  withEnvironment(t, {
    DSH_CONTEXT_ARCHIVE_ROOT: root,
    DSH_CONTEXT_ARCHIVE_SESSIONS: undefined,
  })
  const alphaId = 'session-example-alpha'
  const betaId = 'session-example-beta'
  const alpha = createFakeSession(alphaId, turnEvents(1, 0, {
    prompt: 'SYNTHETIC_ALPHA_ONLY prompt',
    reply: 'SYNTHETIC_ALPHA_ONLY reply',
  }))
  const beta = createFakeSession(betaId, turnEvents(1, 0, {
    prompt: 'SYNTHETIC_BETA_ONLY prompt',
    reply: 'SYNTHETIC_BETA_ONLY reply',
  }))
  const harness = createHarness(t, { sessions: [beta, beta] })
  const alphaDir = sessionArchiveDir(root, alphaId)
  const betaDir = sessionArchiveDir(root, betaId)

  assert.equal(harness.listCalls, 1)
  assert.notEqual(alphaDir, betaDir)
  assert.equal(alpha.reads.length, 0)
  assert.equal(beta.reads.length, 1, 'duplicate list entries should not double-enqueue the same session')
  assert.deepEqual(beta.reads[0], { from: 0, to: 4, count: 4 })
  harness.emit(alpha, alpha.events[3])
  assert.equal(alpha.reads.length, 1)
  assert.deepEqual(alpha.reads[0], { from: 0, to: 4, count: 4 })
  assert.equal(fs.readdirSync(root).length, 0)
  alpha.releaseAll()
  beta.releaseAll()

  const alphaStatus = await waitForStatus(alphaDir, status => status.ok === true && status.eventCount === 4, 'alpha sync did not finish')
  const betaStatus = await waitForStatus(betaDir, status => status.ok === true && status.eventCount === 4, 'beta sync did not finish')
  assert.equal(alphaStatus.sessionId, alphaId)
  assert.equal(alphaStatus.reason, 'turn-end')
  assert.equal(betaStatus.sessionId, betaId)
  assert.equal(betaStatus.reason, 'plugin-activated')
  assert.deepEqual(fs.readdirSync(root).sort(), [path.basename(alphaDir), path.basename(betaDir)].sort())

  const alphaRaw = fs.readFileSync(path.join(alphaDir, 'raw', 'session.v4.jsonl'), 'utf8')
  const betaRaw = fs.readFileSync(path.join(betaDir, 'raw', 'session.v4.jsonl'), 'utf8')
  assert.ok(alphaRaw.includes('SYNTHETIC_ALPHA_ONLY'))
  assert.ok(!alphaRaw.includes('SYNTHETIC_BETA_ONLY'))
  assert.ok(betaRaw.includes('SYNTHETIC_BETA_ONLY'))
  assert.ok(!betaRaw.includes('SYNTHETIC_ALPHA_ONLY'))
  assert.equal(jsonLines(alphaRaw)[0].id, alphaId)
  assert.equal(jsonLines(betaRaw)[0].id, betaId)
  assert.ok(!fs.readFileSync(path.join(alphaDir, 'dialogue.md'), 'utf8').includes('SYNTHETIC_BETA_ONLY'))
  assert.ok(!fs.readFileSync(path.join(betaDir, 'dialogue.md'), 'utf8').includes('SYNTHETIC_ALPHA_ONLY'))
  assert.equal(readJson(path.join(alphaDir, 'MANIFEST.json')).live.lastReason, 'turn-end')
  assert.equal(readJson(path.join(betaDir, 'MANIFEST.json')).live.lastReason, 'plugin-activated')
  assert.deepEqual(jsonLines(fs.readFileSync(path.join(alphaDir, 'SYNC-LOG.jsonl'), 'utf8')).map(entry => entry.reason), ['turn-end'])
  assert.deepEqual(jsonLines(fs.readFileSync(path.join(betaDir, 'SYNC-LOG.jsonl'), 'utf8')).map(entry => entry.reason), ['plugin-activated'])
  assertIntegrity(alphaDir)
  assertIntegrity(betaDir)
  assert.deepEqual(harness.warnings, [])
})

test('the session environment allowlist filters both activation and live events', async t => {
  const root = makeTempDir(t)
  withEnvironment(t, {
    DSH_CONTEXT_ARCHIVE_ROOT: root,
    DSH_CONTEXT_ARCHIVE_SESSIONS: ' session-example-a, ,session-example-c ',
  })
  const ids = ['session-example-a', 'session-example-b', 'session-example-c', 'session-example-d']
  const sessions = ids.map((id, index) => createFakeSession(id, turnEvents(1, 0, {
    prompt: 'Synthetic allowlist prompt ' + index,
    reply: 'Synthetic allowlist reply ' + index,
  })))
  const [a, b, c, d] = sessions
  const harness = createHarness(t, { sessions: [a, b, c] })
  assert.equal(harness.listCalls, 1)
  assert.equal(a.reads.length, 1)
  assert.equal(c.reads.length, 1)
  assert.equal(b.reads.length, 0)
  harness.emit(b, b.events[3])
  harness.emit(d, d.events[3])
  assert.equal(b.reads.length, 0)
  assert.equal(d.reads.length, 0)
  a.releaseAll()
  c.releaseAll()
  const aStatus = await waitForStatus(sessionArchiveDir(root, ids[0]), status => status.ok === true && status.eventCount === 4, 'allowed session A sync did not finish')
  const cStatus = await waitForStatus(sessionArchiveDir(root, ids[2]), status => status.ok === true && status.eventCount === 4, 'allowed session C sync did not finish')
  assert.equal(aStatus.reason, 'plugin-activated')
  assert.equal(cStatus.reason, 'plugin-activated')
  assert.deepEqual(fs.readdirSync(root).sort(), [sessionDirName(ids[0]), sessionDirName(ids[2])].sort())
  assert.equal(fs.existsSync(sessionArchiveDir(root, ids[1])), false)
  assert.equal(fs.existsSync(sessionArchiveDir(root, ids[3])), false)
  assert.deepEqual(jsonLines(fs.readFileSync(path.join(root, sessionDirName(ids[0]), 'SYNC-LOG.jsonl'), 'utf8')).map(entry => entry.reason), ['plugin-activated'])
  assert.deepEqual(jsonLines(fs.readFileSync(path.join(root, sessionDirName(ids[2]), 'SYNC-LOG.jsonl'), 'utf8')).map(entry => entry.reason), ['plugin-activated'])
  assert.deepEqual(harness.warnings, [])
})

test('a missing sessions list API is reported and live-event archiving still works', async t => {
  const root = makeTempDir(t)
  withEnvironment(t, {
    DSH_CONTEXT_ARCHIVE_ROOT: root,
    DSH_CONTEXT_ARCHIVE_SESSIONS: undefined,
  })
  const id = 'session-example-no-list'
  const session = createFakeSession(id, turnEvents(1, 0, {
    prompt: 'Synthetic live-only prompt',
    reply: 'Synthetic live-only reply',
  }))
  const harness = createHarness(t, { sessionsApi: {} })
  assert.ok(harness.warnings.some(message => message.includes('ctx.sessions.list() is unavailable')))
  assert.doesNotThrow(() => harness.emit(session, session.events[3]))
  assert.equal(session.reads.length, 1)
  session.releaseAll()
  const archiveDir = sessionArchiveDir(root, id)
  const status = await waitForStatus(archiveDir, value => value.ok === true && value.eventCount === 4, 'live sync without list API did not finish')
  assert.equal(status.reason, 'turn-end')
  assert.ok(fs.readFileSync(path.join(archiveDir, 'raw', 'session.v4.jsonl'), 'utf8').includes('Synthetic live-only prompt'))
  assert.ok(harness.warnings.some(message => message.includes('ctx.sessions.list() is unavailable')))
})

test('a rejected snapshot is warned and recorded without crashing, then a later event syncs successfully', async t => {
  const root = makeTempDir(t)
  withEnvironment(t, {
    DSH_CONTEXT_ARCHIVE_ROOT: root,
    DSH_CONTEXT_ARCHIVE_SESSIONS: undefined,
  })
  const id = 'session-example-error'
  const session = createFakeSession(id, turnEvents(1, 0, {
    prompt: 'Synthetic prompt recovered after snapshot error',
    reply: 'Synthetic reply recovered after snapshot error',
  }))
  const originalReadEvents = session.readEvents
  session.readEvents = function (from, to) {
    session.reads.push({ from, to, count: to - from })
    return Promise.reject(new Error('synthetic snapshot failure'))
  }
  const harness = createHarness(t, { sessions: [] })
  const archiveDir = sessionArchiveDir(root, id)
  assert.doesNotThrow(() => harness.emit(session, session.events[3]))
  const failedStatus = await waitForStatus(archiveDir, status => status.ok === false, 'failed attempt was not recorded')
  assert.equal(failedStatus.sessionId, id)
  assert.equal(failedStatus.reason, 'turn-end')
  assert.ok(failedStatus.error.includes('synthetic snapshot failure'))
  assert.equal(failedStatus.archiveDir, path.resolve(archiveDir))
  const failedLog = jsonLines(fs.readFileSync(path.join(archiveDir, 'SYNC-LOG.jsonl'), 'utf8'))
  assert.equal(failedLog.length, 1)
  assert.equal(failedLog[0].ok, false)
  assert.ok(failedLog[0].error.includes('synthetic snapshot failure'))
  assert.ok(harness.warnings.some(message => message.includes('synthetic snapshot failure')))
  assert.equal(fs.existsSync(path.join(archiveDir, 'raw', 'session.v4.jsonl')), false)

  session.readEvents = originalReadEvents
  assert.doesNotThrow(() => harness.emit(session, session.events[3]))
  assert.equal(session.reads.length, 2)
  session.releaseAll()
  const recoveredStatus = await waitForStatus(archiveDir, status => status.ok === true && status.eventCount === 4, 'recovery sync did not finish')
  assert.equal(recoveredStatus.sessionId, id)
  const log = jsonLines(fs.readFileSync(path.join(archiveDir, 'SYNC-LOG.jsonl'), 'utf8'))
  assert.deepEqual(log.map(entry => entry.ok), [false, true])
  const manifest = readJson(path.join(archiveDir, 'MANIFEST.json'))
  assert.equal(manifest.live.syncCount, 1)
  assert.equal(manifest.coverage.events, 4)
  assertIntegrity(archiveDir)
  assert.ok(harness.warnings.some(message => message.includes('synthetic snapshot failure')))
})

test('unload clears pending per-session work so unresolved snapshots never write afterwards', async t => {
  const root = makeTempDir(t)
  withEnvironment(t, {
    DSH_CONTEXT_ARCHIVE_ROOT: root,
    DSH_CONTEXT_ARCHIVE_SESSIONS: undefined,
  })
  const id = 'session-example-unload'
  const session = createFakeSession(id, turnEvents(1, 0, {
    prompt: 'Synthetic prompt at unload',
    reply: 'Synthetic reply at unload',
  }))
  const harness = createHarness(t, { sessions: [] })
  harness.emit(session, session.events[3])
  harness.emit(session, session.events[3])
  assert.equal(session.reads.length, 2)
  harness.dispose()
  session.releaseAll()
  await delay(25)
  assert.equal(fs.existsSync(sessionArchiveDir(root, id)), false)
  harness.emit(session, session.events[3])
  assert.equal(session.reads.length, 2)
  assert.deepEqual(harness.warnings, [])
})
