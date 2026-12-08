import { VaultFsError, type Stat, type VaultPath } from '@/platform/types'
import { isDiskError, type Disk } from './disk'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Waits between tries while another program (antivirus, indexer, the Drive) holds the file. */
const BUSY_DELAYS = [10, 25, 50, 100, 200, 400]
/**
 * Tries to give a rewrite a newer time than the version it replaces. With the wait below, about
 * three seconds: more than the two-second step of FAT32 (a pen drive).
 */
const NEWER_ATTEMPTS = 60
/** The wait between those tries once the clock is past the old time and the disk's time is not. */
const COARSE_DISK_WAIT_MS = 50
/** A time this far ahead of the clock came from elsewhere; waiting for it is not an option. */
const FUTURE_SLACK_MS = 1000

/** Runs a move, trying again while the system says the file is in use. */
export async function whileBusy(move: () => Promise<void>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await move()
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

/** The name of a write's temporary file: a dot, 12 hexadecimal digits, '.crswap'. */
const TEMPORARY_NAME = /^\.[0-9a-f]{12}\.crswap$/u

export function isTemporaryName(name: string): boolean {
  return TEMPORARY_NAME.test(name)
}

function temporaryName(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return `.${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}.crswap`
}

export interface Replaced {
  /** The stat of the content the app wrote. */
  stat: Stat
  /**
   * Whether the target still had that stat right after the swap. When it did not, another
   * program wrote in the moment between: that version is not the app's own, and a conditional
   * write on `stat` is refused, as it must be.
   */
  landed: boolean
}

/**
 * Writes the new content to a temporary file beside the target, then moves it over the target in
 * one step: a failure or a crash leaves the old content whole, and a reader gets one version or
 * the other, never a mix. The temporary name ends in '.crswap', which the vault never lists.
 *
 * Every rewrite gets a newer modification time than the version it replaces, so a stat once seen
 * never comes back and a conditional write cannot mistake a new version for the old one: if the
 * clock has not moved past the old time yet, the temporary file is written again a moment later.
 *
 * A conditional write checks the target right before each try of the swap. A new file (`before`
 * null) is moved by a move that never replaces, so a file another program creates meanwhile is
 * kept. A rewrite replaces the target: what is left between the check and the swap is that one
 * step, the time of one call to the system.
 */
export async function replaceFile(disk: Disk, job: Replacement): Promise<Replaced> {
  const { before } = job
  const temp = `${job.dirSys}${disk.separator}${temporaryName()}`
  let written: Stat | null
  try {
    await disk.writeFile(temp, job.bytes)
    written = await fileStat(disk, temp)
    for (let attempt = 0; before !== null && written !== null; attempt++) {
      if (isNewer(written, before, job.now())) break
      if (attempt === NEWER_ATTEMPTS) {
        throw new VaultFsError('io', job.path, { detail: 'the clock did not move forward' })
      }
      // The clock not yet past the old time: wait for it. Already past it: the disk keeps times
      // in coarser steps than the clock (FAT32: two seconds), and only waiting moves its time.
      const clockBehind = before.mtime + 1 - job.now()
      await sleep(
        clockBehind > 0 ? Math.min(COARSE_DISK_WAIT_MS, clockBehind) : COARSE_DISK_WAIT_MS,
      )
      await disk.writeFile(temp, job.bytes)
      written = await fileStat(disk, temp)
    }
    if (written?.size !== job.bytes.length) {
      throw new VaultFsError('io', job.path, {
        detail: 'the temporary file was not written whole',
      })
    }
    const creating = job.expectUnchanged && before === null
    await whileBusy(async () => {
      if (job.expectUnchanged && before !== null) {
        const current = await fileStat(disk, job.targetSys)
        if (current?.size !== before.size || current.mtime !== before.mtime) {
          throw new VaultFsError('changed', job.path)
        }
      }
      await (creating ? disk.move(temp, job.targetSys) : disk.rename(temp, job.targetSys))
    })
  } catch (error) {
    await disk.remove(temp, { recursive: false }).catch(() => undefined)
    if (isDiskError(error, 'exists')) throw new VaultFsError('exists', job.path, { cause: error })
    throw error
  }
  const after = await fileStat(disk, job.targetSys)
  return { stat: written, landed: after?.size === written.size && after.mtime === written.mtime }
}
