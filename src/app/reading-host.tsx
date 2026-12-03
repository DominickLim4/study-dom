import { Keyboard } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Button, Spinner } from '@/ui'
import { useReading, useReadingState } from './ReadingContext'
import { strings } from './strings'

// Leitura e visão in Configurações, and the list of keyboard shortcuts. Both load apart from the
// first page: the section when Acessibilidade opens, the list the first time it is asked for. What
// they choose is applied on <html> by the reading state (see reading-state.ts), from the first frame.

type ReadingModule = typeof import('@/features/settings/ReadingSettings')
type ShortcutsModule = typeof import('./commands/ShortcutsDialog')

let readingPromise: Promise<ReadingModule> | null = null
let dialogPromise: Promise<ShortcutsModule> | null = null

function loadReadingSettings(): Promise<ReadingModule> {
  readingPromise ??= import('@/features/settings/ReadingSettings').catch((error: unknown) => {
    readingPromise = null
    throw error
  })
  return readingPromise
}

function loadShortcutsDialog(): Promise<ShortcutsModule> {
  dialogPromise ??= import('./commands/ShortcutsDialog').catch((error: unknown) => {
    dialogPromise = null
    throw error
  })
  return dialogPromise
}

/** A module loaded once it is wanted: null until then, 'failed' if it could not be fetched. */
function useLoaded<T>(wanted: boolean, load: () => Promise<T>): T | null | 'failed' {
  const [loaded, setLoaded] = useState<T | null | 'failed'>(null)
  useEffect(() => {
    if (!wanted) return
    let current = true
    load().then(
      (value) => {
        if (current) setLoaded(() => value)
      },
      () => {
        if (current) setLoaded('failed')
      },
    )
    return () => {
      current = false
    }
  }, [load, wanted])
  return loaded
}

// ---- the list of shortcuts: one dialog for the app, opened from the palette or Configurações ----

let shortcutsOpen = false
const openListeners = new Set<() => void>()

function setShortcutsOpen(open: boolean): void {
  if (shortcutsOpen === open) return
  shortcutsOpen = open
  for (const listener of [...openListeners]) listener()
}

function subscribeOpen(listener: () => void): () => void {
  openListeners.add(listener)
  return () => {
    openListeners.delete(listener)
  }
}

/** Where the keyboard was when the list opened: it goes back there when the list closes. */
let returnTo: HTMLElement | null = null

export function openShortcuts(): void {
  returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
  setShortcutsOpen(true)
}

function takeReturnTarget(): HTMLElement | null {
  const target = returnTo
  returnTo = null
  return target?.isConnected === true ? target : null
}

/** Mounted once, in the shell (whose commands include "Ver atalhos de teclado"): the dialog. */
export function ShortcutsHost({ apple }: { apple: boolean }) {
  const open = useSyncExternalStore(subscribeOpen, () => shortcutsOpen)
  const [wanted, setWanted] = useState(false)
  if (open && !wanted) setWanted(true)
  const module = useLoaded(wanted, loadShortcutsDialog)

  if (module === null || module === 'failed') return null
  const { ShortcutsDialog } = module
  return (
    <ShortcutsDialog
      open={open}
      onOpenChange={setShortcutsOpen}
      apple={apple}
      returnFocus={takeReturnTarget}
    />
  )
}

/** "Ver atalhos", in Configurações › Acessibilidade. */
function ShortcutsButton() {
  return (
    <Button variant="secondary" icon={<Keyboard />} onClick={openShortcuts}>
      {strings.shortcuts.open}
    </Button>
  )
}

// ---- Configurações › Acessibilidade › Leitura e visão ------------------------------------------

export function ReadingSettingsSlot() {
  const state = useReadingState()
  const { prefs, systemReduced } = useReading()
  const module = useLoaded(true, loadReadingSettings)
  if (module === null) return <Spinner size={16} />
  if (module === 'failed') return <p role="alert">{strings.shortcuts.loadFailed}</p>
  const { ReadingSettings } = module
  return (
    <ReadingSettings
      prefs={prefs}
      systemReduced={systemReduced}
      onChange={state.update}
      shortcuts={<ShortcutsButton />}
    />
  )
}
