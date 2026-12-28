/**
 * Strict, dependency-free ICO inspection.
 *
 * The Windows icon directory is followed into every image. PNG entries are
 * checked chunk-by-chunk (including CRCs); DIB entries are checked for a
 * supported header and enough pixel/palette data. An icon is accepted only
 * when its directory is sound and at least one entry is a decodable image.
 */

export const MAX_ICO_BYTES = 1024 * 1024
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ICO_HEADER_BYTES = 6
const ICO_ENTRY_BYTES = 16
let crcTable

export class IcoValidationError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'IcoValidationError'
    this.code = code
  }
}

function getCrcTable() {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
      crcTable[n] = c >>> 0
    }
  }
  return crcTable
}

function crc32(buffer) {
  const table = getCrcTable()
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) crc = table[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Validate a PNG datastream and return its dimensions.
 * @param {Buffer} buffer
 * @returns {{width: number, height: number}}
 */
export function inspectPng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 45) {
    throw new IcoValidationError('PNG_INVALID', 'PNG image is too short.')
  }
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new IcoValidationError('PNG_INVALID', 'PNG signature is missing.')
  }
  let offset = 8
  let first = true
  let width = 0
  let height = 0
  let ended = false
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    if (length > 0x7fffffff || offset + 12 + length > buffer.length) {
      throw new IcoValidationError('PNG_INVALID', 'PNG chunk extends past the image.')
    }
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const chunkEnd = dataStart + length + 4
    const stored = buffer.readUInt32BE(dataStart + length)
    const computed = crc32(buffer.subarray(offset + 4, dataStart + length))
    if (stored !== computed) throw new IcoValidationError('PNG_INVALID', `PNG ${type} chunk failed its CRC check.`)
    if (first) {
      if (type !== 'IHDR' || length !== 13) {
        throw new IcoValidationError('PNG_INVALID', 'PNG must begin with a 13-byte IHDR chunk.')
      }
      width = buffer.readUInt32BE(dataStart)
      height = buffer.readUInt32BE(dataStart + 4)
      if (width < 1 || height < 1 || width > 256 || height > 256) {
        throw new IcoValidationError('PNG_INVALID', 'PNG dimensions are outside the ICO range (1–256).')
      }
      first = false
    }
    offset = chunkEnd
    if (type === 'IEND') {
      if (length !== 0) throw new IcoValidationError('PNG_INVALID', 'PNG IEND chunk is not empty.')
      ended = true
      break
    }
  }
  if (first || !ended) throw new IcoValidationError('PNG_INVALID', 'PNG is missing IHDR or IEND.')
  for (let i = offset; i < buffer.length; i += 1) {
    if (buffer[i] !== 0) throw new IcoValidationError('PNG_INVALID', 'Unexpected data follows the PNG image.')
  }
  return { width, height }
}

function inspectDib(buffer, entryWidth, entryHeight) {
  if (buffer.length < 40) throw new IcoValidationError('DIB_INVALID', 'DIB header is too short.')
  const headerSize = buffer.readUInt32LE(0)
  if (headerSize < 40 || headerSize > buffer.length) {
    throw new IcoValidationError('DIB_INVALID', 'DIB header size is invalid.')
  }
  const width = buffer.readInt32LE(4)
  const doubledHeight = buffer.readInt32LE(8)
  if (width < 1 || width > 256 || doubledHeight < 2 || doubledHeight > 512 || doubledHeight % 2 !== 0) {
    throw new IcoValidationError('DIB_INVALID', 'DIB dimensions are outside the ICO range.')
  }
  const height = doubledHeight / 2
  if (width !== entryWidth || height !== entryHeight) {
    throw new IcoValidationError('DIB_INVALID', 'DIB dimensions do not match the ICO directory entry.')
  }
  const bitCount = buffer.readUInt16LE(14)
  if (![1, 4, 8, 16, 24, 32].includes(bitCount)) {
    throw new IcoValidationError('DIB_INVALID', 'DIB bit depth is not supported.')
  }
  const compression = buffer.readUInt32LE(16)
  if (compression !== 0 && compression !== 3) {
    throw new IcoValidationError('DIB_INVALID', 'DIB compression is not supported for icons.')
  }
  const colorsUsed = headerSize >= 36 ? buffer.readUInt32LE(32) : 0
  const paletteCount = colorsUsed !== 0 ? colorsUsed : (bitCount <= 8 ? (1 << bitCount) : 0)
  if (paletteCount > 1024) throw new IcoValidationError('DIB_INVALID', 'DIB palette is unreasonably large.')
  const masksBytes = compression === 3 && headerSize === 40 ? 12 : 0
  const rowBytes = Math.floor((bitCount * width + 31) / 32) * 4
  const xorBytes = rowBytes * height
  const andRowBytes = Math.floor((width + 31) / 32) * 4
  const paletteBytes = paletteCount * 4
  const base = headerSize + masksBytes + paletteBytes + xorBytes
  // 32-bit icons often carry transparency in the alpha channel; their AND
  // mask is optional in practice. Narrower icons need the mask to be parseable.
  const required = base + (bitCount < 32 ? andRowBytes * height : 0)
  if (required > buffer.length) {
    throw new IcoValidationError('DIB_INVALID', 'DIB pixel data is truncated.')
  }
  return { width, height, bitCount }
}

