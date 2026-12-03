import { FilePlus2, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSessionDraft } from '@/session'
import { Button, IconButton, SegmentedControl } from '@/ui'
import { Field, GuideDialog, GuideStep, GuideSteps } from '@/ui/Guide'
import { MarkdownBlocks } from '@/ui/MarkdownBlocks'
import {
  DIFFICULTIES,
  SOLUTION_LANGS,
  createPlannedProblem,
  planProblem,
  plannedFolder,
  solutionStub,
  type ProblemPlan,
} from '@/vault'
import { problemsStrings } from '@/features/problems/strings'
import { markFresh } from './fresh'
import {
  callText,
  checkRow,
  emptyProblemDraft,
  entryError,
  entryOf,
  filledRows,
  isDifficulty,
  isDraftDirty,
  newProblemOf,
  sourceError,
  titleError,
  type CaseRow,
  type ProblemDraft,
} from './model'

const text = problemsStrings.guide
const create = problemsStrings.create

export interface ProblemGuideProps {
  open: boolean
  onClose: () => void
  /** The problem was written in `dir`. */
  onCreated: (dir: VaultPath, title: string) => void
}

type Setter = (next: ProblemDraft | ((previous: ProblemDraft) => ProblemDraft)) => void

/**
 * "Novo problema", one step at a time: what it is, the statement (with a preview), the function
 * and its language, the test cases as a table checked cell by cell, and a preview of the folder
 * and files that are then written exactly as shown.
 */
export function ProblemGuide({ open, onClose, onCreated }: ProblemGuideProps) {
  const vault = useOpenVault()
  const draft = useSessionDraft<ProblemDraft>(
    `problem-guide:${vault.info.vaultId}`,
    emptyProblemDraft,
  )
  return (
    <GuideDialog
      open={open}
      title={create.title}
      dirty={isDraftDirty(draft.value)}
      onClose={(discard) => {
        if (discard) draft.clear()
        onClose()
      }}
    >
      {open ? (
        <ProblemGuideFlow
          draft={draft.value}
          setDraft={draft.set}
          finish={(dir, title) => {
            draft.clear()
            markFresh(dir)
            onClose()
            onCreated(dir, title)
          }}
        />
      ) : null}
    </GuideDialog>
  )
}

function ProblemGuideFlow({
  draft,
  setDraft,
  finish,
}: {
  draft: ProblemDraft
  setDraft: Setter
  finish: (dir: VaultPath, title: string) => void
}) {
  const go = (step: number) => {
    setDraft((previous) => ({ ...previous, step }))
  }
  const back = () => {
    go(draft.step - 1)
  }
  const next = () => {
    go(draft.step + 1)
  }
  const props = { draft, setDraft, onBack: back, onNext: next }
  return (
    <>
      <GuideSteps names={text.steps} current={draft.step} />
      {draft.step === 0 ? (
        <AboutStep draft={draft} setDraft={setDraft} onNext={next} />
      ) : draft.step === 1 ? (
        <StatementStep {...props} />
      ) : draft.step === 2 ? (
        <FunctionStep {...props} />
      ) : draft.step === 3 ? (
        <CasesStep {...props} />
      ) : (
        <ReviewStep draft={draft} onBack={back} finish={finish} />
      )}
    </>
  )
}

function useField(setDraft: Setter) {
  return <K extends keyof ProblemDraft>(key: K, value: ProblemDraft[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }))
  }
}

