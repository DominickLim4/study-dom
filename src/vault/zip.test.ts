import { Zip, ZipDeflate, inflateSync, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildZip, deflatedZeros, type RawEntry } from './testing/raw-zip'
import {
  ZipFormatError,
  crc32,
  extractEntry,
  readZipEntries,
  writeZip,
  type ZipEntry,
  type ZipProblem,
} from './zip'

const encoder = new TextEncoder()
const unlimited = Number.MAX_SAFE_INTEGER

function problemOf(action: () => unknown): ZipProblem | 'none' | 'other' {
  try {
    action()
    return 'none'
  } catch (error) {
    return error instanceof ZipFormatError ? error.problem : 'other'
  }
}

function extractAll(zip: Uint8Array, maxBytes = unlimited): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>()
  let budget = maxBytes
  for (const entry of readZipEntries(zip, 1000)) {
    if (entry.kind === 'dir') continue
    const chunks: Uint8Array[] = []
    budget -= extractEntry(zip, entry, budget, (chunk) => chunks.push(chunk.slice()))
    const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    files.set(entry.path, bytes)
  }
  return files
}

function readAll(zip: Uint8Array, maxBytes = unlimited): () => Map<string, Uint8Array> {
  return () => extractAll(zip, maxBytes)
}

const sample = [
  {
    path: 'notes/grafos.md',
    bytes: encoder.encode('# Grafos\n'.repeat(50)),
    mtime: Date.UTC(2026, 11, 1),
  },
  {
    path: 'notes/Árvore ação.md',
    bytes: encoder.encode('acentuação'),
    mtime: Date.UTC(2026, 10, 2),
  },
  {
    path: 'attachments/noise.bin',
    bytes: Uint8Array.from({ length: 4096 }, (_, i) => (i * 2654435761) >>> 24),
    mtime: 0,
  },
  { path: 'empty.md', bytes: new Uint8Array(0), mtime: Date.UTC(2026, 0, 1) },
]

describe('crc32', () => {
  it('matches the standard check value and works incrementally', () => {
    const data = encoder.encode('123456789')
    expect(crc32(data)).toBe(0xcbf43926)
    expect(crc32(data.subarray(4), crc32(data.subarray(0, 4)))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array(0))).toBe(0)
  })
})

describe('writeZip and readZipEntries', () => {
  it('round-trips files, including non-ASCII names, empty and incompressible files', () => {
    const zip = writeZip(sample)

    const files = extractAll(zip)
    expect([...files.keys()]).toEqual(sample.map((file) => file.path))
    for (const file of sample) expect(files.get(file.path)).toEqual(file.bytes)
  })

  it('writes archives that an independent reader understands', () => {
    const files = unzipSync(writeZip(sample))

    expect(Object.keys(files)).toEqual(sample.map((file) => file.path))
    for (const file of sample) expect(files[file.path]).toEqual(file.bytes)
  })

  it('reads archives from an independent writer, with and without data descriptors', () => {
    const fromFflate = zipSync({
      'notes/a.md': strToU8('a'),
      'notes/ação.md': [strToU8('b'.repeat(500)), { level: 9 }],
      'raw.bin': [Uint8Array.of(1, 2, 3), { level: 0 }],
    })
    expect(Object.fromEntries(extractAll(fromFflate))).toEqual({
      'notes/a.md': strToU8('a'),
      'notes/ação.md': strToU8('b'.repeat(500)),
      'raw.bin': Uint8Array.of(1, 2, 3),
    })

    const parts: Uint8Array[] = []
    const streaming = new Zip((error, chunk) => {
      if (error) throw error
      parts.push(chunk)
    })
    const entry = new ZipDeflate('streamed.md', { level: 6 })
    streaming.add(entry)
    entry.push(strToU8('streamed '.repeat(100)), true)
    streaming.end()
    const streamed = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let offset = 0
    for (const part of parts) {
      streamed.set(part, offset)
      offset += part.length
    }
    expect(extractAll(streamed).get('streamed.md')).toEqual(strToU8('streamed '.repeat(100)))
  })

  it('reports folder entries as folders', () => {
    const zip = buildZip([
      { name: 'notes/', method: 0 },
      { name: 'notes/a.md', data: strToU8('a') },
    ])

    expect(readZipEntries(zip, 10).map((entry: ZipEntry) => [entry.path, entry.kind])).toEqual([
      ['notes', 'dir'],
      ['notes/a.md', 'file'],
    ])
  })

  it('writes an empty archive that reads back as empty', () => {
    expect(readZipEntries(writeZip([]), 10)).toEqual([])
  })

  it('clamps timestamps that ZIP cannot represent', () => {
    const zip = writeZip([{ path: 'old.md', bytes: strToU8('x'), mtime: Date.UTC(1970, 0, 1) }])

    expect(extractAll(zip).get('old.md')).toEqual(strToU8('x'))
  })
})

