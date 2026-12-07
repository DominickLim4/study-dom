import { VaultFsError, type VaultPath } from '@/platform/types'
import { pathKey } from '@/vault/paths'
import type { Disk, DiskKind } from './disk'

export function childPath(dir: VaultPath, name: string): VaultPath {
  return dir === '' ? name : `${dir}/${name}`
}

/** Where a vault path stands on disk, found by listing each folder on the way. */
export interface Resolved {
  /** System path of the deepest existing folder on the way, and its vault path. */
  dirSys: string
  dirPath: VaultPath
  /** Folder names (vault spelling) still to create below `dirSys` before the parent exists. */
  missing: string[]
  /** The final name in vault spelling (NFC). */
  name: string
  /** What is at the path now, under the spelling the disk keeps. */
  existing: { stored: string; kind: DiskKind } | undefined
}

/**
 * Finds vault paths in a folder by their exact NFC spelling. Plain lookups cannot do this:
 * Windows resolves names without case, and a vault synced from a Mac may keep names in NFD. Links
 * are never followed: a link is something in the way, never a folder to go into.
 */
export class FolderResolver {
  constructor(
    private readonly disk: Disk,
    private readonly rootSys: string,
  ) {}

  join(dirSys: string, ...names: string[]): string {
    return [dirSys, ...names].join(this.disk.separator)
  }

  async resolve(
    path: VaultPath,
    purpose: 'create' | 'existing',
    movingFrom?: VaultPath,
  ): Promise<Resolved> {
    const segments = path.split('/')
    const name = segments.pop() ?? ''
    let dirSys = this.rootSys
    let dirPath = ''
    for (const [index, segment] of segments.entries()) {
      const found = await this.match(dirSys, dirPath, segment, purpose, movingFrom)
      if (found === undefined) {
        if (purpose === 'existing') throw new VaultFsError('not-found', path)
        return { dirSys, dirPath, missing: segments.slice(index), name, existing: undefined }
      }
      if (found.kind !== 'dir') {
        if (purpose === 'existing') throw new VaultFsError('not-found', path)
        throw new VaultFsError('exists', childPath(dirPath, segment), {
          detail: 'something that is not a folder is in the way',
        })
      }
      dirSys = this.join(dirSys, found.stored)
      dirPath = childPath(dirPath, segment)
    }
    const existing = await this.match(dirSys, dirPath, name, purpose, movingFrom)
    const usable = existing?.kind === 'file' || existing?.kind === 'dir'
    if (purpose === 'existing' && !usable) {
      throw new VaultFsError('not-found', path)
    }
    return { dirSys, dirPath, missing: [], name, existing }
  }

  /** The system path of a resolved vault path, under the spelling it has or will have. */
  systemPath(at: Resolved): string {
    return this.join(at.dirSys, ...at.missing, at.existing?.stored ?? at.name)
  }

  private async match(
    dirSys: string,
    dirPath: VaultPath,
    name: string,
    purpose: 'create' | 'existing',
    movingFrom?: VaultPath,
  ): Promise<{ stored: string; kind: DiskKind } | undefined> {
    const key = pathKey(name)
    let exact: { stored: string; kind: DiskKind } | undefined
    for (const entry of await this.disk.readDir(dirSys)) {
      const entryName = entry.name.normalize('NFC')
      if (entryName === name) {
        exact = { stored: entry.name, kind: entry.kind }
      } else if (
        purpose === 'create' &&
        pathKey(entryName) === key &&
        childPath(dirPath, entryName) !== movingFrom
      ) {
        throw new VaultFsError('exists', childPath(dirPath, name), {
          detail: `"${entryName}" differs only by case or Unicode form`,
        })
      }
    }
    return exact
  }
}