function AboutStep({
  draft,
  setDraft,
  onNext,
}: {
  draft: ProblemDraft
  setDraft: Setter
  onNext: () => void
}) {
  const set = useField(setDraft)
  const [tried, setTried] = useState(false)
  const nameError = tried ? titleError(draft) : null
  const linkError = sourceError(draft)
  return (
    <GuideStep
      stepKey="about"
      title={text.aboutStep}
      intro={text.aboutIntro}
      nextLabel={text.continue}
      error={nameError ?? linkError}
      onNext={() => {
        setTried(true)
        if (titleError(draft) === null && linkError === null) onNext()
      }}
    >
      <Field label={create.name} hint={text.nameHint} error={nameError}>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            value={draft.title}
            autoComplete="off"
            onChange={(event) => {
              set('title', event.target.value)
            }}
          />
        )}
      </Field>
      <div className="ui-field">
        <span className="ui-field-label" aria-hidden="true">
          {create.difficulty}
        </span>
        <SegmentedControl
          label={create.difficulty}
          value={draft.difficulty === '' ? 'none' : draft.difficulty}
          options={[
            { value: 'none', label: text.difficultyNone },
            ...DIFFICULTIES.map((value) => ({ value, label: problemsStrings.difficulty[value] })),
          ]}
          onValueChange={(value) => {
            set('difficulty', isDifficulty(value) ? value : '')
          }}
        />
      </div>
      <div className="prob-guide-row">
        <Field label={create.topics} hint={text.topicsHint} optional>
          {(control) => (
            <input
              {...control}
              className="ui-input"
              value={draft.topics}
              autoComplete="off"
              onChange={(event) => {
                set('topics', event.target.value)
              }}
            />
          )}
        </Field>
        <Field label={create.patterns} hint={text.patternsHint} optional>
          {(control) => (
            <input
              {...control}
              className="ui-input"
              value={draft.patterns}
              autoComplete="off"
              onChange={(event) => {
                set('patterns', event.target.value)
              }}
            />
          )}
        </Field>
      </div>
      <Field label={create.source} hint={text.sourceHint} error={linkError} optional>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            type="url"
            inputMode="url"
            value={draft.source}
            autoComplete="off"
            onChange={(event) => {
              set('source', event.target.value)
            }}
          />
        )}
      </Field>
    </GuideStep>
  )
}

interface StepProps {
  draft: ProblemDraft
  setDraft: Setter
  onBack: () => void
  onNext: () => void
}

function StatementStep({ draft, setDraft, onBack, onNext }: StepProps) {
  const set = useField(setDraft)
  return (
    <GuideStep
      stepKey="statement"
      title={text.statementStep}
      intro={text.statementIntro}
      onBack={onBack}
      nextLabel={text.continue}
      onNext={onNext}
    >
      <div className="prob-guide-statement">
        <Field label={text.statement} hint={text.statementHint} optional>
          {(control) => (
            <textarea
              {...control}
              className="ui-input prob-guide-statement-input"
              rows={8}
              value={draft.statement}
              onChange={(event) => {
                set('statement', event.target.value)
              }}
            />
          )}
        </Field>
        <section className="prob-guide-preview" aria-label={text.preview}>
          <p className="ui-field-label">{text.preview}</p>
          <MarkdownBlocks
            text={draft.statement}
            empty={<p className="prob-guide-quiet">{text.previewEmpty}</p>}
          />
        </section>
      </div>
    </GuideStep>
  )
}

function FunctionStep({ draft, setDraft, onBack, onNext }: StepProps) {
  const set = useField(setDraft)
  const entry = entryOf(draft)
  const error = entryError(draft)
  return (
    <GuideStep
      stepKey="function"
      title={text.functionStep}
      intro={text.functionIntro}
      onBack={onBack}
      nextLabel={text.continue}
      error={error}
      onNext={() => {
        if (error === null) onNext()
      }}
    >
      <div className="ui-field">
        <span className="ui-field-label" aria-hidden="true">
          {text.language}
        </span>
        <SegmentedControl
          label={text.language}
          value={draft.lang}
          options={SOLUTION_LANGS.map((value) => ({
            value,
            label: problemsStrings.lang[value],
          }))}
          onValueChange={(value) => {
            set('lang', value)
          }}
        />
      </div>
      <Field label={text.entry} hint={text.entryHint(entry)} error={error}>
        {(control) => (
          <input
            {...control}
            className="ui-input prob-code-text"
            value={draft.entry}
            placeholder={entry}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              set('entry', event.target.value)
            }}
          />
        )}
      </Field>
      {error === null ? (
        <section className="prob-guide-starter" aria-label={text.starter}>
          <p className="ui-field-label">{text.starter}</p>
          <pre>
            <code>{solutionStub(draft.lang, entry)}</code>
          </pre>
        </section>
      ) : null}
    </GuideStep>
  )
}

