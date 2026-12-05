import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, Dialog, DialogContent, IconButton } from '@/ui'
import { Field } from '@/ui/Guide'
import { SOLUTION_LANGS, type SolutionLang } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import {
  checkForm,
  rowKey,
  type ActivityForm,
  type CardForm,
  type ExerciseForm,
  type FormErrors,
  type QuizForm,
} from './activity-form'
import { writerStrings } from './strings'

const text = writerStrings
const form = writerStrings.form

export interface ActivityDialogProps {
  /** The form to start from: empty for a new activity, an activity's values to edit it. */
  initial: ActivityForm | null
  mode: 'insert' | 'edit'
  onClose: () => void
  /** The block's text, checked by the reader's rules. */
  onSubmit: (source: string, form: ActivityForm) => void
  /** The keyboard is placed by the caller when the dialog closes (back in the text). */
  placeFocus?: boolean
}

/**
 * An activity written by a form, never as YAML: a question of multiple choice, a card or an
 * exercise. Each field says what is missing beside it; "Inserir" writes the block the slash menu's
 * writer writes, read back by the reader's rules first.
 */
export function ActivityDialog({
  initial,
  mode,
  onClose,
  onSubmit,
  placeFocus = false,
}: ActivityDialogProps) {
  return (
    <Dialog
      open={initial !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {initial === null ? null : (
        <DialogContent
          title={mode === 'insert' ? text.insertTitle[initial.kind] : text.editTitle[initial.kind]}
          className="crs-activity-dialog"
          {...(placeFocus
            ? {
                onCloseAutoFocus: (event: Event) => {
                  event.preventDefault()
                },
              }
            : {})}
        >
          <ActivityFormView initial={initial} mode={mode} onClose={onClose} onSubmit={onSubmit} />
        </DialogContent>
      )}
    </Dialog>
  )
}

function ActivityFormView({
  initial,
  mode,
  onClose,
  onSubmit,
}: Omit<ActivityDialogProps, 'initial' | 'placeFocus'> & { initial: ActivityForm }) {
  const [value, setValue] = useState<ActivityForm>(initial)
  const [tried, setTried] = useState(false)
  const root = useRef<HTMLFormElement>(null)
  const checked = checkForm(value)
  const errors: FormErrors = tried ? checked.errors : {}
  const focusError = useRef(false)

  useEffect(() => {
    if (!focusError.current) return
    focusError.current = false
    root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  })

  return (
    <form
      ref={root}
      className="crs-activity-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setTried(true)
        if (checked.source === null) {
          focusError.current = true
          return
        }
        onSubmit(checked.source, value)
      }}
    >
      {value.kind === 'quiz' ? (
        <QuizFields value={value} errors={errors} onChange={setValue} />
      ) : value.kind === 'card' ? (
        <CardFields value={value} errors={errors} onChange={setValue} />
      ) : (
        <ExerciseFields value={value} errors={errors} onChange={setValue} />
      )}
      <div className="crs-activity-actions">
        {errors['block'] === undefined ? null : (
          <p className="crs-activity-problem" role="alert">
            {errors['block']}
          </p>
        )}
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary">
          {mode === 'insert' ? text.insert : text.apply}
        </Button>
      </div>
    </form>
  )
}

function TextArea({
  control,
  value,
  rows = 3,
  code = false,
  onChange,
}: {
  control: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }
  value: string
  rows?: number
  code?: boolean
  onChange: (value: string) => void
}) {
  return (
    <textarea
      {...control}
      className="ui-input crs-activity-textarea"
      data-code={code ? '' : undefined}
      rows={rows}
      spellCheck={!code}
      autoComplete="off"
      value={value}
      onChange={(event) => {
        onChange(event.currentTarget.value)
      }}
    />
  )
}

interface FieldsProps<T> {
  value: T
  errors: FormErrors
  onChange: (value: T) => void
}

