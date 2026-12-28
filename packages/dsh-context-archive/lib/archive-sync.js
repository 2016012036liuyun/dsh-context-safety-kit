/**
 * Pure archive writer and path/configuration helpers for dsh-context-archive.
 *
 * The writer consumes an already-captured array of DSH session events. It has
 * no knowledge of live sessions, so the same function serves turn snapshots
 * and frozen pre-compaction captures.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'

export const ARCHIVE_FORMAT = 'dsh-context-archive/v1'

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

/**
 * Resolve the archive root once, when the plugin is applied. An explicit
 * non-blank environment override wins; otherwise use a dedicated directory
 * outside the normal DSH home.
 */
export function resolveArchiveRoot(env = process.env) {
  const override = env && env.DSH_CONTEXT_ARCHIVE_ROOT
  if (typeof override === 'string' && override.trim() !== '') return path.resolve(override.trim())
  return path.resolve(path.join(os.homedir(), '.dsh-context-archives'))
}

/**
 * Return null for "archive every session", otherwise the exact set of IDs.
 * Blank input means unset. A non-blank comma-only value is an explicit empty
 * set, so it archives nothing.
 */
export function parseSessionFilter(value) {
  if (value == null) return null
  const text = String(value).trim()
  if (text === '') return null
  return new Set(text.split(',').map(item => item.trim()).filter(Boolean))
}

/**
 * Turn an arbitrary session ID into one safe, readable, deterministic path
 * segment. The hash is over the original UTF-8 ID, so IDs that sanitize to the
 * same prefix still get different directories.
 */
export function sessionDirName(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    throw new TypeError('dsh-context-archive: sessionId must be a non-empty string')
  }
  const readable = sessionId
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '') || 'session'
  const digest = sha256(Buffer.from(sessionId, 'utf8')).slice(0, 24)
  return readable + '-' + digest
}

/** Resolve the one archive directory owned by a session. */
export function sessionArchiveDir(root, sessionId) {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new TypeError('dsh-context-archive: archive root must be a non-empty path')
  }
  return path.join(path.resolve(root), sessionDirName(sessionId))
}

/**
 * Format a timestamp in the host's local time for human-readable Markdown.
 * Machine-readable JSON keeps the original epoch milliseconds.
 */
export function localTime(value = Date.now()) {
  const ms = typeof value === 'number'
    ? value
    : value instanceof Date
      ? value.getTime()
      : Date.parse(value)
  if (!Number.isFinite(ms)) return 'unknown'
  const date = new Date(ms)
  const pad = number => String(number).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
}

/**
 * Build the physical first line of a v4 JSONL archive from a live Session's
 * immutable logical header. No path or session ID is implied by this module.
 */
export function physicalHeaderLine(header) {
  if (!header || typeof header !== 'object' || Array.isArray(header)) {
    throw new TypeError('archive-sync: session header must be an object')
  }
  if (header.version !== 4) {
    throw new Error('archive-sync: unsupported session format version ' + String(header.version) + '; expected 4')
  }
  if (typeof header.id !== 'string' || header.id.length === 0) {
    throw new TypeError('archive-sync: session header id must be a non-empty string')
  }
  if (!Number.isSafeInteger(header.createdAt) || header.createdAt < 0) {
    throw new TypeError('archive-sync: session header createdAt must be epoch milliseconds')
  }
  if (typeof header.isSeeded !== 'boolean') {
    throw new TypeError('archive-sync: session header isSeeded must be boolean')
  }
  const record = {
    type: 'session',
    version: 4,
    id: header.id,
    createdAt: header.createdAt,
  }
  for (const key of ['cwd', 'parentSession']) {
    if (header[key] !== undefined) {
      if (typeof header[key] !== 'string') throw new TypeError('archive-sync: session header ' + key + ' must be a string')
      record[key] = header[key]
    }
  }
  record.isSeeded = header.isSeeded
  if (header.origin !== undefined) {
    if (!['subagent', 'side', 'rewind'].includes(header.origin)) {
      throw new Error('archive-sync: unsupported session header origin ' + String(header.origin))
    }
    record.origin = header.origin
  }
  if (header.delegationDepth !== undefined) {
    if (!Number.isSafeInteger(header.delegationDepth) || header.delegationDepth < 0) {
      throw new TypeError('archive-sync: session header delegationDepth must be a non-negative integer')
    }
    record.delegationDepth = header.delegationDepth
  }
  if (header.agentPreset !== undefined) {
    if (typeof header.agentPreset !== 'string') throw new TypeError('archive-sync: session header agentPreset must be a string')
    record.agentPreset = header.agentPreset
  }
  return JSON.stringify(record)
}

