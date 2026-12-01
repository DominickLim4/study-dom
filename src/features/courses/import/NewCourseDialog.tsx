import { ArrowLeft, ArrowRight, Download } from 'lucide-react'
import { useEffect, useId, useMemo, useRef } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, Dialog, DialogContent } from '@/ui'
import { coursePrompt } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import { courseRequestKey, useDeviceDraft } from './drafts'
import { courseOf, textInput } from './flow'
import { PackageStatus, useCheckAsTyped, useImportFlow } from './PackageCheck'
import { PasteField, RequestText, Steps } from './parts'

const text = coursesStrings.flow

export interface CourseForm {
  topic: string
  level: string
  language: 'pt' | 'en'
  lessons: number
  knows: string
}

interface CourseDraft {
  step: 0 | 1 | 2
  form: CourseForm
  reply: string
}

const EMPTY: CourseDraft = {
  step: 0,
  form: { topic: '', level: text.levels[0], language: 'pt', lessons: 8, knows: '' },
  reply: '',
}

export const LESSON_COUNT = { min: 1, max: 60 } as const

function readDraft(stored: unknown): CourseDraft | null {
  if (typeof stored !== 'object' || stored === null) return null
  const value = stored as Partial<CourseDraft>
  const form = value.form as Partial<CourseForm> | undefined
  if (form === undefined || typeof form !== 'object') return null
  const step = value.step === 1 || value.step === 2 ? value.step : 0
  return {
    step,
    reply: typeof value.reply === 'string' ? value.reply : '',
    form: {
      topic: typeof form.topic === 'string' ? form.topic : '',
      level: typeof form.level === 'string' ? form.level : EMPTY.form.level,
      language: form.language === 'en' ? 'en' : 'pt',
      lessons:
        typeof form.lessons === 'number' && Number.isFinite(form.lessons)
          ? Math.min(LESSON_COUNT.max, Math.max(LESSON_COUNT.min, Math.round(form.lessons)))
          : EMPTY.form.lessons,
      knows: typeof form.knows === 'string' ? form.knows : '',
    },
  }
}

export interface NewCourseDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  services: CoursesServices
  onOpenCourse: (dir: VaultPath) => void
}

/**
 * "Novo curso", in steps, with nothing sent anywhere: the form, the request to copy into an
 * assistant, the reply pasted back (checked as it is pasted), and the import with its report.
 * What was typed and pasted waits on the device until the import, so closing loses nothing.
 */