function QuizFields({ value, errors, onChange }: FieldsProps<QuizForm>) {
  const set = (patch: Partial<QuizForm>) => {
    onChange({ ...value, ...patch })
  }
  const legendId = useId()
  const optionsError = errors['options'] ?? errors['answer'] ?? null
  return (
    <>
      <Field label={form.question} hint={form.questionHint} error={errors['question'] ?? null}>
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
      <fieldset
        className="crs-activity-options"
        aria-describedby={`${legendId}-hint${optionsError === null ? '' : ` ${legendId}-error`}`}
      >
        <legend className="ui-field-label">{form.options}</legend>
        <p id={`${legendId}-hint`} className="ui-field-hint">
          {form.optionsHint}
        </p>
        <ol className="crs-activity-option-list">
          {value.options.map((option, index) => {
            const n = index + 1
            const error = errors[`option:${option.key}`] ?? null
            return (
              <li key={option.key} className="crs-activity-option">
                <label className="crs-activity-right">
                  <input
                    type="checkbox"
                    checked={option.right}
                    aria-label={form.right(n)}
                    onChange={(event) => {
                      const right = event.currentTarget.checked
                      set({
                        options: value.options.map((item) =>
                          item.key === option.key ? { ...item, right } : item,
                        ),
                      })
                    }}
                  />
                </label>
                <input
                  className="ui-input"
                  type="text"
                  autoComplete="off"
                  aria-label={form.option(n)}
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
                <IconButton
                  label={form.removeOption(n)}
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
          <p id={`${legendId}-error`} className="ui-field-error" role="alert">
            {optionsError}
          </p>
        )}
        <Button
          size="sm"
          icon={<Plus />}
          disabled={value.options.length >= 10}
          onClick={() => {
            set({ options: [...value.options, { key: rowKey('o'), text: '', right: false }] })
          }}
        >
          {form.addOption}
        </Button>
      </fieldset>
      <Field
        label={form.explanation}
        hint={form.explanationHint}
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

function CardFields({ value, errors, onChange }: FieldsProps<CardForm>) {
  const side = (field: 'front' | 'back', label: string, hint: string, image?: string) => (
    <Field label={label} hint={hint} error={errors[field] ?? null}>
      {(control) => (
        <>
          <TextArea
            control={control}
            value={value[field]}
            onChange={(typed) => {
              onChange({ ...value, [field]: typed })
            }}
          />
          {image === undefined ? null : <p className="ui-field-hint">{form.imageKept}</p>}
        </>
      )}
    </Field>
  )
  return (
    <>
      {side('front', form.front, form.frontHint, value.frontImage)}
      {side('back', form.back, form.backHint, value.backImage)}
    </>
  )
}

function ExerciseFields({ value, errors, onChange }: FieldsProps<ExerciseForm>) {
  const set = (patch: Partial<ExerciseForm>) => {
    onChange({ ...value, ...patch })
  }
  const casesId = useId()
  const setRow = (key: string, patch: Partial<ExerciseForm['cases'][number]>) => {
    set({ cases: value.cases.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }
  const cell = (key: string, field: 'name' | 'args' | 'expected', label: string): ReactNode => {
    const error = errors[`case:${key}:${field}`] ?? null
    const row = value.cases.find((item) => item.key === key)
    const id = `${casesId}-${key}-${field}`
    return (
      <>
        <input
          id={id}
          className="ui-input"
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : `${id}-error`}
          placeholder={
            field === 'args'
              ? form.argsPlaceholder
              : field === 'expected'
                ? form.expectedPlaceholder
                : undefined
          }
          value={row?.[field] ?? ''}
          onChange={(event) => {
            setRow(key, { [field]: event.currentTarget.value })
          }}
        />
        {error === null ? null : (
          <p id={`${id}-error`} className="ui-field-error">
            {error}
          </p>
        )}
      </>
    )
  }
  return (
    <>
      <Field label={form.prompt} hint={form.promptHint} error={errors['prompt'] ?? null}>
        {(control) => (
          <TextArea
            control={control}
            value={value.prompt}
            onChange={(prompt) => {
              set({ prompt })
            }}
          />
        )}
      </Field>
      <div className="crs-activity-row">
        <Field label={form.lang}>
          {(control) => (
            <select
              {...control}
              className="ui-input crs-activity-select"
              value={value.lang}
              onChange={(event) => {
                set({ lang: event.currentTarget.value as SolutionLang })
              }}
            >
              {SOLUTION_LANGS.map((lang) => (
                <option key={lang} value={lang}>
                  {coursesStrings.activity.langs[lang] ?? lang}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={form.entry} hint={form.entryHint} error={errors['entry'] ?? null}>
          {(control) => (
            <input
              {...control}
              className="ui-input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={value.entry}
              onChange={(event) => {
                set({ entry: event.currentTarget.value })
              }}
            />
          )}
        </Field>
      </div>
      <Field
        label={form.starter}
        hint={form.starterHint}
        optional
        error={errors['starter'] ?? null}
      >
        {(control) => (
          <TextArea
            control={control}
            value={value.starter}
            rows={4}
            code
            onChange={(starter) => {
              set({ starter })
            }}
          />
        )}
      </Field>
      <div className="crs-activity-cases">
        <p className="ui-field-label" id={`${casesId}-label`}>
          {form.cases}
        </p>
        <p className="ui-field-hint">{form.casesHint}</p>
        <table className="crs-activity-table" aria-labelledby={`${casesId}-label`}>
          <caption className="ui-visually-hidden">{form.casesTable}</caption>
          <thead>
            <tr>
              <th scope="col">{form.caseName}</th>
              <th scope="col">{form.caseArgs}</th>
              <th scope="col">{form.caseExpected}</th>
              <th scope="col">
                <span className="ui-visually-hidden">{text.cancel}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {value.cases.map((row, index) => {
              const n = index + 1
              return (
                <tr key={row.key}>
                  <td data-label={form.caseName}>{cell(row.key, 'name', form.caseNameOf(n))}</td>
                  <td data-label={form.caseArgs}>
                    <div className="crs-activity-call">
                      <code aria-hidden="true">{`${value.entry.trim() || 'f'}(`}</code>
                      {cell(row.key, 'args', form.caseArgsOf(n))}
                      <code aria-hidden="true">)</code>
                    </div>
                  </td>
                  <td data-label={form.caseExpected}>
                    {cell(row.key, 'expected', form.caseExpectedOf(n))}
                  </td>
                  <td className="crs-activity-case-remove">
                    <IconButton
                      label={form.removeCase(n)}
                      icon={<Trash2 />}
                      onClick={() => {
                        set({ cases: value.cases.filter((item) => item.key !== row.key) })
                      }}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {errors['cases'] === undefined ? null : (
          <p className="ui-field-error" role="alert">
            {errors['cases']}
          </p>
        )}
        <Button
          size="sm"
          icon={<Plus />}
          onClick={() => {
            set({ cases: [...value.cases, { key: rowKey('c'), name: '', args: '', expected: '' }] })
          }}
        >
          {form.addCase}
        </Button>
      </div>
    </>
  )
}
