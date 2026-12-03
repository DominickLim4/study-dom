import { VaultFsError, isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { createWithUniqueName, firstFreeName } from './names'
import { isValidName, joinPath } from './paths'

// A folder made in one go from a plan: the guided screens show the plan (folder name, files and
// their text) and then write exactly that plan. Nothing here knows courses or problems; it only
// keeps the promise that what was shown is what is written, and that nothing is overwritten.

/** A file of a planned folder: its path inside the folder ('/'-separated) and its whole text. */
export interface PlannedFile {
  name: string
  text: string
}

/**
 * A folder to create under `parent`, named after `stem` (numbered when the name is taken). The
 * first file claims the folder: it is written first, and only into a folder nobody else has.
 */
export interface FolderPlan {
  parent: VaultPath
  stem: string
  files: readonly PlannedFile[]
}

export interface CreatedFolder {
  dir: VaultPath
  /** Every file written, in the plan's order. */
  written: VaultPath[]
  /** Files of the plan another writer had already put in the new folder: left as they were. */
  skipped: VaultPath[]
}

function checkPlan(plan: FolderPlan): void {
  if (plan.files.length === 0) {
    throw new VaultFsError('invalid-path', plan.parent, { detail: 'a planned folder needs a file' })
  }
  const seen = new Set<string>()
  for (const file of plan.files) {
    const parts = file.name.split('/')
    if (!parts.every(isValidName)) {
      throw new VaultFsError('invalid-path', file.name, { detail: 'not a path inside the folder' })
    }
    const key = file.name.normalize('NFC').toLowerCase()
    if (seen.has(key)) {
      throw new VaultFsError('invalid-path', file.name, { detail: 'the same file twice' })
    }
    seen.add(key)
  }
}

/** Where `plan` would be created right now (see firstFreeName): what a preview shows. */
export async function plannedFolder(fs: VaultFS, plan: FolderPlan): Promise<VaultPath> {
  checkPlan(plan)
  return firstFreeName(fs, plan.parent, { stem: plan.stem, ext: '' })
}

/**
 * Creates the folder of `plan` under the first free name and writes its files, each as a new file
 * (`ifUnchanged: null`): nothing that exists is ever overwritten. The first file claims the folder;
 * a name taken meanwhile moves on to the next number. A later file already there (another writer
 * got to the new folder first) is skipped and reported. A storage error stops the writing and is
 * thrown; what was written before it stays.
 */
export async function createPlannedFolder(fs: VaultFS, plan: FolderPlan): Promise<CreatedFolder> {
  checkPlan(plan)
  const [claim, ...rest] = plan.files
  if (claim === undefined) throw new VaultFsError('invalid-path', plan.parent)
  const dir = await createWithUniqueName(
    fs,
    plan.parent,
    { stem: plan.stem, ext: '' },
    async (candidate) => {
      const path = joinPath(candidate, claim.name)
      try {
        await fs.write(path, claim.text, { ifUnchanged: null })
      } catch (error) {
        // Taken meanwhile by another writer: the folder, its first file, or a file in its place.
        const taken =
          isVaultFsError(error, 'exists') && (error.path === candidate || error.path === path)
        throw taken ? new VaultFsError('exists', candidate) : error
      }
      return candidate
    },
  )
  const created: CreatedFolder = { dir, written: [joinPath(dir, claim.name)], skipped: [] }
  for (const file of rest) {
    const path = joinPath(dir, file.name)
    try {
      await fs.write(path, file.text, { ifUnchanged: null })
      created.written.push(path)
    } catch (error) {
      if (!isVaultFsError(error, 'exists')) throw error
      created.skipped.push(path)
    }
  }
  return created
}
