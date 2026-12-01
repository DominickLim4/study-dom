import { useCallback, useEffect, useState, type Ref } from 'react'
import { HomeScreen } from '@/features/home'
import { SettingsScreen } from '@/features/settings'
import type { VaultPath } from '@/platform/types'
import { Button, Spinner } from '@/ui'
import { useFilesHost } from './files-host'
import { useNotesHost, type LoadedNotes } from './notes-host'
import { navigate, routeHref, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'
import { useTheme, useThemeController } from './theme/ThemeContext'

export interface RouteViewProps {
  route: Route
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
}

/** The screen for each route. Screens get what they need from the app as props. */
export function RouteView({ route, headingRef, apple }: RouteViewProps) {
  const theme = useThemeController()
  const { preference, resolved } = useTheme()

  switch (route.name) {
    case 'home':
      return <HomeScreen headingRef={headingRef} />
    case 'notes':
    case 'note':
    case 'trash':
    case 'file':
      return <NotesRoute route={route} headingRef={headingRef} apple={apple} />
    case 'settings':
      return (
        <SettingsScreen
          section={route.section}
          sectionHref={(section) => routeHref({ name: 'settings', section })}
          headingRef={headingRef}
          appearance={{
            preference,
            systemDark: preference === 'system' && resolved === 'dark',
            onChange: (next) => {
              void theme.setPreference(next)
            },
          }}
        />
      )
  }
}

function noteHref(path: VaultPath): string {
  return routeHref({ name: 'note', path })
}

function goTo(path: VaultPath | null, options?: { replace?: boolean }): void {
  navigate(path === null ? { name: 'notes', resume: false } : { name: 'note', path }, options)
}

type Loading =
  { status: 'loading' } | { status: 'ready'; loaded: LoadedNotes } | { status: 'error' }

/** The notes area, loaded on first use; a real loading state stands in until it is ready. */
function NotesRoute({
  route,
  headingRef,
  apple,
}: {
  route: Extract<Route, { name: 'notes' | 'note' | 'trash' | 'file' }>
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
}) {
  const { ensure, loaded } = useNotesHost()
  const { actions } = useFilesHost()
  const announce = useAnnounce()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])

  const announceNotes = useCallback(
    (message: string, tone: 'positive' | 'negative' = 'positive') => {
      announce(message, tone)
    },
    [announce],
  )

  const state: Loading =
    loaded !== null
      ? { status: 'ready', loaded }
      : failed
        ? { status: 'error' }
        : { status: 'loading' }

  if (state.status !== 'ready') {
    return (
      <div className="notes-loading" aria-busy={state.status === 'loading'}>
        <div className="notes-loading-tabs" aria-hidden="true" />
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.notes.title}
          </h1>
          {state.status === 'loading' ? (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.notes.loading}
            </p>
          ) : (
            <div className="notes-loading-status" role="alert">
              <p>{strings.notes.loadFailed}</p>
              <Button
                size="sm"
                onClick={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              >
                {strings.notes.retry}
              </Button>
            </div>
          )}
          <div className="notes-loading-lines" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    )
  }

  const { module, runtime } = state.loaded
  const NotesScreen = module.NotesScreen
  return (
    <NotesScreen
      runtime={runtime}
      route={
        route.name === 'note'
          ? { kind: 'note', path: route.path }
          : route.name === 'trash'
            ? { kind: 'trash' }
            : route.name === 'file'
              ? { kind: 'file', path: route.path }
              : { kind: 'list', resume: route.resume }
      }
      files={actions}
      noteHref={noteHref}
      listHref={routeHref({ name: 'notes', resume: false })}
      navigate={goTo}
      headingRef={headingRef}
      apple={apple}
      announce={announceNotes}
    />
  )
}
