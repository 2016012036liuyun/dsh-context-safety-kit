/**
 * Host-side data access and operations for Snapshot history.
 *
 * The plugin reads a configurable local snapshot root (by default
 * `%USERPROFILE%\\.dsh-snapshots`, or `DSH_SNAPSHOT_ROOT`), can create a manual
 * snapshot with the packaged snapshot.ps1 `new` command, and hands a confirmed
 * rollback to its `restore` command. Creation is a hidden child command that
 * DSH waits on; rollback is a detached hidden bridge because snapshot.ps1
 * closes DSH before it restores the snapshot.
 */
import { spawn } from 'node:child_process'
import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'

export const PACKAGE_NAME = 'dsh-snapshot-history'
export const ROUTE_BASE = `/dsh-plugin/${PACKAGE_NAME}`

/** The snapshot script and rollback bridge ship inside this package. */
const DEFAULT_SCRIPT_PATH = fileURLToPath(new URL('../bin/snapshot.ps1', import.meta.url))
const DEFAULT_LAUNCHER_PATH = fileURLToPath(new URL('../launch-restore.ps1', import.meta.url))
const SAFE_SNAPSHOT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SESSION_LOG_PATTERN = /^session\..*\.jsonl\.zstd$/i
const MAX_BODY_BYTES = 8 * 1024
const MAX_CREATE_LABEL_LENGTH = 80
const DEFAULT_CREATE_LABEL = 'Manual snapshot'
const CREATE_TIMEOUT_MS = 180_000

