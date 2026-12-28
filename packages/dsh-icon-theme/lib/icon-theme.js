/**
 * Host engine for dsh-icon-theme.
 *
 * The running executable is never written in place. A patched candidate is
 * prepared beside it, the current image is renamed aside, and the candidate is
 * moved to the original path. The first apply also preserves the executable,
 * both resource icons, and every matching shortcut in a local backup.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAX_ICO_BYTES, assertPngSize, embeddedPng, iconDimensions, largestPng, parseIco, primaryImage,
} from './ico.js'
import { inspectPe } from './pe.js'
import { normalizeWindowsPath, shortcutTargetsExe } from './shortcut-match.js'

export const ROUTE_BASE = '/dsh-plugin/dsh-icon-theme'
export const MAX_BODY_BYTES = 2 * 1024 * 1024
export const PLUGIN_VERSION = '1.1.0'

const DEFAULT_RCEDIT_PATH = fileURLToPath(new URL('../bin/rcedit-x64.exe', import.meta.url))
const DEFAULT_HELPER_PATH = fileURLToPath(new URL('../bin/icon-tools.ps1', import.meta.url))
const SCHEMA_VERSION = 1
const RETRYABLE_FS_CODES = new Set(['EBUSY', 'EPERM', 'EACCES'])

export class IconThemeError extends Error {
  /**
   * @param {string} code machine-readable code
   * @param {number} status HTTP status for the route
   * @param {string} message human-readable detail
   */
  constructor(code, status, message) {
    super(message)
    this.name = 'IconThemeError'
    this.code = code
    this.status = status
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isEnoent(error) {
  return isRecord(error) && error.code === 'ENOENT'
}

function detailOf(error) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 2000)
}

function token() {
  return `${Date.now()}-${process.pid}-${Math.random().toString(16).slice(2, 10)}`
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

async function sha256File(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value))
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function pathExists(target) {
  try {
    await fs.lstat(target)
    return true
  } catch (error) {
    if (isEnoent(error)) return false
    throw error
  }
}

async function removeQuiet(target, options = {}) {
  try {
    await fs.rm(target, { force: true, recursive: Boolean(options.recursive) })
  } catch {
    // Best-effort cleanup of a temporary/candidate file.
  }
}

async function readOptionalFile(target) {
  try {
    return await fs.readFile(target)
  } catch (error) {
    if (isEnoent(error)) return null
    throw error
  }
}

async function renameWithRetry(from, to, attempts = 5) {
  let lastError
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await fs.rename(from, to)
      return
    } catch (error) {
      lastError = error
      if (!RETRYABLE_FS_CODES.has(error?.code) || attempt === attempts - 1) throw error
      await delay(100 * (attempt + 1))
    }
  }
  throw lastError
}

/** Write a replacement only after its complete temporary sibling is on disk. */
async function writeFileAtomic(target, data) {
  const directory = path.dirname(target)
  await fs.mkdir(directory, { recursive: true })
  const temp = path.join(directory, `.${path.basename(target)}.${token()}.tmp`)
  let handle
  try {
    handle = await fs.open(temp, 'wx')
    await handle.writeFile(data)
    await handle.sync().catch(() => {})
    await handle.close()
    handle = null
    await renameWithRetry(temp, target)
  } finally {
    if (handle) await handle.close().catch(() => {})
    await removeQuiet(temp)
  }
}

function runProcess(file, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120000
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(file, args, {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      reject(error)
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    // Shortcut discovery returns every matching .lnk and its icon location.
    // A normal Windows profile can exceed the old 64 KiB cap, which cut the
    // JSON mid-object and made a valid scan look unreadable. Keep a generous
    // bounded capture instead.
    const maxCapture = 8 * 1024 * 1024
    const append = (current, chunk) => current.length < maxCapture ? (current + chunk).slice(0, maxCapture) : current
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout = append(stdout, chunk) })
    child.stderr.on('data', chunk => { stderr = append(stderr, chunk) })
    child.stdin.on('error', () => {})
    const timer = setTimeout(() => {
      timedOut = true
      try { child.kill() } catch {}
    }, timeoutMs)
    child.on('error', error => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      reject(error)
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      if (timedOut) {
        const error = new Error(`Process timed out after ${timeoutMs} ms.`)
        error.timedOut = true
        reject(error)
        return
      }
      if (code !== 0) {
        const text = (stderr.trim() || stdout.trim() || `exit code ${code ?? 'unknown'}${signal ? `, signal ${signal}` : ''}`).slice(0, 2000)
        const error = new Error(text)
        error.exitCode = code
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
    try {
      child.stdin.end(options.stdin ?? '', 'utf8')
    } catch {}
  })
}

