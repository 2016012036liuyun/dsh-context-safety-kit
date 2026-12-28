import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { inspectPe } from '../lib/pe.js'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const HELPER_PATH = fileURLToPath(new URL('../bin/icon-tools.ps1', import.meta.url))
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

let crcTable
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuffer, data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

/** Create a real RGBA PNG without any external package. */
export function makePng(width, height, rgb = [45, 125, 160], alpha = 255) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0
    for (let x = 0; x < width; x += 1) {
      const at = y * (stride + 1) + 1 + x * 4
      raw[at] = (rgb[0] + x * 2) & 0xff
      raw[at + 1] = (rgb[1] + y * 2) & 0xff
      raw[at + 2] = rgb[2]
      raw[at + 3] = alpha
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Wrap one or more PNG datastreams in an ICO directory. */
export function makePngIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const directory = Buffer.alloc(16 * images.length)
  let offset = 6 + directory.length
  images.forEach((image, index) => {
    const at = index * 16
    directory[at] = image.width === 256 ? 0 : image.width
    directory[at + 1] = image.height === 256 ? 0 : image.height
    directory[at + 2] = 0
    directory[at + 3] = 0
    directory.writeUInt16LE(1, at + 4)
    directory.writeUInt16LE(32, at + 6)
    directory.writeUInt32LE(image.png.length, at + 8)
    directory.writeUInt32LE(offset, at + 12)
    offset += image.png.length
  })
  return Buffer.concat([header, directory, ...images.map(image => image.png)])
}

/** Build a simple uncompressed 32-bit DIB icon (the older ICO encoding). */
export function makeDibIco(width = 16, height = 16) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  const entry = Buffer.alloc(16)
  entry[0] = width
  entry[1] = height
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  const info = Buffer.alloc(40)
  info.writeUInt32LE(40, 0)
  info.writeInt32LE(width, 4)
  info.writeInt32LE(height * 2, 8)
  info.writeUInt16LE(1, 12)
  info.writeUInt16LE(32, 14)
  info.writeUInt32LE(0, 16)
  const xor = Buffer.alloc(width * height * 4)
  for (let index = 0; index < width * height; index += 1) {
    xor[index * 4] = 210
    xor[index * 4 + 1] = 120
    xor[index * 4 + 2] = 45
    xor[index * 4 + 3] = 255
  }
  const andRow = Math.floor((width + 31) / 32) * 4
  const mask = Buffer.alloc(andRow * height)
  const image = Buffer.concat([info, xor, mask])
  entry.writeUInt32LE(image.length, 8)
  entry.writeUInt32LE(22, 12)
  return Buffer.concat([header, entry, image])
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export async function hashFile(filePath) {
  return sha256(await fs.readFile(filePath))
}

export function upload(fileName, icoBuffer) {
  return { fileName, icoBase64: icoBuffer.toString('base64') }
}

export function psLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

export function makeWindowsShortcut(filePath, spec) {
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    '$shell = New-Object -ComObject WScript.Shell',
    `$shortcut = $shell.CreateShortcut(${psLiteral(filePath)})`,
    `$shortcut.TargetPath = ${psLiteral(spec.targetPath)}`,
    `$shortcut.Arguments = ${psLiteral(spec.arguments ?? '')}`,
  ]
  if (typeof spec.iconLocation === 'string') lines.push(`$shortcut.IconLocation = ${psLiteral(spec.iconLocation)}`)
  lines.push('$shortcut.Save()')
  const encoded = Buffer.from(lines.join('\n'), 'utf16le').toString('base64')
  const result = spawnSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
  })
  if (result.status !== 0) {
    throw new Error(`Could not create test shortcut: ${result.stderr || result.stdout || result.error?.message}`)
  }
}

export function runHelper(mode, payload) {
  const result = spawnSync(POWERSHELL, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', HELPER_PATH, '-Mode', mode,
  ], {
    input: JSON.stringify(payload),
    windowsHide: true,
    encoding: 'utf8',
    timeout: 60000,
  })
  let parsed = null
  try { parsed = JSON.parse(result.stdout) } catch {}
  if (result.status !== 0 || !parsed || parsed.ok !== true) {
    throw new Error(`Helper ${mode} failed: ${parsed?.error || result.stderr || result.stdout || result.error?.message}`)
  }
  return parsed
}

export async function readShortcuts(roots) {
  return runHelper('discover-shortcuts', { roots }).shortcuts ?? []
}

/** Prefer a small real x64 executable so tests exercise rcedit, not a mock. */
export async function findX64Exe() {
  const explicit = process.env.DSH_ICON_THEME_TEST_EXE
  if (explicit) {
    const info = await inspectPe(explicit)
    if (!info.isX64) throw new Error('DSH_ICON_THEME_TEST_EXE is not x64.')
    return explicit
  }
  const systemRoot = process.env.SystemRoot || 'C:\\Windows'
  for (const name of ['where.exe', 'hostname.exe', 'cmd.exe']) {
    const candidate = path.join(systemRoot, 'System32', name)
    try {
      const info = await inspectPe(candidate)
      if (info.isX64 && info.canPatchIcons) return candidate
    } catch {}
  }
  throw new Error('No small x64 Windows executable was found for the integration test.')
}

export async function makeTempDir(prefix = 'dsh-icon-theme-test-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix))
}

export async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'))
}