function environmentPath(env, name) {
  const value = env && env[name]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/**
 * Default snapshot root: `%USERPROFILE%\.dsh-snapshots` on Windows, or the
 * absolute `DSH_SNAPSHOT_ROOT` override. `os.homedir()` reads the current
 * user's profile; no machine-specific location is baked into the package.
 * @param {NodeJS.ProcessEnv} [env] environment to inspect.
 */
export function defaultSnapshotRoot(env = process.env) {
  const override = environmentPath(env, 'DSH_SNAPSHOT_ROOT')
  if (override === null) return join(homedir(), '.dsh-snapshots')
  if (!isAbsolute(override)) throw new Error('DSH_SNAPSHOT_ROOT must be an absolute path.')
  return resolve(override)
}

/**
 * Default DSH data home: `%USERPROFILE%\.dsh`, or the absolute `DSH_HOME`
 * override. The snapshot script uses the same fallback chain itself.
 * @param {NodeJS.ProcessEnv} [env] environment to inspect.
 */
export function defaultDshHome(env = process.env) {
  const override = environmentPath(env, 'DSH_HOME')
  if (override === null) return join(homedir(), '.dsh')
  if (!isAbsolute(override)) throw new Error('DSH_HOME must be an absolute path.')
  return resolve(override)
}

export const SNAPSHOT_ROOT = defaultSnapshotRoot()
export const DSH_HOME = defaultDshHome()

/** A failure with a stable code and HTTP status for the browser. */
export class SnapshotHistoryError extends Error {
  /**
   * @param {string} code stable error code.
   * @param {number} status HTTP status.
   * @param {string} message diagnostic message.
   */
  constructor(code, status, message) {
    super(message)
    this.name = 'SnapshotHistoryError'
    this.code = code
    this.status = status
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function normalizedTitle(value) {
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > 0 ? text : null
}

function stringValue(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text.length > 0 ? text : null
}

function parseTimestamp(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

async function isDirectory(path) {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(path) {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

function markedAutomaticBackup(name, label, kind) {
  return kind === 'pre-restore'
    || /^pre-restore-/i.test(label)
    || /(?:^|[._-])pre-restore-/i.test(name)
}

function sessionLogIds(snapshotDirectory) {
  const sessionRoot = join(snapshotDirectory, 'dsh', 'sessions')
  const cacheRoot = join(snapshotDirectory, 'dsh', 'storages', 'session_projcache', 'sessions')
  const located = []

  return (async () => {
    let workspaces
    try {
      workspaces = await readdir(sessionRoot, { withFileTypes: true })
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return located
      throw error
    }

    for (const workspace of workspaces) {
      if (!workspace.isDirectory()) continue
      const workspaceDirectory = join(sessionRoot, workspace.name)
      let sessions
      try {
        sessions = await readdir(workspaceDirectory, { withFileTypes: true })
      } catch {
        continue
      }
      for (const session of sessions) {
        if (!session.isDirectory()) continue
        const sessionDirectory = join(workspaceDirectory, session.name)
        let files
        try {
          files = await readdir(sessionDirectory, { withFileTypes: true })
        } catch {
          continue
        }
        const log = files.find(entry => entry.isFile() && SESSION_LOG_PATTERN.test(entry.name))
        if (!log) continue
        const logPath = join(sessionDirectory, log.name)
        let logStat
        try {
          logStat = await stat(logPath)
        } catch {
          continue
        }
        located.push({
          id: session.name,
          logPath,
          cachePath: join(cacheRoot, `${session.name}.json`),
          mtimeMs: logStat.mtimeMs,
        })
      }
    }

    // A session directory id is expected to be unique across workspaces. Keep
    // the first occurrence defensively so the UI never emits duplicate keys.
    const seen = new Set()
    return located.filter(item => {
      if (seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  })()
}

function projectionFromCache(cache) {
  if (!isRecord(cache) || !isRecord(cache.record) || !isRecord(cache.record.rows)) return null
  const { record } = cache
  const rows = record.rows
  const rowValue = row => isRecord(row) && Object.prototype.hasOwnProperty.call(row, 'val') ? row.val : undefined

  const titleSnapshot = rowValue(rows.titleSnapshot)
  const subagent = rowValue(rows.subagent)
  const listMetadata = rowValue(rows.sessionListMetadata)
  const title = normalizedTitle(rowValue(rows.title))
    ?? normalizedTitle(isRecord(titleSnapshot) ? titleSnapshot.title : null)

  const subagentIdentity = isRecord(subagent) ? subagent.identity : undefined
  const subagentLabel = normalizedTitle(isRecord(subagentIdentity) ? subagentIdentity.label : null)
    ?? normalizedTitle(isRecord(subagent) ? subagent.label : null)

  const lastPromptAt = nonNegativeNumber(isRecord(listMetadata) ? listMetadata.lastPromptAt : null)
  const titleUpdatedAt = nonNegativeNumber(isRecord(titleSnapshot) ? titleSnapshot.updatedAt : null)
  const identity = isRecord(record.identity) ? record.identity : {}
  const createdAt = nonNegativeNumber(identity.createdAt)

  return {
    title,
    subagentLabel,
    lastPromptAt,
    titleUpdatedAt,
    createdAt,
  }
}

async function fallbackFromLog(logPath) {
  try {
    const compressed = await readFile(logPath)
    const text = zstdDecompressSync(compressed).toString('utf8')
    let title = null
    let subagentLabel = null
    let lastEventAt = null

    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (!isRecord(event)) continue
      if (event.type === 'session/title' && isRecord(event.data)) {
        title = normalizedTitle(event.data.title) ?? title
      } else if (event.type === 'subagent/descriptor' && isRecord(event.data)) {
        subagentLabel = normalizedTitle(event.data.label) ?? subagentLabel
      }
      const time = nonNegativeNumber(event.time)
      if (time !== null) lastEventAt = lastEventAt === null ? time : Math.max(lastEventAt, time)
    }

    return { title, subagentLabel, lastEventAt }
  } catch {
    // A damaged log must not hide the other sessions in the snapshot. The
    // snapshot's preserved file time still gives the row a sensible timestamp.
    return { title: null, subagentLabel: null, lastEventAt: null }
  }
}

async function readSessionSummary(located) {
  let projection = null
  try {
    projection = projectionFromCache(JSON.parse(await readFile(located.cachePath, 'utf8').then(text => text.replace(/^\uFEFF/, ''))))
  } catch {
    projection = null
  }

  let fallback = null
  if (projection === null || (projection.title === null && projection.subagentLabel === null)) {
    fallback = await fallbackFromLog(located.logPath)
  }

  const title = projection?.title ?? fallback?.title ?? null
  const subagentLabel = projection?.subagentLabel ?? fallback?.subagentLabel ?? null
  const activity = [
    located.mtimeMs,
    projection?.lastPromptAt,
    projection?.titleUpdatedAt,
    projection?.createdAt,
    fallback?.lastEventAt,
  ].filter(value => typeof value === 'number' && Number.isFinite(value))

  return {
    id: located.id,
    title,
    subagentLabel,
    lastActivityAt: activity.length > 0 ? Math.round(Math.max(...activity)) : null,
  }
}

async function readManifest(snapshotDirectory) {
  const manifestPath = join(snapshotDirectory, 'manifest.json')
  let raw
  try {
    raw = await readFile(manifestPath, 'utf8')
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'EISDIR' || error.code === 'ENOTDIR')) return null
    return { invalidCode: 'manifest-unreadable' }
  }

  let manifest
  try {
    manifest = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    return { invalidCode: 'manifest-invalid' }
  }
  if (!isRecord(manifest)) return { invalidCode: 'manifest-invalid' }
  return { manifest }
}

async function scanSnapshotEntries(options) {
  const { root } = options
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return { rootExists: false, snapshots: [] }
    }
    throw new SnapshotHistoryError('snapshot-root-unreadable', 500, 'The snapshot root could not be read.')
  }

  const directories = entries
    .filter(entry => entry.isDirectory() && entry.name !== 'bin' && entry.name !== 'logs')
    .sort((left, right) => right.name.localeCompare(left.name, 'en'))

  const snapshots = []
  for (const entry of directories) {
    const snapshotDirectory = join(root, entry.name)
    const manifestResult = await readManifest(snapshotDirectory)
    if (manifestResult === null) continue

    const locatedSessions = await sessionLogIds(snapshotDirectory).catch(() => [])
    const sessionCount = locatedSessions.length
    const hasPayload = await isDirectory(join(snapshotDirectory, 'dsh'))
    const restorable = manifestResult.invalidCode === undefined
      && hasPayload
      && SAFE_SNAPSHOT_ID.test(entry.name)

    if (manifestResult.invalidCode !== undefined) {
      snapshots.push({
        id: entry.name,
        label: entry.name,
        createdAt: null,
        createdAtMs: null,
        sizeBytes: null,
        kind: null,
        automaticBackup: markedAutomaticBackup(entry.name, entry.name, null),
        baseline: false,
        invalid: true,
        invalidCode: manifestResult.invalidCode,
        restorable: false,
        sessionCount,
      })
      continue
    }

    const { manifest } = manifestResult
    const label = stringValue(manifest.label) ?? stringValue(manifest.id) ?? entry.name
    const createdAt = typeof manifest.createdAt === 'string' ? manifest.createdAt : null
    const createdAtMs = parseTimestamp(createdAt)
    const kind = stringValue(manifest.kind) ?? 'snapshot'

    const dshBytes = nonNegativeNumber(manifest.dshBytes)
    let sizeBytes = dshBytes
    let sizeKnown = dshBytes !== null
    if (Array.isArray(manifest.includes)) {
      for (const include of manifest.includes) {
        if (!isRecord(include) || include.existed !== true) continue
        const bytes = nonNegativeNumber(include.bytes)
        if (bytes === null) {
          sizeKnown = false
          continue
        }
        if (sizeBytes === null) sizeBytes = 0
        sizeBytes += bytes
      }
    }
    if (!sizeKnown) sizeBytes = null

    snapshots.push({
      id: entry.name,
      label,
      createdAt,
      createdAtMs,
      sizeBytes,
      kind,
      automaticBackup: markedAutomaticBackup(entry.name, label, kind),
      baseline: kind === 'baseline',
      invalid: false,
      invalidCode: null,
      restorable,
      sessionCount,
    })
  }

  snapshots.sort((left, right) => {
    const leftTime = left.createdAtMs
    const rightTime = right.createdAtMs
    if (leftTime !== null && rightTime !== null && leftTime !== rightTime) return rightTime - leftTime
    if (leftTime !== null && rightTime === null) return -1
    if (leftTime === null && rightTime !== null) return 1
    return right.id.localeCompare(left.id, 'en')
  })

  return { rootExists: true, snapshots }
}

/**
 * Start the packaged PowerShell bridge through a short-lived hidden launcher.
 * The launcher uses Start-Process and exits immediately; the bridge keeps
 * running as an independent orphan. snapshot.ps1 only stops the DSH process
 * tree identified by the owner PID and executable path passed here, never a
 * process matched only by its name.
 */
function launchRestoreProcess({ id, root, launcherPath, scriptPath, dshHome, dshExe, dshPid }) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('Snapshot rollback is available only on Windows.'))
      return
    }

    const quote = value => `'${String(value).replace(/'/g, "''")}'`
    // Paths and ids are separate argv elements. The launcher is PowerShell, so
    // quoting each path keeps spaces intact without building a command string
    // with user text. The label never goes through this path.
    const argumentLine = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden',
      '-File', `"${launcherPath}"`,
      '-SnapshotId', `"${id}"`,
      '-SnapshotRoot', `"${root}"`,
      '-DshHome', `"${dshHome}"`,
      '-DshExe', `"${dshExe}"`,
      '-DshPid', String(dshPid),
      '-SnapshotScript', `"${scriptPath}"`,
    ].join(' ')
    const launcherScript = [
      "$ErrorActionPreference = 'Stop'",
      `$argumentLine = ${quote(argumentLine)}`,
      "$started = Start-Process -FilePath 'powershell.exe' -ArgumentList $argumentLine -WindowStyle Hidden -PassThru",
      "if ($null -eq $started) { [Console]::Error.WriteLine('Start-Process returned no process'); exit 1 }",
      'Write-Output $started.Id',
    ].join('\n')
    const encoded = Buffer.from(launcherScript, 'utf16le').toString('base64')
    const child = spawn('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden',
      '-EncodedCommand', encoded,
    ], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let settled = false
    let stdout = ''
    let stderr = ''
    const finish = callback => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      callback()
    }
    const timer = setTimeout(() => {
      finish(() => {
        try { child.kill() } catch {}
        reject(new Error('Timed out while starting the rollback helper.'))
      })
    }, 8_000)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', error => finish(() => reject(error)))
    child.on('close', code => finish(() => {
      if (code === 0) {
        resolve()
        return
      }
      const diagnostic = stderr.trim() || stdout.trim() || 'no diagnostic'
      reject(new Error(`The rollback launcher exited with code ${code}: ${diagnostic}`.slice(0, 2000)))
    }))
  })
}

