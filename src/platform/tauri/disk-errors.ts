import type { DesktopSystem } from '@/platform/types'
import { DiskError, type DiskErrorCode } from './disk'

// The system's error numbers, as Rust reports them inside the plugin's messages: "(os error 2)".
// Each system numbers them its own way.

const windowsCodes: Record<number, DiskErrorCode> = {
  2: 'not-found',
  3: 'not-found',
  267: 'not-found',
  80: 'exists',
  183: 'exists',
  145: 'exists',
  5: 'denied',
  32: 'busy',
  33: 'busy',
  39: 'no-space',
  112: 'no-space',
}

/**
 * macOS (errno): ENOENT, ENOTDIR, EEXIST, ENOTEMPTY, EACCES, EPERM, EBUSY, ENOSPC, EDQUOT, ENOTSUP,
 * EOPNOTSUPP.
 */
const macosCodes: Record<number, DiskErrorCode> = {
  2: 'not-found',
  20: 'not-found',
  17: 'exists',
  66: 'exists',
  13: 'denied',
  1: 'denied',
  16: 'busy',
  28: 'no-space',
  69: 'no-space',
  45: 'unsupported',
  102: 'unsupported',
}

const codesOf: Record<DesktopSystem, Record<number, DiskErrorCode>> = {
  windows: windowsCodes,
  macos: macosCodes,
}

/** The plugin's errors are text; the system's number in it, or the scope's refusal, says what. */
export function diskErrorFromMessage(error: unknown, system: DesktopSystem): DiskError {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  if (/forbidden path/iu.test(message)) return new DiskError('denied', message, { cause: error })
  const number = /\(os error (\d+)\)/u.exec(message)?.[1]
  const code = number === undefined ? 'other' : (codesOf[system][Number(number)] ?? 'other')
  return new DiskError(code, message || 'the file system refused', { cause: error })
}
