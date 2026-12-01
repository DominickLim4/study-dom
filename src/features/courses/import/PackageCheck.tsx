import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useOpenVault } from '@/session'
import { Notice, Spinner } from '@/ui'
import type { ImportedGroup, PackageInput } from '@/vault/lazy'
import { coursesStrings, packageProblemText } from '@/features/courses/strings'
import { createImportFlow, fileCounts, type ImportFlow, type ImportFlowState } from './flow'

const text = coursesStrings.flow
const CHECK_DELAY_MS = 250

/** The import flow of the open vault for one dialog, and its state. */
export function useImportFlow(): { flow: ImportFlow; state: ImportFlowState } {
  const vault = useOpenVault()
  const flow = useMemo(() => createImportFlow(vault.fs), [vault])
  const state = useSyncExternalStore(flow.subscribe, flow.getState)
  return { flow, state }
}

/** Checks `input` a moment after it stops changing (a paste arrives at once; typing does not). */
export function useCheckAsTyped(flow: ImportFlow, input: PackageInput | null): void {
  useEffect(() => {
    if (input === null) {
      void flow.check(null)
      return
    }
    const timer = setTimeout(() => {
      void flow.check(input)
    }, CHECK_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [flow, input])
}

function GroupList({ groups, done }: { groups: readonly ImportedGroup[]; done: boolean }) {
  return (
    <ul className="crs-groups">
      {groups.map((group) => (
        <li key={`${group.from}->${group.to}`} className="crs-group" data-outcome={group.outcome}>
          <p className="crs-group-head">
            <span className="crs-group-kind">{text.kind[group.kind]}</span>
            <code className="crs-group-path">{group.to}</code>
          </p>
          <p className="crs-quiet">
            {text.outcome[group.outcome]} · {text.files(group.files.length)}
          </p>
          <ul className="crs-group-files">
            {group.files.map((file) => (
              <li key={file.to} data-outcome={file.outcome}>
                <code>{file.to.slice(group.to.length + 1)}</code>
                <span className="crs-quiet">
                  {' '}
                  {done && file.outcome === 'created'
                    ? text.fileOutcome.created
                    : text.fileOutcome[file.outcome]}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}

/** What the vault says about the package: being checked, what is wrong, or what would be made. */
export function PackageStatus({ state }: { state: ImportFlowState }) {
  switch (state.phase) {
    case 'empty':
      return <p className="crs-quiet crs-flow-status">{text.nothingYet}</p>
    case 'checking':
      return (
        <p className="crs-quiet crs-flow-status" role="status">
          <Spinner size={12} label={null} /> {text.checking}
        </p>
      )
    case 'error':
      return (
        <Notice
          tone="negative"
          role="alert"
          title={state.during === 'check' ? text.checkFailed : text.importFailed}
        >
          {text.detail(state.message)}
        </Notice>
      )
    case 'invalid':
      return (
        <div className="crs-flow-result" data-tone="negative">
          <Notice tone="negative" title={text.invalid}>
            <ul className="crs-problems">
              {state.problems.map((problem, index) => (
                <li key={index} data-code={problem.code}>
                  <span className="crs-problem-where">
                    {text.problemAt(problem.path, problem.line)}
                  </span>
                  {problem.where === undefined ? null : (
                    <span className="crs-quiet"> ({problem.where})</span>
                  )}
                  {': '}
                  {packageProblemText(problem)}
                  <span className="crs-problem-detail">{text.detail(problem.message)}</span>
                </li>
              ))}
            </ul>
          </Notice>
          <Notices notices={state.notices} />
        </div>
      )
    case 'ready':
      return (
        <div className="crs-flow-result">
          {state.nothingNew ? (
            <Notice tone="neutral" title={text.alreadyThere} />
          ) : (
            <p className="crs-flow-ready">
              <span className="crs-dot" data-tone="positive" aria-hidden="true" />
              {text.ready} {text.willCreate}:
            </p>
          )}
          <GroupList groups={state.groups} done={false} />
          <IdChanges ids={state.ids} />
          <Notices notices={state.notices} />
        </div>
      )
    case 'importing':
      return (
        <p className="crs-quiet crs-flow-status" role="status">
          <Spinner size={12} label={null} /> {text.import}…
        </p>
      )
    case 'imported': {
      const counts = fileCounts(state.groups)
      return (
        <div className="crs-flow-result">
          {state.failed === undefined ? (
            <Notice tone="positive" title={text.imported}>
              {text.importedCounts(counts.created, counts.skipped, counts.beside)}
            </Notice>
          ) : (
            <Notice tone="negative" role="alert" title={text.importFailed}>
              {text.importedPartly(state.failed.path)} {text.detail(state.failed.message)}
            </Notice>
          )}
          <GroupList groups={state.groups} done />
          <IdChanges ids={state.ids} />
          <Notices notices={state.notices} />
        </div>
      )
    }
  }
}

function IdChanges({ ids }: { ids: Extract<ImportFlowState, { phase: 'ready' }>['ids'] }) {
  if (ids.length === 0) return null
  return (
    <details className="crs-flow-more">
      <summary>
        {text.ids} ({ids.length})
      </summary>
      <ul>
        {ids.map((change, index) => (
          <li key={index}>
            <code>{change.path}</code> · {change.where}:{' '}
            {change.from === undefined ? '' : `${change.from} → `}
            {change.to} <span className="crs-quiet">({text.idReason[change.reason]})</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

function Notices({
  notices,
}: {
  notices: Extract<ImportFlowState, { phase: 'ready' }>['notices']
}) {
  if (notices.length === 0) return null
  return (
    <details className="crs-flow-more">
      <summary>
        {text.notices} ({notices.length})
      </summary>
      <ul>
        {notices.map((notice, index) => (
          <li key={index}>
            {text.problemAt(notice.path, notice.line)}: {notice.message}
          </li>
        ))}
      </ul>
    </details>
  )
}