/** Terminate a timed-out snapshot process together with any robocopy child it started. */
function killProcessTree(pid) {
  return new Promise(resolve => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      resolve()
    }
    try {
      const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
      killer.once('error', finish)
      killer.once('close', finish)
    } catch {
      finish()
    }
  })
}

/**
 * Run `snapshot.ps1 new -Label <label> -SnapshotRoot <root> -DshHome <home>` as
 * a hidden child process. Every value is one argv element, never part of a
 * command string. The UI's request waits for this promise while DSH keeps
 * running, and the snapshot is written under the configured root.
 */
function runSnapshotCreate({ scriptPath, label, root, dshHome, dshExe, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy', 'Bypass',
        '-File', scriptPath,
        'new',
        '-Label', label,
        '-SnapshotRoot', root,
        '-DshHome', dshHome,
        '-DshExe', dshExe,
      ], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      reject(new SnapshotHistoryError('create-failed', 500, `Could not start snapshot.ps1: ${detail}`))
      return
    }

    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    let graceTimer = null
    const timeoutError = new SnapshotHistoryError(
      'create-timeout',
      504,
      `Creating the snapshot did not finish within ${Math.round(timeoutMs / 1000)} seconds.`,
    )
    const finish = callback => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (graceTimer !== null) clearTimeout(graceTimer)
      callback()
    }
    const timer = setTimeout(() => {
      timedOut = true
      if (!child.pid) {
        finish(() => reject(timeoutError))
        return
      }
      killProcessTree(child.pid).then(() => {
        if (settled) return
        // Let Node observe the killed child's close event first; this is only
        // a fallback for a stuck pipe handle on Windows.
        graceTimer = setTimeout(() => finish(() => reject(timeoutError)), 1200)
      }).catch(() => finish(() => reject(timeoutError)))
    }, timeoutMs)

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { if (stdout.length < 20_000) stdout += chunk })
    child.stderr.on('data', chunk => { if (stderr.length < 20_000) stderr += chunk })
    child.once('error', error => finish(() => {
      const detail = error instanceof Error ? error.message : String(error)
      reject(new SnapshotHistoryError('create-failed', 500, `Could not start snapshot.ps1: ${detail}`))
    }))
    child.once('close', (code, signal) => {
      if (timedOut) {
        finish(() => reject(timeoutError))
        return
      }
      if (code === 0) {
        finish(() => resolve({ stdout, stderr }))
        return
      }
      const diagnostic = (stderr.trim() || stdout.trim() || 'no diagnostic').slice(-1500)
      const suffix = signal ? ` (${signal})` : ''
      finish(() => reject(new SnapshotHistoryError(
        'create-failed',
        500,
        `snapshot.ps1 exited with code ${code ?? 'null'}${suffix}: ${diagnostic}`,
      )))
    })
  })
}

