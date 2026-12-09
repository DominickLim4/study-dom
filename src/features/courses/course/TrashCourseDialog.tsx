import { useEffect, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { ConfirmDialog, Notice } from '@/ui'
import { courseAt, useCoursesData } from '@/features/courses/data'
import type { TrashCourseOutcome } from '@/features/courses/services'
import { coursesStrings } from '@/features/courses/strings'
import { courseWorkRunning } from '@/features/courses/work'

const text = coursesStrings.trash

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|tiff?|ico|heic)$/iu

export interface TrashCourseDialogProps {
  /** The course asked for ('courses/<folder>'); null: closed. */
  dir: VaultPath | null
  onOpenChange: (open: boolean) => void
  trash: (dir: VaultPath, title: string) => Promise<TrashCourseOutcome>
  /**
   * The dialog closed; `moved` when the course went to the trash. The caller places the keyboard:
   * the dialog is not opened by a trigger of its own, so nothing would get it back otherwise, and
   * what asked for it may be gone with the course.
   */
  onClosed: (moved: boolean) => void
}

type Failure = 'busy' | 'unsaved' | 'not-found' | 'failed'

/** The images of the course folder, counted as it is now (the index may not have read it yet). */
function useImageCount(dir: VaultPath | null): number | null {
  const vault = useOpenVault()
  const [state, setState] = useState<{ dir: VaultPath; images: number } | null>(null)
  useEffect(() => {
    if (dir === null) return
    let alive = true
    vault.fs.list(dir, { recursive: true }).then(
      (entries) => {
        const images = entries.filter((entry) => entry.kind === 'file' && IMAGE.test(entry.path))
        if (alive) setState({ dir, images: images.length })
      },
      () => {
        if (alive) setState({ dir, images: 0 })
      },
    )
    return () => {
      alive = false
    }
  }, [dir, vault])
  return state !== null && state.dir === dir ? state.images : null
}

/**
 * "Mover curso para a lixeira": names the course and what goes with it, says it comes back from
 * the trash with its history, and moves the whole folder on confirmation. A failure is said here
 * and nothing moves; the dialog stays open to try again or cancel.
 */
export function TrashCourseDialog({ dir, onOpenChange, trash, onClosed }: TrashCourseDialogProps) {
  const { data } = useCoursesData()
  const course = dir === null || data.status !== 'ready' ? null : courseAt(data.courses, dir)
  const images = useImageCount(dir)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ dir: VaultPath; reason: Failure } | null>(null)
  const moved = useRef(false)
  const title = course?.title ?? dir?.slice(dir.lastIndexOf('/') + 1) ?? ''
  const lessons =
    course === null ? null : course.lessons.filter((lesson) => lesson.path !== null).length
  const shownFailure = failure !== null && failure.dir === dir ? failure.reason : null

  return (
    <ConfirmDialog
      open={dir !== null}
      onOpenChange={(open) => {
        if (!open) setFailure(null)
        onOpenChange(open)
      }}
      title={text.title(title)}
      description={
        <>
          <p>{images === null ? text.counting : text.what(lessons, images)}</p>
          <p>{text.kept}</p>
        </>
      }
      confirmLabel={text.confirm}
      busy={busy}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        const done = moved.current
        moved.current = false
        onClosed(done)
      }}
      onConfirm={() => {
        if (dir === null || busy) return
        if (courseWorkRunning()) {
          setFailure({ dir, reason: 'busy' })
          return
        }
        setBusy(true)
        setFailure(null)
        trash(dir, title).then(
          (outcome) => {
            setBusy(false)
            if (outcome.ok) {
              moved.current = true
              onOpenChange(false)
            } else setFailure({ dir, reason: outcome.reason })
          },
          () => {
            setBusy(false)
            setFailure({ dir, reason: 'failed' })
          },
        )
      }}
    >
      {shownFailure === null ? null : (
        <Notice tone="negative" role="alert">
          {
            {
              busy: text.busy,
              unsaved: text.unsaved,
              'not-found': text.notFound,
              failed: text.failed,
            }[shownFailure]
          }
        </Notice>
      )}
    </ConfirmDialog>
  )
}
