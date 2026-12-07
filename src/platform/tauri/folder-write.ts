import { VaultFsError, type Stat, type VaultPath } from '@/platform/types'
import { isDiskError, type Disk } from './disk'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Waits between tries while another program (antivirus, indexer, the Drive) holds the file. */
const BUSY_DELAYS = [10, 25, 50, 100, 200, 400]
/** Tries to give a rewrite a newer time than the version it replaces. */
const NEWER_ATTEMPTS = 60
/** A time this far ahead of the clock came from elsewhere; waiting for it is not an option. */
const FUTURE_SLACK_MS = 1000

/** Moves `from` onto `to`, trying again while the system says the file is in use. */
export async function renameRetrying(disk: Disk, from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await disk.rename(from, to)
      return
    } catch (error) {
      const delay = BUSY_DELAYS[attempt]
      const retriable = isDiskError(error, 'busy') || isDiskError(error, 'denied')
      if (!retriable || delay === undefined) throw error
      await sleep(delay)
    }
  }
}

export interface Replacement {
  /** The vault path, for errors. */
  path: VaultPath
  /** The folder of the target, which exists. */
  dirSys: string
  targetSys: string
  bytes: Uint8Array
  /** The version being replaced, or null when the file is new. */
  before: Stat | null
  /** Refuse ('changed' or 'exists') if the target is no longer `before` right before the swap. */
  expectUnchanged: boolean
  now: () => number
}

function isNewer(written: Stat, before: Stat, now: number): boolean {
  // Synced from a computer whose clock runs ahead: any other stat will do.
  if (before.mtime > now + FUTURE_SLACK_MS) {
    return written.size !== before.size || written.mtime !== before.mtime
  }
  return written.mtime > before.mtime
}

async function fileStat(disk: Disk, path: string): Promise<Stat | null> {
  const stat = await disk.lstat(path)
  return stat?.kind === 'file' ? { size: stat.size, mtime: stat.mtime } : null
}

function randomName(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Writes the new content to a temporary file beside the target, then moves it over the target in
 * one step: a failure or a crash leaves the old content whole, and a reader gets one version or
 * the other, never a mix. The temporary name ends in '.crswap', which the vault never lists.
 *
 * Every rewrite gets a newer modification time than the version it replaces, so a stat once seen
 * never comes back and a conditional write cannot mistake a new version for the old one: if the
 * clock has not moved past the old time yet, the temporary file is written again a moment later.
 */
export async function replaceFile(disk: Disk, job: Replacement): Promise<Stat> {
  const { before } = job
  const temp = `${job.dirSys}${disk.separator}.${randomName()}.crswap`
  try {
    await disk.writeFile(temp, job.bytes)
    let written = await fileStat(disk, temp)
    for (let attempt = 0; before !== null && written !== null; attempt++) {
      if (isNewer(written, before, job.now())) break
      if (attempt === NEWER_ATTEMPTS) {
        throw new VaultFsError('io', job.path, { detail: 'the clock did not move forward' })
      }
      await sleep(Math.min(50, Math.max(1, before.mtime + 1 - job.now())))
      await disk.writeFile(temp, job.bytes)
      written = await fileStat(disk, temp)
    }
    if (written?.size !== job.bytes.length) {
      throw new VaultFsError('io', job.path, {
        detail: 'the temporary file was not written whole',
      })
    }
    if (job.expectUnchanged) {
      const current = await fileStat(disk, job.targetSys)
      if (before === null && (await disk.lstat(job.targetSys)) !== null) {
        throw new VaultFsError('exists', job.path)
      }
      if (before !== null && (current?.size !== before.size || current.mtime !== before.mtime)) {
        throw new VaultFsError('changed', job.path)
      }
    }
    await renameRetrying(disk, temp, job.targetSys)
  } catch (error) {
    await disk.remove(temp, { recursive: false }).catch(() => undefined)
    throw error
  }
  const after = await fileStat(disk, job.targetSys)
  if (after === null) throw new VaultFsError('io', job.path, { detail: 'the file vanished' })
  return after
}