function validateCreateLabel(input) {
  let raw = ''
  if (input !== undefined && input !== null) {
    if (!isRecord(input)) {
      throw new SnapshotHistoryError('invalid-label', 400, 'The request body must be a JSON object.')
    }
    if (input.label !== undefined && input.label !== null) {
      if (typeof input.label !== 'string') {
        throw new SnapshotHistoryError('invalid-label', 400, 'The snapshot label must be text.')
      }
      raw = input.label
    }
  }
  const label = raw.trim()
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(label)) {
    throw new SnapshotHistoryError('invalid-label', 400, 'The snapshot label contains unsupported control characters.')
  }
  if (Array.from(label).length > MAX_CREATE_LABEL_LENGTH) {
    throw new SnapshotHistoryError('invalid-label', 400, `The snapshot label must be at most ${MAX_CREATE_LABEL_LENGTH} characters.`)
  }
  return label.length > 0 ? label : DEFAULT_CREATE_LABEL
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  let tooLarge = false
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) tooLarge = true
    if (!tooLarge) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  if (tooLarge) throw new SnapshotHistoryError('request-too-large', 413, 'The request body is too large.')
  if (size === 0) throw new SnapshotHistoryError('invalid-json', 400, 'A JSON request body is required.')
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new SnapshotHistoryError('invalid-json', 400, 'The request body is not valid JSON.')
  }
}

