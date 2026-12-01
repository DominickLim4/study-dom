import { Inflate, deflateSync } from 'fflate'
import { VaultFsError, type VaultPath } from '@/platform/types'
import { dirname, normalizePath, pathKey } from './paths'

// A strict reader for the subset of ZIP that vault archives use: one disk, no ZIP64, no
// encryption, STORE or DEFLATE. Every size is checked against what the data really holds.

export type ZipProblem = 'not-a-zip' | 'unsafe-path' | 'too-large'

export class ZipFormatError extends Error {
  problem: ZipProblem

  constructor(problem: ZipProblem, detail: string) {
    super(`${problem}: ${detail}`)
    this.name = 'ZipFormatError'
    this.problem = problem
  }
}

export interface ZipEntry {
  path: VaultPath
  kind: 'file' | 'dir'
  method: 0 | 8
  crc32: number
  compressedSize: number
  /** As declared by the archive; extraction verifies it. */
  size: number
  dataOffset: number
}

export interface ZipInput {
  path: VaultPath
  bytes: Uint8Array
  mtime: number
}

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const END_SIGNATURE = 0x06054b50
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50
const LOCAL_HEADER_SIZE = 30
const CENTRAL_HEADER_SIZE = 46
const END_RECORD_SIZE = 22
const FLAG_ENCRYPTED = 0x0001
const FLAG_DATA_DESCRIPTOR = 0x0008
const FLAG_STRONG_ENCRYPTION = 0x0040
const FLAG_UTF8 = 0x0800
const FLAG_MASKED_HEADERS = 0x2000
const HOST_UNIX = 3
const HOST_MACOS = 19
const MODE_TYPE_MASK = 0o170000
const MODE_SYMLINK = 0o120000
const MODE_REGULAR_FILE = 0o100644
// Small input slices bound the memory a single inflate step can claim, whatever the ratio.
const INFLATE_SLICE = 16 * 1024

