import type { VaultFS, VaultPath } from '@/platform/types'
import { PACKAGE_LIMITS, type PackageLimits } from '@/vault'
import {
  importPackage,
  inspectPackage,
  type IdChange,
  type ImportedGroup,
  type PackageInput,
  type PackageNotice,
  type PackageProblem,
} from '@/vault/lazy'
import { beginCourseWork } from '@/features/courses/work'

// Importing a content package: what was pasted (or picked) is checked as it comes, then imported
// on request, then reported. Nothing is written before "Importar", and only by importPackage,
// which never overwrites. A pure state machine over the vault's two calls, so every outcome can
// be tested without a screen.

export type ImportFlowState =
  /** Nothing to check (an empty text, no file). */
  | { phase: 'empty' }
  | { phase: 'checking' }
  /** The package cannot be imported; nothing was written. */
  | { phase: 'invalid'; problems: PackageProblem[]; notices: PackageNotice[] }
  /** What importing now would do; `nothingNew` when every file is already in the vault. */
  | {
      phase: 'ready'
      groups: ImportedGroup[]
      ids: IdChange[]
      notices: PackageNotice[]
      nothingNew: boolean
    }
  | { phase: 'importing'; groups: ImportedGroup[] }
  /** What was written; `failed` when a write stopped the import part of the way. */
  | {
      phase: 'imported'
      groups: ImportedGroup[]
      ids: IdChange[]
      notices: PackageNotice[]
      failed?: { path: VaultPath; message: string }
    }
  /** Storage failed while checking or importing (`during`). */
  | { phase: 'error'; during: 'check' | 'import'; message: string }

export interface ImportFlow {
  getState: () => ImportFlowState
  subscribe: (listener: () => void) => () => void
  /** Checks `input` (null: nothing to check). A later call supersedes one still running. */
  check: (input: PackageInput | null) => Promise<void>
  /** Imports the input last checked, when it was ready with something new. */
  run: () => Promise<void>
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True when every group of the package is already in the vault exactly as it is. */
export function isNothingNew(groups: readonly ImportedGroup[]): boolean {
  return groups.length > 0 && groups.every((group) => group.outcome === 'skipped')
}

/** A pasted text with nothing but blanks is no package yet. */
export function textInput(text: string): PackageInput | null {
  return text.trim() === '' ? null : { kind: 'text', text }
}

/** The course folder a package brought (or added lessons to), to open after importing. */
export function courseOf(groups: readonly ImportedGroup[]): VaultPath | null {
  const group = groups.find((item) => item.kind === 'course' || item.kind === 'lessons')
  return group?.to ?? null
}

/** The first lesson file a package wrote (or found already there), to open after importing. */
export function lessonOf(groups: readonly ImportedGroup[]): VaultPath | null {
  for (const group of groups) {
    if (group.kind !== 'lessons' && group.kind !== 'course') continue
    const file = group.files.find(
      (item) => /\.md$/iu.test(item.to) && !/\/course\.md$/iu.test(item.to),
    )
    if (file !== undefined) return file.to
  }
  return null
}

/** Files of `groups` by what happened to them. */
export function fileCounts(
  groups: readonly ImportedGroup[],
): Record<'created' | 'skipped' | 'beside', number> {
  const counts = { created: 0, skipped: 0, beside: 0 }
  for (const group of groups) for (const file of group.files) counts[file.outcome]++
  return counts
}

export function createImportFlow(
  fs: VaultFS,
  options: { limits?: PackageLimits } = {},
): ImportFlow {
  const limits = options.limits ?? PACKAGE_LIMITS
  let state: ImportFlowState = { phase: 'empty' }
  let input: PackageInput | null = null
  let generation = 0
  const listeners = new Set<() => void>()
  const set = (next: ImportFlowState) => {
    state = next
    for (const listener of [...listeners]) listener()
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async check(next) {
      const mine = ++generation
      input = next
      if (next === null) {
        set({ phase: 'empty' })
        return
      }
      set({ phase: 'checking' })
      try {
        const checked = await inspectPackage(fs, next, limits)
        if (mine !== generation) return
        if (checked.status === 'invalid') {
          set({ phase: 'invalid', problems: checked.problems, notices: checked.notices })
          return
        }
        set({
          phase: 'ready',
          groups: checked.groups,
          ids: checked.ids,
          notices: checked.notices,
          nothingNew: isNothingNew(checked.groups),
        })
      } catch (error) {
        if (mine === generation) set({ phase: 'error', during: 'check', message: message(error) })
      }
    },

    async run() {
      if (state.phase !== 'ready' || state.nothingNew || input === null) return
      const mine = ++generation
      const imported = input
      const end = beginCourseWork()
      set({ phase: 'importing', groups: state.groups })
      try {
        const result = await importPackage(fs, imported, limits).finally(end)
        if (mine !== generation) return
        if (result.status === 'invalid') {
          // The vault changed between the check and the import in a way the package no longer fits.
          set({ phase: 'invalid', problems: result.problems, notices: result.notices })
          return
        }
        set({
          phase: 'imported',
          groups: result.groups,
          ids: result.ids,
          notices: result.notices,
          ...(result.failed === undefined ? {} : { failed: result.failed }),
        })
      } catch (error) {
        if (mine === generation) set({ phase: 'error', during: 'import', message: message(error) })
      }
    },
  }
}
