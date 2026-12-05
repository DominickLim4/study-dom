import { Pencil } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { useVaultIndex } from '@/session'
import type { Activity, ActivityInput } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import { Button } from '@/ui'
import { ActivityDialog } from '@/features/courses/writer/ActivityDialog'
import { formOf, type ActivityForm } from '@/features/courses/writer/activity-form'
import { writerStrings } from '@/features/courses/writer/strings'
import type { CoursesServices } from '@/features/courses/services'
import { CardActivityView } from './Card'
import { ExerciseActivityView } from './Exercise'
import { ActivityLinks } from './InlineText'
import { readBlock, type ReadBlock } from './logic'
import { QuizActivityView } from './Quiz'

const text = coursesStrings.activity

export interface ActivityBlockProps {
  language: string
  source: string
  path: VaultPath
  topLevel: boolean
  earlier: readonly { language: string; source: string }[]
  services: CoursesServices
  /** Given while the note is being written: the activity can be changed by its form. */
  replaceSource?: (source: string) => void
}

/** Records an activity answer for the note at `path`, with the note's id as the lesson. */
export type RecordAnswer = (input: Omit<ActivityInput, 'lesson'>) => Promise<void>

function BrokenBlock({
  block,
  source,
}: {
  block: Extract<ReadBlock, { problems: unknown }>
  source: string
}) {
  return (
    <section className="crs-act" data-kind={block.kind} data-broken="">
      <p className="crs-act-kind">{text.kind[block.kind]}</p>
      <p className="crs-act-broken-title">{text.broken}</p>
      <ul className="crs-act-problems">
        {block.problems.map((problem, index) => (
          <li key={index}>
            {text.problem[problem.code]}
            {problem.where === '' ? null : (
              <span className="crs-quiet"> ({text.field(problem.where)})</span>
            )}
            {problem.code === 'shape' || problem.code === 'yaml' ? (
              <span className="crs-act-detail">{problem.message}</span>
            ) : null}
          </li>
        ))}
      </ul>
      <details className="crs-act-source">
        <summary>{text.source}</summary>
        <pre>{source}</pre>
      </details>
    </section>
  )
}

/**
 * An activity block of a note, drawn in place of its code: a quiz, an exercise or a card, or what
 * is wrong with it. Its text is shown as text, never as HTML. Answers go to the event log; the
 * note itself is never written.
 */
export function ActivityBlock({
  language,
  source,
  path,
  topLevel,
  earlier,
  services,
  replaceSource,
}: ActivityBlockProps) {
  const block = useMemo(
    () => readBlock(language, source, { topLevel, earlier }),
    [language, source, topLevel, earlier],
  )
  const index = useVaultIndex()
  const { recordActivity, announce } = services

  const record = useCallback<RecordAnswer>(
    async (input) => {
      let lesson: string | undefined
      try {
        lesson = (await index?.note(path))?.id
      } catch {
        lesson = undefined
      }
      try {
        const result = await recordActivity(lesson === undefined ? input : { ...input, lesson })
        if (result.status === 'queued') announce(text.queued)
        if (result.status === 'failed') announce(text.notRecorded, 'negative')
      } catch {
        announce(text.notRecorded, 'negative')
      }
    },
    [announce, index, path, recordActivity],
  )

  const openLink = useCallback(
    (target: string, beside: boolean) => {
      services.openLink(target, path, beside)
    },
    [path, services],
  )

  if (block === null) return null
  if (!('activity' in block)) return <BrokenBlock block={block} source={source} />
  const { activity } = block
  const view = <ActivityLinks value={openLink}>{activityView(activity)}</ActivityLinks>
  if (replaceSource === undefined) return view
  return (
    <EditableActivity activity={activity} replaceSource={replaceSource} announce={announce}>
      {view}
    </EditableActivity>
  )

  function activityView(activity: Activity) {
    switch (activity.kind) {
      case 'quiz':
        return <QuizActivityView key={activity.id} quiz={activity} record={record} />
      case 'card':
        return <CardActivityView key={activity.id} card={activity} />
      case 'exercise':
        return (
          <ExerciseActivityView
            key={activity.id}
            exercise={activity}
            record={record}
            services={services}
          />
        )
    }
  }
}

/** An activity of a text being written: "Editar atividade" reopens its form on its values. */
function EditableActivity({
  activity,
  replaceSource,
  announce,
  children,
}: {
  activity: Activity
  replaceSource: (source: string) => void
  announce: CoursesServices['announce']
  children: ReactNode
}) {
  const [form, setForm] = useState<ActivityForm | null>(null)
  return (
    <div className="crs-act-editable">
      <div className="crs-act-edit">
        <Button
          size="sm"
          variant="ghost"
          icon={<Pencil />}
          onClick={() => {
            setForm(formOf(activity))
          }}
        >
          {writerStrings.editActivity}
        </Button>
      </div>
      {children}
      <ActivityDialog
        initial={form}
        mode="edit"
        onClose={() => {
          setForm(null)
        }}
        onSubmit={(source) => {
          setForm(null)
          replaceSource(source)
          announce(writerStrings.activitySaved, 'positive')
        }}
      />
    </div>
  )
}
