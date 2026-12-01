import { VaultFsError, type VaultPath } from '@/platform/types'

const encoder = new TextEncoder()
// ignoreBOM keeps a byte order mark in the string, so reading and writing back preserves every byte.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

export function encodeData(data: string | Uint8Array): Uint8Array<ArrayBuffer> {
  return typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data)
}

export function decodeText(bytes: Uint8Array, path: VaultPath): string {
  try {
    return decoder.decode(bytes)
  } catch (error) {
    throw new VaultFsError('io', path, { detail: 'the file is not UTF-8 text', cause: error })
  }
}