function sendJson(response, status, payload, extraHeaders = {}) {
  if (response.writableEnded) return
  const body = JSON.stringify(payload)
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Length', Buffer.byteLength(body))
  for (const [name, value] of Object.entries(extraHeaders)) response.setHeader(name, value)
  response.end(body)
}

function isOwner(peer) {
  return isRecord(peer) && isRecord(peer.principal) && peer.principal.kind === 'owner'
}

/**
 * Create the Host service for one plugin activation.
 *
 * Defaults are derived from the current user's profile, the environment, and
 * this package's own location. Every path and process identity can be
 * overridden for tests or for embedding.
 *
 * @param {object} [options] optional overrides and test seams.
 * @param {string} [options.root] snapshot root; defaults to `DSH_SNAPSHOT_ROOT` or `%USERPROFILE%\.dsh-snapshots`.
 * @param {string} [options.dshHome] DSH data home to back up and restore; defaults to `DSH_HOME` or `%USERPROFILE%\.dsh`.
 * @param {string} [options.dshExe] executable of the running DSH instance; defaults to `DSH_EXE` or the current process executable.
 * @param {number} [options.dshPid] PID of the running host process; defaults to the current process id.
 * @param {string} [options.scriptPath] packaged snapshot script.
 * @param {string} [options.launcherPath] packaged detached PowerShell bridge.
 * @param {(input: {id: string, root: string, scriptPath: string, launcherPath: string, dshHome: string, dshExe: string, dshPid: number}) => Promise<void>} [options.launch] launcher seam.
 * @param {number} [options.createTimeoutMs] timeout for `snapshot.ps1 new`.
 */
