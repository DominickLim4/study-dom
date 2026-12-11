import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react'
import {
  loadModuleRoute,
  type AnyModule,
  type ModuleRoute as ModuleRouteSpec,
  type ScreenProps,
} from '@/kernel'
import { Button, Spinner } from '@/ui'
import { OfflineHint } from './offline/OfflineContext'
import { strings } from './strings'

// A module's screen in a pane: its code arrives on demand (the module's `route.load`); until then
// the pane shows the pane's title there (the module's name, unless its place says another) and its
// "loading" line, and if it fails, its "did not load" line with "Tentar de novo" (which also
// happens by itself when the network comes back). Where the screen draws the pane's header, the
// waiting screen holds the pane's controls. When the screen arrives while the waiting screen's
// title has the keyboard, the screen's own title takes it.

type Screen = ComponentType<ScreenProps<unknown>>

/** Gives `node` to a ref of either kind. */
function setRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (typeof ref === 'function') ref(node)
  else if (ref !== null && ref !== undefined) ref.current = node
}

/**
 * The module's screen once loaded; a failed load is forgotten, so "Tentar de novo" loads again.
 * `arriving` is told just before the screen takes the waiting screen's place.
 */
function useModuleScreen(definition: AnyModule, arriving: () => void) {
  const [loaded, setLoaded] = useState<{ definition: AnyModule; Screen: Screen } | null>(null)
  const [failed, setFailed] = useState<AnyModule | null>(null)
  const [attempt, setAttempt] = useState(0)
  const latestArriving = useRef(arriving)
  useLayoutEffect(() => {
    latestArriving.current = arriving
  })
  useEffect(() => {
    let current = true
    loadModuleRoute(definition).then(
      ({ Screen }) => {
        if (!current) return
        latestArriving.current()
        setLoaded({ definition, Screen })
      },
      () => {
        if (current) setFailed(definition)
      },
    )
    return () => {
      current = false
    }
  }, [definition, attempt])
  const retry = useCallback(() => {
    setFailed(null)
    setAttempt((value) => value + 1)
  }, [])
  const Screen = loaded?.definition === definition ? loaded.Screen : null
  return { Screen, failed: Screen === null && failed === definition, retry }
}

export interface ModuleRouteProps {
  definition: AnyModule
  route: ModuleRouteSpec<unknown>
  /** The route's path and the part after '?', as the module wrote them. */
  path: readonly string[]
  query: string
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  paneChrome?: ReactNode
}

export function ModuleRoute({
  definition,
  route,
  path,
  query,
  headingRef,
  apple,
  paneChrome,
}: ModuleRouteProps) {
  // The waiting screen's title, and whether it had the keyboard when the screen arrived: the
  // screen's own title takes it then (the pane gave it to the waiting title, which goes away).
  const waiting = useRef<HTMLHeadingElement | null>(null)
  const handOver = useRef(false)
  const { Screen, failed, retry } = useModuleScreen(definition, () => {
    handOver.current = waiting.current !== null && document.activeElement === waiting.current
  })
  const title = useRef<HTMLHeadingElement | null>(null)
  useLayoutEffect(() => {
    if (Screen === null || !handOver.current) return
    handOver.current = false
    title.current?.focus({ preventScroll: true })
  }, [Screen])
  const keepWaiting = useCallback(
    (node: HTMLHeadingElement | null) => {
      waiting.current = node
      setRef(headingRef, node)
    },
    [headingRef],
  )
  const keepTitle = useCallback(
    (node: HTMLHeadingElement | null) => {
      title.current = node
      setRef(headingRef, node)
    },
    [headingRef],
  )
  // The same location while the address stays the same: the screen's effects see one place.
  const key = `${path.map(encodeURIComponent).join('/')}?${query}`
  const location = useMemo(
    () => route.location.parse(path, query),
    // `key` stands for path and query, whose arrays are new on each reading of the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route, key],
  )

  if (Screen === null) {
    const header = route.ownsHeader?.(location) === true
    return (
      <div className="notes-loading" aria-busy={!failed}>
        {header ? <div className="notes-loading-tabs">{paneChrome}</div> : null}
        <div className="notes-loading-body">
          <h1 ref={keepWaiting} tabIndex={-1}>
            {route.location.title?.(location) ?? definition.label}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{route.texts.loadFailed}</p>
              <OfflineHint onOnline={retry} />
              <Button size="sm" onClick={retry}>
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {route.texts.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  return <Screen location={location} headingRef={keepTitle} apple={apple} paneChrome={paneChrome} />
}
