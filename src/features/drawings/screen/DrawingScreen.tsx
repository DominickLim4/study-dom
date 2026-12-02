import { CircleAlert, CircleDot, Check, LoaderCircle, ShieldAlert } from 'lucide-react'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from 'react'
import { Button, ConfirmDialog, Notice, Spinner } from '@/ui'
import { isVaultFsError, type VaultPath } from '@/platform/types'
import {
  LARGE_DRAWING_BYTES,
  isDrawingFormatError,
  type DrawingProblem,
  type DrawingScene,
} from '@/vault'
import type { BufferView, DrawingBuffer } from '@/features/drawings/buffer/drawing-buffer'
import type { DrawingsRuntime } from '@/features/drawings/runtime'
import { drawingsStrings } from '@/features/drawings/strings'
import '@/features/drawings/drawings.css'

const text = drawingsStrings

// Excalidraw is most of the weight of drawings: it loads when a drawing is first shown.
const ExcalidrawCanvas = lazy(() => import('./ExcalidrawCanvas'))

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const megabytes = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export type Announce = (message: string, tone?: 'positive' | 'negative') => void

export interface DrawingScreenProps {
  runtime: DrawingsRuntime
  path: VaultPath
  theme: 'light' | 'dark'
  headingRef: Ref<HTMLHeadingElement>
  /** The pane's own controls, at the end of the header. */
  chrome?: ReactNode
  /** The drawing's "⋯" menu (Renomear, Mover para…, Mover para a lixeira), before the pane's controls. */
  fileMenu?: ReactNode
  /** Shown in place of the title while the drawing is renamed. */
  renameField?: ReactNode
  /** F2 on the title: rename the drawing in place. */
  onRename?: () => void
  /** Runs an app command for a key pressed in the canvas; false when the key is not the app's. */
  onAppShortcut: (event: KeyboardEvent) => boolean
  announce: Announce
  /** Shows another drawing here (the copy written when the file was gone). */
  onFollow: (path: VaultPath) => void
  /** The drawing is open in another pane: show it there. False when no pane shows it any more. */
  onShowElsewhere: (path: VaultPath) => boolean
}

type Opening =
  | { kind: 'loading' }
  | { kind: 'open'; buffer: DrawingBuffer }
  | { kind: 'elsewhere' }
  | { kind: 'failed'; reason: DrawingProblem | 'not-found' | 'read' }

function nameOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.excalidraw$/i, '')
}

/** A drawing of the vault in a pane: its header, its save state and Excalidraw below. */
export function DrawingScreen(props: DrawingScreenProps) {
  const { runtime, path, headingRef, chrome, fileMenu, renameField, onRename } = props
  const [opening, setOpening] = useState<Opening>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [holder] = useState(() => Symbol('drawing screen'))

  useEffect(() => {
    let current = true
    runtime.open(path, holder).then(
      (result) => {
        if (!current) {
          if (result.kind === 'open') void runtime.release(path, holder)
          return
        }
        setOpening(result.kind === 'open' ? { kind: 'open', buffer: result.buffer } : result)
      },
      (error: unknown) => {
        if (!current) return
        setOpening({
          kind: 'failed',
          reason: isDrawingFormatError(error)
            ? error.problem
            : isVaultFsError(error, 'not-found')
              ? 'not-found'
              : 'read',
        })
      },
    )
    return () => {
      current = false
      void runtime.release(path, holder)
    }
  }, [runtime, path, holder, attempt])

  const head = (status: ReactNode = null) => (
    <header className="drawing-head">
      {renameField ?? (
        <h1
          ref={headingRef}
          className="drawing-title"
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'F2' && onRename !== undefined) {
              event.preventDefault()
              onRename()
            }
          }}
        >
          {nameOf(path)}
        </h1>
      )}
      {status}
      {fileMenu === undefined || fileMenu === null ? null : (
        <span className="drawing-menu">{fileMenu}</span>
      )}
      {chrome === undefined || chrome === null ? null : (
        <span className="drawing-chrome">{chrome}</span>
      )}
    </header>
  )

  switch (opening.kind) {
    case 'loading':
      return (
        <div className="drawing" aria-busy="true">
          {head()}
          <p className="drawing-wait" role="status">
            <Spinner size={14} label={null} />
            {text.loading}
          </p>
        </div>
      )
    case 'elsewhere':
      return (
        <div className="drawing">
          {head()}
          <div className="drawing-message">
            <p>{text.elsewhere.body}</p>
            <Button
              size="sm"
              onClick={() => {
                if (props.onShowElsewhere(path)) return
                setOpening({ kind: 'loading' })
                setAttempt((value) => value + 1)
              }}
            >
              {text.elsewhere.go}
            </Button>
          </div>
        </div>
      )
    case 'failed':
      return (
        <div className="drawing">
          {head()}
          <Unopened
            reason={opening.reason}
            onRetry={() => {
              setOpening({ kind: 'loading' })
              setAttempt((value) => value + 1)
            }}
          />
        </div>
      )
    case 'open':
      return <OpenDrawing {...props} buffer={opening.buffer} head={head} />
  }
}

