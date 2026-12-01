import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { Button, IconButton, Notice, Spinner } from '@/ui'
import type { CaseStatus } from '@/runner'
import type { ProblemTests, TestCase } from '@/vault'
import {
  argsText,
  checkCase,
  draftOf,
  jsonText,
  putCase,
  removeCase,
  type CaseDraft,
  type CaseFields,
  type TestsText,
} from '@/features/problems/case-input'
import type { BufferView } from '@/features/problems/buffer/file-buffer'
import { problemsStrings } from '@/features/problems/strings'
import type { Opened } from './hooks'
import { SaveState } from './FileState'

const text = problemsStrings.cases

export function caseLabel(testCase: Pick<TestCase, 'name'>, index: number): string {
  return testCase.name !== undefined && testCase.name !== ''
    ? testCase.name
    : text.unnamed(index + 1)
}

export interface CasesPanelProps {
  opened: Opened
  view: BufferView | null
  tests: TestsText | null
  /** The status of each case in the last run, by id. */
  results: ReadonlyMap<string, CaseStatus>
  onChange: (tests: ProblemTests) => void
  onCreateTests: () => Promise<void>
  onRetry: () => void
  announce: (
    message: string,
    tone?: 'positive' | 'negative',
    options?: { action?: { label: string; run: () => void } },
  ) => void
}

/** The cases of the problem: list, add, edit and remove, each field checked as it is typed. */
export function CasesPanel(props: CasesPanelProps) {
  const { view, tests } = props
  return (
    <section className="prob-area prob-cases" aria-labelledby="prob-cases-title">
      <header className="prob-area-head">
        <h2 id="prob-cases-title">{text.title}</h2>
        {tests?.ok === true ? (
          <span className="prob-area-meta">
            <span>{text.count(tests.tests.cases.length)}</span>
            <span aria-hidden="true">·</span>
            <span>{text.calls}</span>
            <code>{text.entry(tests.tests.entry)}</code>
          </span>
        ) : null}
        {view === null ? null : (
          <span className="prob-area-end">
            <SaveState view={view} />
          </span>
        )}
      </header>
      <div className="prob-area-body">
        <CasesBody {...props} />
      </div>
    </section>
  )
}

function CasesBody({
  opened,
  tests,
  results,
  onChange,
  onCreateTests,
  onRetry,
  announce,
}: CasesPanelProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [failed, setFailed] = useState(false)

  if (opened.kind === 'loading' || opened.kind === 'none') {
    return (
      <p className="prob-quiet" role="status">
        <Spinner size={14} label={null} />
      </p>
    )
  }
  if (opened.kind === 'failed') {
    return (
      <div className="prob-quiet" role="alert">
        <p>{problemsStrings.workspace.readFailed}</p>
        <Button size="sm" onClick={onRetry}>
          {problemsStrings.workspace.retry}
        </Button>
      </div>
    )
  }
  if (opened.kind === 'missing') {
    return (
      <div className="prob-quiet">
        <p>{text.missing}</p>
        <Button
          size="sm"
          busy={creating}
          onClick={() => {
            setCreating(true)
            setFailed(false)
            onCreateTests().then(
              () => {
                setCreating(false)
              },
              () => {
                setCreating(false)
                setFailed(true)
              },
            )
          }}
        >
          {text.createTests}
        </Button>
        {failed ? <p className="prob-failure">{text.createFailed}</p> : null}
      </div>
    )
  }
  if (tests === null) return null
  if (!tests.ok) {
    return (
      <Notice tone="warning" role="status" title={text.invalidTitle}>
        <ul className="prob-problems">
          {tests.problems.map((problem, index) => (
            <li key={index}>
              {problem.message}
              {problem.detail === undefined || problem.detail === '' ? null : (
                <span className="prob-problem-detail"> ({problem.detail})</span>
              )}
            </li>
          ))}
        </ul>
        <p>{text.invalidBody}</p>
      </Notice>
    )
  }

  const current = tests.tests
  const save = (id: string | null, next: CaseFields) => {
    onChange(putCase(current, id, next))
    setEditing(null)
  }
  const remove = (testCase: TestCase, index: number) => {
    const before = current
    onChange(removeCase(current, testCase.id))
    setEditing(null)
    announce(text.removed(caseLabel(testCase, index)), 'positive', {
      action: {
        label: text.undo,
        run: () => {
          onChange(before)
        },
      },
    })
  }

  return (
    <>
      {current.cases.length === 0 && editing !== 'new' ? (
        <p className="prob-quiet-text">{text.none}</p>
      ) : null}
      <ol className="prob-case-list">
        {current.cases.map((testCase, index) =>
          editing === testCase.id ? (
            <li key={testCase.id} className="prob-case" data-editing="">
              <CaseForm
                initial={draftOf(testCase)}
                label={caseLabel(testCase, index)}
                onSave={(next) => {
                  save(testCase.id, next)
                }}
                onCancel={() => {
                  setEditing(null)
                }}
                onRemove={() => {
                  remove(testCase, index)
                }}
              />
            </li>
          ) : (
            <li key={testCase.id} className="prob-case" data-result={results.get(testCase.id)}>
              <span className="prob-case-mark" aria-hidden="true" />
              <span className="prob-case-main">
                <span className="prob-case-name">
                  {caseLabel(testCase, index)}
                  {results.has(testCase.id) ? (
                    <span className="ui-visually-hidden">
                      {`: ${problemsStrings.run.caseStatus[results.get(testCase.id) ?? 'not-run']}`}
                    </span>
                  ) : null}
                </span>
                <code className="prob-case-io">
                  {argsText(testCase.args)} {text.arrow} {jsonText(testCase.expected)}
                </code>
              </span>
              <span className="prob-case-actions">
                <IconButton
                  label={text.edit(caseLabel(testCase, index))}
                  icon={<Pencil />}
                  onClick={() => {
                    setEditing(testCase.id)
                  }}
                />
                <IconButton
                  label={text.remove(caseLabel(testCase, index))}
                  icon={<Trash2 />}
                  onClick={() => {
                    remove(testCase, index)
                  }}
                />
              </span>
            </li>
          ),
        )}
        {editing === 'new' ? (
          <li className="prob-case" data-editing="">
            <CaseForm
              initial={{ name: '', args: '', expected: '' }}
              label={text.unnamed(current.cases.length + 1)}
              onSave={(next) => {
                save(null, next)
              }}
              onCancel={() => {
                setEditing(null)
              }}
            />
          </li>
        ) : null}
      </ol>
      {editing === 'new' ? null : (
        <Button
          size="sm"
          variant="ghost"
          icon={<Plus />}
          className="prob-add-case"
          onClick={() => {
            setEditing('new')
          }}
        >
          {text.add}
        </Button>
      )}
    </>
  )
}