function parseHeaderLine(headerLine) {
  if (typeof headerLine !== 'string' || headerLine.trim() === '') {
    throw new TypeError('archive-sync: headerLine is required')
  }
  if (/[\r\n]/.test(headerLine)) throw new Error('archive-sync: headerLine must be one JSON line')
  let header
  try {
    header = JSON.parse(headerLine)
  } catch (error) {
    throw new Error('archive-sync: headerLine is not valid JSON: ' + String(error && error.message ? error.message : error), { cause: error })
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)
    || header.type !== 'session' || header.version !== 4 || typeof header.id !== 'string' || header.id.length === 0) {
    throw new Error('archive-sync: headerLine is not a v4 session header')
  }
  return header
}

function clean(value, max = 0) {
  let text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  if (max > 0) {
    const characters = Array.from(text)
    if (characters.length > max) text = characters.slice(0, max).join('').trimEnd() + '…'
  }
  return text
}

function codeSpan(value) {
  return '`' + clean(value, 300).replace(/`/g, "'") + '`'
}

function timeOnly(value) {
  return /^\d{4}-\d{2}-\d{2} /.test(value) ? value.slice(11) : value
}

function seqCoverage(events) {
  if (events.length === 0) return 'no events'
  return 'seq ' + events[0].seq + '–' + events[events.length - 1].seq
}

function textParts(content) {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  return content
    .filter(part => part && (part.type === 'text' || part.type === 'output_text'))
    .map(part => String(part.text || ''))
    .filter(text => text.trim())
}

/**
 * Fold an immutable event snapshot into compact machine-readable turn rows.
 * Only direct user text and visible assistant text feed the previews. Full
 * tool calls, tool results, reasoning, and other event payloads stay in raw/.
 */
export function buildTurnRows(events) {
  if (!Array.isArray(events)) throw new TypeError('archive-sync: events array is required')
  const rows = []
  let current = null
  for (const event of events) {
    if (!event || typeof event !== 'object') throw new TypeError('archive-sync: every event must be an object')
    if (event.type === 'turn/start') {
      current = {
        turn: event.data && event.data.turn,
        startTime: event.time,
        startLocal: localTime(event.time),
        seqStart: event.seq,
        endTime: null,
        endLocal: null,
        seqEnd: null,
        status: 'in-progress',
        eventCount: 0,
        userMessages: [],
        assistantTexts: [],
        toolNames: [],
      }
      rows.push(current)
    }
    if (current) current.eventCount++
    if (current && event.type === 'user/message' && event.data && event.data.source && event.data.source.kind === 'user') {
      const text = textParts(event.data.content).join('\n').trim()
      if (text) current.userMessages.push(text)
    }
    if (current && event.type === 'assistant/message' && event.data && event.data.message) {
      const content = event.data.message.content
      const parts = textParts(content)
      if (parts.length) current.assistantTexts.push(parts.join('\n').trim())
      if (Array.isArray(content)) {
        for (const part of content) {
          if (part && part.type === 'tool-call' && part.name && !current.toolNames.includes(part.name)) {
            current.toolNames.push(part.name)
          }
        }
      }
    }
    if (current && event.type === 'turn/end') {
      current.endTime = event.time
      current.endLocal = localTime(event.time)
      current.seqEnd = event.seq
      current.status = event.data && event.data.reason && event.data.reason.kind ? event.data.reason.kind : 'completed'
    }
  }
  for (const row of rows) {
    row.userPreview = clean(row.userMessages.join(' | '), 320)
    row.finalAssistantText = row.assistantTexts.length ? row.assistantTexts[row.assistantTexts.length - 1] : ''
    row.assistantPreview = clean(row.finalAssistantText, 320)
  }
  return rows
}

function renderArchiveReadme() {
  return [
    '# Local session archive',
    '',
    'This directory was generated by the optional `dsh-context-archive` Host plugin.',
    'Once enabled, the plugin writes archives automatically. These files are local,',
    'unencrypted copies of private conversation data, and may contain credentials or',
    'other secrets. Do not publish them. Protect and back up the directory yourself.',
    '',
    '## What is recorded',
    '',
    '- `raw/session.v4.jsonl` contains a physical session header followed by every',
    '  raw JSON event in the captured Session snapshot. It includes tool calls and',
    '  results, system or developer messages, reasoning, and other event payloads',
    '  that are not shown in the readable dialogue.',
    '- `raw/session.v4.jsonl.zstd` is the zstd-compressed copy of that same JSONL.',
    '- The raw file is rebuilt from `Session.readEvents` results. It is not a',
    '  byte-for-byte copy of DSH\'s internal storage format or compression frames.',
    '',
    '## Navigation',
    '',
    '- `LIVE.md` is rewritten on every sync with recent-turn previews, coverage, and',
    '  checkpoint information.',
    '- `INDEX.md` is a regenerated per-turn index with sequence ranges, previews, and',
    '  tool names.',
    '- `dialogue.md` is a regenerated readable view of direct user messages and',
    '  visible assistant text. It is not the complete event history.',
    '- `turns.jsonl` is the regenerated machine-readable version of that turn view.',
    '- `SUMMARY.md` is a generic orientation note created on the first sync, not an',
    '  automatic semantic summary. The writer preserves it if it already exists, so',
    '  you may add your own notes there.',
    '- `SYNC-STATUS.json` describes the latest attempt. `SYNC-LOG.jsonl` is an',
    '  append-only attempt log. A failed attempt is reported as `ok: false`.',
    '- `MANIFEST.json` records coverage, successful syncs, checkpoint metadata, and',
    '  SHA-256 integrity entries for every other file in this directory.',
    '- `checkpoints/pre-compaction-<seq>.jsonl.zstd` is a frozen compressed copy of',
    '  raw events captured when `compaction/start` was observed. Later syncs leave',
    '  existing checkpoint files untouched.',
    '',
    '## Sync behavior and limits',
    '',
    'The plugin reads only live DSH Sessions. It syncs on `turn/end` and',
    '`compaction/end`; on `compaction/start` it captures the half-open',
    '`Session.readEvents(0, session.seq)` snapshot at the event boundary, then queues',
    'the disk work. Activation also queues a catch-up sync for each loaded Session.',
    'Disk work is queued only for those hooks. All archive writes for one Session are',
    'processed in order.',
    '',
    'This is not a system backup, not an encryption tool, and not a replacement for',
    'DSH\'s own logs. Only Sessions loaded while the plugin is active are reached.',
    'A checkpoint cannot be recreated retroactively if compaction happened before',
    'the plugin observed it. Archives are full snapshots, so their size and rewrite',
    'cost grow with the Session history.',
    '',
  ].join('\n')
}

function renderSummary(header, atLocal) {
  return [
    '# Session summary',
    '',
    '> Generic orientation note created by `dsh-context-archive` on the first sync.',
    '> This is not an automatic semantic summary of the conversation.',
    '',
    '- Session: ' + codeSpan(header.id),
    '- Archive initialized: ' + atLocal,
    '',
    'The plugin does not send events to a model and does not write semantic prose',
    'summaries. Use `LIVE.md` for recent changes, `INDEX.md` for turn and sequence',
    'ranges, `dialogue.md` for visible messages, and `raw/session.v4.jsonl` for the',
    'captured original event records, including tool calls and reasoning.',
    '',
    'This file is created only when missing and is never rewritten on later syncs.',
    'You may replace these notes with your own summary; the archive will preserve',
    'your edits while the regenerated files continue to update separately.',
    '',
  ].join('\n')
}

function renderIndex(rows, events, header, generatedAtLocal) {
  let out = '# Turn index · Session ' + codeSpan(header.id) + '\n\n'
  out += '> Generated automatically by `dsh-context-archive` from the captured events. Times use the host\'s local time. '
  out += 'Follow the turn links to [the readable dialogue](dialogue.md), or look up an event by `seq` in `raw/session.v4.jsonl`.\n\n'
  out += '- Session: ' + codeSpan(header.id) + '\n'
  out += '- Last synced: ' + generatedAtLocal + '\n'
  out += '- Coverage: ' + rows.length + ' turn' + (rows.length === 1 ? '' : 's') + '; '
    + events.length + ' event' + (events.length === 1 ? '' : 's') + ' (' + seqCoverage(events) + ')\n\n'
  if (rows.length === 0) out += 'No turns are present in this snapshot yet.\n'
  for (const row of rows) {
    out += '<a id="index-turn-' + row.turn + '"></a>\n'
    out += '### Turn ' + row.turn + ' · ' + row.startLocal
      + (row.endLocal ? ' → ' + timeOnly(row.endLocal) : '') + ' · ' + clean(row.status)
      + ' · seq ' + row.seqStart + '–' + (row.seqEnd == null ? 'in progress' : row.seqEnd) + '\n\n'
    out += '- [Full visible dialogue for this turn](dialogue.md#turn-' + row.turn + ')\n'
    out += '- User: ' + (row.userPreview || '(no direct user text in this turn)') + '\n'
    out += '- Reply: ' + (row.assistantPreview || '(no visible assistant text yet)') + '\n'
    if (row.toolNames.length) out += '- Tools: ' + row.toolNames.map(name => clean(name)).join(', ') + '\n'
    out += '\n'
  }
  return out
}

function renderDialogue(rows, header, generatedAtLocal) {
  let out = '# Readable dialogue · Session ' + codeSpan(header.id) + '\n\n'
  out += '> Last synced: ' + generatedAtLocal + '. This regenerated view contains direct user messages and '
  out += 'the assistant\'s visible text only. It is not the complete raw log: tool arguments and results, '
  out += 'system and developer content, reasoning, and other payloads remain in [raw/session.v4.jsonl](raw/session.v4.jsonl).\n\n'
  if (rows.length === 0) out += 'No turns are present in this snapshot yet.\n\n'
  for (const row of rows) {
    out += '<a id="turn-' + row.turn + '"></a>\n'
    out += '## Turn ' + row.turn + ' · ' + row.startLocal
      + (row.endLocal ? ' → ' + timeOnly(row.endLocal) : '') + ' · ' + clean(row.status)
      + ' · seq ' + row.seqStart + '–' + (row.seqEnd == null ? 'in progress' : row.seqEnd) + '\n\n'
    if (row.toolNames.length) out += '_Tools named in this turn: ' + row.toolNames.map(name => clean(name)).join(', ') + '_\n\n'
    if (row.userMessages.length) {
      for (const user of row.userMessages) out += '**User:**\n\n' + user + '\n\n'
    } else {
      out += '**User:** (no direct user text in this turn)\n\n'
    }
    if (row.assistantTexts.length) {
      for (const assistant of row.assistantTexts) out += '**Assistant (visible text):**\n\n' + assistant + '\n\n'
    } else {
      out += '**Assistant:** (no visible text yet, or tools were used without text)\n\n'
    }
    out += '---\n\n'
  }
  return out
}

function renderLive(meta, rows, events) {
  const recent = rows.slice(-10)
  let out = '# Live archive layer · Session ' + codeSpan(meta.sessionId) + '\n\n'
  out += '> Rewritten automatically by `dsh-context-archive`. The previews below help locate recent changes; '
  out += 'they are navigation aids, not a semantic summary. For exact content read [INDEX.md](INDEX.md), '
  out += '[dialogue.md](dialogue.md), and `raw/session.v4.jsonl`.\n\n'
  out += '- Last synced: **' + meta.atLocal + '**\n'
  out += '- Trigger: **' + clean(meta.reason) + '**'
    + (meta.trigger && meta.trigger.seq != null ? ' (seq ' + meta.trigger.seq + ', ' + clean(meta.trigger.type) + ')' : '') + '\n'
  out += '- Coverage: ' + rows.length + ' turn' + (rows.length === 1 ? '' : 's') + ', '
    + events.length + ' event' + (events.length === 1 ? '' : 's') + ' (' + seqCoverage(events) + '); '
    + 'last turn status: ' + (rows.length ? clean(rows[rows.length - 1].status) : 'none') + '\n'
  out += '- Raw plaintext: [raw/session.v4.jsonl](raw/session.v4.jsonl); compressed copy: '
    + '[raw/session.v4.jsonl.zstd](raw/session.v4.jsonl.zstd)\n\n'
  if (meta.compactionCaptures && meta.compactionCaptures.length) {
    const last = meta.compactionCaptures[meta.compactionCaptures.length - 1]
    out += '## Pre-compaction captures\n\n'
    out += '- Latest capture: ' + last.capturedAtLocal + ', observed at `compaction/start` seq ' + last.startSeq
      + ', compaction ID ' + codeSpan(last.compactionId == null ? 'not reported' : last.compactionId)
      + ', with ' + last.eventCount + ' events and ' + last.turns + ' turns\n'
    out += '- Frozen file: `' + last.checkpointFile + '` (zstd). It holds raw events captured at the event boundary '
      + 'before subsequent summary or replacement events were written.\n'
    out += '- Captures recorded: ' + meta.compactionCaptures.length
      + '. Raw events, including events shadowed by compaction, remain in the raw archive when DSH still exposes them.\n\n'
  }
  out += '## Latest ' + recent.length + ' turn' + (recent.length === 1 ? '' : 's') + '\n\n'
  if (recent.length === 0) out += 'No turns are present in this snapshot yet.\n\n'
  for (const row of recent) {
    out += '### Turn ' + row.turn + ' · ' + row.startLocal + ' · ' + clean(row.status)
      + ' · seq ' + row.seqStart + '–' + (row.seqEnd == null ? 'in progress' : row.seqEnd) + '\n'
    out += '- User: ' + clean(row.userMessages.join(' | ') || '(no direct user text)', 420) + '\n'
    out += '- Reply: ' + clean(row.finalAssistantText || '(no visible text yet)', 420) + '\n\n'
  }
  out += '## How to look back\n\n'
  out += '1. Find the turn and seq range in `INDEX.md`.\n'
  out += '2. Read the complete visible exchange at `dialogue.md#turn-<number>`.\n'
  out += '3. For the exact record, open `raw/session.v4.jsonl`; each line is one JSON record. '
    + 'The first line is the session header, so an event with `seq=N` is on line N+2 for a contiguous log starting at seq 0.\n\n'
  out += '> `SUMMARY.md` is a generic orientation note created on the first sync and preserved afterwards. '
    + 'It is not automatically rewritten or semantically summarized.\n'
  return out
}

function listFiles(dir, relative = '', result = []) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name)
    const relativePath = relative ? relative + '/' + name : name
    const stat = fs.statSync(full)
    if (stat.isDirectory()) listFiles(full, relativePath, result)
    else if (relativePath !== 'MANIFEST.json') {
      const bytes = fs.readFileSync(full)
      result.push({ path: relativePath, bytes: stat.size, sha256: sha256(bytes) })
    }
  }
  return result
}

