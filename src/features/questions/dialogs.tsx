import { Copy, Plus, Trash2 } from 'lucide-react'
import { useCallback, useId, useMemo, useRef, useState, type SyntheticEvent } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, useSession } from '@/session'
import { Button, Dialog, DialogContent, IconButton, SegmentedControl } from '@/ui'
import { Field } from '@/ui/Guide'
import {
  QUESTION_LIMITS,
  affectsQuestions,
  basename,
  folderName,
  isQuestionTopicPath,
  questionsPrompt,
  type IndexedQuestionTopic,
  type VaultIndex,
} from '@/vault'
import {
  QuestionInputError,
  addQuestions,
  createQuestionTopic,
  readPastedQuestions,
  updateQuestion,
  type TopicQuestion,
} from '@/vault/lazy'
import {
  checkQuestionForm,
  emptyQuestionForm,
  formOfQuestion,
  rowKey,
  type QuestionErrors,
  type QuestionForm,
  type QuestionKind,
} from './form'
import { letter, questionsStrings } from './strings'
import './questions.css'

const f = questionsStrings.form
const t = questionsStrings.topicDialog
const p = questionsStrings.paste

const readBank = (index: VaultIndex) => index.questions()

/** My topics, for the "Tema" and "Gravar em" choices. */
function useOwnTopics(): IndexedQuestionTopic[] {
  const bank = useIndexData(readBank, affectsQuestions)
  return useMemo(
    () =>
      bank.status === 'ready' ? bank.value.topics.filter((topic) => topic.source === 'own') : [],
    [bank],
  )
}

/** The topic a write goes to: one of mine, or a new one made first. */
type Destination = { kind: 'topic'; path: VaultPath } | { kind: 'new'; title: string }

const NEW = ''

function TopicChoice({
  label,
  hint,
  topics,
  value,
  error,
  onChange,
}: {
  label: string
  hint?: string
  topics: readonly IndexedQuestionTopic[]
  value: Destination
  error: string | null
  onChange: (value: Destination) => void
}) {
  return (
    <div className="qz-topic-choice">
      <Field
        label={label}
        {...(hint === undefined ? {} : { hint })}
        error={value.kind === 'topic' ? error : null}
      >
        {(control) => (
          <select
            {...control}
            className="ui-input qz-select"
            value={value.kind === 'topic' ? value.path : NEW}
            onChange={(event) => {
              const path = event.currentTarget.value
              onChange(path === NEW ? { kind: 'new', title: '' } : { kind: 'topic', path })
            }}
          >
            {value.kind === 'topic' && !topics.some((topic) => topic.path === value.path) ? (
              <option value={value.path}>{basename(value.path).replace(/\.md$/iu, '')}</option>
            ) : null}
            {topics.map((topic) => (
              <option key={topic.path} value={topic.path}>
                {[...topic.groups, topic.title].join(' › ')}
              </option>
            ))}
            <option value={NEW}>{f.newTopicOption}</option>
          </select>
        )}
      </Field>
      {value.kind === 'new' ? (
        <Field label={f.newTopicName} error={error}>
          {(control) => (
            <input
              {...control}
              className="ui-input"
              autoComplete="off"
              placeholder={t.namePlaceholder}
              value={value.title}
              onChange={(event) => {
                onChange({ kind: 'new', title: event.currentTarget.value })
              }}
            />
          )}
        </Field>
      ) : null}
    </div>
  )
}

function initialDestination(
  topics: readonly IndexedQuestionTopic[],
  wanted: VaultPath | undefined,
): Destination {
  // The topic asked for, even before the index lists it (it may have just been made).
  if (wanted !== undefined && isQuestionTopicPath(wanted)) return { kind: 'topic', path: wanted }
  const first = topics[0]
  return first === undefined ? { kind: 'new', title: '' } : { kind: 'topic', path: first.path }
}

/** Writes to `destination`, making the topic first when it is new; the topic's path. */
async function topicPath(fs: ReturnType<typeof useOpenVault>['fs'], destination: Destination) {
  if (destination.kind === 'topic') return destination.path
  return (await createQuestionTopic(fs, { title: destination.title, groups: [] })).path
}