describe('structural problems', () => {
  const valid = writeZip(sample)

  it.each([
    ['empty input', new Uint8Array(0)],
    ['a few bytes', Uint8Array.of(0x50, 0x4b, 0x05, 0x06)],
    [
      'a PNG header',
      Uint8Array.of(
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...new Array<number>(40).fill(0),
      ),
    ],
    ['plain text', encoder.encode('this is not an archive at all, just some words. '.repeat(3))],
    ['trailing bytes after the end record', Uint8Array.of(...valid, 0, 0, 0)],
  ])('rejects %s as not-a-zip', (_label, bytes) => {
    expect(problemOf(readAll(bytes))).toBe('not-a-zip')
  })

  it('rejects every truncation of a valid archive as not-a-zip', () => {
    for (let length = 0; length < valid.length; length += 37) {
      expect(problemOf(readAll(valid.subarray(0, length))), `length ${String(length)}`).toBe(
        'not-a-zip',
      )
    }
  })

  it.each<[string, RawEntry[]]>([
    ['an encrypted entry', [{ name: 'a.md', data: strToU8('a'), flags: 0x0801 }]],
    ['an unknown compression method', [{ name: 'a.md', data: strToU8('a'), method: 12 }]],
    ['a CRC that does not match', [{ name: 'a.md', data: strToU8('abc'), crc: 0x12345678 }]],
    [
      'a declared size larger than the data',
      [{ name: 'a.md', data: strToU8('abc'), declaredSize: 10 }],
    ],
    [
      'a declared size smaller than the data',
      [{ name: 'a.md', data: strToU8('abcdef'), declaredSize: 2 }],
    ],
    [
      'a stored entry whose sizes disagree',
      [{ name: 'a.md', data: strToU8('abc'), method: 0, declaredSize: 2 }],
    ],
    [
      'a broken DEFLATE stream',
      [{ name: 'a.md', data: strToU8('abc'), stored: Uint8Array.of(0xff, 0xff, 0xff) }],
    ],
    [
      'a truncated DEFLATE stream',
      [{ name: 'a.md', data: strToU8('abc'.repeat(99)), stored: deflatedZeros(9).subarray(0, 2) }],
    ],
    [
      'a local name that differs from the central one',
      [{ name: 'a.md', localName: 'b.md', data: strToU8('a') }],
    ],
    ['a folder entry with content', [{ name: 'notes/', data: strToU8('a'), method: 0 }]],
  ])('rejects %s as not-a-zip', (_label, entries) => {
    expect(problemOf(readAll(buildZip(entries)))).toBe('not-a-zip')
  })

  it('rejects entries that share their compressed data', () => {
    const single = buildZip([{ name: 'a.md', data: strToU8('aaaa') }])
    const view = new DataView(single.buffer)
    const eocd = single.length - 22
    const centralOffset = view.getUint32(eocd + 16, true)
    const central = single.slice(centralOffset, eocd)
    const twice = new Uint8Array(centralOffset + central.length * 2 + 22)
    twice.set(single.subarray(0, centralOffset))
    twice.set(central, centralOffset)
    // A second central record pointing at the same local header: the data would be counted twice.
    twice.set(central, centralOffset + central.length)
    twice.set(single.subarray(eocd), centralOffset + central.length * 2)
    const end = new DataView(twice.buffer, centralOffset + central.length * 2)
    end.setUint16(8, 2, true)
    end.setUint16(10, 2, true)
    end.setUint32(12, central.length * 2, true)

    expect(problemOf(readAll(twice))).toBe('not-a-zip')
  })

  it('rejects ZIP64 and multi-disk archives', () => {
    const zip64 = writeZip(sample)
    new DataView(zip64.buffer).setUint16(zip64.length - 22 + 10, 0xffff, true)
    expect(problemOf(readAll(zip64))).toBe('not-a-zip')

    const multiDisk = writeZip(sample)
    new DataView(multiDisk.buffer).setUint16(multiDisk.length - 22 + 4, 1, true)
    expect(problemOf(readAll(multiDisk))).toBe('not-a-zip')
  })

  it('only ever fails with a ZipFormatError on corrupted input', () => {
    let seed = 0x2f6b1c3d
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const outcomes = new Set<string>()
    for (let round = 0; round < 400; round++) {
      const mutated = valid.slice()
      const flips = 1 + Math.floor(random() * 4)
      for (let i = 0; i < flips; i++) {
        mutated[Math.floor(random() * mutated.length)] = Math.floor(random() * 256)
      }
      const outcome = problemOf(readAll(mutated))
      outcomes.add(outcome)
      expect(outcome, `round ${String(round)}`).not.toBe('other')
    }
    expect(outcomes.has('not-a-zip')).toBe(true)
  })
})

