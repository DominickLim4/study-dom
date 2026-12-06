import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { DayCloseData } from '@/features/day-close'
import { isVaultFsError, type LocalStore, type VaultFS } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import {
  countDayClosings,
  dailyNotePath,
  dayCloseFacts,
  localDate,
  pathKey,
  readNote,
} from '@/vault'
import { registerCommands } from './commands/registry'
import { createDeviceDraft, type DeviceDraft } from './device-store'
import { closeDay, dayCloseDraftKey, parseDayCloseDraft } from './day-close-state'
import { useFilesHost } from './files-host'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// "Fechar o dia", composed here: the feature draws the dialog; this host opens it (Início's block,
// the palette), reads the day from the index (the profile's day for the numbers, the tasks) and
// today's daily note (was the day closed already?), keeps "Como foi?" on the device until the day
// is closed, and appends the closing (see closeDay). Nothing is recorded in the log.

type DayCloseModule = typeof import('@/features/day-close')

let modulePromise: Promise<DayCloseModule> | null = null

function loadDayCloseModule(): Promise<DayCloseModule> {
  modulePromise ??= import('@/features/day-close').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
const fullDate = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

/**
 * The dialog, one for the page, so Início and the palette open the same one: whether it is open,
 * and the latest opening (counted, with its time), which the day is read for. Closing keeps the
 * opening, so the dialog still shows that day while it leaves.
 */
interface OpenState {
  open: boolean
  opening: number
  at: Date
}

let openState: OpenState = { open: false, opening: 0, at: new Date() }
const openListeners = new Set<() => void>()

function setOpen(next: boolean): void {
  if (openState.open === next) return
  openState = next
    ? { open: true, opening: openState.opening + 1, at: new Date() }
    : { ...openState, open: false }
  for (const listener of [...openListeners]) listener()
}

export function openDayClose(): void {
  setOpen(true)
}

function useOpenState(): OpenState {
  return useSyncExternalStore(
    (listener) => {
      openListeners.add(listener)
      return () => {
        openListeners.delete(listener)
      }
    },
    () => openState,
  )
}

/** How many closings today's daily note holds (0 when it does not exist). */
async function closingsToday(fs: VaultFS, now: Date): Promise<number> {
  try {
    return countDayClosings((await readNote(fs, dailyNotePath(now))).body)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return 0
    throw error
  }
}

/**
 * Whether today's daily note has a closing; null while it is read or when it cannot be. Read again
 * when the daily note changes (this tab closing the day, another tab, a sync) and at midnight.
 */
export function useDayClosed(today: string): boolean | null {
  const { fs } = useOpenVault()
  const [closed, setClosed] = useState<{ day: string; closed: boolean } | null>(null)
  useEffect(() => {
    let alive = true
    const read = () => {
      closingsToday(fs, new Date()).then(
        (count) => {
          if (alive) setClosed({ day: today, closed: count > 0 })
        },
        () => {
          if (alive) setClosed(null)
        },
      )
    }
    read()
    const daily = pathKey(dailyNotePath(new Date()))
    const stop = fs.watch((paths) => {
      if (paths.some((path) => path === '' || pathKey(path) === daily)) read()
    })
    return () => {
      alive = false
      stop()
    }
  }, [fs, today])
  return closed?.day === today ? closed.closed : null
}

interface Draft {
  v: 1
  text: string
}

/** "Como foi?" is written to the device once the typing pauses this long. */
const DRAFT_DELAY_MS = 400

/**
 * "Como foi?" of each vault on this page, kept on the device. Typed text: each key shows at once
 * and the device is written in the background (see createDeviceDraft); what still waits is written
 * when the dialog closes and when the page is hidden.
 */
const drafts = new Map<string, DeviceDraft<Draft>>()

function draftOf(local: LocalStore, vaultId: string): DeviceDraft<Draft> {
  let draft = drafts.get(vaultId)
  if (draft === undefined) {
    draft = createDeviceDraft<Draft>(
      local,
      dayCloseDraftKey(vaultId),
      (stored) => {
        const text = parseDayCloseDraft(stored)
        return text === '' ? null : { v: 1, text }
      },
      DRAFT_DELAY_MS,
    )
    drafts.set(vaultId, draft)
  }
  return draft
}

/** The dialog, loaded the first time it opens; rendered once in the shell. */
export function DayCloseSlot() {
  const state = useOpenState()
  const isOpen = state.open
  const announce = useAnnounce()
  const [module, setModule] = useState<DayCloseModule | null>(null)
  useEffect(() => {
    if (!isOpen || module !== null) return
    let alive = true
    loadDayCloseModule().then(
      (loaded) => {
        if (alive) setModule(() => loaded)
      },
      () => {
        if (!alive) return
        setOpen(false)
        announce(strings.dayClose.loadFailed, 'negative')
      },
    )
    return () => {
      alive = false
    }
  }, [announce, isOpen, module])
  if (module === null) return null
  return <DayCloseDialogHost module={module} state={state} />
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function DayCloseDialogHost({ module, state }: { module: DayCloseModule; state: OpenState }) {
  const { open: isOpen, opening, at: now } = state
  const vault = useOpenVault()
  const session = useSession()
  const announce = useAnnounce()
  const { local, openEntry } = useFilesHost()
  const draft = draftOf(local, vault.info.vaultId)
  const kept = useSyncExternalStore(draft.subscribe, draft.getSnapshot)
  // The day as read for an opening; any other opening shows it being read.
  const [read, setRead] = useState<{ opening: number; data: DayCloseData } | null>(null)
  const data = useMemo<DayCloseData>(
    () => (read?.opening === opening ? read.data : { status: 'loading' }),
    [opening, read],
  )

  // The day is read each time the dialog opens: what happened since the last time counts.
  useEffect(() => {
    if (!isOpen) return
    let alive = true
    const time = now
    const load = async (): Promise<DayCloseData> => {
      const index = session.index()
      if (index === null) return { status: 'error' }
      const today = localDate(time)
      const [profile, tasks, closings] = await Promise.all([
        index.profile(time.toISOString(), TIME_ZONE),
        index.tasks(),
        closingsToday(vault.fs, time),
      ])
      const stats = profile.series.find((day) => day.date === today)
      return {
        status: 'ready',
        facts: dayCloseFacts(stats, tasks, today),
        closedBefore: closings > 0,
      }
    }
    load().then(
      (next) => {
        if (alive) setRead({ opening, data: next })
      },
      () => {
        if (alive) setRead({ opening, data: { status: 'error' } })
      },
    )
    return () => {
      alive = false
    }
  }, [isOpen, now, opening, session, vault])

  // What still waits to be written goes now when the dialog closes or the page is hidden.
  useEffect(() => {
    if (!isOpen) void draft.flush()
  }, [draft, isOpen])
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') void draft.flush()
    }
    const leave = () => {
      void draft.flush()
    }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', leave)
      void draft.flush()
    }
  }, [draft])

  const text = kept?.text ?? ''
  const onTextChange = useCallback(
    (next: string) => {
      void draft.set(next === '' ? null : { v: 1, text: next })
    },
    [draft],
  )

  const onConfirm = useCallback(async () => {
    if (data.status !== 'ready') return { closed: false as const, reason: 'error' as const }
    // Into the daily note of the day the numbers were read for (the opening), even past midnight.
    const result = await closeDay(
      { fs: vault.fs, flushPending: (path) => session.flushPending(path), at: now },
      data.facts,
      text,
    )
    if (!result.closed) return result
    await draft.set(null)
    const daily = result.daily
    announce(strings.dayClose.closed, 'positive', {
      action: {
        label: strings.dayClose.openDaily,
        run: () => {
          openEntry(daily, 'note', { background: false })
        },
      },
    })
    return { closed: true as const }
  }, [announce, data, draft, now, openEntry, session, text, vault])

  const dateLabel = useMemo(() => capitalize(fullDate.format(now)), [now])
  const { CloseDayDialog } = module
  return (
    <CloseDayDialog
      open={isOpen}
      onOpenChange={setOpen}
      dateLabel={dateLabel}
      data={data}
      text={text}
      onTextChange={onTextChange}
      onConfirm={onConfirm}
    />
  )
}

/** The palette's way to "Fechar o dia", from any screen. */
export function useDayCloseCommands(): void {
  useEffect(
    () =>
      registerCommands([
        {
          id: 'day.close',
          title: strings.commands.closeDay,
          group: strings.commands.groups.home,
          keywords: ['fechar', 'dia', 'fechamento', 'resumo', 'como foi', 'diário', 'fim do dia'],
          run: openDayClose,
        },
      ]),
    [],
  )
}
