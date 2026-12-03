import { ArrowRight, ClipboardPaste, Download } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button } from '@/ui'
import { Field, GuideStep, GuideSteps } from '@/ui/Guide'
import { coursePrompt, formatBundle } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import { courseRequestKey, useDeviceDraft } from '@/features/courses/import/drafts'
import { courseOf, textInput } from '@/features/courses/import/flow'
import {
  PackageStatus,
  useCheckAsTyped,
  useImportFlow,
} from '@/features/courses/import/PackageCheck'
import { PasteField, RequestText } from '@/features/courses/import/parts'

const flowText = coursesStrings.flow
const text = coursesStrings.guide

export interface CourseForm {
  topic: string
  level: string
  language: 'pt' | 'en'
  lessons: number
  knows: string
}

interface AiDraft {
  step: 0 | 1 | 2
  form: CourseForm
  reply: string
}

const EMPTY: AiDraft = {
  step: 0,
  form: { topic: '', level: flowText.levels[0], language: 'pt', lessons: 8, knows: '' },
  reply: '',
}

export const LESSON_COUNT = { min: 1, max: 60 } as const

function clampLessons(n: number): number {
  return Math.min(LESSON_COUNT.max, Math.max(LESSON_COUNT.min, Math.round(n)))
}

function readDraft(stored: unknown): AiDraft | null {
  if (typeof stored !== 'object' || stored === null) return null
  const value = stored as Partial<AiDraft>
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
          ? clampLessons(form.lessons)
          : EMPTY.form.lessons,
      knows: typeof form.knows === 'string' ? form.knows : '',
    },
  }
}

/** What a good reply looks like: only the package, from the first separator to the end line. */
const EXAMPLE_REPLY = formatBundle([
  {
    path: 'courses/Grafos/course.md',
    text: [
      '---',
      'type: course',
      'title: "Grafos"',
      'level: "iniciante"',
      'language: pt',
      'origin: { by: generated, at: "2026-12-02" }',
      '---',
      'Um curso curto sobre grafos.',
      '',
      '## Fundamentos',
      '',
      '- [[01-introducao|Introdução aos grafos]]',
      '- [[02-busca-em-largura|Busca em largura]]',
    ].join('\n'),
  },
  {
    path: 'courses/Grafos/01-introducao.md',
    text: [
      '---',
      'type: lesson',
      'title: "Introdução aos grafos"',
      '---',
      'Um grafo é um conjunto de vértices ligados por arestas.',
      '',
      '## Atividades',
      '',
      '```card',
      'front: O que é um grafo?',
      'back: Vértices ligados por arestas.',
      '```',
    ].join('\n'),
  },
])

/**
 * "Gerar com uma IA" in the course guide: the form, the request to copy (with what to do with it
 * and an example of a good reply), the reply pasted back and checked, the import and its report.
 * Nothing leaves the app; what was typed and pasted waits on the device until it is imported.
 */
