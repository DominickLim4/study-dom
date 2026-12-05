import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Stat, VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { useCourseEditor } from '@/session/course-edit'
import {
  moveToTrash,
  type CourseEditFailure,
  type CourseInfoChange,
  type IndexedCourse,
  type RemovedLesson,
} from '@/vault'
import { writerStrings } from './strings'

const text = writerStrings

/** Stands in until the course is read: no operation is offered then. */
const EMPTY_COURSE: IndexedCourse = {
  path: '',
  dir: '',
  title: '',
  modules: [],
  lessons: [],
  done: 0,
  total: 0,
  next: null,
  size: -1,
  mtime: -1,
  issues: [],
}

/** What the structure editor says after an operation, with what the person can do next. */
export type StructureStatus =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | {
      kind: 'said'
      message: string
      tone: 'positive' | 'negative'
      /** A removed lesson, for "Desfazer". */
      undo?: { removed: RemovedLesson; title: string }
    }
  /** addLesson made the file but course.md changed before it was linked. */
  | {
      kind: 'orphan'
      path: VaultPath
      lesson: { title: string; module: number; position: number }
    }

/** A module as the screen shows it: its index in the outline and its heading. */
export interface ModuleRef {
  index: number
  title: string
}

export interface StructureControls {
  status: StructureStatus
  /**
   * An operation runs, or the course shown is still the version before the last one: a move
   * computed now would start from an outline that is no longer there, so moves wait.
   */
  settling: boolean
  dismiss: () => void
  /** Each resolves the new lesson's target (or true) when it saved, null (or false) otherwise. */
  addLesson: (lesson: { title: string; module: number; position: number }) => Promise<string | null>
  renameLesson: (target: string, title: string, path: VaultPath | null) => Promise<boolean>
  moveLesson: (target: string, module: number, position: number) => Promise<boolean>
  removeLesson: (target: string, title: string, path: VaultPath | null) => Promise<boolean>
  undo: () => Promise<void>
  addModule: (name: string, position: number) => Promise<boolean>
  /**
   * A module is named by its index and the heading the screen showed there: when the course
   * changed under the screen and another module stands at that index, the operation is refused.
   */
  renameModule: (module: ModuleRef, name: string) => Promise<boolean>
  moveModule: (module: ModuleRef, to: number) => Promise<boolean>
  removeModule: (module: ModuleRef) => Promise<boolean>
  linkOrphan: () => Promise<void>
  trashOrphan: () => Promise<void>
  writePending: (target: string, title: string) => Promise<VaultPath | null>
  updateInfo: (change: CourseInfoChange) => Promise<string | null>
}

/**
 * The course's structure operations for the write mode, over the vault's (see useCourseEditor),
 * with every answer handled: a course that changed elsewhere or a file that is gone reads the
 * course again and says so; a refusal says why in plain words; a removed lesson can be undone;
 * a lesson created but left out of the outline is offered to link again or to trash.
 *
 * Each operation sends the course.md stat the screen was made from (`expected`), so a change made
 * elsewhere is never written over; the stat the last operation left is used until the index has
 * read the course again, so two operations in a row do not refuse each other.
 */