/**
 * Write one complete archive state from an immutable event snapshot.
 * Every call rewrites the raw and derived views for this archive directory.
 * Checkpoint files are the exception: an existing checkpoint is never replaced.
 */
export function syncArchive({ archiveDir, headerLine, events, reason = 'manual', trigger = null }) {
  if (typeof archiveDir !== 'string' || archiveDir.trim() === '') {
    throw new TypeError('archive-sync: archiveDir is required')
  }
  if (!Array.isArray(events)) throw new TypeError('archive-sync: events array is required')
  if (typeof zlib.zstdCompressSync !== 'function') {
    throw new Error('archive-sync: this Node runtime has no built-in zstd compressor; Node 22.15 or newer is required')
  }
  const header = parseHeaderLine(headerLine)
  const startedAt = Date.now()
  const atLocal = localTime(startedAt)
  const root = path.resolve(archiveDir)

  const eventLines = events.map((event, index) => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      throw new TypeError('archive-sync: event at index ' + index + ' must be an object')
    }
    let line
    try {
      line = JSON.stringify(event)
    } catch (error) {
      throw new Error('archive-sync: event at index ' + index + ' is not JSON-serializable: ' + String(error.message), { cause: error })
    }
    if (typeof line !== 'string') throw new TypeError('archive-sync: event at index ' + index + ' produced no JSON')
    return line
  })
  const rawText = [headerLine, ...eventLines].join('\n') + '\n'
  const rawBuffer = Buffer.from(rawText, 'utf8')
  const zstdBuffer = zlib.zstdCompressSync(rawBuffer)
  const rows = buildTurnRows(events)

  const rawDir = path.join(root, 'raw')
  const rawPath = path.join(rawDir, 'session.v4.jsonl')
  const zstdPath = path.join(rawDir, 'session.v4.jsonl.zstd')
  const turnsPath = path.join(root, 'turns.jsonl')
  const indexPath = path.join(root, 'INDEX.md')
  const dialoguePath = path.join(root, 'dialogue.md')
  const livePath = path.join(root, 'LIVE.md')
  const statusPath = path.join(root, 'SYNC-STATUS.json')
  const manifestPath = path.join(root, 'MANIFEST.json')
  const logPath = path.join(root, 'SYNC-LOG.jsonl')
  const summaryPath = path.join(root, 'SUMMARY.md')
  const readmePath = path.join(root, 'README.md')
  fs.mkdirSync(rawDir, { recursive: true })

  let manifest = {}
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) manifest = parsed
  } catch (error) {
    if (error.code !== 'ENOENT') manifest = {}
  }
  if (manifest.sessionId !== undefined && manifest.sessionId !== header.id) {
    throw new Error('archive-sync: this archive directory belongs to a different session; refusing to overwrite it')
  }
  manifest.format = ARCHIVE_FORMAT
  manifest.sessionId = header.id
  manifest.archiveName = path.basename(root)
  if (typeof manifest.createdAtLocal !== 'string') manifest.createdAtLocal = atLocal
  manifest.updatedAtLocal = atLocal
  if (!manifest.live || typeof manifest.live !== 'object' || Array.isArray(manifest.live)) {
    manifest.live = { enabledAtLocal: atLocal, syncCount: 0 }
  }
  if (typeof manifest.live.syncCount !== 'number') manifest.live.syncCount = 0
  if (!Array.isArray(manifest.compactionCaptures)) manifest.compactionCaptures = []

  fs.writeFileSync(rawPath, rawBuffer)
  fs.writeFileSync(zstdPath, zstdBuffer)
  fs.writeFileSync(turnsPath, rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''), 'utf8')
  fs.writeFileSync(indexPath, renderIndex(rows, events, header, atLocal), 'utf8')
  fs.writeFileSync(dialoguePath, renderDialogue(rows, header, atLocal), 'utf8')
  fs.writeFileSync(readmePath, renderArchiveReadme(), 'utf8')
  if (!fs.existsSync(summaryPath)) fs.writeFileSync(summaryPath, renderSummary(header, atLocal), { encoding: 'utf8', flag: 'wx' })

  let capture = null
  if (reason === 'compaction-start' && trigger && Number.isInteger(trigger.seq) && trigger.seq >= 0) {
    const checkpointDir = path.join(root, 'checkpoints')
    fs.mkdirSync(checkpointDir, { recursive: true })
    const checkpointRel = 'checkpoints/pre-compaction-' + trigger.seq + '.jsonl.zstd'
    const checkpointPath = path.join(root, checkpointRel)
    const previousCapture = manifest.compactionCaptures.find(item => item && item.startSeq === trigger.seq)
    if (fs.existsSync(checkpointPath)) {
      if (!previousCapture) {
        throw new Error('archive-sync: checkpoint ' + checkpointRel + ' already exists but is not recorded in MANIFEST.json; refusing to overwrite or relabel it')
      }
      const checkpointBuffer = fs.readFileSync(checkpointPath)
      const checkpointHash = sha256(checkpointBuffer)
      if (previousCapture.sha256 !== checkpointHash) {
        throw new Error('archive-sync: existing checkpoint ' + checkpointRel + ' does not match MANIFEST.json; refusing to overwrite or relabel it')
      }
      capture = previousCapture
    } else {
      if (previousCapture) {
        throw new Error('archive-sync: checkpoint ' + checkpointRel + ' is recorded in MANIFEST.json but the file is missing; refusing to rebuild it from a possibly later snapshot')
      }
      fs.writeFileSync(checkpointPath, zstdBuffer, { flag: 'wx' })
      capture = {
        capturedAtLocal: atLocal,
        startSeq: trigger.seq,
        compactionId: trigger.compactionId == null ? null : trigger.compactionId,
        turn: trigger.turn == null ? null : trigger.turn,
        eventCount: events.length,
        turns: rows.length,
        lastSeq: events.length ? events[events.length - 1].seq : null,
        checkpointFile: checkpointRel,
        bytes: zstdBuffer.length,
        sha256: sha256(zstdBuffer),
      }
    }
    const existingIndex = manifest.compactionCaptures.findIndex(item => item && item.startSeq === trigger.seq)
    if (existingIndex === -1) manifest.compactionCaptures.push(capture)
    else manifest.compactionCaptures[existingIndex] = capture
  }

  const coverage = {
    turns: rows.length,
    events: events.length,
    headerLines: 1,
    firstEventSeq: events.length ? events[0].seq : 0,
    lastEventSeq: events.length ? events[events.length - 1].seq : null,
    firstEventTimeLocal: events.length ? localTime(events[0].time) : null,
    lastEventType: events.length ? events[events.length - 1].type : null,
    lastEventTimeLocal: events.length ? localTime(events[events.length - 1].time) : null,
    lastTurnStatus: rows.length ? rows[rows.length - 1].status : null,
    rawDecompressedBytes: rawBuffer.length,
    rawCompressedBytes: zstdBuffer.length,
    rawDecompressedSha256: sha256(rawBuffer),
    rawCompressedSha256: sha256(zstdBuffer),
  }
  if (!manifest.initialCoverage && typeof manifest.coverage === 'object' && manifest.coverage) {
    manifest.initialCoverage = JSON.parse(JSON.stringify(manifest.coverage))
  }
  manifest.coverage = coverage
  if (!manifest.initialCoverage) manifest.initialCoverage = JSON.parse(JSON.stringify(coverage))

  manifest.live.enabled = true
  manifest.live.enabledAtLocal = typeof manifest.live.enabledAtLocal === 'string' ? manifest.live.enabledAtLocal : atLocal
  manifest.live.lastSyncedAtLocal = atLocal
  manifest.live.lastReason = reason
  manifest.live.lastTrigger = trigger
  manifest.live.syncCount += 1
  manifest.live.updatedAtLocal = atLocal
  manifest.live.lastDurationMs = Date.now() - startedAt
  manifest.live.lastError = null
  manifest.live.notes = 'Raw files, turn rows, and readable views are rebuilt from the live Session snapshot on turn/end, compaction/start, compaction/end, and activation. SUMMARY.md is a generic note created only when missing; existing checkpoints are never replaced.'
  manifest.files = {
    'LIVE.md': 'Auto-generated live navigation layer: latest sync, coverage, recent-turn previews, and checkpoint summary',
    'SUMMARY.md': 'Generic first-sync orientation note; not a semantic summary, and preserved if it already exists',
    'README.md': 'Auto-generated guide to this local archive, its privacy implications, and its limits',
    'INDEX.md': 'Auto-generated per-turn index (time, seq range, previews, tools)',
    'turns.jsonl': 'Auto-generated machine-readable turn rows (direct user text, visible assistant text, seq range, status, tool names)',
    'dialogue.md': 'Auto-generated readable view of direct user messages and visible assistant text',
    'raw/session.v4.jsonl': 'Complete raw JSON event records in the captured snapshot, one per line after the physical session header',
    'raw/session.v4.jsonl.zstd': 'zstd-compressed copy of the current raw JSONL, generated with Node built-in zstd',
    'SYNC-LOG.jsonl': 'Append-only sync attempt log (time, reason, ok/error, counts, duration)',
    'SYNC-STATUS.json': 'Most recent sync attempt status, including coverage and error details on failure',
    'checkpoints/': 'Frozen pre-compaction event copies written at observed compaction/start boundaries (pre-compaction-<seq>.jsonl.zstd)',
    'MANIFEST.json': 'This manifest: current and initial coverage, sync statistics, capture metadata, and integrity hashes for all other files',
  }

  fs.writeFileSync(livePath, renderLive({
    sessionId: header.id,
    atLocal,
    reason,
    trigger,
    compactionCaptures: manifest.compactionCaptures,
  }, rows, events), 'utf8')

  const logEntry = {
    atLocal,
    ok: true,
    reason,
    trigger: trigger || null,
    eventCount: events.length,
    turns: rows.length,
    lastSeq: coverage.lastEventSeq,
    lastEventType: coverage.lastEventType,
    lastTurnStatus: coverage.lastTurnStatus,
    durationMs: Date.now() - startedAt,
    checkpoint: capture ? capture.checkpointFile : null,
  }
  fs.writeFileSync(statusPath, JSON.stringify({
    ...logEntry,
    archiveDir: root,
    sessionId: header.id,
  }, null, 2) + '\n', 'utf8')
  fs.appendFileSync(logPath, JSON.stringify(logEntry) + '\n', 'utf8')

  manifest.integrity = { allFilesExceptManifest: listFiles(root) }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return { ...logEntry, coverage, capture }
}

/**
 * Record a failed attempt on a best-effort basis. The caller still owns
 * logging; this function never throws and never pretends the last success
 * is the current status.
 */
export function recordArchiveFailure({ archiveDir, sessionId = null, reason = 'unknown', error, at = Date.now() }) {
  const atLocal = localTime(at)
  const message = error && error.stack
    ? String(error.stack).split('\n').slice(0, 3).join(' | ')
    : String(error)
  const entry = { atLocal, ok: false, reason, ...(sessionId == null ? {} : { sessionId }), error: message }
  try {
    if (typeof archiveDir === 'string' && archiveDir.trim() !== '') {
      const root = path.resolve(archiveDir)
      fs.mkdirSync(root, { recursive: true })
      fs.writeFileSync(path.join(root, 'SYNC-STATUS.json'), JSON.stringify({ ...entry, archiveDir: root }, null, 2) + '\n', 'utf8')
      fs.appendFileSync(path.join(root, 'SYNC-LOG.jsonl'), JSON.stringify(entry) + '\n', 'utf8')
    }
  } catch {
    // Failure reporting is best effort and must not escape into the host.
  }
  return entry
}