export function AiCourse({
  services,
  stepNames,
  onBackToStart,
  onFinished,
  onOpenCourse,
  onClose,
}: {
  services: CoursesServices
  /** The guide's step names: the first is the choice of way, before this flow. */
  stepNames: readonly string[]
  onBackToStart: () => void
  /** The package is in the vault: the guide's own draft is done. */
  onFinished: () => void
  onOpenCourse: (dir: VaultPath) => void
  onClose: () => void
}) {
  const draft = useDeviceDraft(services.local, courseRequestKey(services.vaultId), EMPTY, readDraft)
  const { flow, state } = useImportFlow()
  const value = draft.value
  const reply = value?.reply ?? ''
  const input = useMemo(() => (value?.step === 2 ? textInput(reply) : null), [reply, value?.step])
  useCheckAsTyped(flow, input)

  const done = state.phase === 'imported'
  const told = useRef(false)
  useEffect(() => {
    if (!done || told.current) return
    told.current = true
    onFinished()
  }, [done, onFinished])
  // Once imported, the device draft has done its job: it goes when this flow does (clearing it
  // now would empty the reply and, with it, the report on screen).
  const { clear } = draft
  useEffect(
    () => () => {
      if (told.current) clear()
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
  const current = done ? 3 : value.step
  const { form } = value
  const update = (patch: Partial<AiDraft>) => {
    draft.set({ ...value, ...patch })
  }
  const setForm = (patch: Partial<CourseForm>) => {
    update({ form: { ...form, ...patch } })
  }
  const course = done ? courseOf(state.groups) : null

  return (
    <>
      <GuideSteps names={stepNames} current={current + 1} />
      {current === 0 ? (
        <GuideStep
          stepKey="ai-form"
          title={text.aboutStep}
          intro={text.ways.ai.line}
          onBack={onBackToStart}
          nextLabel={flowText.buildRequest}
          nextDisabled={form.topic.trim() === ''}
          onNext={() => {
            update({ step: 1 })
          }}
        >
          <Field label={flowText.topic} hint={flowText.topicHint}>
            {(control) => (
              <input
                {...control}
                className="ui-input"
                value={form.topic}
                autoComplete="off"
                onChange={(event) => {
                  setForm({ topic: event.target.value })
                }}
              />
            )}
          </Field>
          <div className="crs-guide-row">
            <Field label={flowText.level}>
              {(control) => (
                <select
                  {...control}
                  className="ui-input"
                  value={form.level}
                  onChange={(event) => {
                    setForm({ level: event.target.value })
                  }}
                >
                  {flowText.levels.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={flowText.language}>
              {(control) => (
                <select
                  {...control}
                  className="ui-input"
                  value={form.language}
                  onChange={(event) => {
                    setForm({ language: event.target.value === 'en' ? 'en' : 'pt' })
                  }}
                >
                  <option value="pt">{coursesStrings.language['pt']}</option>
                  <option value="en">{coursesStrings.language['en']}</option>
                </select>
              )}
            </Field>
            <Field label={flowText.lessons}>
              {(control) => (
                <input
                  {...control}
                  className="ui-input"
                  type="number"
                  min={LESSON_COUNT.min}
                  max={LESSON_COUNT.max}
                  value={form.lessons}
                  onChange={(event) => {
                    const n = Number(event.target.value)
                    if (Number.isFinite(n)) setForm({ lessons: clampLessons(n) })
                  }}
                />
              )}
            </Field>
          </div>
          <Field label={flowText.knows} hint={flowText.knowsHint} optional>
            {(control) => (
              <textarea
                {...control}
                className="ui-input"
                rows={3}
                value={form.knows}
                onChange={(event) => {
                  setForm({ knows: event.target.value })
                }}
              />
            )}
          </Field>
        </GuideStep>
      ) : null}

      {current === 1 ? (
        <GuideStep
          stepKey="ai-request"
          title={text.requestStep}
          intro={
            <ol className="crs-guide-howto">
              {text.requestSteps.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          }
          onBack={() => {
            update({ step: 0 })
          }}
          nextLabel={flowText.toReply}
          nextIcon={<ClipboardPaste />}
          onNext={() => {
            update({ step: 2 })
          }}
        >
          <RequestText request={request} announce={services.announce} />
          <details className="crs-guide-example">
            <summary>{text.exampleSummary}</summary>
            <p className="crs-quiet">{text.exampleIntro}</p>
            <pre>{EXAMPLE_REPLY}</pre>
          </details>
        </GuideStep>
      ) : null}

      {current === 2 ? (
        <GuideStep
          stepKey="ai-reply"
          title={text.replyStep}
          intro={text.replyIntro}
          onBack={() => {
            update({ step: 1 })
          }}
          nextLabel={flowText.import}
          nextIcon={<Download />}
          nextBusy={state.phase === 'importing'}
          nextDisabled={state.phase !== 'ready' || state.nothingNew}
          onNext={() => {
            void flow.run()
          }}
        >
          <PasteField
            label={flowText.reply}
            hint={flowText.replyHint}
            value={reply}
            onChange={(next) => {
              update({ reply: next })
            }}
          />
          <PackageStatus state={state} />
        </GuideStep>
      ) : null}

      {current === 3 ? (
        <GuideStep
          stepKey="ai-done"
          title={text.doneStep}
          intro={course === null ? text.doneNoCourse : text.doneIntro(course)}
          nextLabel={course === null ? flowText.close : flowText.openCourse}
          nextIcon={course === null ? null : <ArrowRight />}
          onNext={() => {
            onClose()
            if (course !== null) onOpenCourse(course)
          }}
          extra={
            course === null ? null : (
              <Button variant="ghost" onClick={onClose}>
                {flowText.close}
              </Button>
            )
          }
        >
          <PackageStatus state={state} />
        </GuideStep>
      ) : null}
    </>
  )
}
