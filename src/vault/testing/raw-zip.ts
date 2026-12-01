import { deflateSync } from 'fflate'
import { crc32 } from '@/vault/zip'

/** One entry of a hand-built ZIP. Every header field can be overridden to build hostile archives. */
export interface RawEntry {
  name: string | Uint8Array
  data?: Uint8Array
  method?: number
  /** Bytes stored in the archive; defaults to `data`, deflated when method is 8. */
  stored?: Uint8Array
  /** Uncompressed size written in both headers; defaults to the real size. */
  declaredSize?: number
  crc?: number
  flags?: number
  versionMadeBy?: number
  externalAttributes?: number
  localName?: string
}

const encoder = new TextEncoder()

class ByteWriter {
  private readonly parts: Uint8Array[] = []
  length = 0

  u16(value: number): this {
    return this.bytes(Uint8Array.of(value & 0xff, (value >>> 8) & 0xff))
  }

  u32(value: number): this {
    return this.bytes(
      Uint8Array.of(
        value & 0xff,
        (value >>> 8) & 0xff,
        (value >>> 16) & 0xff,
        (value >>> 24) & 0xff,
      ),
    )
  }

  bytes(bytes: Uint8Array): this {
    this.parts.push(bytes)
    this.length += bytes.length
    return this
  }

  concat(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(this.length)
    let offset = 0
    for (const part of this.parts) {
      out.set(part, offset)
      offset += part.length
    }
    return out
  }
}

function nameBytes(name: string | Uint8Array): Uint8Array {
  return typeof name === 'string' ? encoder.encode(name) : name
}

/** Builds a ZIP byte for byte, independently of the production writer. */
export function buildZip(entries: RawEntry[]): Uint8Array<ArrayBuffer> {
  const out = new ByteWriter()
  const central = new ByteWriter()
  for (const entry of entries) {
    const data = entry.data ?? new Uint8Array(0)
    const method = entry.method ?? 8
    const stored = entry.stored ?? (method === 8 ? deflateSync(data) : data)
    const name = nameBytes(entry.name)
    const localName = entry.localName === undefined ? name : nameBytes(entry.localName)
    const crc = entry.crc ?? crc32(data)
    const size = entry.declaredSize ?? data.length
    const flags = entry.flags ?? 0x0800
    const offset = out.length
    out.u32(0x04034b50).u16(20).u16(flags).u16(method).u16(0).u16(0x5b81)
    out.u32(crc).u32(stored.length).u32(size).u16(localName.length).u16(0)
    out.bytes(localName).bytes(stored)
    central
      .u32(0x02014b50)
      .u16(entry.versionMadeBy ?? (3 << 8) | 20)
      .u16(20)
      .u16(flags)
    central.u16(method).u16(0).u16(0x5b81).u32(crc).u32(stored.length).u32(size)
    central.u16(name.length).u16(0).u16(0).u16(0).u16(0)
    central
      .u32(entry.externalAttributes ?? (0o100644 << 16) >>> 0)
      .u32(offset)
      .bytes(name)
  }
  const centralOffset = out.length
  const centralBytes = central.concat()
  out.bytes(centralBytes)
  out.u32(0x06054b50).u16(0).u16(0).u16(entries.length).u16(entries.length)
  out.u32(centralBytes.length).u32(centralOffset).u16(0)
  return out.concat()
}

/**
 * A raw DEFLATE stream that expands to `count` zero bytes (count >= 1), built directly from
 * fixed-Huffman codes so that a stream for gigabytes is produced in milliseconds.
 */
export function deflatedZeros(count: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.ceil(((count / 258) * 13 + 3 + 8 * 258 + 7) / 8) + 8)
  let length = 0
  let bitBuffer = 0
  let bitCount = 0
  const pushBits = (value: number, bits: number) => {
    bitBuffer |= value << bitCount
    bitCount += bits
    while (bitCount >= 8) {
      out[length++] = bitBuffer & 0xff
      bitBuffer >>>= 8
      bitCount -= 8
    }
  }
  // Huffman codes are sent most significant bit first, everything else least significant first.
  const pushCode = (code: number, bits: number) => {
    let reversed = 0
    for (let i = 0; i < bits; i++) reversed |= ((code >>> i) & 1) << (bits - 1 - i)
    pushBits(reversed, bits)
  }
  pushBits(1, 1)
  pushBits(1, 2)
  pushCode(0x30, 8)
  let remaining = count - 1
  while (remaining >= 258) {
    pushCode(0xc5, 8)
    pushCode(0, 5)
    remaining -= 258
  }
  for (; remaining > 0; remaining--) pushCode(0x30, 8)
  pushCode(0, 7)
  if (bitCount > 0) out[length++] = bitBuffer & 0xff
  return out.slice(0, length)
}
