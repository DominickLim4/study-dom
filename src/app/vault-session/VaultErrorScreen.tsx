import { Download, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ChooseVaultFolder, ImportVault } from '@/features/settings'
import { useSession, useSessionSnapshot, type SessionProblem } from '@/session'
import { Button, Notice } from '@/ui'
import { SCHEMA_VERSION } from '@/vault'
import { strings } from '@/app/strings'
import { SetupFrame } from './SetupFrame'

const text = strings.errors

function copyFor(problem: SessionProblem): {
  title: string
  body: string
  steps: readonly string[]
  detail: string | null
} {
  switch (problem.kind) {
    case 'unavailable':
      return { ...text.unavailable, detail: null }
    case 'pointer':
      return { ...text.pointer, detail: null }
    case 'corrupt':
      return { ...text.corrupt, detail: problem.reason }
    case 'newer-schema':
      return {
        title: text.newerSchema.title,
        body: text.newerSchema.body(problem.found, SCHEMA_VERSION),
        steps: text.newerSchema.steps,
        detail: null,
      }
    case 'unexpected':
      return { ...text.unexpected, detail: problem.detail }
    case 'folder-missing':
      return { ...text.folderMissing, detail: null }
  }
}

/** The folder the computer looks for the vault in, as the person would recognize it. */
function MissingFolder() {
  const session = useSession()
  const [path, setPath] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    session
      .vaultFolders()
      ?.current()
      .then((folder) => {
        if (live) setPath(folder?.path ?? null)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [session])
  if (path === null) return null
  return (
    <dl className="setup-facts">
      <div>
        <dt>{text.folderMissing.where}</dt>
        <dd>{path}</dd>
      </div>
    </dl>
  )
}

/** Each way the vault can fail to open, said plainly, with what the person can do about it. */
export function VaultErrorScreen({ problem }: { problem: SessionProblem }) {
  const session = useSession()
  const { task } = useSessionSnapshot()
  const heading = useRef<HTMLHeadingElement>(null)
  const [exported, setExported] = useState<{ ok: boolean; message: string } | null>(null)
  const copy = copyFor(problem)
  const canExport = session.canExport()
  const reloadFirst = problem.kind === 'newer-schema'

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  async function exportAsIs() {
    const result = await session.exportArchive()
    setExported(
      result.ok
        ? { ok: true, message: text.exportedAsIs(result.fileName) }
        : { ok: false, message: text.exportAsIsFailed },
    )
  }

  return (
    <SetupFrame>
      <div className="setup" data-problem={problem.kind}>
        <header className="setup-header">
          <h1 ref={heading} tabIndex={-1}>
            {copy.title}
          </h1>
          <p>{copy.body}</p>
        </header>
        {problem.kind === 'folder-missing' ? <MissingFolder /> : null}

        <section className="setup-steps" aria-labelledby="setup-steps-title">
          <h2 id="setup-steps-title">{text.whatToDo}</h2>
          <ol>
            {copy.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <div className="setup-actions">
          {canExport ? (
            <Button
              variant="primary"
              icon={<Download aria-hidden="true" />}
              busy={task === 'exporting'}
              disabled={task !== null}
              onClick={() => {
                void exportAsIs()
              }}
            >
              {text.exportAsIs}
            </Button>
          ) : null}
          {problem.kind === 'corrupt' ? <ImportVault /> : null}
          {problem.kind === 'folder-missing' ? (
            <ChooseVaultFolder variant="secondary" label={text.folderMissing.choose} confirmEmpty />
          ) : null}
          <Button
            variant={canExport ? 'secondary' : 'primary'}
            icon={<RotateCw aria-hidden="true" />}
            disabled={task !== null}
            onClick={() => {
              if (reloadFirst) location.reload()
              else void session.open()
            }}
          >
            {reloadFirst ? text.reload : text.retry}
          </Button>
        </div>
        {exported === null ? null : (
          <Notice
            tone={exported.ok ? 'positive' : 'negative'}
            role={exported.ok ? 'status' : 'alert'}
          >
            {exported.message}
          </Notice>
        )}

        {copy.detail === null ? null : (
          <details className="setup-details">
            <summary>{text.technical}</summary>
            <pre>
              <code>{copy.detail}</code>
            </pre>
          </details>
        )}
      </div>
    </SetupFrame>
  )
}