const crcTable = new Uint32Array(256).map((_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

export function crc32(bytes: Uint8Array, previous = 0): number {
  let crc = ~previous >>> 0
  // An indexed loop: about three times faster than for...of on large buffers.
  // eslint-disable-next-line @typescript-eslint/prefer-for-of
  for (let index = 0; index < bytes.length; index++) {
    crc = (crcTable[(crc ^ (bytes[index] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return ~crc >>> 0
}

const notAZip = (detail: string) => new ZipFormatError('not-a-zip', detail)
const unsafe = (detail: string) => new ZipFormatError('unsafe-path', detail)
const nameDecoder = new TextDecoder('utf-8', { fatal: true })

interface CentralRecord {
  nameBytes: Uint8Array
  name: string
  flags: number
  method: number
  crc32: number
  compressedSize: number
  size: number
  versionMadeBy: number
  externalAttributes: number
  localOffset: number
}

function findEndRecord(zip: Uint8Array, view: DataView): number {
  const lowest = Math.max(0, zip.length - END_RECORD_SIZE - 0xffff)
  for (let offset = zip.length - END_RECORD_SIZE; offset >= lowest; offset--) {
    if (
      view.getUint32(offset, true) === END_SIGNATURE &&
      offset + END_RECORD_SIZE + view.getUint16(offset + 20, true) === zip.length
    ) {
      return offset
    }
  }
  throw notAZip('no end of central directory record')
}

function readCentralDirectory(
  zip: Uint8Array,
  maxEntries: number,
): {
  records: CentralRecord[]
  centralOffset: number
} {
  if (zip.length < END_RECORD_SIZE) throw notAZip('too short')
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = findEndRecord(zip, view)
  const disk = view.getUint16(end + 4, true)
  const centralDisk = view.getUint16(end + 6, true)
  const entriesOnDisk = view.getUint16(end + 8, true)
  const count = view.getUint16(end + 10, true)
  const centralSize = view.getUint32(end + 12, true)
  const centralOffset = view.getUint32(end + 16, true)
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== count)
    throw notAZip('multi-disk archive')
  if (
    count === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff ||
    (end >= 20 && view.getUint32(end - 20, true) === ZIP64_LOCATOR_SIGNATURE)
  ) {
    throw notAZip('ZIP64 is not supported')
  }
  const centralEnd = centralOffset + centralSize
  if (centralEnd > end) throw notAZip('central directory out of range')
  if (count > maxEntries) {
    throw new ZipFormatError('too-large', `${String(count)} entries, at most ${String(maxEntries)}`)
  }

  const records: CentralRecord[] = []
  let offset = centralOffset
  for (let index = 0; index < count; index++) {
    if (offset + CENTRAL_HEADER_SIZE > centralEnd) throw notAZip('central directory truncated')
    if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) throw notAZip('bad central record')
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const nameStart = offset + CENTRAL_HEADER_SIZE
    const next = nameStart + nameLength + extraLength + commentLength
    if (next > centralEnd) throw notAZip('central record out of range')
    const flags = view.getUint16(offset + 8, true)
    const nameBytes = zip.subarray(nameStart, nameStart + nameLength)
    let name: string
    try {
      name = nameDecoder.decode(nameBytes)
    } catch {
      throw unsafe('a name is not UTF-8')
    }
    records.push({
      nameBytes,
      name,
      flags,
      method: view.getUint16(offset + 10, true),
      crc32: view.getUint32(offset + 16, true),
      compressedSize: view.getUint32(offset + 20, true),
      size: view.getUint32(offset + 24, true),
      versionMadeBy: view.getUint16(offset + 4, true),
      externalAttributes: view.getUint32(offset + 38, true),
      localOffset: view.getUint32(offset + 42, true),
    })
    offset = next
  }
  if (offset !== centralEnd) throw notAZip('central directory size mismatch')
  return { records, centralOffset }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index])
}

function locateData(zip: Uint8Array, record: CentralRecord, centralOffset: number): number {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const offset = record.localOffset
  if (offset + LOCAL_HEADER_SIZE > centralOffset) throw notAZip('local header out of range')
  if (view.getUint32(offset, true) !== LOCAL_SIGNATURE) throw notAZip('bad local header')
  const flags = view.getUint16(offset + 6, true)
  const method = view.getUint16(offset + 8, true)
  const nameLength = view.getUint16(offset + 26, true)
  const extraLength = view.getUint16(offset + 28, true)
  const nameStart = offset + LOCAL_HEADER_SIZE
  const dataOffset = nameStart + nameLength + extraLength
  if (method !== record.method || (flags & FLAG_ENCRYPTED) !== (record.flags & FLAG_ENCRYPTED)) {
    throw notAZip('local header disagrees with the central directory')
  }
  if (!sameBytes(zip.subarray(nameStart, nameStart + nameLength), record.nameBytes)) {
    throw notAZip('local name disagrees with the central directory')
  }
  if (
    (flags & FLAG_DATA_DESCRIPTOR) === 0 &&
    (view.getUint32(offset + 14, true) !== record.crc32 ||
      view.getUint32(offset + 18, true) !== record.compressedSize ||
      view.getUint32(offset + 22, true) !== record.size)
  ) {
    throw notAZip('local sizes disagree with the central directory')
  }
  if (dataOffset + record.compressedSize > centralOffset) throw notAZip('entry data out of range')
  return dataOffset
}

function isSymlink(record: CentralRecord): boolean {
  const host = record.versionMadeBy >>> 8
  const mode = record.externalAttributes >>> 16
  return (host === HOST_UNIX || host === HOST_MACOS) && (mode & MODE_TYPE_MASK) === MODE_SYMLINK
}

function toEntry(record: CentralRecord, dataOffset: number): ZipEntry {
  if ((record.flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION | FLAG_MASKED_HEADERS)) !== 0) {
    throw notAZip('encrypted entries are not supported')
  }
  if (record.method !== 0 && record.method !== 8) {
    throw notAZip(`compression method ${String(record.method)} is not supported`)
  }
  if (record.compressedSize === 0xffffffff || record.size === 0xffffffff) {
    throw notAZip('ZIP64 is not supported')
  }
  if (record.method === 0 && record.compressedSize !== record.size) {
    throw notAZip('stored entry sizes disagree')
  }
  const kind = record.name.endsWith('/') ? 'dir' : 'file'
  if (kind === 'dir' && record.size !== 0) throw notAZip('folder entry with content')
  return {
    path: '',
    kind,
    method: record.method,
    crc32: record.crc32,
    compressedSize: record.compressedSize,
    size: record.size,
    dataOffset,
  }
}

function assignSafePaths(records: CentralRecord[], entries: ZipEntry[]): void {
  const claimed = new Map<string, { path: VaultPath; kind: 'file' | 'dir' }>()
  const claim = (path: VaultPath, kind: 'file' | 'dir') => {
    const key = pathKey(path)
    const previous = claimed.get(key)
    if (previous === undefined) {
      claimed.set(key, { path, kind })
      return
    }
    if (previous.path !== path) throw unsafe(`"${previous.path}" and "${path}" differ only by case`)
    if (previous.kind !== 'dir' || kind !== 'dir') throw unsafe(`"${path}" appears twice`)
  }

  records.forEach((record, index) => {
    const entry = entries[index]
    if (entry === undefined) return
    if (isSymlink(record)) throw unsafe(`"${record.name}" is a symbolic link`)
    const raw = entry.kind === 'dir' ? record.name.slice(0, -1) : record.name
    let path: VaultPath
    try {
      path = normalizePath(raw)
    } catch (error) {
      if (error instanceof VaultFsError) throw unsafe(`"${record.name}" is not a safe vault path`)
      throw error
    }
    if (path === '') throw unsafe('an entry has an empty name')
    for (let parent = dirname(path); parent !== ''; parent = dirname(parent)) claim(parent, 'dir')
    claim(path, entry.kind)
    entry.path = path
  })
}

/**
 * Reads and validates the directory of an archive without decompressing anything.
 * Throws ZipFormatError: structure problems first, then entry count, then names.
 */
export function readZipEntries(zip: Uint8Array, maxEntries: number): ZipEntry[] {
  const { records, centralOffset } = readCentralDirectory(zip, maxEntries)
  const entries = records.map((record) => toEntry(record, locateData(zip, record, centralOffset)))

  const byOffset = records
    .map((record, index) => ({
      start: record.localOffset,
      end: (entries[index]?.dataOffset ?? 0) + record.compressedSize,
    }))
    .sort((a, b) => a.start - b.start)
  for (let index = 1; index < byOffset.length; index++) {
    const previous = byOffset[index - 1]
    const current = byOffset[index]
    if (previous !== undefined && current !== undefined && current.start < previous.end) {
      throw notAZip('entries overlap')
    }
  }

  assignSafePaths(records, entries)
  return entries
}

/**
 * Decompresses one entry, handing each piece to `onChunk`, and returns its real size.
 * Throws 'too-large' as soon as the real output exceeds `maxBytes`, and 'not-a-zip' when the
 * data does not match the declared size and CRC.
 */
export function extractEntry(
  zip: Uint8Array,
  entry: ZipEntry,
  maxBytes: number,
  onChunk?: (chunk: Uint8Array) => void,
): number {
  const data = zip.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize)
  let total = 0
  let crc = 0
  const take = (chunk: Uint8Array) => {
    total += chunk.length
    if (total > maxBytes) {
      throw new ZipFormatError('too-large', `"${entry.path}" expands beyond the limit`)
    }
    // Past its declared size the entry is refused whatever its checksum (too large, or not the
    // size it says), so a lying header costs no checksum work: half the time of a bomb.
    if (total <= entry.size) crc = crc32(chunk, crc)
    onChunk?.(chunk)
  }

  if (entry.method === 0) {
    take(data)
  } else {
    const inflater = new Inflate((chunk) => {
      take(chunk)
    })
    try {
      if (data.length === 0) inflater.push(new Uint8Array(0), true)
      for (let offset = 0; offset < data.length; offset += INFLATE_SLICE) {
        inflater.push(
          data.subarray(offset, offset + INFLATE_SLICE),
          offset + INFLATE_SLICE >= data.length,
        )
      }
    } catch (error) {
      if (error instanceof ZipFormatError) throw error
      throw notAZip(`"${entry.path}" has broken compressed data`)
    }
  }

  if (total !== entry.size) throw notAZip(`"${entry.path}" does not have its declared size`)
  if (crc !== entry.crc32) throw notAZip(`"${entry.path}" fails its checksum`)
  return total
}

/** Decompresses an entry whose declared size the caller has already bounded. */
export function extractBytes(zip: Uint8Array, entry: ZipEntry): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(entry.size)
  let offset = 0
  extractEntry(zip, entry, entry.size, (chunk) => {
    bytes.set(chunk, offset)
    offset += chunk.length
  })
  return bytes
}