export function createSnapshotHistory(options = {}) {
  const config = {
    root: resolve(options.root ?? SNAPSHOT_ROOT),
    dshHome: resolve(options.dshHome ?? DSH_HOME),
    // The host runs inside DSH. process.execPath is therefore the executable
    // that started this instance, not an installation path baked into code.
    dshExe: options.dshExe ?? environmentPath(process.env, 'DSH_EXE') ?? process.execPath,
    dshPid: options.dshPid ?? process.pid,
    scriptPath: options.scriptPath ?? DEFAULT_SCRIPT_PATH,
    launcherPath: options.launcherPath ?? DEFAULT_LAUNCHER_PATH,
    launch: options.launch ?? launchRestoreProcess,
    createTimeoutMs: options.createTimeoutMs ?? CREATE_TIMEOUT_MS,
  }
  let restoreRequest = null
  let createInFlight = false

  async function list() {
    const { rootExists, snapshots } = await scanSnapshotEntries(config)
    return {
      root: config.root,
      rootExists,
      scannedAt: new Date().toISOString(),
      snapshots,
    }
  }

  async function sessions(id) {
    if (typeof id !== 'string' || !SAFE_SNAPSHOT_ID.test(id)) {
      throw new SnapshotHistoryError('invalid-snapshot-id', 400, 'The snapshot id is not valid.')
    }
    const { snapshots } = await scanSnapshotEntries(config)
    const snapshot = snapshots.find(entry => entry.id === id)
    if (!snapshot) throw new SnapshotHistoryError('snapshot-not-found', 404, 'The snapshot no longer exists.')

    const located = await sessionLogIds(join(config.root, id))
    const summaries = await Promise.all(located.map(readSessionSummary))
    summaries.sort((left, right) => {
      const leftTime = left.lastActivityAt ?? -Infinity
      const rightTime = right.lastActivityAt ?? -Infinity
      if (leftTime !== rightTime) return rightTime - leftTime
      return left.id.localeCompare(right.id, 'en')
    })
    return { id, sessions: summaries }
  }

  async function restore(input) {
    if (restoreRequest !== null) {
      throw new SnapshotHistoryError('restore-in-progress', 409, 'A rollback has already been started by this plugin.')
    }
    if (createInFlight) {
      throw new SnapshotHistoryError('restore-blocked-by-create', 409, 'A snapshot is being created. Wait for it to finish before rolling back.')
    }
    if (!isRecord(input) || typeof input.id !== 'string') {
      throw new SnapshotHistoryError('invalid-snapshot-id', 400, 'The snapshot id is missing.')
    }
    if (input.confirm !== 'ROLLBACK') {
      throw new SnapshotHistoryError('confirmation-required', 400, 'The confirmation phrase must be ROLLBACK.')
    }
    if (!SAFE_SNAPSHOT_ID.test(input.id)) {
      throw new SnapshotHistoryError('invalid-snapshot-id', 400, 'The snapshot id is not valid.')
    }

    const request = { id: input.id, requestedAt: new Date().toISOString() }
    restoreRequest = request
    try {
      const { snapshots } = await scanSnapshotEntries(config)
      const snapshot = snapshots.find(entry => entry.id === input.id)
      if (!snapshot) throw new SnapshotHistoryError('snapshot-not-found', 404, 'The snapshot no longer exists.')
      if (!snapshot.restorable) {
        throw new SnapshotHistoryError('snapshot-not-restorable', 422, 'This snapshot is incomplete or cannot be restored safely.')
      }
      if (!(await isFile(config.scriptPath))) {
        throw new SnapshotHistoryError('snapshot-script-missing', 500, 'snapshot.ps1 was not found at the configured location.')
      }
      if (!(await isFile(config.launcherPath))) {
        throw new SnapshotHistoryError('restore-helper-missing', 500, 'The packaged rollback helper was not found.')
      }
      await config.launch({
        id: input.id,
        root: config.root,
        scriptPath: config.scriptPath,
        launcherPath: config.launcherPath,
        dshHome: config.dshHome,
        dshExe: config.dshExe,
        dshPid: config.dshPid,
      })
    } catch (error) {
      restoreRequest = null
      if (error instanceof SnapshotHistoryError) throw error
      const detail = error instanceof Error ? error.message : String(error)
      throw new SnapshotHistoryError('restore-launch-failed', 500, detail.slice(0, 2000))
    }
    return { accepted: true, ...request }
  }

  async function create(input) {
    if (createInFlight) {
      throw new SnapshotHistoryError('create-in-progress', 409, 'A snapshot is already being created by this plugin.')
    }
    if (restoreRequest !== null) {
      throw new SnapshotHistoryError('restore-in-progress', 409, 'A rollback has already been started by this plugin.')
    }
    const label = validateCreateLabel(input)
    createInFlight = true
    try {
      if (!(await isFile(config.scriptPath))) {
        throw new SnapshotHistoryError('snapshot-script-missing', 500, 'snapshot.ps1 was not found at the configured location.')
      }
      const before = await scanSnapshotEntries(config)
      const beforeIds = new Set(before.snapshots.map(entry => entry.id))
      const result = await runSnapshotCreate({
        scriptPath: config.scriptPath,
        label,
        root: config.root,
        dshHome: config.dshHome,
        dshExe: config.dshExe,
        timeoutMs: config.createTimeoutMs,
      })
      const after = await scanSnapshotEntries(config)
      const outputId = result.stdout.match(/Created snapshot:\s*([A-Za-z0-9][A-Za-z0-9._-]*)/i)?.[1] ?? null
      let created = outputId === null ? null : after.snapshots.find(entry => entry.id === outputId) ?? null
      if (created === null) {
        const candidates = after.snapshots
          .filter(entry => !beforeIds.has(entry.id))
          .sort((left, right) => {
            const leftTime = left.createdAtMs ?? -Infinity
            const rightTime = right.createdAtMs ?? -Infinity
            if (leftTime !== rightTime) return rightTime - leftTime
            return right.id.localeCompare(left.id, 'en')
          })
        created = candidates.find(entry => entry.label === label) ?? candidates[0] ?? null
      }
      if (created === null) {
        throw new SnapshotHistoryError('create-failed', 500, 'snapshot.ps1 finished without a new snapshot in the history list.')
      }
      return { id: created.id, snapshot: created }
    } catch (error) {
      if (error instanceof SnapshotHistoryError) throw error
      const detail = error instanceof Error ? error.message : String(error)
      throw new SnapshotHistoryError('create-failed', 500, detail.slice(0, 2000))
    } finally {
      createInFlight = false
    }
  }

  function guarded(handler) {
    return async (request, response, peer) => {
      try {
        if (!isOwner(peer)) {
          sendJson(response, 403, { ok: false, error: { code: 'forbidden', message: 'Only the local owner may use snapshot history.' } })
          return
        }
        await handler(request, response)
      } catch (error) {
        if (error instanceof SnapshotHistoryError) {
          sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
          return
        }
        const detail = error instanceof Error ? error.message : String(error)
        sendJson(response, 500, { ok: false, error: { code: 'internal-error', message: detail.slice(0, 2000) } })
      }
    }
  }

  function routes() {
    return [
      {
        kind: 'exact',
        path: `${ROUTE_BASE}/snapshots`,
        auth: 'required',
        handler: guarded(async (request, response) => {
          if (request.method !== 'GET') {
            sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use GET.' } }, { Allow: 'GET' })
            return
          }
          sendJson(response, 200, { ok: true, ...(await list()) })
        }),
      },
      {
        kind: 'exact',
        path: `${ROUTE_BASE}/sessions`,
        auth: 'required',
        handler: guarded(async (request, response) => {
          if (request.method !== 'GET') {
            sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use GET.' } }, { Allow: 'GET' })
            return
          }
          const url = new URL(request.url ?? '/', 'http://snapshot-history.invalid')
          sendJson(response, 200, { ok: true, ...(await sessions(url.searchParams.get('id'))) })
        }),
      },
      {
        kind: 'exact',
        path: `${ROUTE_BASE}/restore`,
        auth: 'required',
        handler: guarded(async (request, response) => {
          if (request.method !== 'POST') {
            sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST.' } }, { Allow: 'POST' })
            return
          }
          const input = await readJsonBody(request)
          sendJson(response, 202, { ok: true, ...(await restore(input)) })
        }),
      },
      {
        kind: 'exact',
        path: `${ROUTE_BASE}/create`,
        auth: 'required',
        handler: guarded(async (request, response) => {
          if (request.method !== 'POST') {
            sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST.' } }, { Allow: 'POST' })
            return
          }
          const input = await readJsonBody(request)
          sendJson(response, 201, { ok: true, ...(await create(input)) })
        }),
      },
    ]
  }

  return {
    list,
    sessions,
    create,
    restore,
    routes,
  }
}
