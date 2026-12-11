import {
  useCallback,
  useEffect,
  useMemo,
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
// waiting screen holds the pane's controls.

type Screen = ComponentType<ScreenProps<unknown>>

/** The module's screen once loaded; a failed load is forgotten, so "Tentar de novo" loads again. */
function useModuleScreen(definition: AnyModule) {
  const [loaded, setLoaded] = useState<{ definition: AnyModule; Screen: Screen } | null>(null)
  const [failed, setFailed] = useState<AnyModule | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    loadModuleRoute(definition).then(
      ({ Screen }) => {
        if (current) setLoaded({ definition, Screen })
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
  const { Screen, failed, retry } = useModuleScreen(definition)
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
          <h1 ref={headingRef} tabIndex={-1}>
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
  return (
    <Screen location={location} headingRef={headingRef} apple={apple} paneChrome={paneChrome} />
  )
}
