import type { VaultFS, VaultPath } from '@/platform/types'
import {
  TaskCaptureError,
  captureTask,
  dailyNotePath,
  toggleTask,
  updateTaskMeta,
  type IndexedTask,
  type TaskMeta,
  type TaskMetaPatch,
  type TaskRef,
  type TaskWriteResult,
} from '@/vault'
import { tasksStrings as text } from './strings'

/** A line for the status line; never a dialog. */
export interface TaskFeedback {
  message: string
  tone: 'positive' | 'negative'
  action?: { label: string; run: () => void }
}

/**
 * What became of a write:
 * - saved: the line now says what was asked;
 * - stale: the note changed and the line could not be told apart; nothing was written;
 * - missing: the note is gone; nothing was written;
 * - unsaved: the note has text the editor could not save, so it was left alone;
 * - error: storage failed; nothing is known to be written, and trying again is offered.
 */
export type TaskOutcome = 'saved' | 'stale' | 'missing' | 'unsaved' | 'error'

export type CaptureOutcome =
  { ok: true; ref: TaskRef } | { ok: false; reason: 'unsaved' | 'blocked' | 'error' }

export interface TaskWriterDeps {
  fs: VaultFS
  /** Saves what the editor holds for `path`; false when text there stays unsaved. */
  flushPending: (path: VaultPath) => Promise<boolean>
  report: (feedback: TaskFeedback) => void
  /** Opens a note (the action offered after a capture). */
  openNote: (path: VaultPath) => void
  now?: () => Date
}

export interface TaskWriter {
  toggle: (task: IndexedTask, checked: boolean) => Promise<TaskOutcome>
  setMeta: (task: IndexedTask, patch: TaskMetaPatch) => Promise<TaskOutcome>
  capture: (line: string, meta: TaskMeta) => Promise<CaptureOutcome>
}

export function createTaskWriter(deps: TaskWriterDeps): TaskWriter {
  const now = deps.now ?? (() => new Date())

  async function write(
    task: IndexedTask,
    run: () => Promise<TaskWriteResult>,
    saved: string | null,
    again: () => void,
  ): Promise<TaskOutcome> {
    let result: TaskWriteResult
    try {
      // The editor's pending text of this note is saved first, so the line is changed on top of it.
      if (!(await deps.flushPending(task.path))) {
        deps.report({ message: text.status.unsaved(task.title), tone: 'negative' })
        return 'unsaved'
      }
      result = await run()
    } catch {
      deps.report({
        message: text.status.writeFailed,
        tone: 'negative',
        action: { label: text.status.retry, run: again },
      })
      return 'error'
    }
    switch (result.status) {
      case 'saved':
        if (saved !== null) deps.report({ message: saved, tone: 'positive' })
        return 'saved'
      case 'stale':
        deps.report({ message: text.status.stale, tone: 'negative' })
        return 'stale'
      case 'missing':
        deps.report({ message: text.status.missing(task.title), tone: 'negative' })
        return 'missing'
    }
  }

  const writer: TaskWriter = {
    toggle: (task, checked) =>
      write(
        task,
        () => toggleTask(deps.fs, task, checked, now()),
        checked ? text.status.done : text.status.reopened,
        () => void writer.toggle(task, checked),
      ),

    setMeta: (task, patch) =>
      write(
        task,
        () => updateTaskMeta(deps.fs, task, patch),
        text.status.updated,
        () => void writer.setMeta(task, patch),
      ),

    async capture(line, meta) {
      const at = now()
      const path = dailyNotePath(at)
      try {
        if (!(await deps.flushPending(path))) {
          deps.report({ message: text.status.captureUnsaved, tone: 'negative' })
          return { ok: false, reason: 'unsaved' }
        }
        const ref = await captureTask(deps.fs, line, meta, at)
        deps.report({
          message: text.status.captured,
          tone: 'positive',
          action: {
            label: text.status.openNote,
            run: () => {
              deps.openNote(ref.path)
            },
          },
        })
        return { ok: true, ref }
      } catch (error) {
        if (error instanceof TaskCaptureError) {
          deps.report({ message: text.status.captureBlocked, tone: 'negative' })
          return { ok: false, reason: 'blocked' }
        }
        deps.report({ message: text.status.captureFailed, tone: 'negative' })
        return { ok: false, reason: 'error' }
      }
    },
  }
  return writer
}