function destinationError(destination: Destination): string | null {
  if (destination.kind === 'topic') return null
  const title = destination.title.trim()
  if (title === '') return f.errors.topic
  if (title.length > QUESTION_LIMITS.maxTitleLength) return t.nameTooLong
  return null
}

// ---- Nova questão / Editar questão ----------------------------------------------------------

export type QuestionDialogMode =
  { kind: 'new'; topic?: VaultPath } | { kind: 'edit'; path: VaultPath; question: TopicQuestion }

export interface QuestionDialogProps {
  mode: QuestionDialogMode | null
  onClose: () => void
  /** After a save: the topic written to, and a line for the announcer. */
  onSaved: (path: VaultPath, message: string) => void
}

export function QuestionDialog({ mode, onClose, onSaved }: QuestionDialogProps) {
  return (
    <Dialog
      open={mode !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {mode === null ? null : (
        <DialogContent
          title={mode.kind === 'new' ? f.newTitle : f.editTitle}
          className="qz-dialog qz-question-dialog"
        >
          <QuestionFormView
            key={mode.kind === 'edit' ? mode.question.id : 'new'}
            mode={mode}
            onClose={onClose}
            onSaved={onSaved}
          />
        </DialogContent>
      )}
    </Dialog>
  )
}

function QuestionFormView({
  mode,
  onClose,
  onSaved,
}: {
  mode: QuestionDialogMode
  onClose: () => void
  onSaved: QuestionDialogProps['onSaved']
}) {
  const vault = useOpenVault()
  const session = useSession()
  const topics = useOwnTopics()
  const [value, setValue] = useState<QuestionForm>(() =>
    mode.kind === 'edit' ? formOfQuestion(mode.question.content) : emptyQuestionForm('choice'),
  )
  const [destination, setDestination] = useState<Destination | null>(null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const root = useRef<HTMLFormElement>(null)
  const again = useRef(false)

  const where =
    mode.kind === 'edit'
      ? ({ kind: 'topic', path: mode.path } as Destination)
      : (destination ?? initialDestination(topics, mode.topic))
  const checked = checkQuestionForm(value)
  const whereError = mode.kind === 'new' ? destinationError(where) : null
  const errors: QuestionErrors = tried ? checked.errors : {}

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy) return
    setTried(true)
    const content = checked.content
    if (content === null || whereError !== null) {
      requestAnimationFrame(() => {
        root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    setBusy(true)
    setFailure(null)
    void (async () => {
      try {
        if (mode.kind === 'edit') {
          await session.flushPending(mode.path)
          const result = await updateQuestion(
            vault.fs,
            mode.path,
            mode.question.id,
            content,
            mode.question.content,
          )
          if (result.kind === 'saved') {
            onSaved(mode.path, f.saved)
            onClose()
          } else if (result.kind === 'question-changed') {
            // Checked again against what this dialog showed, every time: a second press never
            // writes over the change.
            setFailure(questionsStrings.topic.changed)
          } else {
            setFailure(questionsStrings.topic.gone)
          }
          return
        }
        const path = await topicPath(vault.fs, where)
        // Made now: a second try writes to it rather than making another.
        if (where.kind === 'new') setDestination({ kind: 'topic', path })
        await session.flushPending(path)
        const result = await addQuestions(vault.fs, path, [content])
        if (result.kind !== 'saved') {
          setFailure(p.missingTopic)
          return
        }
        onSaved(path, f.saved)
        if (again.current) {
          setDestination({ kind: 'topic', path })
          setValue(emptyQuestionForm(value.kind))
          setTried(false)
          requestAnimationFrame(() => {
            root.current?.querySelector<HTMLElement>('textarea')?.focus()
          })
        } else {
          onClose()
        }
      } catch (error) {
        setFailure(
          error instanceof QuestionInputError ? f.errors.block : questionsStrings.topic.failed,
        )
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <form ref={root} className="qz-form" noValidate onSubmit={submit}>
      {mode.kind === 'new' ? (
        <TopicChoice
          label={f.topic}
          hint={f.topicHint}
          topics={topics}
          value={where}
          error={tried ? whereError : null}
          onChange={setDestination}
        />
      ) : null}
      <div className="qz-form-row">
        <span className="qz-panel-label" aria-hidden="true">
          {f.kind}
        </span>
        <SegmentedControl<QuestionKind>
          label={f.kind}
          value={value.kind}
          options={[
            { value: 'choice', label: f.choice },
            { value: 'truefalse', label: f.truefalse },
          ]}
          onValueChange={(kind) => {
            setValue({ ...value, kind })
          }}
        />
      </div>
      <QuestionFields value={value} errors={errors} onChange={setValue} />
      {failure === null && errors['block'] === undefined ? null : (
        <p className="ui-field-error" role="alert">
          {failure ?? errors['block']}
        </p>
      )}
      <footer className="qz-form-footer">
        <Button variant="ghost" onClick={onClose}>
          {f.cancel}
        </Button>
        {mode.kind === 'new' ? (
          <Button
            type="submit"
            disabled={busy}
            onClick={() => {
              again.current = true
            }}
          >
            {f.saveAndNew}
          </Button>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          onClick={() => {
            again.current = false
          }}
        >
          {mode.kind === 'new' ? f.save : f.apply}
        </Button>
      </footer>
    </form>
  )
}

function TextArea({
  control,
  value,
  rows = 3,
  onChange,
}: {
  control: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }
  value: string
  rows?: number
  onChange: (value: string) => void
}) {
  return (
    <textarea
      {...control}
      className="ui-input qz-textarea"
      rows={rows}
      autoComplete="off"
      value={value}
      onChange={(event) => {
        onChange(event.currentTarget.value)
      }}
    />
  )
}

function QuestionFields({
  value,
  errors,
  onChange,
}: {
  value: QuestionForm
  errors: QuestionErrors
  onChange: (value: QuestionForm) => void
}) {
  const id = useId()
  const set = (patch: Partial<QuestionForm>) => {
    onChange({ ...value, ...patch })
  }
  const optionsError = errors['options'] ?? errors['answer'] ?? null
  return (
    <>
      <Field
        label={value.kind === 'truefalse' ? f.statement : f.question}
        hint={f.questionHint}
        error={errors['question'] ?? null}
      >
        {(control) => (
          <TextArea
            control={control}
            value={value.question}
            onChange={(question) => {
              set({ question })
            }}
          />
        )}
      </Field>
      {value.kind === 'truefalse' ? (
        <div className="qz-form-row">
          <span className="qz-panel-label" aria-hidden="true">
            {f.truth}
          </span>
          <div
            className="qz-truth"
            role="radiogroup"
            aria-label={f.truth}
            aria-invalid={optionsError === null ? undefined : true}
          >
            {(['true', 'false'] as const).map((truth) => (
              <label
                key={truth}
                className="qz-truth-option"
                data-chosen={value.truth === truth || undefined}
              >
                <input
                  type="radio"
                  name={`${id}-truth`}
                  checked={value.truth === truth}
                  onChange={() => {
                    set({ truth })
                  }}
                />
                {truth === 'true' ? f.certo : f.errado}
              </label>
            ))}
          </div>
          {optionsError === null ? null : (
            <p className="ui-field-error" role="alert">
              {optionsError}
            </p>
          )}
        </div>
      ) : (
        <fieldset
          className="qz-form-options"
          aria-describedby={`${id}-hint${optionsError === null ? '' : ` ${id}-error`}`}
        >
          <legend className="ui-field-label">{f.options}</legend>
          <p id={`${id}-hint`} className="ui-field-hint">
            {f.optionsHint}
          </p>
          <ol className="qz-form-option-list">
            {value.options.map((option, index) => {
              const n = index + 1
              const error = errors[`option:${option.key}`] ?? null
              return (
                <li key={option.key} className="qz-form-option">
                  <span className="qz-option-letter" aria-hidden="true">
                    {letter(index)}
                  </span>
                  <input
                    className="ui-input"
                    type="text"
                    autoComplete="off"
                    aria-label={f.option(n)}
                    aria-invalid={error === null ? undefined : true}
                    value={option.text}
                    onChange={(event) => {
                      const typed = event.currentTarget.value
                      set({
                        options: value.options.map((item) =>
                          item.key === option.key ? { ...item, text: typed } : item,
                        ),
                      })
                    }}
                  />
                  <label className="qz-form-right">
                    <input
                      type="checkbox"
                      className="qz-check"
                      checked={option.right}
                      onChange={(event) => {
                        const right = event.currentTarget.checked
                        set({
                          options: value.options.map((item) =>
                            item.key === option.key ? { ...item, right } : item,
                          ),
                        })
                      }}
                    />
                    <span className="ui-visually-hidden">{f.right(n)}</span>
                    <span aria-hidden="true">{f.certo}</span>
                  </label>
                  <IconButton
                    label={f.removeOption(n)}
                    icon={<Trash2 />}
                    disabled={value.options.length <= 2}
                    onClick={() => {
                      set({ options: value.options.filter((item) => item.key !== option.key) })
                    }}
                  />
                  {error === null ? null : <p className="ui-field-error">{error}</p>}
                </li>
              )
            })}
          </ol>
          {optionsError === null ? null : (
            <p id={`${id}-error`} className="ui-field-error" role="alert">
              {optionsError}
            </p>
          )}
          <Button
            size="sm"
            icon={<Plus />}
            disabled={value.options.length >= 10}
            onClick={() => {
              set({ options: [...value.options, { key: rowKey(), text: '', right: false }] })
            }}
          >
            {f.addOption}
          </Button>
        </fieldset>
      )}
      <Field
        label={f.explanation}
        hint={f.explanationHint}
        optional
        error={errors['explanation'] ?? null}
      >
        {(control) => (
          <TextArea
            control={control}
            value={value.explanation}
            rows={2}
            onChange={(explanation) => {
              set({ explanation })
            }}
          />
        )}
      </Field>
    </>
  )
}

// ---- Novo tema --------------------------------------------------------------------------------

export interface TopicDialogProps {
  open: boolean
  onClose: () => void
  onCreated: (path: VaultPath, message: string) => void
}

export function TopicDialog({ open, onClose, onCreated }: TopicDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {open ? (
        <DialogContent title={t.title} description={t.description} className="qz-dialog">
          <TopicForm onClose={onClose} onCreated={onCreated} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function TopicForm({ onClose, onCreated }: Omit<TopicDialogProps, 'open'>) {
  const vault = useOpenVault()
  const topics = useOwnTopics()
  const listId = useId()
  const [title, setTitle] = useState('')
  const [group, setGroup] = useState('')
  const [errors, setErrors] = useState<{ title?: string; group?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const groups = useMemo(
    () => [...new Set(topics.map((topic) => topic.groups[0]).filter((name) => name !== undefined))],
    [topics],
  )

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy) return
    const name = title.trim()
    const next: typeof errors = {}
    if (name === '') next.title = t.nameMissing
    else if (name.length > QUESTION_LIMITS.maxTitleLength) next.title = t.nameTooLong
    const folder = group.trim() === '' ? null : folderName(group)
    if (group.trim() !== '' && folder === null) next.group = t.groupInvalid
    setErrors(next)
    if (Object.keys(next).length > 0) {
      requestAnimationFrame(() => {
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    setBusy(true)
    createQuestionTopic(vault.fs, { title: name, groups: folder === null ? [] : [folder] }).then(
      ({ path }) => {
        setBusy(false)
        onCreated(path, t.created(name))
        onClose()
      },
      () => {
        setBusy(false)
        setErrors({ form: t.failed })
      },
    )
  }

  return (
    <form ref={formRef} className="qz-form" noValidate onSubmit={submit}>
      <Field label={t.name} error={errors.title ?? null}>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            autoComplete="off"
            placeholder={t.namePlaceholder}
            value={title}
            onChange={(event) => {
              setTitle(event.currentTarget.value)
            }}
          />
        )}
      </Field>
      <Field label={t.group} hint={t.groupHint} optional error={errors.group ?? null}>
        {(control) => (
          <>
            <input
              {...control}
              className="ui-input"
              autoComplete="off"
              list={listId}
              value={group}
              onChange={(event) => {
                setGroup(event.currentTarget.value)
              }}
            />
            <datalist id={listId}>
              {groups.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      {errors.form === undefined ? null : (
        <p className="ui-field-error" role="alert">
          {errors.form}
        </p>
      )}
      <footer className="qz-form-footer">
        <Button variant="ghost" onClick={onClose}>
          {f.cancel}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {t.create}
        </Button>
      </footer>
    </form>
  )
}

// ---- Importar questões… / Gerar com IA ------------------------------------------------------

export interface PasteDialogProps {
  request: { mode: 'paste' | 'generate'; topic?: VaultPath } | null
  onClose: () => void
  onWritten: (path: VaultPath, message: string) => void
}

export function PasteDialog({ request, onClose, onWritten }: PasteDialogProps) {
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {request === null ? null : (
        <DialogContent
          title={request.mode === 'paste' ? p.importTitle : p.generateTitle}
          description={request.mode === 'paste' ? p.importDescription : p.generateDescription}
          className="qz-dialog qz-paste-dialog"
        >
          <PasteForm request={request} onClose={onClose} onWritten={onWritten} />
        </DialogContent>
      )}
    </Dialog>
  )
}

type PromptKind = 'choice' | 'truefalse' | 'both'

function PasteForm({
  request,
  onClose,
  onWritten,
}: {
  request: NonNullable<PasteDialogProps['request']>
  onClose: () => void
  onWritten: PasteDialogProps['onWritten']
}) {
  const vault = useOpenVault()
  const session = useSession()
  const topics = useOwnTopics()
  const promptId = useId()
  const [about, setAbout] = useState('')
  const [count, setCount] = useState(10)
  const [kind, setKind] = useState<PromptKind>('both')
  const [copied, setCopied] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [destination, setDestination] = useState<Destination | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [tried, setTried] = useState(false)

  const where = destination ?? initialDestination(topics, request.topic)
  const topicTitle =
    where.kind === 'topic'
      ? (topics.find((topic) => topic.path === where.path)?.title ??
        basename(where.path).replace(/\.md$/iu, ''))
      : where.title.trim()
  const subject = about.trim() === '' ? topicTitle : about.trim()
  // Without a subject there is nothing to ask for: the field says so instead.
  const prompt = subject === '' ? '' : questionsPrompt({ topic: subject, count, kind })
  const read = useMemo(() => (reply.trim() === '' ? null : readPastedQuestions(reply)), [reply])
  const ready = read !== null && !('error' in read) ? read.questions : []
  const whereError = destinationError(where)

  const copy = useCallback(() => {
    if (typeof navigator.clipboard === 'undefined') {
      setCopied(p.copyFailed)
      return
    }
    navigator.clipboard.writeText(prompt).then(
      () => {
        setCopied(p.copied)
      },
      () => {
        setCopied(p.copyFailed)
      },
    )
  }, [prompt])

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy || ready.length === 0) return
    setTried(true)
    if (whereError !== null) return
    setBusy(true)
    setFailure(null)
    void (async () => {
      try {
        const path = await topicPath(vault.fs, where)
        // Made now: a second try writes to it rather than making another.
        if (where.kind === 'new') setDestination({ kind: 'topic', path })
        await session.flushPending(path)
        const result = await addQuestions(vault.fs, path, ready)
        if (result.kind !== 'saved') {
          setFailure(p.missingTopic)
          return
        }
        const title = where.kind === 'topic' ? topicTitle : where.title.replace(/\s+/gu, ' ').trim()
        onWritten(path, p.written(ready.length, title))
        onClose()
      } catch {
        setFailure(p.failed)
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <form className="qz-form" noValidate onSubmit={submit}>
      {request.mode === 'generate' ? (
        <section className="qz-prompt" aria-labelledby={`${promptId}-title`}>
          <h3 id={`${promptId}-title`} className="qz-form-subtitle">
            {p.prompt}
          </h3>
          <Field label={p.about} hint={p.aboutHint}>
            {(control) => (
              <input
                {...control}
                className="ui-input"
                autoComplete="off"
                value={about}
                onChange={(event) => {
                  setAbout(event.currentTarget.value)
                }}
              />
            )}
          </Field>
          <div className="qz-prompt-row">
            <Field label={p.count}>
              {(control) => (
                <input
                  {...control}
                  className="ui-input qz-count"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={40}
                  value={count}
                  onChange={(event) => {
                    const value = Number(event.currentTarget.value)
                    if (Number.isFinite(value))
                      setCount(Math.max(1, Math.min(40, Math.round(value))))
                  }}
                />
              )}
            </Field>
            <div className="qz-form-row">
              <span className="qz-panel-label" aria-hidden="true">
                {p.kind}
              </span>
              <SegmentedControl<PromptKind>
                label={p.kind}
                value={kind}
                options={[
                  { value: 'choice', label: f.choice },
                  { value: 'truefalse', label: f.truefalse },
                  { value: 'both', label: p.kindBoth },
                ]}
                onValueChange={setKind}
              />
            </div>
          </div>
          {prompt === '' ? (
            <p className="qz-quiet">{p.aboutMissing}</p>
          ) : (
            <pre className="qz-prompt-text" tabIndex={0} aria-label={p.prompt}>
              {prompt}
            </pre>
          )}
          <div className="qz-prompt-actions">
            <Button icon={<Copy />} disabled={prompt === ''} onClick={copy}>
              {p.copy}
            </Button>
            <span className="qz-quiet" role="status">
              {copied}
            </span>
          </div>
        </section>
      ) : null}

      <Field label={p.reply} hint={p.replyHint}>
        {(control) => (
          <textarea
            {...control}
            className="ui-input qz-textarea qz-paste"
            rows={8}
            spellCheck={false}
            autoComplete="off"
            value={reply}
            onChange={(event) => {
              setReply(event.currentTarget.value)
            }}
          />
        )}
      </Field>

      {read === null ? null : (
        <section className="qz-preview" aria-live="polite" aria-label={p.preview}>
          {'error' in read ? (
            <p className="ui-field-error">{read.error === 'too-large' ? p.tooLarge : p.nothing}</p>
          ) : (
            <>
              <p className="qz-preview-count">
                {read.questions.length === 0 ? p.nothing : p.ready(read.questions.length)}
              </p>
              {read.questions.length === 0 ? null : (
                <ol className="qz-preview-list">
                  {read.questions.slice(0, 50).map((question, index) => (
                    <li key={index} className="qz-preview-item">
                      <span className="qz-preview-question">{question.question}</span>
                      <span className="qz-quiet">
                        {question.options.length === 2 &&
                        question.options.every((option) => /^(certo|errado)$/iu.test(option.trim()))
                          ? f.truefalse
                          : `${f.choice} · ${question.options.length.toLocaleString('pt-BR')}`}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {read.problems.length === 0 ? null : (
                <ul className="qz-preview-problems">
                  {read.problems.slice(0, 20).map((problem) => (
                    <li key={`${String(problem.line)}-${problem.message}`}>
                      {p.problem(
                        problem.line,
                        p.problemCode[problem.code] +
                          (problem.where === '' ? '' : p.field(problem.where)),
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {read.ignored > 0 ? <p className="qz-quiet">{p.ignored(read.ignored)}</p> : null}
              {read.leftOut > 0 ? <p className="qz-quiet">{p.leftOut(read.leftOut)}</p> : null}
            </>
          )}
        </section>
      )}

      <TopicChoice
        label={p.destination}
        topics={topics}
        value={where}
        error={tried ? whereError : null}
        onChange={setDestination}
      />

      {failure === null ? null : (
        <p className="ui-field-error" role="alert">
          {failure}
        </p>
      )}
      <footer className="qz-form-footer">
        <Button variant="ghost" onClick={onClose}>
          {f.cancel}
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={ready.length === 0}>
          {p.write(ready.length)}
        </Button>
      </footer>
    </form>
  )
}