function CaseForm({
  initial,
  label,
  onSave,
  onCancel,
  onRemove,
}: {
  initial: CaseDraft
  label: string
  onSave: (next: CaseFields) => void
  onCancel: () => void
  onRemove?: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState(initial)
  const [touched, setTouched] = useState<Record<keyof CaseDraft, boolean>>({
    name: false,
    args: false,
    expected: false,
  })
  const [submitted, setSubmitted] = useState(false)
  const check = checkCase(draft)
  const show = (field: keyof CaseDraft) => submitted || touched[field]

  const set = (field: keyof CaseDraft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }))
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }))
  }
  const submit = () => {
    setSubmitted(true)
    if (check.testCase !== null) onSave(check.testCase)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onCancel()
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      submit()
    }
  }

  const error = (field: keyof CaseDraft) => {
    const result = check[field]
    return show(field) && !result.ok ? result.message : null
  }

  return (
    <form
      className="prob-case-form"
      aria-label={label}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      noValidate
    >
      <div className="prob-field">
        <label htmlFor={`${id}-name`}>{text.name}</label>
        <input
          id={`${id}-name`}
          className="prob-input"
          value={draft.name}
          placeholder={text.namePlaceholder}
          autoComplete="off"
          onChange={(event) => {
            set('name', event.target.value)
          }}
        />
        {error('name') === null ? null : <p className="prob-field-error">{error('name')}</p>}
      </div>
      {(['args', 'expected'] as const).map((field) => (
        <div key={field} className="prob-field">
          <label htmlFor={`${id}-${field}`}>{field === 'args' ? text.args : text.expected}</label>
          <textarea
            id={`${id}-${field}`}
            className="prob-input prob-code-text"
            rows={field === 'args' ? 2 : 1}
            value={draft[field]}
            placeholder={field === 'args' ? text.argsPlaceholder : text.expectedPlaceholder}
            spellCheck={false}
            autoComplete="off"
            autoFocus={field === 'args' && initial.args === ''}
            aria-invalid={error(field) !== null}
            aria-describedby={error(field) === null ? undefined : `${id}-${field}-error`}
            onChange={(event) => {
              set(field, event.target.value)
            }}
          />
          {error(field) === null ? null : (
            <p id={`${id}-${field}-error`} className="prob-field-error" aria-live="polite">
              {error(field)}
            </p>
          )}
        </div>
      ))}
      <div className="prob-case-form-actions">
        {onRemove === undefined ? null : (
          <Button size="sm" variant="ghost" className="prob-case-remove" onClick={onRemove}>
            {text.removeShort}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {text.cancel}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={check.testCase === null}>
          {text.save}
        </Button>
      </div>
    </form>
  )
}
