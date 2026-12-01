import { ArrowLeft, ArrowRight, Download } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, Dialog, DialogContent, Notice, Spinner } from '@/ui'
import { lessonPrompt, type IndexedCourse } from '@/vault'
import { courseAt, useCoursesData } from '@/features/courses/data'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import { lessonRequestKey, readText, useDeviceDraft } from './drafts'
import { lessonOf, textInput } from './flow'
import { PackageStatus, useCheckAsTyped, useImportFlow } from './PackageCheck'
import { PasteField, RequestText, Steps } from './parts'

const text = coursesStrings.flow

export interface LessonRequestDialogProps {
  /** The lesson asked for: the course folder and the outline's target; null when closed. */
  lesson: { dir: VaultPath; target: string } | null
  onOpenChange: (open: boolean) => void
  services: CoursesServices
  onOpenLesson: (path: VaultPath) => void
}

/** The request for one lesson of `course`, from its outline. Null when the course has no id. */
export function requestFor(course: IndexedCourse, target: string): string | null {
  if (course.id === undefined) return null
  return lessonPrompt({
    course: {
      dir: course.dir,
      id: course.id,
      title: course.title,
      ...(course.level === undefined ? {} : { level: course.level }),
      ...(course.language === undefined ? {} : { language: course.language }),
    },
    modules: course.modules,
    lessons: course.lessons.map((lesson) => ({
      target: lesson.target,
      title: lesson.title,
      module: lesson.module,
      written: lesson.path !== null,
    })),
    lesson: target,
  })
}

/** "Gerar esta aula": the request to copy, the reply pasted back and checked, the import. */
export function LessonRequestDialog({
  lesson,
  onOpenChange,
  services,
  onOpenLesson,
}: LessonRequestDialogProps) {
  const { data } = useCoursesData()
  const course =
    lesson === null || data.status !== 'ready' ? null : courseAt(data.courses, lesson.dir)
  const entry = course?.lessons.find((item) => item.target === lesson?.target) ?? null
  return (
    <Dialog open={lesson !== null} onOpenChange={onOpenChange}>
      <DialogContent
        title={text.generateLesson(entry?.title ?? lesson?.target ?? '')}
        className="crs-dialog"
      >
        {lesson === null ? null : course === null ? (
          <p className="crs-quiet crs-flow-status" role="status">
            <Spinner size={12} label={null} /> {coursesStrings.loading}
          </p>
        ) : (
          <LessonFlow
            key={`${lesson.dir}/${lesson.target}`}
            course={course}
            target={lesson.target}
            services={services}
            onOpenLesson={onOpenLesson}
            onClose={() => {
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function LessonFlow({
  course,
  target,
  services,
  onOpenLesson,
  onClose,
}: {
  course: IndexedCourse
  target: string
  services: CoursesServices
  onOpenLesson: (path: VaultPath) => void
  onClose: () => void
}) {
  const draft = useDeviceDraft(
    services.local,
    lessonRequestKey(services.vaultId, course.dir, target),
    '',
    readText,
  )
  const reply = draft.value ?? ''
  // A reply already pasted (the dialog was closed by accident) opens on the reply step.
  const [chosen, setStep] = useState<0 | 1 | null>(null)
  const step = chosen ?? (draft.value !== null && draft.value.trim() !== '' ? 1 : 0)
  const { flow, state } = useImportFlow()
  const input = useMemo(() => (step === 1 ? textInput(reply) : null), [reply, step])
  useCheckAsTyped(flow, input)
  // Computed once per course version: the outline may change while the dialog is open.
  const request = useMemo(() => requestFor(course, target), [course, target])

  const imported = useRef(false)
  useEffect(() => {
    imported.current = state.phase === 'imported'
  })
  const { clear } = draft
  useEffect(
    () => () => {
      if (imported.current) clear()
    },
    [clear],
  )

  if (request === null) {
    return <Notice tone="warning">{coursesStrings.lesson.noIds}</Notice>
  }
  const done = state.phase === 'imported'
  const current = done ? 2 : step
  const written = done ? lessonOf(state.groups) : null

  return (
    <div className="crs-flow">
      <Steps names={text.lessonSteps} current={current} />
      {current === 0 ? (
        <>
          <RequestText request={request} announce={services.announce} />
          <footer className="crs-flow-footer">
            <Button variant="ghost" onClick={onClose}>
              {text.close}
            </Button>
            <Button
              variant="primary"
              icon={<ArrowRight />}
              onClick={() => {
                setStep(1)
              }}
            >
              {text.toReply}
            </Button>
          </footer>
        </>
      ) : null}
      {current === 1 ? (
        <>
          <PasteField
            label={text.reply}
            hint={text.replyHint}
            value={reply}
            autoFocus
            onChange={draft.set}
          />
          <PackageStatus state={state} />
          <footer className="crs-flow-footer">
            <Button
              variant="ghost"
              icon={<ArrowLeft />}
              onClick={() => {
                setStep(0)
              }}
            >
              {text.back}
            </Button>
            <Button
              variant="primary"
              icon={<Download />}
              busy={state.phase === 'importing'}
              disabled={state.phase !== 'ready' || state.nothingNew}
              onClick={() => {
                void flow.run()
              }}
            >
              {text.import}
            </Button>
          </footer>
        </>
      ) : null}
      {current === 2 ? (
        <>
          <PackageStatus state={state} />
          <footer className="crs-flow-footer">
            <Button variant="ghost" onClick={onClose}>
              {text.close}
            </Button>
            {written === null ? null : (
              <Button
                variant="primary"
                onClick={() => {
                  onClose()
                  onOpenLesson(written)
                }}
              >
                {text.openLesson}
              </Button>
            )}
          </footer>
        </>
      ) : null}
    </div>
  )
}