export function useCourseStructure(
  dir: VaultPath,
  /** The course as the screen shows it; operations wait for it (null while it loads). */
  course: IndexedCourse | null,
  options: {
    refresh: () => void
    announce: (message: string, tone?: 'positive' | 'negative') => void
    /** A module renamed: its remembered open state follows it. */
    onModuleRenamed?: (from: string, to: string) => void
  },
): StructureControls {
  const editor = useCourseEditor(dir)
  const vault = useOpenVault()
  const { refresh, announce, onModuleRenamed } = options
  const [status, setStatus] = useState<StructureStatus>({ kind: 'idle' })
  const last = useRef<{ seen: Stat; stat: Stat } | null>(null)
  // The course stat the last saved operation started from, until the index shows the change.
  const [stale, setStale] = useState<Stat | null>(null)
  const latest = useRef<IndexedCourse>(course ?? EMPTY_COURSE)
  useLayoutEffect(() => {
    if (course !== null) latest.current = course
  })

  const expected = (): Stat => {
    const shown = { size: latest.current.size, mtime: latest.current.mtime }
    const kept = last.current
    if (kept !== null && kept.seen.size === shown.size && kept.seen.mtime === shown.mtime) {
      return kept.stat
    }
    return shown
  }

  const say = useCallback(
    (
      message: string,
      tone: 'positive' | 'negative',
      undo?: { removed: RemovedLesson; title: string },
    ) => {
      setStatus({ kind: 'said', message, tone, ...(undo === undefined ? {} : { undo }) })
      announce(message, tone)
    },
    [announce],
  )

  /** Runs an operation; the stat it leaves is kept until the index catches up. */
  const run = async <T extends { kind: string }>(
    work: (stat: Stat) => Promise<T>,
  ): Promise<T | null> => {
    const seen = { size: latest.current.size, mtime: latest.current.mtime }
    setStatus({ kind: 'busy' })
    try {
      const result = await work(expected())
      if (result.kind === 'saved' && 'stat' in result) {
        last.current = { seen, stat: result.stat as Stat }
        setStale(seen)
      }
      if (result.kind !== 'saved') {
        last.current = null
        setStale(null)
      }
      refresh()
      return result
    } catch {
      last.current = null
      refresh()
      say(text.failed, 'negative')
      return null
    }
  }

  const failed = (result: CourseEditFailure) => {
    if (result.kind === 'refused') say(text.refused[result.reason], 'negative')
    else if (result.kind === 'missing') say(text.missing, 'negative')
    else say(text.conflict, 'negative')
  }

  const addLesson: StructureControls['addLesson'] = async (lesson) => {
    const result = await run((stat) => editor.addLesson(lesson, { expected: stat }))
    if (result === null) return null
    if (result.kind === 'saved') {
      say(text.lessonAdded(lesson.title), 'positive')
      return result.target
    }
    const made = result.changed?.[0]
    if (result.kind === 'conflict' && made !== undefined) {
      setStatus({ kind: 'orphan', path: made, lesson })
      announce(text.orphanTitle, 'negative')
      return null
    }
    failed(result)
    return null
  }

  const renameLesson: StructureControls['renameLesson'] = async (target, title, path) => {
    const result = await run((stat) =>
      editor.renameLesson({ target, title, path }, { expected: stat }),
    )
    if (result === null) return false
    if (result.kind === 'saved') {
      say(text.titleSaved(title), 'positive')
      return true
    }
    if (result.kind === 'conflict' && (result.changed?.length ?? 0) > 0) {
      say(text.partly(title), 'negative')
      return false
    }
    failed(result)
    return false
  }

  const moveLesson: StructureControls['moveLesson'] = async (target, module, position) => {
    const result = await run((stat) =>
      editor.moveLesson({ target, module, position }, { expected: stat }),
    )
    if (result === null) return false
    if (result.kind === 'saved') {
      const name = module < 0 ? null : (latest.current.modules[module] ?? null)
      say(text.moved(name, position + 1), 'positive')
      return true
    }
    failed(result)
    return false
  }

  const removeLesson: StructureControls['removeLesson'] = async (target, title, path) => {
    const result = await run((stat) => editor.removeLesson({ target, path }, { expected: stat }))
    if (result === null) return false
    if (result.kind === 'saved') {
      const message =
        result.file.kind === 'kept' ? text.lessonUnlinked(title) : text.lessonTrashed(title)
      say(message, 'positive', { removed: result.undo, title })
      return true
    }
    failed(result)
    return false
  }

  const undo = async () => {
    if (status.kind !== 'said' || status.undo === undefined) return
    const { removed, title } = status.undo
    const result = await run(() => editor.undoRemoveLesson(removed))
    if (result === null) return
    if (result.kind === 'saved') say(text.undone(title), 'positive')
    else failed(result)
  }

  const simple = async (
    work: (stat: Stat) => Promise<{ kind: 'saved' } | CourseEditFailure>,
    done: string,
  ): Promise<boolean> => {
    const result = await run(work)
    if (result === null) return false
    if (result.kind === 'saved') {
      say(done, 'positive')
      return true
    }
    failed(result)
    return false
  }

  const addModule: StructureControls['addModule'] = (name, position) =>
    simple(
      (stat) => editor.addModule({ name, position }, { expected: stat }),
      text.moduleAdded(name),
    )

  const renameModule: StructureControls['renameModule'] = async ({ index, title }, name) => {
    const saved = await simple(
      (stat) => editor.renameModule({ index, module: title, name }, { expected: stat }),
      text.moduleRenamed(name),
    )
    if (saved) onModuleRenamed?.(title, name)
    return saved
  }

  const moveModule: StructureControls['moveModule'] = ({ index, title }, to) =>
    simple(
      (stat) => editor.moveModule({ from: index, module: title, to }, { expected: stat }),
      text.moduleMoved(title, to + 1, latest.current.modules.length),
    )

  const removeModule: StructureControls['removeModule'] = ({ index, title }) =>
    simple(
      (stat) => editor.removeModule({ index, module: title }, { expected: stat }),
      text.moduleRemoved(title),
    )

  const linkOrphan = async () => {
    if (status.kind !== 'orphan') return
    const { path, lesson } = status
    const result = await run((stat) => editor.linkLesson({ ...lesson, path }, { expected: stat }))
    if (result === null) return
    if (result.kind === 'saved') say(text.orphanLinked, 'positive')
    else if (result.kind === 'conflict') setStatus({ kind: 'orphan', path, lesson })
    else failed(result)
  }

  const trashOrphan = async () => {
    if (status.kind !== 'orphan') return
    const { path } = status
    setStatus({ kind: 'busy' })
    try {
      await moveToTrash(vault.fs, path)
      say(text.orphanTrashed, 'positive')
    } catch {
      say(text.failed, 'negative')
    }
    refresh()
  }

  const writePending: StructureControls['writePending'] = async (target, title) => {
    const result = await run(() => editor.writeLessonFile({ target, title }))
    if (result === null) return null
    if (result.kind === 'saved') {
      say(text.created(title), 'positive')
      return result.path
    }
    failed(result)
    return null
  }

  const updateInfo: StructureControls['updateInfo'] = async (change) => {
    const result = await run((stat) => editor.updateInfo(change, { expected: stat }))
    if (result === null) return text.failed
    if (result.kind === 'saved') {
      say(text.detailsSaved, 'positive')
      return null
    }
    failed(result)
    return result.kind === 'refused'
      ? text.refused[result.reason]
      : result.kind === 'missing'
        ? text.missing
        : text.conflict
  }

  const settling =
    status.kind === 'busy' ||
    (stale !== null &&
      course !== null &&
      course.size === stale.size &&
      course.mtime === stale.mtime)

  return {
    status,
    settling,
    dismiss: () => {
      setStatus({ kind: 'idle' })
    },
    addLesson,
    renameLesson,
    moveLesson,
    removeLesson,
    undo,
    addModule,
    renameModule,
    moveModule,
    removeModule,
    linkOrphan,
    trashOrphan,
    writePending,
    updateInfo,
  }
}
