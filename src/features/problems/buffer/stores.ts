import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { ProblemInputError, keepBoth, parseTests, problemFiles, saveTests } from '@/vault'

// Where a buffer's text goes: a plain text file (a solution) or a problem's tests.json, which is
// written through saveTests so that only valid tests ever reach the file. Both answer the same
// three ways, so the buffer above them has one set of guarantees.

/** A file's text with the stat it had when this text was read or written. */
export interface DiskText {
  text: string
  stat: Stat
}

export type SaveOutcome =
  | { status: 'saved'; file: DiskText }
  /** The file changed since `base` was read; nothing was written. */
  | { status: 'conflict'; theirs: DiskText }
  /** The file is gone, or something else took its place; nothing was written. */
  | { status: 'missing' }

export interface TextFileStore {
  readonly path: VaultPath
  /** What the file holds now; null when it is gone. */
  read(): Promise<DiskText | null>
  /** Writes `text` only if the file is still what `base` describes. */
  save(text: string, base: DiskText): Promise<SaveOutcome>
  /** Writes `text` to a new dated copy beside the file ('nome (conflito …).ext'); its path. */
  copy(text: string, now: Date): Promise<VaultPath>
}

async function readText(fs: VaultFS, path: VaultPath): Promise<DiskText | null> {
  try {
    return await fs.readText(path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
}

/** After a refused write: the same text on disk counts as saved, anything else as a conflict. */
async function settle(fs: VaultFS, path: VaultPath, text: string): Promise<SaveOutcome> {
  const current = await readText(fs, path)
  if (current === null) return { status: 'missing' }
  if (current.text === text) return { status: 'saved', file: current }
  return { status: 'conflict', theirs: current }
}

function copyBeside(fs: VaultFS, path: VaultPath, text: string, now: Date): Promise<VaultPath> {
  // The notes' copy works for any file: no frontmatter, the text as the body.
  return keepBoth(
    fs,
    { path, frontmatterRaw: null, body: text, stat: { size: 0, mtime: 0 } },
    text,
    now,
  ).then((copy) => copy.path)
}

/** A text file of the vault, written with `ifUnchanged` on the stat it was read with. */
export function textFileStore(fs: VaultFS, path: VaultPath): TextFileStore {
  return {
    path,
    read: () => readText(fs, path),
    async save(text, base) {
      try {
        const stat = await fs.write(path, text, { ifUnchanged: base.stat })
        return { status: 'saved', file: { text, stat } }
      } catch (error) {
        if (!isVaultFsError(error)) throw error
        // A folder took the path, or a file took the place of a parent.
        if (error.code === 'exists') return { status: 'missing' }
        if (error.code !== 'changed' && error.code !== 'not-found') throw error
      }
      return settle(fs, path, text)
    },
    copy: (text, now) => copyBeside(fs, path, text, now),
  }
}

/** The tests.json of the problem in `dir`, saved with saveTests (valid tests only). */
export function testsFileStore(fs: VaultFS, dir: VaultPath): TextFileStore {
  const path = problemFiles(dir).tests
  return {
    path,
    read: () => readText(fs, path),
    async save(text, base) {
      let value: unknown
      try {
        value = JSON.parse(text)
      } catch {
        throw new ProblemInputError('tests: not JSON')
      }
      const parsed = parseTests(value)
      if (!parsed.ok) throw new ProblemInputError('tests: not valid')
      const result = await saveTests(fs, dir, parsed.tests, base)
      switch (result.status) {
        case 'saved':
          return { status: 'saved', file: { text: result.text, stat: result.stat } }
        case 'missing':
          return { status: 'missing' }
        case 'conflict':
          return settle(fs, path, text)
      }
    },
    copy: (text, now) => copyBeside(fs, path, text, now),
  }
}