describe('size limits', () => {
  it('refuses more entries than allowed', () => {
    const zip = writeZip(sample)

    expect(problemOf(() => readZipEntries(zip, sample.length - 1))).toBe('too-large')
    expect(readZipEntries(zip, sample.length)).toHaveLength(sample.length)
  })

  it('counts the real decompressed size against the limit', () => {
    const zip = buildZip([{ name: 'a.md', data: new Uint8Array(1000) }])

    expect(problemOf(readAll(zip, 999))).toBe('too-large')
    expect(problemOf(readAll(zip, 1000))).toBe('none')
  })

  it('counts the real size even when the header claims a tiny one', () => {
    const lying = buildZip([
      {
        name: 'bomb.bin',
        stored: deflatedZeros(50_000),
        declaredSize: 10,
        crc: crc32(new Uint8Array(10)),
      },
    ])

    expect(problemOf(readAll(lying, 40_000))).toBe('too-large')
    expect(problemOf(readAll(lying, 60_000))).toBe('not-a-zip')
  })

  it('builds DEFLATE streams of zeros that inflate to the requested size', () => {
    for (const count of [1, 2, 257, 258, 259, 258 * 3 + 5, 10_000]) {
      expect(inflateSync(deflatedZeros(count))).toEqual(new Uint8Array(count))
    }
  })
})

describe('unsafe names', () => {
  it.each([
    '../evil.md',
    'notes/../../evil.md',
    '/etc/passwd',
    'C:/Windows/evil.md',
    'C:\\Windows\\evil.md',
    'notes\\evil.md',
    'CON.md',
    'notes/aux/a.md',
    'trailing.',
    'swap.md.crswap',
    '',
    'a//b.md',
  ])('rejects %j as unsafe-path', (name) => {
    expect(problemOf(readAll(buildZip([{ name, data: strToU8('x') }])))).toBe('unsafe-path')
  })

  it('rejects a folder entry named after the root', () => {
    expect(problemOf(readAll(buildZip([{ name: '/', method: 0 }])))).toBe('unsafe-path')
  })

  it('rejects a name that is not UTF-8', () => {
    const zip = buildZip([
      { name: Uint8Array.of(0x61, 0xff, 0x2e, 0x6d, 0x64), data: strToU8('x') },
    ])

    expect(problemOf(readAll(zip))).toBe('unsafe-path')
  })

  it('rejects symbolic links', () => {
    const zip = buildZip([
      { name: 'link', data: strToU8('/etc/passwd'), externalAttributes: (0o120777 << 16) >>> 0 },
    ])

    expect(problemOf(readAll(zip))).toBe('unsafe-path')
  })

  it.each<[string, RawEntry[]]>([
    [
      'exact duplicates',
      [
        { name: 'a.md', data: strToU8('1') },
        { name: 'a.md', data: strToU8('2') },
      ],
    ],
    ['names that differ only by case', [{ name: 'Nota.md' }, { name: 'nota.md' }]],
    [
      'names that differ only by Unicode form',
      [{ name: '\u00c1rvore.md' }, { name: 'A\u0301rvore.md' }],
    ],
    ['folders that differ only by case', [{ name: 'Notas/a.md' }, { name: 'notas/b.md' }]],
    ['a file where a folder is needed', [{ name: 'notes' }, { name: 'notes/a.md' }]],
    [
      'a folder entry over a file',
      [
        { name: 'notes', data: strToU8('x') },
        { name: 'notes/', method: 0 },
      ],
    ],
  ])('rejects %s as unsafe-path', (_label, entries) => {
    expect(problemOf(readAll(buildZip(entries)))).toBe('unsafe-path')
  })

  it('accepts a folder entry next to the files inside it', () => {
    const zip = buildZip([
      { name: 'notes/', method: 0 },
      { name: 'notes/a.md' },
      { name: 'notes/', method: 0 },
    ])

    expect(problemOf(readAll(zip))).toBe('none')
  })

  it('normalizes names to NFC', () => {
    const zip = buildZip([{ name: 'A\u0301rvore.md', data: strToU8('x') }])

    expect(readZipEntries(zip, 10).map((entry) => entry.path)).toEqual(['\u00c1rvore.md'])
  })
})