function parseHelperOutput(text) {
  if (typeof text !== 'string') return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

async function invokeHelperDefault(config, mode, payload, timeoutMs) {
  const args = [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', config.helperPath, '-Mode', mode,
  ]
  let result
  try {
    result = await runProcess(config.powershellPath, args, {
      timeoutMs,
      stdin: JSON.stringify(payload),
    })
  } catch (error) {
    const parsed = parseHelperOutput(error?.stdout)
    const message = parsed && parsed.ok === false && typeof parsed.error === 'string'
      ? parsed.error
      : detailOf(error)
    throw new Error(message)
  }
  const parsed = parseHelperOutput(result.stdout)
  if (!parsed || parsed.ok !== true) {
    throw new Error(parsed && typeof parsed.error === 'string' ? parsed.error : 'The Windows helper returned an unreadable response.')
  }
  return parsed
}

function isSafeRelativeBackupFile(value) {
  return typeof value === 'string' && /^shortcuts\/link-[0-9a-f]{20}\.lnk$/.test(value)
}

function isSha256(value) {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function backupMismatch(why) {
  return new IconThemeError('backup-invalid', 409, `The icon backup is invalid: ${why}`)
}

function validateManifestShape(manifest) {
  if (!isRecord(manifest) || manifest.schemaVersion !== SCHEMA_VERSION) {
    throw backupMismatch('unsupported manifest format.')
  }
  if (!isRecord(manifest.target) || typeof manifest.target.exePath !== 'string' || typeof manifest.target.resourcesDir !== 'string') {
    throw backupMismatch('missing installation target.')
  }
  if (!['backup', 'applying', 'applied', 'restoring', 'restored', 'error'].includes(manifest.state)) {
    throw backupMismatch('unknown installation state.')
  }
  if (!isRecord(manifest.original)) throw backupMismatch('missing original files.')
  for (const key of ['exe', 'tray', 'png']) {
    const entry = manifest.original[key]
    if (!isRecord(entry) || !isSha256(entry.sha256) || !Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes < 1) {
      throw backupMismatch(`incomplete original ${key} record.`)
    }
  }
  if (!Array.isArray(manifest.shortcuts)) throw backupMismatch('missing shortcut list.')
  for (const shortcut of manifest.shortcuts) {
    if (!isRecord(shortcut) || typeof shortcut.path !== 'string' || !path.win32.isAbsolute(shortcut.path)
      || !shortcut.path.toLowerCase().endsWith('.lnk') || typeof shortcut.iconLocation !== 'string'
      || !isSafeRelativeBackupFile(shortcut.backupFile) || !isSha256(shortcut.backupSha256)
      || !Number.isSafeInteger(shortcut.backupSizeBytes) || shortcut.backupSizeBytes < 1) {
      throw backupMismatch('invalid shortcut record.')
    }
  }
  if (manifest.applied !== null && manifest.applied !== undefined) {
    if (!isRecord(manifest.applied) || typeof manifest.applied.fileName !== 'string'
      || !Number.isSafeInteger(manifest.applied.sizeBytes) || manifest.applied.sizeBytes < 1
      || !isSha256(manifest.applied.sha256) || !isRecord(manifest.applied.installed)) {
      throw backupMismatch('invalid applied icon record.')
    }
  }
  if (manifest.lastWarnings !== undefined && !Array.isArray(manifest.lastWarnings)) {
    throw backupMismatch('invalid warnings list.')
  }
  if (manifest.retiredExeFiles !== undefined && !Array.isArray(manifest.retiredExeFiles)) {
    throw backupMismatch('invalid retired executable list.')
  }
  return manifest
}

function cleanFileName(value) {
  if (typeof value !== 'string') throw new IconThemeError('invalid-filename', 400, 'fileName must be a string.')
  const fileName = value.trim()
  if (fileName.length < 1 || fileName.length > 255) {
    throw new IconThemeError('invalid-filename', 400, 'The icon file name must be between 1 and 255 characters.')
  }
  if (/[\u0000-\u001f\u007f/\\]/.test(fileName)) {
    throw new IconThemeError('invalid-filename', 400, 'The icon file name must be a plain file name without path separators or control characters.')
  }
  if (!/\.ico$/i.test(fileName)) throw new IconThemeError('invalid-filename', 400, 'The selected file name must end in .ico.')
  return fileName
}

function decodeBase64(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new IconThemeError('invalid-base64', 400, 'icoBase64 must be a non-empty base64 string.')
  }
  if (value.length > Math.ceil((MAX_ICO_BYTES + 2) / 3) * 4 + 4) {
    throw new IconThemeError('ico-too-large', 413, 'The icon exceeds the 1 MiB size limit.')
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new IconThemeError('invalid-base64', 400, 'icoBase64 is not standard base64 data.')
  }
  const unpadded = value.replace(/=+$/, '')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.toString('base64').replace(/=+$/, '') !== unpadded) {
    throw new IconThemeError('invalid-base64', 400, 'icoBase64 is not canonical base64 data.')
  }
  if (bytes.length === 0) throw new IconThemeError('invalid-base64', 400, 'icoBase64 decodes to no bytes.')
  if (bytes.length > MAX_ICO_BYTES) {
    throw new IconThemeError('ico-too-large', 413, 'The icon exceeds the 1 MiB size limit.')
  }
  return bytes
}

function decodeIconInput(input) {
  if (!isRecord(input)) throw new IconThemeError('invalid-request', 400, 'A JSON object is required.')
  const fileName = cleanFileName(input.fileName)
  const bytes = decodeBase64(input.icoBase64)
  let parsed
  try {
    parsed = parseIco(bytes)
  } catch (error) {
    throw new IconThemeError('invalid-ico', 400, detailOf(error))
  }
  const primary = primaryImage(parsed)
  return {
    fileName,
    bytes,
    parsed,
    width: primary.width,
    height: primary.height,
    dimensions: iconDimensions(parsed),
    sizeBytes: bytes.length,
    sha256: sha256(bytes),
  }
}

function makeWarning(code, message) {
  return { code, message }
}

/**
 * @param {object} [options] test seams and path overrides.
 * @param {string} [options.home] default `DSH_ICON_THEME_HOME` or `%USERPROFILE%\\.dsh-icon-theme`.
 * @param {string} [options.dshExe] default `DSH_ICON_THEME_EXE` or the running Host executable.
 * @param {string[]} [options.shortcutRoots] override scanned folders (tests / embedded use).
 * @param {string} [options.platform] override process.platform (tests / embedded use).
 * @param {Function} [options.rceditRunner] `({candidatePath, iconPath}) => Promise<void>`.
 * @param {Function} [options.helperRunner] `(mode, payload, timeoutMs) => Promise<object>`.
 * @param {string|number|Date} [options.hostStartedAt] process start for restartRequired.
 * @param {() => Date} [options.clock] clock seam.
 */
