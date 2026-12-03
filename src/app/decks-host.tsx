import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { dirname } from '@/vault'
import { registerCommands } from './commands/registry'
import { usePanes } from './panes/panes-host'
import { navigate, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

/** The flashcards folder, written out: the pack format's module stays out of the first load. */
const DECKS_DIR = 'flashcards'

// Flashcards for the whole app: the feature loads on first use (its screens, the card editor and
// the study session); "Novo pacote" and "Nova categoria" are dialogs of the app, so the "Novo"
// menu and the palette open them from anywhere.

export type DecksModule = typeof import('@/features/decks')

let modulePromise: Promise<DecksModule> | null = null

export function loadDecksModule(): Promise<DecksModule> {
  modulePromise ??= import('@/features/decks').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

interface DecksHost {
  ensure: () => Promise<DecksModule>
  loaded: DecksModule | null
  /** "Novo pacote" in `category` ('flashcards' or below). */
  openNewDeck: (category: VaultPath) => void
  /** "Nova categoria" inside `category`. */
  openNewCategory: (category: VaultPath) => void
}

const DecksHostContext = createContext<DecksHost | null>(null)

type Dialog = { kind: 'deck' | 'category'; category: VaultPath } | null

export function DecksHostProvider({ children }: { children: ReactNode }) {
  const announce = useAnnounce()
  const vault = useOpenVault()
  const [loaded, setLoaded] = useState<DecksModule | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  // Kept after closing, so the dialog's content stays while it fades out.
  const [last, setLast] = useState<NonNullable<Dialog>>({ kind: 'deck', category: DECKS_DIR })

  const ensure = useCallback(() => {
    const promise = loadDecksModule()
    promise.then(setLoaded, () => undefined)
    return promise
  }, [])

  const open = useCallback(
    (next: NonNullable<Dialog>) => {
      ensure().then(
        () => {
          setLast(next)
          setDialog(next)
        },
        () => {
          announce(strings.decks.loadFailed, 'negative')
        },
      )
    },
    [announce, ensure],
  )

  const host = useMemo<DecksHost>(
    () => ({
      ensure,
      loaded,
      openNewDeck: (category) => {
        open({ kind: 'deck', category })
      },
      openNewCategory: (category) => {
        open({ kind: 'category', category })
      },
    }),
    [ensure, loaded, open],
  )

  const close = (isOpen: boolean) => {
    if (!isOpen) setDialog(null)
  }
  return (
    <DecksHostContext value={host}>
      {children}
      {loaded === null ? null : (
        <>
          <loaded.NewDeckDialog
            key={`deck-${vault.info.vaultId}`}
            open={dialog?.kind === 'deck'}
            onOpenChange={close}
            category={last.category}
            onCreated={(dir) => {
              navigate({ name: 'deck', dir })
            }}
          />
          <loaded.NewCategoryDialog
            key={`category-${vault.info.vaultId}`}
            open={dialog?.kind === 'category'}
            onOpenChange={close}
            parent={last.category}
            onCreated={(path) => {
              navigate({ name: 'decks', category: path })
            }}
          />
        </>
      )}
    </DecksHostContext>
  )
}

export function useDecksHost(): DecksHost {
  const host = useContext(DecksHostContext)
  if (host === null) throw new Error('useDecksHost needs a DecksHostProvider above it')
  return host
}

/** The category a route is in: a pack's own, the category shown, or the top for anything else. */
export function categoryOf(route: Route | undefined): VaultPath {
  if (route?.name === 'decks') return route.category
  if (route?.name === 'deck') return dirname(route.dir)
  return DECKS_DIR
}

/** The flashcard commands of the palette; in the shell. */
export function useDecksCommands(): void {
  const { openNewDeck, openNewCategory } = useDecksHost()
  const panes = usePanes()
  useEffect(() => {
    const focused = () => {
      const layout = panes.store.getSnapshot()
      return layout.panes.find((pane) => pane.id === layout.focused)?.route
    }
    return registerCommands([
      {
        id: 'nav.decks',
        title: strings.commands.goDecks,
        group: strings.commands.groups.navigation,
        keywords: ['flashcards', 'pacotes', 'cartoes', 'baralho', 'decks'],
        run: () => {
          navigate({ name: 'decks', category: DECKS_DIR })
        },
      },
      {
        id: 'decks.new',
        title: strings.commands.newDeck,
        group: strings.commands.groups.decks,
        keywords: ['pacote', 'flashcards', 'novo', 'criar', 'cartoes', 'deck'],
        run: () => {
          openNewDeck(categoryOf(focused()))
        },
      },
      {
        id: 'decks.newCategory',
        title: strings.commands.newDeckCategory,
        group: strings.commands.groups.decks,
        keywords: ['categoria', 'flashcards', 'nova', 'pasta', 'pacotes'],
        run: () => {
          openNewCategory(categoryOf(focused()))
        },
      },
    ])
  }, [openNewCategory, openNewDeck, panes.store])
}
