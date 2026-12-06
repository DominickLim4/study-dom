import { VaultFsError } from '@/platform/types'

/**
 * Refuses anything but a plain file name right inside a folder: no separators, no '.' or '..',
 * no control characters. What a BackupFolder is asked to touch can never reach past the folder.
 */
export function assertPlainFileName(name: string): void {
  // eslint-disable-next-line no-control-regex
  if (name === '' || name === '.' || name === '..' || /[/\\\u0000-\u001f\u007f]/u.test(name)) {
    throw new VaultFsError('invalid-path', undefined, { detail: 'not a plain file name' })
  }
}