function inspectImage(slice, entryWidth, entryHeight) {
  if (slice.length >= 8 && slice.subarray(0, 8).equals(PNG_SIGNATURE)) {
    const png = inspectPng(slice)
    if (png.width !== entryWidth || png.height !== entryHeight) {
      throw new IcoValidationError('PNG_INVALID', 'PNG dimensions do not match the ICO directory entry.')
    }
    return { format: 'png', width: png.width, height: png.height, bitCount: null }
  }
  const dib = inspectDib(slice, entryWidth, entryHeight)
  return { format: 'dib', ...dib }
}

/**
 * Validate an ICO and return its usable images.
 * @param {Buffer} buffer
 * @returns {{count: number, images: Array<{index: number, width: number, height: number, format: string, bitCount: number|null, offset: number, length: number}>}}
 */
export function parseIco(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new IcoValidationError('ICO_INVALID', 'ICO input must be bytes.')
  if (buffer.length < ICO_HEADER_BYTES) throw new IcoValidationError('ICO_INVALID', 'ICO file is too short.')
  if (buffer.length > MAX_ICO_BYTES) throw new IcoValidationError('ICO_TOO_LARGE', 'ICO file exceeds 1 MiB.')
  const reserved = buffer.readUInt16LE(0)
  const type = buffer.readUInt16LE(2)
  const count = buffer.readUInt16LE(4)
  if (reserved !== 0) throw new IcoValidationError('ICO_INVALID', 'ICO reserved field must be zero.')
  if (type !== 1) throw new IcoValidationError('ICO_INVALID', 'ICO type must be 1 (icon).')
  if (count < 1) throw new IcoValidationError('ICO_INVALID', 'ICO must contain at least one image.')
  if (count > 256) throw new IcoValidationError('ICO_INVALID', 'ICO contains too many directory entries.')
  const directoryEnd = ICO_HEADER_BYTES + count * ICO_ENTRY_BYTES
  if (directoryEnd > buffer.length) throw new IcoValidationError('ICO_INVALID', 'ICO directory is truncated.')
  const images = []
  const issues = []
  for (let index = 0; index < count; index += 1) {
    const at = ICO_HEADER_BYTES + index * ICO_ENTRY_BYTES
    const width = buffer[at] === 0 ? 256 : buffer[at]
    const height = buffer[at + 1] === 0 ? 256 : buffer[at + 1]
    const length = buffer.readUInt32LE(at + 8)
    const offset = buffer.readUInt32LE(at + 12)
    if (length < 1 || offset < directoryEnd || offset + length > buffer.length) {
      throw new IcoValidationError('ICO_INVALID', `ICO entry ${index + 1} points outside the file.`)
    }
    try {
      const image = inspectImage(buffer.subarray(offset, offset + length), width, height)
      images.push({ index, ...image, offset, length })
    } catch (error) {
      issues.push({ index, message: error instanceof Error ? error.message : String(error) })
    }
  }
  if (images.length === 0) {
    throw new IcoValidationError('ICO_INVALID', `ICO has no parseable image (${issues.map(issue => issue.message).join('; ')}).`)
  }
  return { count, images }
}

/**
 * Pick the largest image, preferring more bits and then earlier entries.
 * @param {{images: Array<{width: number, height: number, bitCount: number|null, index: number}>}} parsed
 */
export function primaryImage(parsed) {
  return [...parsed.images].sort((left, right) =>
    (right.width * right.height) - (left.width * left.height)
    || (right.width - left.width)
    || ((right.bitCount ?? 0) - (left.bitCount ?? 0))
    || (left.index - right.index))[0]
}

/**
 * Unique dimensions in display order, largest first.
 * @param {{images: Array<{width: number, height: number}>}} parsed
 */
export function iconDimensions(parsed) {
  const seen = new Set()
  return parsed.images
    .map(image => ({ width: image.width, height: image.height }))
    .sort((left, right) => (right.width * right.height) - (left.width * left.height) || right.width - left.width)
    .filter(dimension => {
      const key = `${dimension.width}x${dimension.height}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/**
 * Return the embedded PNG datastream for an exact-size entry, if one exists.
 * @param {Buffer} buffer
 * @param {{images: Array<{format: string, width: number, height: number, offset: number, length: number}>}} parsed
 * @param {number} width
 * @param {number} height
 * @returns {Buffer|null}
 */
export function embeddedPng(buffer, parsed, width, height) {
  const image = parsed.images.find(candidate =>
    candidate.format === 'png' && candidate.width === width && candidate.height === height)
  return image ? Buffer.from(buffer.subarray(image.offset, image.offset + image.length)) : null
}

/**
 * Return the largest PNG-compressed entry. The Windows helper can load this
 * datastream directly when no exact 256×256 entry exists and scaling is needed.
 * @param {Buffer} buffer
 * @param {{images: Array<{format: string, width: number, height: number, offset: number, length: number, index: number}>}} parsed
 * @returns {{width: number, height: number, buffer: Buffer}|null}
 */
export function largestPng(buffer, parsed) {
  const image = parsed.images
    .filter(candidate => candidate.format === 'png')
    .sort((left, right) => (right.width * right.height) - (left.width * left.height)
      || right.width - left.width || left.index - right.index)[0]
  return image
    ? { width: image.width, height: image.height, buffer: Buffer.from(buffer.subarray(image.offset, image.offset + image.length)) }
    : null
}

/**
 * Check PNG bytes and their exact dimensions; used to verify converted output.
 * @param {Buffer} buffer
 * @param {number} width
 * @param {number} height
 */
export function assertPngSize(buffer, width, height) {
  const png = inspectPng(buffer)
  if (png.width !== width || png.height !== height) {
    throw new IcoValidationError('PNG_INVALID', `Expected a ${width}×${height} PNG, got ${png.width}×${png.height}.`)
  }
  return png
}
