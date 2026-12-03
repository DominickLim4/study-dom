import { useCallback, useEffect, useMemo, useState, type Ref } from 'react'
import type { DecksServices } from '@/features/decks'
import type { VaultPath } from '@/platform/types'
import { Button, Spinner } from '@/ui'
import { useDecksHost } from './decks-host'
import { useEventsHost } from './events-host'
import { useFilesHost } from './files-host'
import { OfflineHint } from './offline/OfflineContext'
import { usePaneActions } from './panes/pane-actions'
import { usePaneScope } from './panes/panes-host'
import { routeHref, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

/** The flashcards folder, written out: the pack format's module stays out of the first load. */
const DECKS_DIR = 'flashcards'

// The flashcard screens in a pane: the feature loads on first use, and its navigation stays in
// the pane (or goes beside it with the modifier).

function useDecksLoaded() {
  const { ensure, loaded } = useDecksHost()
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
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { module: loaded, failed, retry }
}

function useDecksServices(): DecksServices {
  const pane = usePaneScope()
  const panes = usePaneActions()
  const events = useEventsHost()
  const announce = useAnnounce()
  const { actions } = useFilesHost()
  const { openNewDeck, openNewCategory } = useDecksHost()
  return useMemo<DecksServices>(() => {
    const go = (route: Route, beside = false, options?: { replace?: boolean }) => {
      if (beside) void panes.openBeside(route)
      else pane.navigate(route, options)
    }
    return {
      categoryHref: (path) => routeHref({ name: 'decks', category: path }),
      deckHref: (dir) => routeHref({ name: 'deck', dir }),
      openCategory: (path, beside) => {
        go({ name: 'decks', category: path }, beside)
      },
      openDeck: (dir, beside, options) => {
        go({ name: 'deck', dir }, beside, options)
      },
      openFile: (path, beside) => {
        go({ name: 'note', path }, beside)
      },
      recordReview: (input, at) =>
        events.record((log, device) => log.newReviewEvent(input, device, at)),
      trashDeck: async (dir) => (await actions.trash(dir, 'dir')).ok,
      announce: (message, tone = 'positive') => {
        announce(message, tone)
      },
      newDeck: openNewDeck,
      newCategory: openNewCategory,
    }
  }, [actions, announce, events, openNewCategory, openNewDeck, pane, panes])
}

function LoadingView({
  title,
  failed,
  retry,
  headingRef,
}: {
  title: string
  failed: boolean
  retry: () => void
  headingRef: Ref<HTMLHeadingElement>
}) {
  return (
    <div className="notes-loading" aria-busy={!failed}>
      <div className="notes-loading-body">
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {failed ? (
          <div className="notes-loading-status" role="alert">
            <p>{strings.decks.loadFailed}</p>
            <OfflineHint onOnline={retry} />
            <Button size="sm" onClick={retry}>
              {strings.notes.retry}
            </Button>
          </div>
        ) : (
          <p className="notes-loading-status" role="status">
            <Spinner size={14} label={null} />
            {strings.decks.loading}
          </p>
        )}
      </div>
    </div>
  )
}

/** Flashcards: the packs of a category. */
export function DecksRoute({
  category,
  headingRef,
}: {
  category: VaultPath
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { module, failed, retry } = useDecksLoaded()
  const services = useDecksServices()
  if (module === null) {
    const title =
      category === DECKS_DIR ? strings.nav.decks : category.slice(category.lastIndexOf('/') + 1)
    return <LoadingView title={title} failed={failed} retry={retry} headingRef={headingRef} />
  }
  const { LibraryScreen } = module
  return <LibraryScreen category={category} headingRef={headingRef} services={services} />
}

/** A flashcard pack, and its study sessions. */
export function DeckRoute({
  dir,
  headingRef,
}: {
  dir: VaultPath
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { module, failed, retry } = useDecksLoaded()
  const services = useDecksServices()
  if (module === null) {
    return (
      <LoadingView
        title={dir.slice(dir.lastIndexOf('/') + 1)}
        failed={failed}
        retry={retry}
        headingRef={headingRef}
      />
    )
  }
  const { PackScreen } = module
  return <PackScreen key={dir} dir={dir} headingRef={headingRef} services={services} />
}