/** A drawing that could not be opened: why, and nothing that writes. */
function Unopened({
  reason,
  onRetry,
}: {
  reason: DrawingProblem | 'not-found' | 'read'
  onRetry?: () => void
}) {
  const detail =
    reason === 'not-found'
      ? text.error.notFound
      : reason === 'read'
        ? text.error.read
        : text.error.problem(reason)
  return (
    <div className="drawing-message" role="alert">
      <Notice tone="negative" role="none" title={text.error.title}>
        <p>{detail}</p>
        <p>{text.error.keepsFile}</p>
      </Notice>
      {onRetry === undefined ? null : (
        <Button size="sm" onClick={onRetry}>
          {text.error.retry}
        </Button>
      )}
    </div>
  )
}

function SaveStatus({ view }: { view: BufferView }) {
  const { status } = view
  let label: string
  let tone: 'quiet' | 'busy' | 'attention' = 'quiet'
  let icon = <Check aria-hidden="true" />
  switch (status.kind) {
    case 'saved':
      label =
        view.savedAt === null ? text.status.saved : text.status.savedAt(time.format(view.savedAt))
      break
    case 'dirty':
      label = text.status.dirty
      icon = <CircleDot aria-hidden="true" />
      break
    case 'saving':
      label = text.status.saving
      tone = 'busy'
      icon = <LoaderCircle aria-hidden="true" />
      break
    case 'conflict':
    case 'missing':
    case 'error':
      label =
        status.kind === 'conflict'
          ? text.status.conflict
          : status.kind === 'missing'
            ? text.status.missing
            : text.status.error
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
    case 'unreadable':
      label = text.status.readOnly
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
  }
  const warning = !view.unsaved
    ? null
    : view.draft.kind === 'failed'
      ? text.status.draftFailedDetail(view.draft.code)
      : view.draft.kind === 'too-large'
        ? text.status.draftTooLarge
        : null
  return (
    <p className="drawing-status" data-tone={tone} data-state={status.kind}>
      {icon}
      <span>{label}</span>
      {warning === null ? null : (
        <span className="drawing-status-warning" title={warning}>
          <ShieldAlert aria-hidden="true" />
          <span className="ui-visually-hidden">{warning}</span>
        </span>
      )}
    </p>
  )
}

