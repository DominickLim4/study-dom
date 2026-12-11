import { Target } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { AttentionPrefs } from '@/features/attention/prefs'
import type { LeanLayout, LeanMemory } from '@/features/attention'
import type { LocalStore } from '@/platform/types'
import { useIndexData, useOpenVault, useToday, useVaultIndex } from '@/session'
import { Spinner, Tooltip } from '@/ui'
import type { IndexedTask, VaultIndex } from '@/vault'
import { loadAttention, type AttentionModule } from './attention-loader'
import type { AttentionState } from './attention-state'
import { registerCommands } from '@/kernel'
import { useCoursesHost } from './courses-host'
import { useFocusClock } from './focus-host'
import { useNavMode } from './NavModeContext'
import { useNotesHost } from './notes-host'
import { usePanes } from './panes/panes-host'
import { focusInto, paneTitle, useTypedTitles } from './panes/Workspace'
import { routeHref, useRoute } from './router'
import { useAnnouncementHold } from './shell/Announcer'
import type { SidebarState } from './shell/sidebar-state'
import { strings } from './strings'
import { useDayTasks } from './day-tasks'

// The attention mode in the app: its device preferences, the top bar button, the palette commands,
// Tela enxuta over the shell's own layout stores (sidebar, panes, the notes' backlinks panel), and
// the strip at the top of the work area. The feature's screens load apart from the first page, as
// soon as the button is shown. Nothing here writes to the vault except ticking a task, through the
// module that gives the day's tasks.

/** Every task of the vault: the strip's steps are taken from them (its own reading until the B2). */
const readTasks = (index: VaultIndex): Promise<IndexedTask[]> => index.tasks()

/** The layout as it was before Tela enxuta, kept on the device so a reload can still restore it. */
const LAYOUT_KEY = 'attention-layout'

interface StoredLayout {
  memory: LeanMemory
  menuBarShown: boolean
}

/** The remembered layout as a small store; undefined until the device answered. */
function createLayoutMemory(local: LocalStore) {
  let value: StoredLayout | null | undefined = undefined
  let loading = false
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    load(module: AttentionModule) {
      if (loading || value !== undefined) return
      loading = true
      local.get<unknown>(LAYOUT_KEY).then(
        (stored) => {
          if (value !== undefined) return
          const record = (typeof stored === 'object' ? stored : null) as {
            memory?: unknown
            menuBarShown?: unknown
          } | null
          const memory = module.parseLeanMemory(record?.memory)
          const shown = record?.menuBarShown
          value = memory === null ? null : { memory, menuBarShown: shown !== false }
          emit()
        },
        () => {
          if (value !== undefined) return
          value = null
          emit()
        },
      )
    },
    /**
     * Kept on the device as well, so a reload during the mode can still restore. Resolves once
     * saved (or failed to): the layout changes only then, so a reload never finds a changed
     * layout without the memory of how it was.
     */
    set(next: StoredLayout | null): Promise<void> {
      value = next
      emit()
      const saving = next === null ? local.delete(LAYOUT_KEY) : local.set(LAYOUT_KEY, next)
      return saving.catch(() => undefined)
    },
  }
}

interface AttentionHost {
  prefs: AttentionPrefs
  module: AttentionModule | null
  /** The mode is on with Tela enxuta. */
  lean: boolean
  /** The menu bar row hidden by Tela enxuta. */
  menuBarHidden: boolean
  update: (patch: Partial<AttentionPrefs>) => Promise<boolean>
  toggle: () => void
  /** Bumped when the palette or the reminder asks to set the next step. */
  pickRequest: number
  /** The device store (the step is kept there); null without the device state. */
  local: LocalStore | null
}

const AttentionHostContext = createContext<AttentionHost | null>(null)

/** For callers without the device state (tests, development pages): the button stays hidden. */
const DEFAULT_HOST: AttentionHost = {
  prefs: {
    shown: false,
    on: false,
    lean: true,
    time: true,
    step: true,
    resume: true,
    resumeMinutes: 5,
    nudge: false,
    nudgeMinutes: 10,
  },
  module: null,
  lean: false,
  menuBarHidden: false,
  update: () => Promise.resolve(false),
  toggle: () => undefined,
  pickRequest: 0,
  local: null,
}

export function useAttention(): AttentionHost {
  return useContext(AttentionHostContext) ?? DEFAULT_HOST
}