const encoder = new TextEncoder()
const MIN_DOS_TIME = new Date(1980, 0, 1).getTime()
const MAX_DOS_TIME = new Date(2107, 11, 31, 23, 59, 58).getTime()

function dosDateTime(mtime: number): { time: number; date: number } {
  const date = new Date(Math.min(Math.max(mtime, MIN_DOS_TIME), MAX_DOS_TIME))
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

/** Writes a plain ZIP: UTF-8 names, DEFLATE unless storing is smaller, Unix permissions 0644. */
export function writeZip(files: readonly ZipInput[]): Uint8Array<ArrayBuffer> {
  if (files.length >= 0xffff)
    throw new ZipFormatError('too-large', 'too many files for one archive')
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.path)
    const deflated = deflateSync(file.bytes, { level: 6 })
    const method = deflated.length < file.bytes.length ? 8 : 0
    const stored = method === 8 ? deflated : file.bytes
    const crc = crc32(file.bytes)
    const { time, date } = dosDateTime(file.mtime)

    const local = new Uint8Array(LOCAL_HEADER_SIZE + name.length)
    const localView = new DataView(local.buffer)
    localView.setUint32(0, LOCAL_SIGNATURE, true)
    localView.setUint16(4, 20, true)
    localView.setUint16(6, FLAG_UTF8, true)
    localView.setUint16(8, method, true)
    localView.setUint16(10, time, true)
    localView.setUint16(12, date, true)
    localView.setUint32(14, crc, true)
    localView.setUint32(18, stored.length, true)
    localView.setUint32(22, file.bytes.length, true)
    localView.setUint16(26, name.length, true)
    local.set(name, LOCAL_HEADER_SIZE)

    const record = new Uint8Array(CENTRAL_HEADER_SIZE + name.length)
    const recordView = new DataView(record.buffer)
    recordView.setUint32(0, CENTRAL_SIGNATURE, true)
    recordView.setUint16(4, (HOST_UNIX << 8) | 20, true)
    recordView.setUint16(6, 20, true)
    recordView.setUint16(8, FLAG_UTF8, true)
    recordView.setUint16(10, method, true)
    recordView.setUint16(12, time, true)
    recordView.setUint16(14, date, true)
    recordView.setUint32(16, crc, true)
    recordView.setUint32(20, stored.length, true)
    recordView.setUint32(24, file.bytes.length, true)
    recordView.setUint16(28, name.length, true)
    recordView.setUint32(38, (MODE_REGULAR_FILE << 16) >>> 0, true)
    recordView.setUint32(42, offset, true)
    record.set(name, CENTRAL_HEADER_SIZE)

    parts.push(local, stored)
    central.push(record)
    offset += local.length + stored.length
  }

  const centralSize = central.reduce((total, record) => total + record.length, 0)
  if (offset + centralSize > 0xffffffff) {
    throw new ZipFormatError('too-large', 'the archive would exceed 4 GiB')
  }
  const end = new Uint8Array(END_RECORD_SIZE)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, END_SIGNATURE, true)
  endView.setUint16(8, files.length, true)
  endView.setUint16(10, files.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, offset, true)

  const out = new Uint8Array(offset + centralSize + END_RECORD_SIZE)
  let position = 0
  for (const part of [...parts, ...central, end]) {
    out.set(part, position)
    position += part.length
  }
  return out
}
