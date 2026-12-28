/**
 * Minimal PE reader for two safety checks: the target must be an x64 image,
 * and a patched candidate must still expose both icon resource directories.
 * Only small headers and the resource directory are read, never the whole exe.
 */
import { open } from 'node:fs/promises'

export const IMAGE_FILE_MACHINE_AMD64 = 0x8664
export const PE32_PLUS_MAGIC = 0x20b
const RT_ICON = 3
const RT_GROUP_ICON = 14

export class PeValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PeValidationError'
    this.code = 'PE_INVALID'
  }
}

async function readAt(handle, position, length) {
  if (!Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(length) || length < 0) {
    throw new PeValidationError('PE contains an invalid file offset.')
  }
  const buffer = Buffer.alloc(length)
  let read = 0
  while (read < length) {
    const result = await handle.read(buffer, read, length - read, position + read)
    if (result.bytesRead === 0) throw new PeValidationError('PE file is truncated.')
    read += result.bytesRead
  }
  return buffer
}

/**
 * Parse the DOS stub, COFF header and the PE32+ fields needed for inspection.
 * @param {Buffer} head at least the first 64 bytes of the file
 * @param {Buffer} coff 24 bytes at e_lfanew
 * @param {Buffer} optional at least min(SizeOfOptionalHeader, 136) bytes
 */
export function interpretPeHeaders(head, coff, optional) {
  if (!Buffer.isBuffer(head) || head.length < 64 || head.toString('latin1', 0, 2) !== 'MZ') {
    throw new PeValidationError('File does not start with an MZ executable header.')
  }
  if (!Buffer.isBuffer(coff) || coff.length < 24 || coff.readUInt32LE(0) !== 0x00004550) {
    throw new PeValidationError('File does not contain a PE signature.')
  }
  const machine = coff.readUInt16LE(4)
  const sectionCount = coff.readUInt16LE(6)
  const sizeOfOptionalHeader = coff.readUInt16LE(20)
  if (!Buffer.isBuffer(optional) || optional.length < 2) {
    throw new PeValidationError('PE optional header is truncated.')
  }
  const magic = optional.readUInt16LE(0)
  let resourceRva = 0
  let resourceSize = 0
  if (magic === PE32_PLUS_MAGIC && optional.length >= 136 && sizeOfOptionalHeader >= 136) {
    const directoryCount = optional.readUInt32LE(108)
    if (directoryCount > 2) {
      resourceRva = optional.readUInt32LE(112 + 2 * 8)
      resourceSize = optional.readUInt32LE(112 + 2 * 8 + 4)
    }
  }
  return {
    peOffset: head.readUInt32LE(0x3c),
    machine,
    magic,
    sectionCount,
    sizeOfOptionalHeader,
    resourceRva,
    resourceSize,
    isX64: machine === IMAGE_FILE_MACHINE_AMD64 && magic === PE32_PLUS_MAGIC,
  }
}

function rvaToFileOffset(sections, rva, fileSize) {
  for (const section of sections) {
    const span = Math.max(section.virtualSize, section.rawSize)
    if (rva >= section.virtualAddress && rva < section.virtualAddress + span) {
      const delta = rva - section.virtualAddress
      if (delta >= section.rawSize) return null
      const offset = section.rawPointer + delta
      return Number.isSafeInteger(offset) && offset >= 0 && offset < fileSize ? offset : null
    }
  }
  return null
}

async function readResourceTypes(handle, fileSize, rootOffset) {
  if (rootOffset + 16 > fileSize) throw new PeValidationError('PE resource directory is truncated.')
  const header = await readAt(handle, rootOffset, 16)
  const named = header.readUInt16LE(12)
  const ids = header.readUInt16LE(14)
  const total = named + ids
  if (total > 4096 || rootOffset + 16 + total * 8 > fileSize) {
    throw new PeValidationError('PE resource directory has an invalid entry count.')
  }
  if (total === 0) return []
  const table = await readAt(handle, rootOffset + 16, total * 8)
  const types = []
  for (let index = 0; index < total; index += 1) {
    const nameOrId = table.readUInt32LE(index * 8)
    if ((nameOrId & 0x80000000) === 0) types.push(nameOrId)
  }
  return types
}

/**
 * Inspect an executable without modifying it.
 * @param {string} filePath
 * @returns {Promise<{fileSize: number, machine: number, magic: number, isX64: boolean, canPatchIcons: boolean, resourceTypes: number[], hasIconResources: boolean}>}
 */
export async function inspectPe(filePath) {
  let handle
  try {
    handle = await open(filePath, 'r')
    const stat = await handle.stat()
    if (!stat.isFile()) throw new PeValidationError('PE target is not a regular file.')
    if (stat.size < 64 + 24) throw new PeValidationError('PE file is too short.')
    const head = await readAt(handle, 0, 64)
    if (head.toString('latin1', 0, 2) !== 'MZ') throw new PeValidationError('File does not start with an MZ executable header.')
    const peOffset = head.readUInt32LE(0x3c)
    if (peOffset < 64 || peOffset > stat.size - 24) throw new PeValidationError('PE header offset is outside the file.')
    const coff = await readAt(handle, peOffset, 24)
    if (coff.readUInt32LE(0) !== 0x00004550) throw new PeValidationError('File does not contain a PE signature.')
    const sizeOfOptionalHeader = coff.readUInt16LE(20)
    if (sizeOfOptionalHeader < 2 || peOffset + 24 + sizeOfOptionalHeader > stat.size) {
      throw new PeValidationError('PE optional header is truncated.')
    }
    const optionalLength = Math.min(sizeOfOptionalHeader, 136)
    const optional = await readAt(handle, peOffset + 24, optionalLength)
    const info = interpretPeHeaders(head, coff, optional)
    const sectionCount = info.sectionCount
    const sectionTableOffset = peOffset + 24 + sizeOfOptionalHeader
    const sections = []
    if (sectionCount > 96 || sectionTableOffset + sectionCount * 40 > stat.size) {
      throw new PeValidationError('PE section table is invalid.')
    }
    if (sectionCount > 0) {
      const sectionTable = await readAt(handle, sectionTableOffset, sectionCount * 40)
      for (let index = 0; index < sectionCount; index += 1) {
        const at = index * 40
        sections.push({
          virtualSize: sectionTable.readUInt32LE(at + 8),
          virtualAddress: sectionTable.readUInt32LE(at + 12),
          rawSize: sectionTable.readUInt32LE(at + 16),
          rawPointer: sectionTable.readUInt32LE(at + 20),
        })
      }
    }
    let resourceTypes = []
    if (info.resourceRva !== 0 && info.resourceSize !== 0 && sections.length > 0) {
      const rootOffset = rvaToFileOffset(sections, info.resourceRva, stat.size)
      if (rootOffset === null) throw new PeValidationError('PE resource directory is outside all sections.')
      resourceTypes = await readResourceTypes(handle, stat.size, rootOffset)
    }
    const hasIconResources = resourceTypes.includes(RT_ICON) && resourceTypes.includes(RT_GROUP_ICON)
    return {
      fileSize: stat.size,
      machine: info.machine,
      magic: info.magic,
      isX64: info.isX64,
      canPatchIcons: info.isX64 && sections.length > 0,
      resourceTypes,
      hasIconResources,
    }
  } catch (error) {
    if (error instanceof PeValidationError) throw error
    throw new PeValidationError(error instanceof Error ? error.message : String(error))
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}