function useAttentionModule(wanted: boolean): AttentionModule | null {
  const [module, setModule] = useState<AttentionModule | null>(null)
  useEffect(() => {
    if (!wanted || module !== null) return
    let alive = true
    loadAttention().then(
      (loaded) => {
        if (alive) setModule(loaded)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [module, wanted])
  return module
}

export function AttentionHostProvider({
  state,
  sidebar,
  local,
  children,
}: {
  state: AttentionState | undefined
  sidebar: SidebarState
  local: LocalStore
  children: ReactNode
}) {
  if (state === undefined) return <>{children}</>
  return (
    <AttentionHostInner state={state} sidebar={sidebar} local={local}>
      {children}
    </AttentionHostInner>
  )
}

function AttentionHostInner({
  state,
  sidebar,
  local,
  children,
}: {
  state: AttentionState
  sidebar: SidebarState
  local: LocalStore
  children: ReactNode
}) {
  const prefs = useSyncExternalStore(state.subscribe, state.getSnapshot)
  const module = useAttentionModule(prefs.shown)
  const panes = usePanes()
  const notes = useNotesHost()
  const navMode = useNavMode()
  const { readerPrefs } = useCoursesHost()
  const { setHolding } = useAnnouncementHold()
  const lean = prefs.on && prefs.lean
  const [pickRequest, setPickRequest] = useState(0)
  const [memory] = useState(() => createLayoutMemory(local))
  const stored = useSyncExternalStore(memory.subscribe, memory.getSnapshot)
  const menuBarHidden = stored != null && !stored.menuBarShown

  // News other than errors waits for the next break while the screen is kept quiet (T2).
  useEffect(() => {
    setHolding(lean)
  }, [lean, setHolding])

  useEffect(() => {
    if (module !== null) memory.load(module)
  }, [memory, module])

  const panels = notes.loaded?.runtime.panels ?? null

  // Tela enxuta follows the preferences: entered once (remembering the layout), left once
  // (putting back what the person did not change meanwhile, T1). Each side writes to the shell's
  // own stores and to the remembered layout, which ends the transition.
  useEffect(() => {
    if (module === null || stored === undefined) return
    const layout = panes.store.getSnapshot()
    const current: LeanLayout = {
      sidebarCollapsed: sidebar.getSnapshot(),
      backlinksOpen: panels?.getSnapshot().backlinksOpen ?? null,
      maximized: layout.maximized,
      menuBarShown: stored === null || stored.menuBarShown,
      topicsCollapsed: readerPrefs.getSnapshot()?.collapsed ?? null,
    }
    if (lean && stored === null) {
      const entered = module.enterLean(current, {
        focused: layout.focused,
        panes: panes.capacity > 1 ? layout.panes.length : 1,
      })
      const { applied } = entered
      void memory.set({ memory: entered, menuBarShown: applied.menuBarShown }).then(() => {
        void sidebar.setCollapsed(applied.sidebarCollapsed)
        if (applied.backlinksOpen !== null) panels?.setBacklinksOpen(applied.backlinksOpen)
        if (applied.topicsCollapsed !== null) void readerPrefs.setCollapsed(applied.topicsCollapsed)
        if (applied.maximized !== null) {
          panes.store.update((now) =>
            applied.maximized === now.focused && now.panes.length > 1
              ? { ...now, maximized: applied.maximized }
              : now,
          )
        }
      })
    } else if (!lean && stored !== null) {
      const back = module.leaveLean(stored.memory, current, {
        focused: layout.focused,
        paneIds: layout.panes.map((pane) => pane.id),
      })
      if (back.sidebarCollapsed !== current.sidebarCollapsed) {
        void sidebar.setCollapsed(back.sidebarCollapsed)
      }
      if (back.backlinksOpen !== null && back.backlinksOpen !== current.backlinksOpen) {
        panels?.setBacklinksOpen(back.backlinksOpen)
      }
      if (back.topicsCollapsed !== null && back.topicsCollapsed !== current.topicsCollapsed) {
        void readerPrefs.setCollapsed(back.topicsCollapsed)
      }
      if (back.maximized !== current.maximized) {
        panes.store.update((now) => ({ ...now, maximized: back.maximized }))
      }
      void memory.set(null)
    }
  }, [lean, memory, module, panels, panes, readerPrefs, sidebar, stored])

  // The notes area loaded while the mode was on: its backlinks panel joins in.
  useEffect(() => {
    if (!lean || panels === null || module === null || stored == null) return
    if (stored.memory.before.backlinksOpen !== null) return
    const adopted = module.adoptBacklinks(stored.memory, panels.getSnapshot().backlinksOpen)
    panels.setBacklinksOpen(false)
    void memory.set({ ...stored, memory: adopted })
  }, [lean, memory, module, panels, stored])

  const toggle = useCallback(() => {
    void state.update({ on: !state.getSnapshot().on })
  }, [state])

  const showMenuBar = useCallback(() => {
    if (stored != null) void memory.set({ ...stored, menuBarShown: true })
  }, [memory, stored])

  useEffect(() => {
    const titles = strings.commands.attention
    return registerCommands([
      {
        id: 'attention.toggle',
        title: prefs.on ? titles.turnOff : titles.turnOn,
        group: strings.commands.groups.attention,
        keywords: ['atencao', 'tdah', 'foco', 'modo', 'enxuta', 'distracao'],
        run: toggle,
        when: () => state.getSnapshot().shown,
      },
      {
        id: 'attention.step',
        title: titles.setStep,
        group: strings.commands.groups.attention,
        keywords: ['passo', 'proximo', 'tarefa', 'agora', 'atencao'],
        run: () => {
          setPickRequest((value) => value + 1)
        },
        when: () => {
          const now = state.getSnapshot()
          return now.on && now.step
        },
      },
      {
        id: 'attention.menubar',
        title: titles.showMenuBar,
        group: strings.commands.groups.attention,
        keywords: ['barra de menus', 'menu', 'navegacao', 'atencao'],
        run: showMenuBar,
        when: () => menuBarHidden && navMode === 'menubar',
      },
    ])
  }, [menuBarHidden, navMode, prefs.on, showMenuBar, state, toggle])

  const host = useMemo<AttentionHost>(
    () => ({
      prefs,
      module,
      lean,
      menuBarHidden: lean && menuBarHidden,
      update: state.update,
      toggle,
      pickRequest,
      local,
    }),
    [lean, local, menuBarHidden, module, pickRequest, prefs, state.update, toggle],
  )
  return <AttentionHostContext value={host}>{children}</AttentionHostContext>
}

// ---- the top bar ------------------------------------------------------------------------------

/** "Atenção" in the top bar, between Foco and Música; only when shown in Configurações. */
export function AttentionTopBarSlot() {
  const { prefs, toggle } = useAttention()
  if (!prefs.shown) return null
  const text = strings.attention
  return (
    <div className="app-module app-module-attention" data-on={prefs.on || undefined}>
      <Tooltip content={prefs.on ? text.onTip : text.offTip}>
        <button
          type="button"
          className="app-attention-trigger"
          aria-pressed={prefs.on}
          onClick={toggle}
        >
          <Target aria-hidden="true" />
          <span className="app-attention-label">{text.button}</span>
        </button>
      </Tooltip>
    </div>
  )
}

// ---- Configurações › Acessibilidade ---------------------------------------------------------

export function AttentionSettingsSlot() {
  const { prefs, update } = useAttention()
  const module = useAttentionModule(true)
  if (module === null) return <Spinner size={16} />
  const { AttentionSettings } = module
  return <AttentionSettings prefs={prefs} onChange={update} />
}

// ---- the work area --------------------------------------------------------------------------

/** The time bar, the next step and the prompts, at the top of the sheet while the mode is on. */
export function AttentionStripSlot() {
  const { prefs, module, local, pickRequest } = useAttention()
  if (!prefs.on || module === null || local === null) return null
  if (!prefs.time && !prefs.step && !prefs.resume && !prefs.nudge) return null
  return <StripWiring module={module} prefs={prefs} local={local} pickRequest={pickRequest} />
}

function StripWiring({
  module,
  prefs,
  local,
  pickRequest,
}: {
  module: AttentionModule
  prefs: AttentionPrefs
  local: LocalStore
  pickRequest: number
}) {
  const vault = useOpenVault()
  const focus = useFocusClock()
  const route = useRoute()
  const types = useTypedTitles()
  const panes = usePanes()
  const index = useVaultIndex()
  const today = useToday()
  const tasks = useIndexData(readTasks)
  const readNow = useCallback(
    () => (index === null ? Promise.resolve([]) : readTasks(index)),
    [index],
  )
  const dayTasks = useDayTasks()
  // Ticked by the module that gives the day's tasks; without one, nothing is ticked.
  const tick = useCallback(
    (task: IndexedTask) => dayTasks?.toggle(task, true) ?? Promise.resolve(false),
    [dayTasks],
  )
  const focusPane = useCallback(() => {
    focusInto(panes.store.getSnapshot().focused)
  }, [panes.store])
  const { AttentionStrip } = module
  return (
    <AttentionStrip
      prefs={prefs}
      local={local}
      vaultId={vault.info.vaultId}
      focus={focus}
      pageKey={routeHref(route)}
      pageTitle={paneTitle(route, types)}
      tasks={tasks.status === 'ready' ? tasks.value : null}
      today={today}
      readTasks={readNow}
      tickTask={tick}
      pickRequest={pickRequest}
      focusPane={focusPane}
    />
  )
}
