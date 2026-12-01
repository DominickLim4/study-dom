import { VaultFsError, type VaultPath } from '@/platform/types'

function errorName(error: unknown): string {
  return error instanceof Error || error instanceof DOMException ? error.name : ''
}

/**
 * A read that found the file changed under it. Reads hold the path locks, so only a writer that
 * ignores them (none in the app) can cause this; the file was there, so it is not 'not-found'.
 */
export function changedWhileReading(path: VaultPath, cause?: unknown): VaultFsError {
  return new VaultFsError('io', path, { detail: 'the file changed while being read', cause })
}

export function isMissingError(error: unknown): boolean {
  const name = errorName(error)
  return name === 'NotFoundError' || name === 'TypeMismatchError'
}

/**
 * Translates a browser storage error. `intent` decides what an entry of the wrong kind means:
 * nothing to read ('not-found') or something in the way ('exists').
 */
export function toVaultFsError(
  error: unknown,
  path: VaultPath | undefined,
  intent: 'read' | 'write',
): VaultFsError {
  if (error instanceof VaultFsError) return error
  const options = { cause: error }
  switch (errorName(error)) {
    case 'NotFoundError':
      return new VaultFsError('not-found', path, options)
    case 'TypeMismatchError':
      return new VaultFsError(intent === 'read' ? 'not-found' : 'exists', path, options)
    case 'QuotaExceededError':
      return new VaultFsError('quota', path, options)
    case 'SecurityError':
    case 'NotAllowedError':
      return new VaultFsError('unavailable', path, options)
    default:
      return new VaultFsError('io', path, options)
  }
}

/**
 * Chromium sometimes reports a full quota as an aborted write ("Failed to write data to data
 * pipe") instead of QuotaExceededError: a failed write that could not have fit means a full quota.
 */
export function explainWriteFailure(
  error: unknown,
  path: VaultPath,
  bytesNeeded: number,
  estimate: { usage?: number; quota?: number } | undefined,
): VaultFsError {
  const translated = toVaultFsError(error, path, 'write')
  if (translated.code !== 'io' || estimate?.usage === undefined || estimate.quota === undefined) {
    return translated
  }
  return estimate.quota - estimate.usage < bytesNeeded
    ? new VaultFsError('quota', path, { cause: error })
    : translated
}

/** Failures to reach the storage itself: the vault cannot be used at all. */
export function toUnavailable(error: unknown): VaultFsError {
  if (error instanceof VaultFsError) return error
  if (errorName(error) === 'QuotaExceededError')
    return new VaultFsError('quota', undefined, { cause: error })
  return new VaultFsError('unavailable', undefined, {
    detail: 'the browser does not give this page file storage',
    cause: error,
  })
}