function CasesStep({ draft, setDraft, onBack, onNext }: StepProps) {
  const [tried, setTried] = useState(false)
  const focusRow = useRef<string | null>(null)
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const entry = entryOf(draft)
  const bad = filledRows(draft).filter(({ check }) => !check.ok).length
  const filled = filledRows(draft).length

  useEffect(() => {
    const key = focusRow.current
    if (key === null) return
    focusRow.current = null
    inputs.current.get(key)?.focus()
  })

  const setRow = (key: string, patch: Partial<CaseRow>) => {
    setDraft((previous) => ({
      ...previous,
      cases: previous.cases.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    }))
  }

  return (
    <GuideStep
      stepKey="cases"
      title={text.casesStep}
      intro={text.casesIntro}
      onBack={onBack}
      nextLabel={text.continue}
      error={tried && bad > 0 ? text.fixCases(bad) : null}
      onNext={() => {
        setTried(true)
        if (bad === 0) onNext()
      }}
      extra={
        <Button
          icon={<Plus />}
          onClick={() => {
            const key = `case-${String(draft.nextKey)}`
            focusRow.current = key
            setDraft((previous) => ({
              ...previous,
              nextKey: previous.nextKey + 1,
              cases: [...previous.cases, { key, name: '', args: '', expected: '' }],
            }))
          }}
        >
          {text.addCase}
        </Button>
      }
    >
      <p className="ui-field-hint">{text.argsShape}</p>
      <table className="prob-guide-cases">
        <caption className="ui-visually-hidden">{text.casesTable}</caption>
        <thead>
          <tr>
            <th scope="col">{text.caseName}</th>
            <th scope="col">{text.caseArgs}</th>
            <th scope="col">{text.caseExpected}</th>
            <th scope="col">
              <span className="ui-visually-hidden">{text.removeColumn}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {draft.cases.map((row, index) => {
            const n = index + 1
            const blank =
              row.name.trim() === '' && row.args.trim() === '' && row.expected.trim() === ''
            const check = checkRow(row)
            const show = (typed: string, ok: boolean) =>
              !ok && (tried || typed.trim() !== '') && !blank
            const argsError =
              show(row.args, check.args.ok) && !check.args.ok ? check.args.message : null
            const expectedError =
              show(row.expected, check.expected.ok) && !check.expected.ok
                ? check.expected.message
                : null
            const nameError = !check.name.ok ? check.name.message : null
            const id = `prob-case-${row.key}`
            return (
              <tr key={row.key}>
                <td data-label={text.caseName}>
                  <input
                    ref={(element) => {
                      if (element === null) inputs.current.delete(row.key)
                      else inputs.current.set(row.key, element)
                    }}
                    className="ui-input"
                    aria-label={text.caseNameOf(n)}
                    placeholder={text.namePlaceholder}
                    value={row.name}
                    autoComplete="off"
                    aria-invalid={nameError !== null || undefined}
                    aria-describedby={nameError === null ? undefined : `${id}-name`}
                    onChange={(event) => {
                      setRow(row.key, { name: event.target.value })
                    }}
                  />
                  {nameError === null ? null : (
                    <p id={`${id}-name`} className="ui-field-error">
                      {nameError}
                    </p>
                  )}
                </td>
                <td data-label={text.caseArgs}>
                  <span className="prob-guide-call">
                    <code aria-hidden="true">{entry}(</code>
                    <input
                      className="ui-input prob-code-text"
                      aria-label={text.caseArgsOf(n)}
                      placeholder={text.argsPlaceholder}
                      value={row.args}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={argsError !== null || undefined}
                      aria-describedby={argsError === null ? undefined : `${id}-args`}
                      onChange={(event) => {
                        setRow(row.key, { args: event.target.value })
                      }}
                    />
                    <code aria-hidden="true">)</code>
                  </span>
                  {argsError === null ? null : (
                    <p id={`${id}-args`} className="ui-field-error">
                      {argsError}
                    </p>
                  )}
                </td>
                <td data-label={text.caseExpected}>
                  <input
                    className="ui-input prob-code-text"
                    aria-label={text.caseExpectedOf(n)}
                    placeholder={text.expectedPlaceholder}
                    value={row.expected}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={expectedError !== null || undefined}
                    aria-describedby={expectedError === null ? undefined : `${id}-expected`}
                    onChange={(event) => {
                      setRow(row.key, { expected: event.target.value })
                    }}
                  />
                  {expectedError === null ? null : (
                    <p id={`${id}-expected`} className="ui-field-error">
                      {expectedError}
                    </p>
                  )}
                </td>
                <td className="prob-guide-case-remove">
                  <IconButton
                    label={text.caseRemove(n)}
                    icon={<X />}
                    onClick={() => {
                      setDraft((previous) => ({
                        ...previous,
                        cases: previous.cases.filter((item) => item.key !== row.key),
                      }))
                    }}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {filled === 0 ? <p className="prob-guide-quiet">{text.noCases}</p> : null}
    </GuideStep>
  )
}

function ReviewStep({
  draft,
  onBack,
  finish,
}: {
  draft: ProblemDraft
  onBack: () => void
  finish: (dir: VaultPath, title: string) => void
}) {
  const vault = useOpenVault()
  const input = useMemo(() => newProblemOf(draft), [draft])
  const planned = useMemo<ProblemPlan | null>(() => {
    if (input === null) return null
    try {
      return planProblem(input)
    } catch {
      return null
    }
  }, [input])
  const [dir, setDir] = useState<VaultPath | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (planned === null) return
    let alive = true
    plannedFolder(vault.fs, planned.plan).then(
      (next) => {
        if (alive) setDir(next)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [planned, vault])

  const wanted = planned === null ? null : `${planned.plan.parent}/${planned.plan.stem}`
  return (
    <GuideStep
      stepKey="review"
      title={text.reviewStep}
      intro={text.reviewIntro}
      onBack={onBack}
      nextLabel={text.create}
      nextIcon={<FilePlus2 />}
      nextBusy={busy}
      nextDisabled={planned === null || dir === null}
      error={failure}
      onNext={() => {
        if (planned === null || input === null) return
        setBusy(true)
        setFailure(null)
        createPlannedProblem(vault.fs, planned).then(
          (created) => {
            setBusy(false)
            finish(created.dir, input.title)
          },
          () => {
            setBusy(false)
            setFailure(text.failed)
          },
        )
      }}
    >
      {planned === null || input === null ? null : (
        <dl className="prob-guide-review">
          <dt>{text.folder}</dt>
          <dd>
            <code data-testid="problem-preview-folder">{dir ?? '…'}</code>
            {dir !== null && dir !== wanted ? (
              <p className="prob-guide-quiet">{text.folderTaken}</p>
            ) : null}
          </dd>
          <dt>{text.calls}</dt>
          <dd>
            {(input.cases ?? []).length === 0 ? (
              <p className="prob-guide-quiet">{text.noCalls}</p>
            ) : (
              <ul className="prob-guide-calls">
                {(input.cases ?? []).map((item, index) => (
                  <li key={index}>
                    <code>
                      {callText(planned.entry, item.args)} → {JSON.stringify(item.expected)}
                    </code>
                    {item.name === undefined ? null : (
                      <span className="prob-guide-quiet"> · {item.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </dd>
          <dt>{text.files}</dt>
          <dd>
            <ul className="prob-guide-files">
              {planned.plan.files.map((file) => (
                <li key={file.name}>
                  <details>
                    <summary>
                      <code>{file.name}</code>
                    </summary>
                    <pre>{file.text}</pre>
                  </details>
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      )}
    </GuideStep>
  )
}