export function NewCourseDialog({
  open,
  onOpenChange,
  services,
  onOpenCourse,
}: NewCourseDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.newCourse} className="crs-dialog">
        {open ? (
          <NewCourseFlow
            services={services}
            onOpenCourse={onOpenCourse}
            onClose={() => {
              onOpenChange(false)
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function NewCourseFlow({
  services,
  onOpenCourse,
  onClose,
}: {
  services: CoursesServices
  onOpenCourse: (dir: VaultPath) => void
  onClose: () => void
}) {
  const id = useId()
  const draft = useDeviceDraft(services.local, courseRequestKey(services.vaultId), EMPTY, readDraft)
  const { flow, state } = useImportFlow()
  const value = draft.value
  const reply = value?.reply ?? ''
  const input = useMemo(() => (value?.step === 2 ? textInput(reply) : null), [reply, value?.step])
  useCheckAsTyped(flow, input)

  // Once imported, the draft has done its job: it goes when the dialog does.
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

  const request = useMemo(
    () =>
      value === null || value.step === 0
        ? ''
        : coursePrompt({
            topic: value.form.topic,
            level: value.form.level,
            language: value.form.language,
            lessons: value.form.lessons,
            ...(value.form.knows.trim() === '' ? {} : { knows: value.form.knows }),
          }),
    [value],
  )

  if (value === null) return null
  const done = state.phase === 'imported'
  const current = done ? 3 : value.step
  const { form } = value
  const update = (patch: Partial<CourseDraft>) => {
    draft.set({ ...value, ...patch })
  }
  const setForm = (patch: Partial<CourseForm>) => {
    update({ form: { ...form, ...patch } })
  }
  const formOk = form.topic.trim() !== ''
  const course = done ? courseOf(state.groups) : null

  return (
    <div className="crs-flow">
      <Steps names={text.steps} current={current} />

      {current === 0 ? (
        <form
          className="crs-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (formOk) update({ step: 1 })
          }}
        >
          <div className="crs-field">
            <label htmlFor={`${id}-topic`}>{text.topic}</label>
            <input
              id={`${id}-topic`}
              className="crs-input"
              value={form.topic}
              autoComplete="off"
              autoFocus
              placeholder={text.topicHint}
              onChange={(event) => {
                setForm({ topic: event.target.value })
              }}
            />
          </div>
          <div className="crs-field-row">
            <div className="crs-field">
              <label htmlFor={`${id}-level`}>{text.level}</label>
              <select
                id={`${id}-level`}
                className="crs-input"
                value={form.level}
                onChange={(event) => {
                  setForm({ level: event.target.value })
                }}
              >
                {text.levels.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </div>
            <div className="crs-field">
              <label htmlFor={`${id}-language`}>{text.language}</label>
              <select
                id={`${id}-language`}
                className="crs-input"
                value={form.language}
                onChange={(event) => {
                  setForm({ language: event.target.value === 'en' ? 'en' : 'pt' })
                }}
              >
                <option value="pt">{coursesStrings.language['pt']}</option>
                <option value="en">{coursesStrings.language['en']}</option>
              </select>
            </div>
            <div className="crs-field">
              <label htmlFor={`${id}-lessons`}>{text.lessons}</label>
              <input
                id={`${id}-lessons`}
                className="crs-input"
                type="number"
                min={LESSON_COUNT.min}
                max={LESSON_COUNT.max}
                value={form.lessons}
                onChange={(event) => {
                  const n = Number(event.target.value)
                  if (Number.isFinite(n)) {
                    setForm({
                      lessons: Math.min(
                        LESSON_COUNT.max,
                        Math.max(LESSON_COUNT.min, Math.round(n)),
                      ),
                    })
                  }
                }}
              />
            </div>
          </div>
          <div className="crs-field">
            <label htmlFor={`${id}-knows`}>{text.knows}</label>
            <textarea
              id={`${id}-knows`}
              className="crs-input"
              rows={3}
              value={form.knows}
              placeholder={text.knowsHint}
              onChange={(event) => {
                setForm({ knows: event.target.value })
              }}
            />
          </div>
          <footer className="crs-flow-footer">
            <Button variant="ghost" onClick={onClose}>
              {text.close}
            </Button>
            <Button type="submit" variant="primary" icon={<ArrowRight />} disabled={!formOk}>
              {text.buildRequest}
            </Button>
          </footer>
        </form>
      ) : null}

      {current === 1 ? (
        <>
          <RequestText request={request} announce={services.announce} />
          <footer className="crs-flow-footer">
            <Button
              variant="ghost"
              icon={<ArrowLeft />}
              onClick={() => {
                update({ step: 0 })
              }}
            >
              {text.back}
            </Button>
            <Button
              variant="primary"
              icon={<ArrowRight />}
              onClick={() => {
                update({ step: 2 })
              }}
            >
              {text.toReply}
            </Button>
          </footer>
        </>
      ) : null}

      {current === 2 ? (
        <>
          <PasteField
            label={text.reply}
            hint={text.replyHint}
            value={reply}
            autoFocus
            onChange={(next) => {
              update({ reply: next })
            }}
          />
          <PackageStatus state={state} />
          <footer className="crs-flow-footer">
            <Button
              variant="ghost"
              icon={<ArrowLeft />}
              onClick={() => {
                update({ step: 1 })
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

      {current === 3 ? (
        <>
          <PackageStatus state={state} />
          <footer className="crs-flow-footer">
            <Button variant="ghost" onClick={onClose}>
              {text.close}
            </Button>
            {course === null ? null : (
              <Button
                variant="primary"
                onClick={() => {
                  onClose()
                  onOpenCourse(course)
                }}
              >
                {text.openCourse}
              </Button>
            )}
          </footer>
        </>
      ) : null}
    </div>
  )
}
