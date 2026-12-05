import { useState } from 'react'
import { Button, Dialog, DialogContent, SegmentedControl } from '@/ui'
import { Field } from '@/ui/Guide'
import {
  formatCourseCategory,
  parseCourseCategory,
  type CourseInfoChange,
  type IndexedCourse,
} from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import { writerStrings } from './strings'

const text = writerStrings
const LEVELS = coursesStrings.flow.levels

export interface CourseDetailsDialogProps {
  course: IndexedCourse | null
  onClose: () => void
  /** Saves the change; resolves null when saved, or why not, in plain words. */
  onSave: (change: CourseInfoChange) => Promise<string | null>
  /** "Abrir no editor de notas", for a presentation the app cannot edit line by line. */
  onOpenFile: () => void
}

/** "Dados do curso": title, presentation, level and category, each written on its own lines. */
export function CourseDetailsDialog({
  course,
  onClose,
  onSave,
  onOpenFile,
}: CourseDetailsDialogProps) {
  return (
    <Dialog
      open={course !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {course === null ? null : (
        <DialogContent
          title={text.detailsTitle}
          description={text.detailsIntro}
          className="crs-details-dialog"
        >
          <DetailsForm course={course} onClose={onClose} onSave={onSave} onOpenFile={onOpenFile} />
        </DialogContent>
      )}
    </Dialog>
  )
}

function DetailsForm({
  course,
  onClose,
  onSave,
  onOpenFile,
}: Omit<CourseDetailsDialogProps, 'course'> & { course: IndexedCourse }) {
  const [title, setTitle] = useState(course.title)
  const [description, setDescription] = useState(course.description ?? '')
  const [level, setLevel] = useState(course.level ?? '')
  const [category, setCategory] = useState(
    course.category === undefined ? '' : formatCourseCategory(course.category),
  )
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)

  const names = category.trim() === '' ? null : parseCourseCategory(category.trim())
  const titleError = title.trim() === '' ? text.titleMissing : null
  const categoryError = category.trim() !== '' && names === null ? text.categoryInvalid : null
  const levels: string[] =
    level !== '' && !(LEVELS as readonly string[]).includes(level)
      ? [...LEVELS, level]
      : [...LEVELS]

  const save = () => {
    setTried(true)
    if (titleError !== null || categoryError !== null || busy) return
    const change: CourseInfoChange = {}
    if (title.trim() !== course.title) change.title = title.trim()
    if (!locked && description.trim() !== (course.description ?? '').trim()) {
      change.description = description.trim() === '' ? null : description.trim()
    }
    if (level !== (course.level ?? '')) change.level = level === '' ? null : level
    const before = course.category === undefined ? '' : formatCourseCategory(course.category)
    if ((names === null ? '' : formatCourseCategory(names)) !== before) change.category = names
    if (Object.keys(change).length === 0) {
      onClose()
      return
    }
    setBusy(true)
    setProblem(null)
    void onSave(change).then((refused) => {
      setBusy(false)
      if (refused === null) {
        onClose()
        return
      }
      if (refused === text.refused.presentation) setLocked(true)
      setProblem(refused)
    })
  }

  return (
    <form
      className="crs-details-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <Field label={text.courseTitle} error={tried ? titleError : null}>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            type="text"
            autoComplete="off"
            value={title}
            onChange={(event) => {
              setTitle(event.currentTarget.value)
            }}
          />
        )}
      </Field>
      <Field
        label={text.description}
        hint={locked ? text.descriptionLocked : text.descriptionHint}
        optional
      >
        {(control) => (
          <textarea
            {...control}
            className="ui-input crs-activity-textarea"
            rows={3}
            disabled={locked}
            value={description}
            onChange={(event) => {
              setDescription(event.currentTarget.value)
            }}
          />
        )}
      </Field>
      {locked ? (
        <div>
          <Button size="sm" onClick={onOpenFile}>
            {text.openInNotes}
          </Button>
        </div>
      ) : null}
      <div className="ui-field">
        <span className="ui-field-label" aria-hidden="true">
          {text.level}
        </span>
        <SegmentedControl
          label={text.level}
          value={level === '' ? 'none' : level}
          options={[
            { value: 'none', label: coursesStrings.guide.noLevel },
            ...levels.map((value) => ({ value, label: value })),
          ]}
          onValueChange={(value) => {
            setLevel(value === 'none' ? '' : value)
          }}
        />
      </div>
      <Field
        label={text.category}
        hint={text.categoryHint}
        optional
        error={tried ? categoryError : null}
      >
        {(control) => (
          <input
            {...control}
            className="ui-input"
            type="text"
            autoComplete="off"
            value={category}
            onChange={(event) => {
              setCategory(event.currentTarget.value)
            }}
          />
        )}
      </Field>
      <div className="crs-activity-actions">
        {problem === null ? null : (
          <p className="crs-activity-problem" role="alert">
            {problem}
          </p>
        )}
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {text.save}
        </Button>
      </div>
    </form>
  )
}