export function createIconTheme(options = {}) {
  const home = path.resolve(options.home ?? process.env.DSH_ICON_THEME_HOME ?? path.join(os.homedir(), '.dsh-icon-theme'))
  const dshExe = path.resolve(options.dshExe ?? process.env.DSH_ICON_THEME_EXE ?? process.execPath)
  const installDir = path.dirname(dshExe)
  const resourcesDir = path.join(installDir, 'resources')
  const resources = {
    tray: path.join(resourcesDir, 'tray.ico'),
    png: path.join(resourcesDir, 'icon.png'),
  }
  const backupDir = path.join(home, 'backup')
  const manifestPath = path.join(backupDir, 'manifest.json')
  const currentIcoPath = path.join(home, 'current.ico')
  const metadataPath = path.join(home, 'metadata.json')
  const clock = options.clock ?? (() => new Date())
  const hostStartedAtMs = new Date(options.hostStartedAt ?? (Date.now() - process.uptime() * 1000)).getTime()
  const config = {
    platform: options.platform ?? process.platform,
    home,
    dshExe,
    installDir,
    resourcesDir,
    rceditPath: path.resolve(options.rceditPath ?? DEFAULT_RCEDIT_PATH),
    helperPath: path.resolve(options.helperPath ?? DEFAULT_HELPER_PATH),
    powershellPath: path.resolve(options.powershellPath ?? path.join(
      process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe',
    )),
    shortcutRoots: Array.isArray(options.shortcutRoots) ? options.shortcutRoots.map(String) : null,
  }
  const helperRunner = options.helperRunner ?? ((mode, payload, timeoutMs) =>
    invokeHelperDefault(config, mode, payload, timeoutMs))
  const rceditRunner = options.rceditRunner ?? (({ candidatePath, iconPath }) =>
    runProcess(config.rceditPath, [candidatePath, '--set-icon', iconPath], { timeoutMs: 120000 }))
  let queue = Promise.resolve()

  function now() {
    return clock().toISOString()
  }

  function serialized(task) {
    const run = queue.then(task, task)
    queue = run.catch(() => {})
    return run
  }

  function ensurePlatform() {
    if (config.platform !== 'win32') {
      throw new IconThemeError('unsupported-platform', 501, 'The icon theme plugin is available only in the Windows desktop version of DSH.')
    }
  }

  function backupFile(relative) {
    // Only fixed names and manifest paths already validated by shape are used.
    const split = relative.split('/')
    const resolved = path.resolve(backupDir, ...split)
    const prefix = backupDir.endsWith(path.sep) ? backupDir : backupDir + path.sep
    if (!resolved.toLowerCase().startsWith(prefix.toLowerCase())) throw backupMismatch('file path leaves the backup folder.')
    return resolved
  }

  async function ensureRegularFile(target, code, message) {
    let stat
    try {
      stat = await fs.lstat(target)
    } catch (error) {
      if (isEnoent(error)) throw new IconThemeError(code, 503, message)
      throw error
    }
    if (!stat.isFile() || stat.isSymbolicLink()) throw new IconThemeError(code, 503, message)
    return stat
  }

  async function inspectInstallation() {
    ensurePlatform()
    const exeStat = await ensureRegularFile(config.dshExe, 'installation-missing',
      'The running DSH executable was not found. Check the installation path or DSH_ICON_THEME_EXE.')
    let pe
    try {
      pe = await inspectPe(config.dshExe)
    } catch (error) {
      throw new IconThemeError('installation-invalid', 503, `The DSH executable could not be inspected: ${detailOf(error)}`)
    }
    if (!pe.isX64) {
      throw new IconThemeError('unsupported-architecture', 422,
        `Only the x64 Windows desktop build is supported (executable machine 0x${pe.machine.toString(16)}).`)
    }
    if (!pe.canPatchIcons) throw new IconThemeError('installation-invalid', 503, 'The DSH executable has no usable PE section table.')
    let resourcesStat
    try {
      resourcesStat = await fs.lstat(resourcesDir)
    } catch (error) {
      if (isEnoent(error)) throw new IconThemeError('resources-missing', 503, 'The resources folder was not found beside the DSH executable.')
      throw error
    }
    if (!resourcesStat.isDirectory() || resourcesStat.isSymbolicLink()) {
      throw new IconThemeError('resources-invalid', 422, 'The resources path beside the DSH executable is not a plain folder.')
    }
    try {
      const realRoot = await fs.realpath(installDir)
      const realResources = await fs.realpath(resourcesDir)
      const relative = path.relative(realRoot, realResources)
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error('outside the installation directory')
      }
    } catch (error) {
      throw new IconThemeError('resources-invalid', 422, `The resources folder does not resolve inside the DSH installation: ${detailOf(error)}`)
    }
    for (const [label, target] of [['tray.ico', resources.tray], ['icon.png', resources.png]]) {
      let stat
      try {
        stat = await fs.lstat(target)
      } catch (error) {
        if (isEnoent(error)) throw new IconThemeError('resources-missing', 503, `resources\\${label} was not found beside the DSH executable.`)
        throw error
      }
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new IconThemeError('resources-invalid', 422, `resources\\${label} must be a regular file, not a link or folder.`)
      }
    }
    await ensureRegularFile(config.rceditPath, 'rcedit-missing', 'The bundled rcedit-x64.exe was not found. Reinstall the plugin package.')
    await ensureRegularFile(config.helperPath, 'helper-missing', 'The bundled Windows icon helper was not found. Reinstall the plugin package.')
    await ensureRegularFile(config.powershellPath, 'powershell-missing', 'Windows PowerShell 5.1 was not found at the expected system path.')
    return { exeStat, pe }
  }

  /**
   * Restore may recover an installation whose executable is missing or was
   * changed externally, so it must not require a readable x64 PE or rcedit.
   * The installation folder must still be real, and any existing resource
   * paths must not lead outside it through links.
   */
  async function inspectRestoreLayout() {
    ensurePlatform()
    let rootStat
    try {
      rootStat = await fs.lstat(installDir)
    } catch (error) {
      if (isEnoent(error)) throw new IconThemeError('installation-missing', 503, 'The DSH installation folder was not found.')
      throw error
    }
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
      throw new IconThemeError('installation-invalid', 503, 'The DSH installation path is not a plain folder.')
    }
    try {
      const exeStat = await fs.lstat(config.dshExe)
      if (!exeStat.isFile() || exeStat.isSymbolicLink()) {
        throw new IconThemeError('installation-invalid', 503, 'The DSH executable path is a folder or link; it cannot be safely replaced.')
      }
    } catch (error) {
      if (!isEnoent(error)) throw error
    }
    let resourcesStat
    try {
      resourcesStat = await fs.lstat(resourcesDir)
    } catch (error) {
      if (isEnoent(error)) return
      throw error
    }
    if (!resourcesStat.isDirectory() || resourcesStat.isSymbolicLink()) {
      throw new IconThemeError('resources-invalid', 422, 'The resources path beside the DSH executable is not a plain folder.')
    }
    try {
      const realRoot = await fs.realpath(installDir)
      const realResources = await fs.realpath(resourcesDir)
      const relative = path.relative(realRoot, realResources)
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error('outside the installation directory')
      }
    } catch (error) {
      throw new IconThemeError('resources-invalid', 422, `The resources folder does not resolve inside the DSH installation: ${detailOf(error)}`)
    }
    for (const target of [resources.tray, resources.png]) {
      try {
        const stat = await fs.lstat(target)
        if (!stat.isFile() || stat.isSymbolicLink()) {
          throw new IconThemeError('resources-invalid', 422, 'A resources icon path is a link or folder and cannot be safely restored.')
        }
      } catch (error) {
        if (!isEnoent(error)) throw error
      }
    }
  }

  async function readBackupManifest() {
    let raw
    try {
      raw = await fs.readFile(manifestPath, 'utf8')
    } catch (error) {
      if (isEnoent(error)) {
        if (await pathExists(backupDir)) throw backupMismatch('manifest.json is missing.')
        return null
      }
      throw new IconThemeError('backup-invalid', 409, `The icon backup could not be read: ${detailOf(error)}`)
    }
    let manifest
    try {
      manifest = JSON.parse(raw)
    } catch {
      throw backupMismatch('manifest.json is not valid JSON.')
    }
    validateManifestShape(manifest)
    if (normalizeWindowsPath(manifest.target.exePath) !== normalizeWindowsPath(config.dshExe)
      || normalizeWindowsPath(manifest.target.resourcesDir) !== normalizeWindowsPath(config.resourcesDir)) {
      throw new IconThemeError('backup-target-mismatch', 409,
        'The existing backup belongs to a different DSH installation. Use the DSH_ICON_THEME_HOME that was active for the first apply, or restore with that installation.')
    }
    return manifest
  }

  async function writeManifest(manifest) {
    manifest.updatedAt = now()
    await writeFileAtomic(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  }

  async function assertBackupFilesPresent(manifest) {
    const expected = [
      ['exe', manifest.original.exe],
      ['tray.ico', manifest.original.tray],
      ['icon.png', manifest.original.png],
    ]
    for (const [name, record] of expected) {
      let stat
      try {
        stat = await fs.lstat(backupFile(name))
      } catch (error) {
        throw backupMismatch(`the saved ${name} is missing (${detailOf(error)}).`)
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== record.sizeBytes) {
        throw backupMismatch(`the saved ${name} is missing or has a different size.`)
      }
    }
    for (const shortcut of manifest.shortcuts) {
      let stat
      try {
        stat = await fs.lstat(backupFile(shortcut.backupFile))
      } catch (error) {
        throw backupMismatch(`a saved shortcut is missing (${detailOf(error)}).`)
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== shortcut.backupSizeBytes) {
        throw backupMismatch('a saved shortcut is missing or has a different size.')
      }
    }
  }

  async function verifyBackupIntegrity(manifest) {
    await assertBackupFilesPresent(manifest)
    const checks = [
      ['exe', manifest.original.exe],
      ['tray.ico', manifest.original.tray],
      ['icon.png', manifest.original.png],
    ]
    for (const [name, record] of checks) {
      if (await sha256File(backupFile(name)) !== record.sha256) throw backupMismatch(`the saved ${name} failed its checksum.`)
    }
    for (const shortcut of manifest.shortcuts) {
      if (await sha256File(backupFile(shortcut.backupFile)) !== shortcut.backupSha256) {
        throw backupMismatch('a saved shortcut failed its checksum.')
      }
    }
  }

  function safeLink(link) {
    return {
      path: typeof link.path === 'string' ? link.path : '',
      targetPath: typeof link.targetPath === 'string' ? link.targetPath : '',
      arguments: typeof link.arguments === 'string' ? link.arguments : '',
      iconLocation: typeof link.iconLocation === 'string' ? link.iconLocation : '',
    }
  }

  async function discoverShortcuts() {
    let payload
    try {
      payload = await helperRunner('discover-shortcuts',
        config.shortcutRoots ? { roots: config.shortcutRoots } : {}, 60000)
    } catch (error) {
      throw new IconThemeError('shortcut-discovery-failed', 500, `Windows shortcuts could not be read: ${detailOf(error)}`)
    }
    if (!isRecord(payload) || !Array.isArray(payload.shortcuts)) {
      throw new IconThemeError('shortcut-discovery-failed', 500, 'The Windows shortcut helper returned an unreadable list.')
    }
    const links = payload.shortcuts
      .filter(isRecord)
      .map(safeLink)
      .filter(link => link.path.toLowerCase().endsWith('.lnk'))
    return {
      links,
      matching: links.filter(link => shortcutTargetsExe(link, config.dshExe)),
      warnings: Array.isArray(payload.warnings)
        ? payload.warnings.filter(warning => typeof warning === 'string').map(warning => makeWarning('shortcut-scan', warning))
        : [],
    }
  }

  async function setShortcutIcons(entries) {
    if (entries.length === 0) return { succeeded: [], failed: [] }
    const payload = await helperRunner('set-shortcut-icons', { entries }, 30000)
    if (!isRecord(payload) || !Array.isArray(payload.results)) {
      throw new Error('The Windows shortcut helper returned unreadable results.')
    }
    const byPath = new Map(payload.results
      .filter(isRecord)
      .map(result => [normalizeWindowsPath(result.path), result]))
    const succeeded = []
    const failed = []
    for (const entry of entries) {
      const result = byPath.get(normalizeWindowsPath(entry.path))
      if (result && result.ok === true) succeeded.push(entry.path)
      else failed.push({
        path: entry.path,
        error: result && typeof result.error === 'string' ? result.error : 'The shortcut was not updated.',
      })
    }
    return { succeeded, failed }
  }

  async function ensureBackup() {
    let existing = await readBackupManifest()
    if (existing) {
      const currentExeHash = await sha256File(config.dshExe)
      const knownExeHashes = [existing.original.exe.sha256, existing.applied?.installed?.exe?.sha256].filter(isSha256)
      if (knownExeHashes.includes(currentExeHash)) return existing
      // DSH was updated or repaired: the saved original belongs to an older
      // executable. Keep it as a named archive, but never reuse it as the
      // baseline for this build and never let Restore downgrade to it.
      const superseded = path.join(home, 'backup.superseded-' + token())
      await fs.rename(backupDir, superseded)
      existing = null
    }
    await fs.mkdir(home, { recursive: true })
    const staging = await fs.mkdtemp(path.join(home, '.backup-'))
    try {
      await fs.mkdir(path.join(staging, 'shortcuts'), { recursive: true })
      const original = {}
      for (const [key, name, source] of [
        ['exe', 'exe', config.dshExe],
        ['tray', 'tray.ico', resources.tray],
        ['png', 'icon.png', resources.png],
      ]) {
        const destination = path.join(staging, name)
        await fs.copyFile(source, destination)
        const stat = await fs.stat(destination)
        original[key] = { file: name, sizeBytes: stat.size, sha256: await sha256File(destination) }
      }
      const discovery = await discoverShortcuts()
      const shortcuts = []
      for (const link of discovery.matching.slice().sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()))) {
        const id = `link-${sha256(normalizeWindowsPath(link.path)).slice(0, 20)}`
        const backupFileRelative = `shortcuts/${id}.lnk`
        const destination = path.join(staging, 'shortcuts', `${id}.lnk`)
        await fs.copyFile(link.path, destination)
        const stat = await fs.stat(destination)
        shortcuts.push({
          id,
          path: link.path,
          backupFile: backupFileRelative,
          backupSizeBytes: stat.size,
          backupSha256: await sha256File(destination),
          targetPath: link.targetPath,
          arguments: link.arguments,
          iconLocation: link.iconLocation,
          backedUpAt: now(),
        })
      }
      const createdAt = now()
      const manifest = {
        schemaVersion: SCHEMA_VERSION,
        pluginVersion: PLUGIN_VERSION,
        createdAt,
        updatedAt: createdAt,
        target: { exePath: config.dshExe, resourcesDir: config.resourcesDir },
        original,
        shortcuts,
        state: 'backup',
        applied: null,
        retiredExeFiles: [],
        lastWarnings: [],
      }
      await fs.writeFile(path.join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
      await fs.rename(staging, backupDir)
      return manifest
    } catch (error) {
      if (error instanceof IconThemeError) throw error
      throw new IconThemeError('backup-create-failed', 500, `The first-apply backup could not be created: ${detailOf(error)}`)
    } finally {
      await removeQuiet(staging, { recursive: true })
    }
  }

  async function mergeShortcutBackups(manifest) {
    const discovery = await discoverShortcuts()
    let changed = false
    for (const link of discovery.matching) {
      if (manifest.shortcuts.some(record => normalizeWindowsPath(record.path) === normalizeWindowsPath(link.path))) continue
      const id = `link-${sha256(normalizeWindowsPath(link.path)).slice(0, 20)}`
      const backupFileRelative = `shortcuts/${id}.lnk`
      const destination = backupFile(backupFileRelative)
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await fs.copyFile(link.path, destination)
      const stat = await fs.stat(destination)
      manifest.shortcuts.push({
        id,
        path: link.path,
        backupFile: backupFileRelative,
        backupSizeBytes: stat.size,
        backupSha256: await sha256File(destination),
        targetPath: link.targetPath,
        arguments: link.arguments,
        iconLocation: link.iconLocation,
        backedUpAt: now(),
      })
      changed = true
    }
    if (changed) await writeManifest(manifest)
    return discovery
  }

  function siblingTempPath(kind) {
    return path.join(installDir, `.${path.basename(config.dshExe)}.icon-${kind}-${token()}`)
  }

  async function buildPng(decoded, inputIcoPath, outputPngPath) {
    const embedded = embeddedPng(decoded.bytes, decoded.parsed, 256, 256)
    if (embedded) {
      try {
        assertPngSize(embedded, 256, 256)
        return embedded
      } catch (error) {
        throw new IconThemeError('icon-conversion-failed', 422, `The embedded 256×256 PNG is invalid: ${detailOf(error)}`)
      }
    }
    let helperInput = inputIcoPath
    const pngEntry = largestPng(decoded.bytes, decoded.parsed)
    if (pngEntry) {
      // System.Drawing.Icon rejects some valid PNG-compressed ICOs. Feed the
      // largest embedded PNG to System.Drawing.Image instead when possible.
      helperInput = path.join(path.dirname(inputIcoPath), 'png-source.png')
      await fs.writeFile(helperInput, pngEntry.buffer, { flag: 'wx' })
    }
    try {
      await helperRunner('convert-icon', { inputIco: helperInput, outputPng: outputPngPath }, 60000)
      const output = await fs.readFile(outputPngPath)
      assertPngSize(output, 256, 256)
      return output
    } catch (error) {
      if (error instanceof IconThemeError) throw error
      throw new IconThemeError('icon-conversion-failed', 422,
        `The ICO could not be converted to a 256×256 PNG: ${detailOf(error)}`)
    }
  }

  async function preparePatchedExe() {
    const candidate = siblingTempPath('candidate')
    try {
      await fs.copyFile(config.dshExe, candidate)
      await rceditRunner({ candidatePath: candidate, iconPath: currentIcoPath })
      let pe
      try {
        pe = await inspectPe(candidate)
      } catch (error) {
        throw new IconThemeError('icon-verification-failed', 500, `The patched executable could not be verified: ${detailOf(error)}`)
      }
      if (!pe.isX64 || !pe.hasIconResources) {
        throw new IconThemeError('icon-verification-failed', 500,
          'rcedit finished, but the candidate executable has no verified icon resources or is not x64.')
      }
      const stat = await fs.stat(candidate)
      return { candidatePath: candidate, sizeBytes: stat.size, sha256: await sha256File(candidate) }
    } catch (error) {
      await removeQuiet(candidate)
      if (error instanceof IconThemeError) throw error
      throw new IconThemeError('icon-patch-failed', 500, `The executable icon could not be patched: ${detailOf(error)}`)
    }
  }

  async function swapExecutableIntoPlace(candidatePath, kind, options = {}) {
    const retiredPath = siblingTempPath(`old-${kind}`)
    let originalMoved = false
    try {
      await renameWithRetry(config.dshExe, retiredPath)
      originalMoved = true
    } catch (error) {
      if (!(options.allowMissingOriginal && error?.code === 'ENOENT')) {
        throw new IconThemeError('exe-replace-failed', 500,
          `The DSH executable could not be moved aside. Close programs that may lock it and try again. ${detailOf(error)}`)
      }
      // Recovery: the backup candidate can take a missing executable's slot.
    }
    if (!originalMoved) {
      try {
        await renameWithRetry(candidatePath, config.dshExe)
        return null
      } catch (error) {
        throw new IconThemeError('exe-replace-failed', 500,
          `The restored executable could not be put in place. The backup is still intact. ${detailOf(error)}`)
      }
    }
    try {
      await renameWithRetry(candidatePath, config.dshExe)
    } catch (error) {
      let restored = false
      let restoredByCopy = false
      let rollbackDetail = ''
      try {
        await renameWithRetry(retiredPath, config.dshExe)
        restored = true
      } catch (renameError) {
        rollbackDetail = detailOf(renameError)
        try {
          await fs.copyFile(retiredPath, config.dshExe)
          restored = true
          restoredByCopy = true
          rollbackDetail += ' (original restored by copy)'
        } catch (copyError) {
          rollbackDetail += `; ${detailOf(copyError)}`
        }
      }
      if (restored) {
        const failure = new IconThemeError('exe-replace-failed', 500,
          `The new executable could not be put in place. The original executable was restored. ${detailOf(error)}`)
        if (restoredByCopy) failure.retiredExePath = retiredPath
        throw failure
      }
      const failure = new IconThemeError('exe-replace-rollback-failed', 500,
        `The new executable could not be put in place and the original could not be restored automatically. `
        + `The original running image is at "${retiredPath}". Use Restore default icons, or copy that file back after closing DSH. `
        + `${detailOf(error)} ${rollbackDetail}`)
      failure.retiredExePath = retiredPath
      throw failure
    }
    return retiredPath
  }

  async function rememberRetiredPath(manifest, failure) {
    if (!failure || typeof failure.retiredExePath !== 'string') return
    try {
      if (await pathExists(failure.retiredExePath)) {
        manifest.retiredExeFiles = [...(manifest.retiredExeFiles ?? []), failure.retiredExePath]
      }
    } catch {}
  }

  async function rollbackResources(changed, rollbackErrors) {
    for (const entry of [...changed].reverse()) {
      try {
        if (entry.previous === null || entry.previous === undefined) await removeQuiet(entry.path)
        else await writeFileAtomic(entry.path, entry.previous)
      } catch (error) {
        rollbackErrors.push(`${path.basename(entry.path)}: ${detailOf(error)}`)
      }
    }
  }

  async function rollbackCurrentFiles(previousIco, previousMetadata, rollbackErrors) {
    for (const [target, previous] of [[currentIcoPath, previousIco], [metadataPath, previousMetadata]]) {
      try {
        if (previous === null) await removeQuiet(target)
        else await writeFileAtomic(target, previous)
      } catch (error) {
        rollbackErrors.push(`${path.basename(target)}: ${detailOf(error)}`)
      }
    }
  }

  async function status() {
    const result = {
      plugin: 'dsh-icon-theme',
      version: PLUGIN_VERSION,
      platform: config.platform,
      available: false,
      reason: null,
      customized: false,
      canRestore: false,
      icon: null,
      state: 'default',
      restartRequired: false,
      backup: { exists: false, valid: false, createdAt: null, shortcutCount: 0, error: null },
      installation: {
        exePath: config.dshExe,
        exeName: path.basename(config.dshExe),
        resourcesDir: config.resourcesDir,
      },
      lastError: null,
      warnings: [],
    }
    if (config.platform !== 'win32') {
      result.reason = {
        code: 'unsupported-platform',
        message: 'The icon theme plugin is available only in the Windows desktop version of DSH.',
      }
      return result
    }
    let installInfo = null
    let installedExeHash = null
    try {
      installInfo = await inspectInstallation()
      result.available = true
      result.installation.exeSizeBytes = installInfo.exeStat.size
      installedExeHash = await sha256File(config.dshExe)
      result.installation.exeSha256 = installedExeHash
    } catch (error) {
      result.reason = {
        code: error instanceof IconThemeError ? error.code : 'installation-invalid',
        message: detailOf(error),
      }
    }
    let manifest = null
    try {
      manifest = await readBackupManifest()
    } catch (error) {
      result.backup.exists = await pathExists(backupDir).catch(() => false)
      result.backup.error = detailOf(error)
      result.state = 'error'
      result.warnings.push(makeWarning(error?.code ?? 'backup-invalid', detailOf(error)))
      return result
    }
    if (!manifest) return result
    result.backup.exists = true
    result.backup.valid = true
    result.backup.createdAt = manifest.createdAt
    result.backup.shortcutCount = manifest.shortcuts.length
    try {
      await assertBackupFilesPresent(manifest)
    } catch (error) {
      result.backup.valid = false
      result.backup.error = detailOf(error)
      result.warnings.push(makeWarning(error?.code ?? 'backup-invalid', detailOf(error)))
    }
    const knownExeHashes = [
      manifest.original.exe.sha256,
      manifest.applied?.installed?.exe?.sha256,
    ].filter(isSha256)
    const backupMatchesRuntime = installedExeHash !== null && knownExeHashes.includes(installedExeHash)
    // A missing executable is recoverable from an intact backup. Only a
    // present executable whose hash belongs to a different build is stale.
    result.canRestore = result.backup.valid && (installedExeHash === null || backupMatchesRuntime)
    result.state = manifest.state
    result.lastError = manifest.lastError ?? null
    result.warnings.push(...(Array.isArray(manifest.lastWarnings) ? manifest.lastWarnings : []))
    if (installedExeHash !== null && !backupMatchesRuntime) {
      result.warnings.push(makeWarning('backup-stale',
        'The saved default-icon backup belongs to a different DSH build. Restore is disabled to avoid downgrading the program. Apply the icon again to archive the old backup and take a fresh baseline.'))
    }
    if (manifest.state === 'applying' || manifest.state === 'restoring') {
      result.warnings.push(makeWarning('operation-interrupted',
        'A previous icon operation did not finish cleanly. Restore the default icons if the program or resources look wrong.'))
    }
    if (manifest.state === 'applied' && manifest.applied) {
      const applied = manifest.applied
      const current = await readOptionalFile(currentIcoPath)
      if (current && sha256(current) === applied.sha256 && current.length === applied.sizeBytes) {
        const installed = isRecord(applied.installed) ? applied.installed : {}
        const trayNow = await readOptionalFile(resources.tray)
        const pngNow = await readOptionalFile(resources.png)
        const installedStillActive = Boolean(installInfo
          && isRecord(installed.exe) && installed.exe.sizeBytes === installInfo.exeStat.size
          && installedExeHash !== null && installed.exe.sha256 === installedExeHash
          && isRecord(installed.tray) && trayNow && trayNow.length === installed.tray.sizeBytes && sha256(trayNow) === installed.tray.sha256
          && isRecord(installed.png) && pngNow && pngNow.length === installed.png.sizeBytes && sha256(pngNow) === installed.png.sha256)
        if (installedStillActive) {
          result.customized = true
          result.icon = {
            fileName: applied.fileName,
            width: applied.width,
            height: applied.height,
            dimensions: applied.dimensions,
            sizeBytes: applied.sizeBytes,
            sha256: applied.sha256,
            appliedAt: applied.appliedAt,
          }
        } else {
          result.warnings.push(makeWarning('installed-files-changed',
            'The applied icon no longer matches the current DSH program or resources (for example after a DSH update). Apply the icon again to reapply it.'))
        }
      } else if (result.backup.valid) {
        result.warnings.push(makeWarning('applied-icon-missing',
          'The manifest records an applied icon, but current.ico is missing or does not match. Restore the default icons, then apply again.'))
      }
    }
    const changedAt = Date.parse(manifest.lastChangeAt ?? '')
    result.restartRequired = Number.isFinite(changedAt) && changedAt > hostStartedAtMs
    return result
  }

  async function applyInternal(input) {
    ensurePlatform()
    const decoded = decodeIconInput(input)
    await inspectInstallation()
    await fs.mkdir(home, { recursive: true })
    const workDir = await fs.mkdtemp(path.join(home, '.work-'))
    let pngBytes
    try {
      const inputIco = path.join(workDir, 'input.ico')
      await fs.writeFile(inputIco, decoded.bytes, { flag: 'wx' })
      pngBytes = await buildPng(decoded, inputIco, path.join(workDir, 'icon.png'))
    } finally {
      await removeQuiet(workDir, { recursive: true })
    }

    let manifest = await ensureBackup()
    const discovery = await mergeShortcutBackups(manifest)
    const baseManifest = deepClone(manifest)
    const discoveryWarnings = [...discovery.warnings]
    const previousIco = await readOptionalFile(currentIcoPath)
    const previousMetadata = await readOptionalFile(metadataPath)
    const previousTray = await fs.readFile(resources.tray)
    const previousPng = await fs.readFile(resources.png)
    const appliedAt = now()
    const metadata = {
      fileName: decoded.fileName,
      width: decoded.width,
      height: decoded.height,
      dimensions: decoded.dimensions,
      sizeBytes: decoded.sizeBytes,
      sha256: decoded.sha256,
      appliedAt,
    }
    manifest.state = 'applying'
    manifest.operation = { type: 'apply', startedAt: appliedAt, originalFileName: decoded.fileName }
    await writeManifest(manifest)

    const changedResources = []
    let candidate = null
    let retiredExePath = null
    let patched = null
    try {
      await writeFileAtomic(currentIcoPath, decoded.bytes)
      await writeFileAtomic(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`)
      await writeFileAtomic(resources.tray, decoded.bytes)
      changedResources.push({ path: resources.tray, previous: previousTray })
      await writeFileAtomic(resources.png, pngBytes)
      changedResources.push({ path: resources.png, previous: previousPng })
      patched = await preparePatchedExe()
      candidate = patched.candidatePath
      retiredExePath = await swapExecutableIntoPlace(candidate, 'apply')
      candidate = null
    } catch (error) {
      const rollbackErrors = []
      await rollbackResources(changedResources, rollbackErrors)
      await rollbackCurrentFiles(previousIco, previousMetadata, rollbackErrors)
      if (candidate) await removeQuiet(candidate)
      let failure = error instanceof IconThemeError
        ? error
        : new IconThemeError('apply-failed', 500, `The icon could not be applied: ${detailOf(error)}`)
      if (rollbackErrors.length > 0) {
        const wrapped = new IconThemeError(failure.code, 500,
          `${failure.message} Some files could not be rolled back automatically: ${rollbackErrors.join('; ')}. Restore the default icons from the backup.`)
        if (failure.retiredExePath) wrapped.retiredExePath = failure.retiredExePath
        failure = wrapped
      }
      try {
        const failedManifest = deepClone(baseManifest)
        failedManifest.lastError = { code: failure.code, message: detailOf(failure), at: now() }
        failedManifest.lastWarnings = rollbackErrors.map(message => makeWarning('rollback-failed', message))
        await rememberRetiredPath(failedManifest, failure)
        await writeManifest(failedManifest)
      } catch {}
      throw failure
    }

    const warnings = [...discoveryWarnings]
    if (discovery.matching.length > 0) {
      try {
        const result = await setShortcutIcons(discovery.matching.map(link => ({
          path: link.path,
          iconLocation: `${currentIcoPath},0`,
        })))
        for (const failure of result.failed) {
          warnings.push(makeWarning('shortcut-update-failed',
            `Shortcut "${path.basename(failure.path)}" could not be updated: ${failure.error}`))
        }
      } catch (error) {
        warnings.push(makeWarning('shortcut-update-failed', `Shortcuts could not be updated: ${detailOf(error)}`))
      }
    }

    const installed = {
      exe: { sizeBytes: patched.sizeBytes, sha256: patched.sha256 },
      tray: { sizeBytes: decoded.sizeBytes, sha256: decoded.sha256 },
      png: { sizeBytes: pngBytes.length, sha256: sha256(pngBytes) },
    }
    const finalManifest = deepClone(baseManifest)
    finalManifest.state = 'applied'
    finalManifest.applied = {
      fileName: decoded.fileName,
      width: decoded.width,
      height: decoded.height,
      dimensions: decoded.dimensions,
      sizeBytes: decoded.sizeBytes,
      sha256: decoded.sha256,
      appliedAt,
      installed,
    }
    finalManifest.retiredExeFiles = [...(finalManifest.retiredExeFiles ?? []), retiredExePath]
    finalManifest.lastWarnings = warnings
    finalManifest.lastChangeAt = appliedAt
    delete finalManifest.lastError
    delete finalManifest.operation
    try {
      await writeManifest(finalManifest)
    } catch (error) {
      throw new IconThemeError('manifest-write-failed', 500,
        `The icons were changed, but the backup manifest could not be finalized: ${detailOf(error)}. Restore the default icons to recover.`)
    }
    return { ...(await status()), warnings }
  }

  async function restoreInternal() {
    ensurePlatform()
    const baseManifest = await readBackupManifest()
    if (!baseManifest) {
      throw new IconThemeError('backup-missing', 404,
        'No first-apply backup exists yet. Apply an icon once before restoring the defaults.')
    }
    let currentExeHash = null
    try {
      currentExeHash = await sha256File(config.dshExe)
    } catch (error) {
      if (!isEnoent(error)) throw error
    }
    const knownExeHashes = [baseManifest.original.exe.sha256, baseManifest.applied?.installed?.exe?.sha256].filter(isSha256)
    if (currentExeHash !== null && !knownExeHashes.includes(currentExeHash)) {
      throw new IconThemeError('backup-stale', 409,
        'The saved default icons belong to a different DSH build. Restore is disabled to avoid downgrading the program. Apply the icon again to archive the old backup and take a fresh baseline.')
    }
    await inspectRestoreLayout()
    await verifyBackupIntegrity(baseManifest)
    const workingManifest = deepClone(baseManifest)
    workingManifest.state = 'restoring'
    workingManifest.operation = { type: 'restore', startedAt: now() }
    await writeManifest(workingManifest)

    const previousTray = await readOptionalFile(resources.tray)
    const previousPng = await readOptionalFile(resources.png)
    const previousIco = await readOptionalFile(currentIcoPath)
    const previousMetadata = await readOptionalFile(metadataPath)
    const backupTray = await fs.readFile(backupFile('tray.ico'))
    const backupPng = await fs.readFile(backupFile('icon.png'))
    const backupExe = backupFile('exe')
    const changedResources = []
    let candidate = null
    let retiredExePath = null
    try {
      await writeFileAtomic(resources.tray, backupTray)
      changedResources.push({ path: resources.tray, previous: previousTray })
      await writeFileAtomic(resources.png, backupPng)
      changedResources.push({ path: resources.png, previous: previousPng })
      candidate = siblingTempPath('restore-candidate')
      await fs.copyFile(backupExe, candidate)
      if (await sha256File(candidate) !== baseManifest.original.exe.sha256) {
        throw backupMismatch('the saved executable changed while it was being restored.')
      }
      const pe = await inspectPe(candidate)
      if (!pe.isX64) throw backupMismatch('the saved executable is not an x64 Windows image.')
      retiredExePath = await swapExecutableIntoPlace(candidate, 'restore', { allowMissingOriginal: true })
      candidate = null
    } catch (error) {
      const rollbackErrors = []
      await rollbackResources(changedResources, rollbackErrors)
      if (candidate) await removeQuiet(candidate)
      let failure = error instanceof IconThemeError
        ? error
        : new IconThemeError('restore-failed', 500, `The default icons could not be restored: ${detailOf(error)}`)
      if (rollbackErrors.length > 0) {
        const wrapped = new IconThemeError(failure.code, 500,
          `${failure.message} Some files could not be rolled back automatically: ${rollbackErrors.join('; ')}. The original backup is still in ${backupDir}.`)
        if (failure.retiredExePath) wrapped.retiredExePath = failure.retiredExePath
        failure = wrapped
      }
      try {
        const failedManifest = deepClone(baseManifest)
        failedManifest.lastError = { code: failure.code, message: detailOf(failure), at: now() }
        failedManifest.lastWarnings = rollbackErrors.map(message => makeWarning('rollback-failed', message))
        await rememberRetiredPath(failedManifest, failure)
        await writeManifest(failedManifest)
      } catch {}
      throw failure
    }

    const warnings = []
    let discovery = null
    let discoveryError = null
    try {
      discovery = await discoverShortcuts()
      warnings.push(...discovery.warnings)
    } catch (error) {
      discoveryError = error
      warnings.push(makeWarning('shortcut-discovery-failed',
        `Shortcuts could not be inspected while restoring: ${detailOf(error)}`))
    }
    const entries = []
    let keepCurrentIcon = Boolean(discoveryError)
    if (discovery) {
      const matchingByKey = new Map(discovery.matching.map(link => [normalizeWindowsPath(link.path), link]))
      const allKeys = new Set(discovery.links.map(link => normalizeWindowsPath(link.path)))
      for (const record of baseManifest.shortcuts) {
        const key = normalizeWindowsPath(record.path)
        const link = matchingByKey.get(key)
        if (link) {
          entries.push({ path: link.path, iconLocation: record.iconLocation })
        } else if (allKeys.has(key)) {
          keepCurrentIcon = true
          warnings.push(makeWarning('shortcut-left-unchanged',
            `Shortcut "${path.basename(record.path)}" was left unchanged because it no longer targets this DSH executable.`))
        }
      }
      if (discovery.warnings.length > 0) keepCurrentIcon = true
      let shortcutFailed = false
      if (entries.length > 0) {
        try {
          const result = await setShortcutIcons(entries)
          for (const failure of result.failed) {
            shortcutFailed = true
            warnings.push(makeWarning('shortcut-restore-failed',
              `Shortcut "${path.basename(failure.path)}" could not be restored: ${failure.error}`))
          }
        } catch (error) {
          shortcutFailed = true
          warnings.push(makeWarning('shortcut-restore-failed', `Shortcuts could not be restored: ${detailOf(error)}`))
        }
      }
      if (shortcutFailed) keepCurrentIcon = true
    }

    const restoredAt = now()
    const finalManifest = deepClone(baseManifest)
    finalManifest.state = 'restored'
    finalManifest.applied = null
    finalManifest.lastWarnings = warnings
    finalManifest.lastChangeAt = restoredAt
    finalManifest.lastRestoredAt = restoredAt
    finalManifest.retiredExeFiles = [...(finalManifest.retiredExeFiles ?? []), ...(retiredExePath ? [retiredExePath] : [])]
    delete finalManifest.lastError
    delete finalManifest.operation
    try {
      await writeManifest(finalManifest)
    } catch (error) {
      throw new IconThemeError('manifest-write-failed', 500,
        `The default files were restored, but the backup manifest could not be finalized: ${detailOf(error)}`)
    }
    if (!keepCurrentIcon) {
      if (previousIco !== null) await removeQuiet(currentIcoPath)
      if (previousMetadata !== null) await removeQuiet(metadataPath)
    }
    return { ...(await status()), warnings }
  }

  function apply(input) {
    return serialized(() => applyInternal(input))
  }

  function restore() {
    return serialized(() => restoreInternal())
  }

  function guarded(handler) {
    return async (request, response, peer) => {
      try {
        if (!isRecord(peer) || !isRecord(peer.principal) || peer.principal.kind !== 'owner') {
          sendJson(response, 403, { ok: false, error: { code: 'forbidden', message: 'Only the local owner may change DSH icons.' } })
          return
        }
        await handler(request, response)
      } catch (error) {
        if (error instanceof IconThemeError) {
          sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
          return
        }
        sendJson(response, 500, { ok: false, error: { code: 'internal-error', message: detailOf(error) } })
      }
    }
  }

  function routes() {
    return [
      {
        kind: 'exact',
        path: `${ROUTE_BASE}/status`,
        auth: 'required',
        handler: guarded(async (request, response) => {
          if (request.method !== 'GET') {
            sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use GET.' } }, { Allow: 'GET' })
            return
          }
          sendJson(response, 200, { ok: true, ...(await status()) })
        }),
      },
      {
        kind: 'exact',
        path: `${ROUTE_BASE}/apply`,
        auth: 'required',
        handler: guarded(async (request, response) => {
          if (request.method !== 'POST') {
            sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST.' } }, { Allow: 'POST' })
            return
          }
          const input = await readJsonBody(request)
          sendJson(response, 200, { ok: true, ...(await apply(input)) })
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
          sendJson(response, 200, { ok: true, ...(await restore()) })
        }),
      },
    ]
  }

  return { status, apply, restore, routes }
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  let tooLarge = false
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      tooLarge = true
      chunks.length = 0
    } else if (!tooLarge) {
      chunks.push(buffer)
    }
  }
  if (tooLarge) throw new IconThemeError('request-too-large', 413, 'The request body exceeds 2 MiB.')
  if (size === 0) throw new IconThemeError('invalid-json', 400, 'A JSON request body is required.')
  let input
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new IconThemeError('invalid-json', 400, 'The request body is not valid JSON.')
  }
  if (!isRecord(input)) throw new IconThemeError('invalid-request', 400, 'A JSON object is required.')
  return input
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
