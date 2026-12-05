import { Eye } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Button } from '@/ui'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import { endOf, lessonSlot } from './structure'
import { writerStrings } from './strings'
import type { StructureControls } from './useStructure'

const text = writerStrings

export interface LessonPanelProps {
  course: IndexedCourse
  lesson: IndexedLesson
  /** Its number in the whole course, from 1. */
  number: number
  structure: StructureControls
  /** The lesson text's save state (from the editor); null while there is no text. */
  status: ReactNode
  headingRef?: Ref<HTMLHeadingElement> | undefined
  onPreview: () => void
}

/**
 * Above the lesson's text, as a blog's post settings: the title (renamed through the course, so
 * the file name and every link stay), where the lesson sits (its module, its position) and the
 * save state of the text and of the course's outline.
 */
export function LessonPanel({
  course,
  lesson,
  number,
  structure,
  status,
  headingRef,
  onPreview,
}: LessonPanelProps) {
  const ids = useId()
  const [draft, setDraft] = useState<{ for: string; value: string } | null>(null)
  const title = draft?.for === lesson.target ? draft.value : lesson.title
  const [saving, setSaving] = useState(false)
  const slot = lessonSlot(course, lesson.target)
  const field = useRef<HTMLTextAreaElement>(null)
  // The field grows with its text (and with the page's text size, when it reflows).
  useLayoutEffect(() => {
    const element = field.current
    if (element === null) return
    const fit = () => {
      element.style.height = 'auto'
      element.style.height = `${String(element.scrollHeight)}px`
    }
    fit()
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      // Only a new width reflows the title; the height set here must not call this again.
      if (element.clientWidth === width) return
      width = element.clientWidth
      fit()
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [title])
  const busy = structure.settling

  const commit = () => {
    if (saving) return
    const next = title.replace(/\s+/gu, ' ').trim()
    if (next === '' || next === lesson.title) {
      setDraft(null)
      return
    }
    setSaving(true)
    void structure.renameLesson(lesson.target, next, lesson.path).then((saved) => {
      setSaving(false)
      if (saved) setDraft(null)
    })
  }

  return (
    <section className="crs-write-panel" aria-labelledby={`${ids}-heading`}>
      <div className="crs-write-panel-head">
        <h1 ref={headingRef} id={`${ids}-heading`} tabIndex={-1} className="crs-write-heading">
          {text.writingLesson(number, course.lessons.length)}
        </h1>
        <div className="crs-write-states">
          {status}
          <p className="crs-write-outline" data-state={busy ? 'busy' : 'idle'}>
            {busy ? text.outlineSaving : text.outlineSaved}
          </p>
          <Button
            size="sm"
            variant="ghost"
            icon={<Eye />}
            title={text.previewHint}
            onClick={onPreview}
          >
            {text.preview}
          </Button>
        </div>
      </div>
      <label className="crs-write-title-label" htmlFor={`${ids}-title`}>
        {text.lessonTitle}
      </label>
      {/* A field of one line that wraps, as the title it becomes: a long title is all in sight. */}
      <textarea
        ref={field}
        id={`${ids}-title`}
        className="crs-write-title"
        rows={1}
        autoComplete="off"
        aria-describedby={`${ids}-title-hint`}
        value={title}
        disabled={saving}
        onChange={(event) => {
          // One line: a pasted line break becomes a space.
          setDraft({ for: lesson.target, value: event.currentTarget.value.replace(/\r?\n/gu, ' ') })
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Escape' && draft !== null) {
            event.preventDefault()
            setDraft(null)
          }
        }}
        onBlur={commit}
      />
      <p id={`${ids}-title-hint`} className="crs-write-hint">
        {text.lessonTitleHint}
      </p>
      {slot === null ? null : (
        <div className="crs-write-place">
          {course.modules.length === 0 ? null : (
            <label className="crs-write-select">
              <span>{text.module}</span>
              <select
                className="ui-input"
                value={String(slot.module)}
                disabled={busy}
                onChange={(event) => {
                  const module = Number(event.currentTarget.value)
                  void structure.moveLesson(
                    lesson.target,
                    module,
                    endOf(course, module, lesson.target),
                  )
                }}
              >
                <option value="-1">{text.noModule}</option>
                {course.modules.map((name, index) => (
                  <option key={`${String(index)}:${name}`} value={String(index)}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="crs-write-select">
            <span>{text.position}</span>
            <select
              className="ui-input"
              value={String(slot.position)}
              disabled={busy || slot.count < 2}
              onChange={(event) => {
                void structure.moveLesson(
                  lesson.target,
                  slot.module,
                  Number(event.currentTarget.value),
                )
              }}
            >
              {Array.from({ length: slot.count }, (_, index) => (
                <option key={index} value={String(index)}>
                  {text.positionOf(index + 1, slot.count)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </section>
  )
}
