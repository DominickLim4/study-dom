import { DiskError, type DiskErrorCode } from './disk'

// Windows system error numbers, as Rust reports them inside the plugin's messages: "(os error 2)".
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

/** The plugin's errors are text; the system's number in it, or the scope's refusal, says what. */
export function diskErrorFromMessage(error: unknown): DiskError {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  if (/forbidden path/iu.test(message)) return new DiskError('denied', message, { cause: error })
  const number = /\(os error (\d+)\)/u.exec(message)?.[1]
  const code = number === undefined ? 'other' : (windowsCodes[Number(number)] ?? 'other')
  return new DiskError(code, message || 'the file system refused', { cause: error })
}
