import type { LocalStore } from '@/platform/types'
import { isDeviceId } from '@/vault'

// This device's id in the event log: the name of its folder under .studydom/log. Made once and
// kept in the device's own store, never in the vault, so each browser (each desktop install) writes
// its own log files and no file ever has two writers on different machines.

export const DEVICE_ID_KEY = 'device-id'

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

/** 'web-' and 12 random characters (60 bits): a valid device id, unlikely to repeat. */
export function newDeviceId(
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes),
): string {
  const bytes = random(new Uint8Array(12))
  let id = 'web-'
  for (const byte of bytes) id += ALPHABET[byte % ALPHABET.length] ?? '0'
  return id
}

/**
 * The device id kept in `store`, created on first use. A value that is not a device id (written
 * by something else) is replaced. Two pages creating it at the same instant may each keep their
 * own id for that session; both are valid, and each writes only to its own log folder.
 */
export async function deviceId(
  store: LocalStore,
  make: () => string = newDeviceId,
): Promise<string> {
  const stored = await store.get<unknown>(DEVICE_ID_KEY)
  if (typeof stored === 'string' && isDeviceId(stored)) return stored
  const id = make()
  await store.set(DEVICE_ID_KEY, id)
  return id
}
