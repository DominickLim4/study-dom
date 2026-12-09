import { FilePen, Plus, Trash2 } from 'lucide-react'
import { useId, useState, type Ref } from 'react'
import { Button } from '@/ui'
import { formatCourseCategory, type IndexedCourse } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import { writerStrings } from './strings'
import type { StructureControls } from './useStructure'

const text = writerStrings

/**
 * The course in write mode, before a lesson is chosen: its details as the list shows them, with
 * "Dados do curso"; a course without lessons starts here with its first one.
 */
export function WriteOverview({
  course,
  structure,
  headingRef,
  onDetails,
  onCreated,
  onTrash,
}: {
  course: IndexedCourse
  structure: StructureControls
  headingRef?: Ref<HTMLHeadingElement> | undefined
  onDetails: () => void
  onCreated: (target: string) => void
  /** "Mover curso para a lixeira", beside "Dados do curso". */
  /** Asks to move the course to the trash; `opener` is the button used. */
  onTrash: (opener: Element) => void
}) {
  const empty = course.lessons.length === 0
  return (
    <div className="crs-write-overview">
      <h1 ref={headingRef} tabIndex={-1} className="crs-read-title">
        {course.title}
      </h1>
      <dl className="crs-write-facts">
        <div>
          <dt>{text.description}</dt>
          <dd>{course.description ?? text.noDescription}</dd>
        </div>
        <div>
          <dt>{text.level}</dt>
          <dd>{course.level ?? text.noLevel}</dd>
        </div>
        <div>
          <dt>{text.category}</dt>
          <dd>
            {course.category === undefined
              ? text.noCategory
              : formatCourseCategory(course.category)}
          </dd>
        </div>
      </dl>
      <div className="crs-write-actions">
        <Button icon={<FilePen />} onClick={onDetails}>
          {text.details}
        </Button>
        <Button
          variant="danger"
          icon={<Trash2 />}
          onClick={(event) => {
            onTrash(event.currentTarget)
          }}
        >
          {coursesStrings.trash.button}
        </Button>
      </div>
      {empty ? (
        <FirstLesson structure={structure} onCreated={onCreated} />
      ) : (
        <div className="crs-write-hint-block">
          <p>{text.overviewText}</p>
          <p className="crs-quiet">{coursesStrings.progress(course.done, course.total)}</p>
        </div>
      )}
    </div>
  )
}

/** "Adicionar a primeira aula": its title, then the lesson to write. */
function FirstLesson({
  structure,
  onCreated,
}: {
  structure: StructureControls
  onCreated: (target: string) => void
}) {
  const [title, setTitle] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const missing = title.trim() === ''
  return (
    <section className="crs-write-empty" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="crs-write-empty-title">
        {text.emptyTitle}
      </h2>
      <p>{text.emptyText}</p>
      <form
        className="crs-write-empty-form"
        onSubmit={(event) => {
          event.preventDefault()
          setTried(true)
          if (missing || busy) return
          setBusy(true)
          void structure
            .addLesson({ title: title.replace(/\s+/gu, ' ').trim(), module: -1, position: 0 })
            .then((target) => {
              setBusy(false)
              if (target !== null) onCreated(target)
            })
        }}
      >
        <label className="ui-field-label" htmlFor={`${id}-input`}>
          {text.lessonTitle}
        </label>
        <div className="crs-write-empty-row">
          <input
            id={`${id}-input`}
            className="ui-input"
            type="text"
            autoComplete="off"
            aria-invalid={tried && missing ? true : undefined}
            aria-describedby={tried && missing ? `${id}-error` : undefined}
            value={title}
            onChange={(event) => {
              setTitle(event.currentTarget.value)
            }}
          />
          <Button type="submit" variant="primary" icon={<Plus />} busy={busy}>
            {text.firstLesson}
          </Button>
        </div>
        {tried && missing ? (
          <p id={`${id}-error`} className="ui-field-error">
            {text.firstLessonMissing}
          </p>
        ) : null}
      </form>
    </section>
  )
}
