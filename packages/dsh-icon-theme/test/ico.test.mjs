import assert from 'node:assert/strict'
import test from 'node:test'
import {
  IcoValidationError, assertPngSize, embeddedPng, iconDimensions, inspectPng, parseIco, primaryImage,
} from '../lib/ico.js'
import { makeDibIco, makePng, makePngIco } from './helpers.mjs'

function expectIcoError(buffer, pattern) {
  assert.throws(() => parseIco(buffer), error => {
    assert.ok(error instanceof IcoValidationError)
    assert.equal(error.code, 'ICO_INVALID')
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

function rawIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  const directory = Buffer.alloc(16 * entries.length)
  let offset = 6 + directory.length
  entries.forEach((entry, index) => {
    const at = index * 16
    directory[at] = entry.width === 256 ? 0 : entry.width
    directory[at + 1] = entry.height === 256 ? 0 : entry.height
    directory.writeUInt16LE(1, at + 4)
    directory.writeUInt16LE(32, at + 6)
    directory.writeUInt32LE(entry.bytes.length, at + 8)
    directory.writeUInt32LE(offset, at + 12)
    offset += entry.bytes.length
  })
  return Buffer.concat([header, directory, ...entries.map(entry => entry.bytes)])
}

test('accepts PNG-compressed ICO entries and exposes their dimensions', () => {
  const png32 = makePng(32, 32, [220, 80, 50])
  const png256 = makePng(256, 256, [30, 150, 180])
  const ico = makePngIco([
    { width: 32, height: 32, png: png32 },
    { width: 256, height: 256, png: png256 },
  ])
  const parsed = parseIco(ico)
  assert.equal(parsed.count, 2)
  assert.equal(parsed.images.length, 2)
  assert.deepEqual(parsed.images.map(image => [image.width, image.height, image.format]),
    [[32, 32, 'png'], [256, 256, 'png']])
  assert.deepEqual(primaryImage(parsed), parsed.images[1])
  assert.deepEqual(iconDimensions(parsed), [{ width: 256, height: 256 }, { width: 32, height: 32 }])
  assert.deepEqual(embeddedPng(ico, parsed, 256, 256), png256)
  assert.equal(embeddedPng(ico, parsed, 64, 64), null)
  assert.deepEqual(inspectPng(png256), { width: 256, height: 256 })
})

test('accepts a valid DIB entry and identifies its bit depth', () => {
  const parsed = parseIco(makeDibIco(16, 16))
  assert.equal(parsed.images.length, 1)
  assert.deepEqual({ width: parsed.images[0].width, height: parsed.images[0].height, format: parsed.images[0].format, bitCount: parsed.images[0].bitCount },
    { width: 16, height: 16, format: 'dib', bitCount: 32 })
  assert.equal(embeddedPng(makeDibIco(16, 16), parsed, 16, 16), null)
})

test('requires at least one parseable image but skips a broken sibling', () => {
  const valid = makePng(16, 16)
  const broken = Buffer.from(valid)
  broken[broken.length - 20] ^= 0xff
  const mixed = rawIco([
    { width: 16, height: 16, bytes: valid },
    { width: 16, height: 16, bytes: broken },
  ])
  const parsed = parseIco(mixed)
  assert.equal(parsed.count, 2)
  assert.equal(parsed.images.length, 1)
  assert.equal(parsed.images[0].index, 0)

  expectIcoError(rawIco([{ width: 16, height: 16, bytes: broken }]), /no parseable image/i)
})

test('rejects malformed ICO headers and directory bounds', () => {
  const valid = makePngIco([{ width: 32, height: 32, png: makePng(32, 32) }])

  const reserved = Buffer.from(valid)
  reserved.writeUInt16LE(1, 0)
  expectIcoError(reserved, /reserved/)

  const cursor = Buffer.from(valid)
  cursor.writeUInt16LE(2, 2)
  expectIcoError(cursor, /type must be 1/)

  const empty = Buffer.from(valid)
  empty.writeUInt16LE(0, 4)
  expectIcoError(empty, /at least one image/)

  expectIcoError(Buffer.from([0, 0, 1]), /too short/)
  expectIcoError(valid.subarray(0, 20), /directory is truncated/)

  const outside = Buffer.from(valid)
  outside.writeUInt32LE(0xfffffff0, 6 + 12)
  expectIcoError(outside, /points outside the file/)

  const badOffset = Buffer.from(valid)
  badOffset.writeUInt32LE(10, 6 + 12)
  expectIcoError(badOffset, /points outside the file/)
})

test('rejects corrupt PNG chunks, invalid CRCs, and truncated DIB pixels', () => {
  const png = makePng(32, 32)
  const corrupted = Buffer.from(png)
  corrupted[corrupted.length - 30] ^= 0xff
  assert.throws(() => inspectPng(corrupted), error => error instanceof IcoValidationError && error.code === 'PNG_INVALID')
  expectIcoError(makePngIco([{ width: 32, height: 32, png: corrupted }]), /no parseable image/i)

  const dib = makeDibIco(16, 16)
  dib.writeUInt32LE(dib.readUInt32LE(14) - 128, 14)
  expectIcoError(dib, /no parseable image/i)

  assert.throws(() => assertPngSize(makePng(16, 16), 256, 256), /Expected a 256×256 PNG/)
})

test('a PNG entry must match its directory dimensions', () => {
  const png = makePng(32, 32)
  const wrong = rawIco([{ width: 48, height: 48, bytes: png }])
  expectIcoError(wrong, /no parseable image/i)
})