function OpenDrawing({
  buffer,
  head,
  path,
  theme,
  onAppShortcut,
  announce,
  onFollow,
}: DrawingScreenProps & {
  buffer: DrawingBuffer
  head: (status?: ReactNode) => ReactNode
}) {
  const view = useSyncExternalStore(buffer.subscribe, buffer.getView)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const screen = useRef<HTMLDivElement>(null)

  const onChange = useCallback(
    (scene: DrawingScene, byPerson: boolean) => {
      if (byPerson) buffer.edit(scene)
      else buffer.rebase(scene)
    },
    [buffer],
  )
  // Escape the canvas has no use for gives the keyboard back to the pane: its title.
  const onEscape = useCallback(() => {
    screen.current?.querySelector<HTMLElement>('.drawing-title')?.focus()
  }, [])

  const act = (work: () => Promise<void>, failed: string) => {
    setBusy(true)
    setFailure(null)
    work().then(
      () => {
        setBusy(false)
      },
      () => {
        setBusy(false)
        setFailure(failed)
      },
    )
  }

  const { status } = view
  let banner: ReactNode = null
  if (status.kind === 'conflict') {
    banner = (
      <div className="drawing-banner">
        <Notice tone="warning" role="status" title={text.conflict.title}>
          <p>{text.conflict.body}</p>
          {status.theirs.kind === 'unreadable' ? <p>{text.conflict.theirsUnreadable}</p> : null}
          <div className="drawing-actions">
            <Button
              size="sm"
              variant="primary"
              busy={busy}
              onClick={() => {
                act(() => buffer.keepMine(), text.conflict.failed)
              }}
            >
              {text.conflict.keepMine}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setConfirming(true)
              }}
            >
              {text.conflict.takeTheirs}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                act(async () => {
                  const copy = await buffer.keepBoth()
                  if (copy !== null) announce(text.conflict.keptBoth(nameOf(copy.path)), 'positive')
                }, text.conflict.failed)
              }}
            >
              {text.conflict.keepBoth}
            </Button>
          </div>
          {failure === null ? null : (
            <p className="drawing-failure" role="alert">
              {failure}
            </p>
          )}
        </Notice>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={text.conflict.takeTheirsTitle}
          description={text.conflict.takeTheirsBody}
          confirmLabel={text.conflict.takeTheirs}
          onConfirm={() => {
            setConfirming(false)
            void buffer.takeTheirs()
          }}
        />
      </div>
    )
  } else if (status.kind === 'missing') {
    banner = (
      <div className="drawing-banner">
        <Notice tone="warning" role="status" title={text.missing.title}>
          <p>{view.unsaved ? text.missing.body : text.missing.bodyClean}</p>
          {view.unsaved ? (
            <div className="drawing-actions">
              <Button
                size="sm"
                variant="primary"
                busy={busy}
                onClick={() => {
                  act(async () => {
                    const copy = await buffer.keepBoth()
                    if (copy !== null) onFollow(copy.path)
                  }, text.missing.failed)
                }}
              >
                {text.missing.saveCopy}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  buffer.discard()
                }}
              >
                {text.missing.discard}
              </Button>
            </div>
          ) : null}
          {failure === null ? null : (
            <p className="drawing-failure" role="alert">
              {failure}
            </p>
          )}
        </Notice>
      </div>
    )
  }

  const large =
    view.size >= LARGE_DRAWING_BYTES ? (
      <p className="drawing-note">
        {text.large(`${megabytes.format(view.size / (1024 * 1024))} MB`)}
      </p>
    ) : null

  return (
    <div ref={screen} className="drawing">
      {head(<SaveStatus view={view} />)}
      {banner}
      {large}
      {status.kind === 'unreadable' ? (
        <Unopened reason={status.problem} />
      ) : (
        <Suspense
          fallback={
            <p className="drawing-wait" role="status">
              <Spinner size={14} label={null} />
              {text.loadingEditor}
            </p>
          }
        >
          <ExcalidrawCanvas
            key={view.revision}
            scene={buffer.getScene()}
            appState={appStateOf(buffer)}
            theme={theme}
            onChange={onChange}
            onAppShortcut={onAppShortcut}
            onEscape={onEscape}
            label={text.canvas(nameOf(path))}
          />
        </Suspense>
      )}
    </div>
  )
}

function appStateOf(buffer: DrawingBuffer): Readonly<Record<string, unknown>> | null {
  const appState = buffer.getFile().document['appState']
  return typeof appState === 'object' && appState !== null && !Array.isArray(appState)
    ? (appState as Record<string, unknown>)
    : null
}
