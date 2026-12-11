import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { DEFAULT_READING, type ReadingPrefs } from '@/features/settings/reading'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession } from '@/session'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  type IndexEvent,
  type IndexStatus,
  type VaultIndexHandle,
} from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { applyReadingToDocument } from './reading-state'
import { createNavModeState } from './shell/nav-mode'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// The foot of the sidebar (Perfil, Configurações) stays where it is while the vault is read: the
// notes' tree goes from its placeholder to "Lendo seus dados…" over the listing, then to the empty
// state or the notes. The reading status takes no room of its own, and the tree keeps the empty
// state's room until it may say that it is empty, so none of that moves the links below it. Only
// where the whole navigation scrolls as one does a list longer than the tree's minimum room move
// the foot, once, on the frame it arrives. A link that moves between the press and the release is
// not clicked, by a person or by a test.

let root: Root | undefined

beforeEach(() => {
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  applyReadingToDocument(DEFAULT_READING, false)
  delete document.documentElement.dataset['motion']
})

/**
 * The real index, held at two points a person sees on a slow first read: before the vault is
 * listed (the tree shows its placeholder), and while the notes are read (the tree shows the
 * listing under "Lendo seus dados…"). The index's own events wait until the reading ends; then
 * one event says what changed, as the index does when a scan finishes.
 */
function heldIndex(index: VaultIndexHandle) {
  let listed: () => void = () => undefined
  const listing = new Promise<void>((resolve) => {
    listed = resolve
  })
  let reading = true
  const listeners = new Set<(event: IndexEvent) => void>()
  const scanning: IndexStatus = { phase: 'scanning', indexed: 0, total: 0 }
  const held = new Proxy(index, {
    get(target, key) {
      if (key === 'status') return async () => (reading ? scanning : target.status())
      if (key === 'tree')
        return async () => {
          await listing
          return target.tree()
        }
      if (key === 'subscribe')
        return (listener: (event: IndexEvent) => void) => {
          listeners.add(listener)
          const stop = target.subscribe((event) => {
            if (!reading) listener(event)
          })
          return () => {
            listeners.delete(listener)
            stop()
          }
        }
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? (value as () => unknown).bind(target) : value
    },
  })
  return {
    index: held,
    list: () => {
      listed()
    },
    finish: async () => {
      reading = false
      const status = await index.status()
      for (const listener of listeners) listener({ changed: [''], status })
    },
  }
}

interface Case {
  width: number
  height: number
  textScale: ReadingPrefs['textScale']
  notes: number
}

async function mount({ width, height, textScale, notes }: Case) {
  await page.viewport(width, height)
  applyReadingToDocument({ ...DEFAULT_READING, textScale }, true)
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  for (let n = 1; n <= notes; n++) await fs.write(`Nota ${String(n)}.md`, `# Nota ${String(n)}\n`)
  const opened: { control?: ReturnType<typeof heldIndex> } = {}
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => {
      const control = heldIndex(createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()))
      opened.control = control
      return control.index
    },
  })
  const theme = createThemeController(
    {
      local: platform.local,
      systemQuery: {
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
      apply: applyThemeToDocument,
    },
    DEFAULT_THEME_SETTING,
  )
  const container = document.createElement('div')
  container.id = 'root'
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App
      platform={platform}
      session={session}
      theme={theme}
      sidebar={createSidebarState(platform.local, false)}
      navMode={createNavModeState(platform.local, 'sidebar')}
      apple={false}
    />,
  )
  if (opened.control === undefined) throw new Error('no index')
  return opened.control
}

const sidebar = () => document.querySelector<HTMLElement>('.app-sidebar')

/**
 * Where the foot's links are, top to bottom, in CSS pixels from the top of the window; none while
 * they are not shown.
 */
function footTops(): number[] {
  return [...(sidebar()?.querySelectorAll<HTMLElement>('.app-nav-utilities .app-nav-item') ?? [])]
    .filter((link) => link.checkVisibility({ visibilityProperty: true }))
    .map((link) => Math.round(link.getBoundingClientRect().top * 10) / 10)
}

const shownIn = (tree: Element, selector: string) =>
  [...tree.querySelectorAll(selector)].some((element) =>
    element.checkVisibility({ visibilityProperty: true }),
  )

/** The text of an element as a screen reader gets it: without what is hidden from it. */
function spoken(element: Element | null): string {
  if (element === null) return ''
  const copy = element.cloneNode(true) as Element
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove()
  return copy.textContent.trim()
}

/** What the tree shows now, to name the frame where a link moved. */
function treeShows(): string {
  const tree = sidebar()?.querySelector('.files')
  if (tree === null || tree === undefined) return 'nothing'
  return (
    [
      ['.files-placeholder', 'placeholder'],
      ['.files-status[role="status"]', 'reading'],
      ['.files-empty', 'empty'],
      ['[role="treeitem"]', 'notes'],
    ] as const
  )
    .filter(([selector]) => shownIn(tree, selector))
    .map(([, name]) => name)
    .join(' + ')
}

/**
 * Every frame's foot positions from the first frame the links are shown, with what the tree
 * showed then; only the frames where something changed are kept.
 */
function recordFrames() {
  const frames: { tree: string; tops: number[] }[] = []
  let running = true
  const tick = () => {
    if (!running) return
    const tops = footTops()
    if (tops.length === 2) {
      const tree = treeShows()
      const last = frames.at(-1)
      if (last?.tree !== tree || last.tops.join() !== tops.join()) frames.push({ tree, tops })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  return {
    frames,
    stop: () => {
      running = false
    },
  }
}

const nextFrames = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })

const windows = [
  { name: '1280×720', width: 1280, height: 720, textScale: 100 },
  { name: '1280×1100', width: 1280, height: 1100, textScale: 100 },
  { name: '1280×720 at 130%', width: 1280, height: 720, textScale: 130 },
  { name: '1280×1100 at 130%', width: 1280, height: 1100, textScale: 130 },
] as const

/** The tall window at the default text size: the tree takes the room left and scrolls itself. */
const treeScrollsItself = (window: (typeof windows)[number]) =>
  window.height > 840 && window.textScale === 100

const cases = [0, 3, 30].flatMap((notes) =>
  windows.map((window) => ({
    ...window,
    notes,
    // A list longer than the tree's minimum room makes the whole navigation longer where it scrolls
    // as one: there the foot follows the list, once, when it arrives.
    movesWhenListed: notes === 30 && !treeScrollsItself(window),
    name: `${window.name}, ${notes === 0 ? 'empty vault' : `${String(notes)} notes`}`,
  })),
)

const line = (frame: { tree: string; tops: readonly number[] }, tops = frame.tops) =>
  `${frame.tree}: Perfil at ${String(tops[0])}, Configurações at ${String(tops[1])}`

describe('the foot of the sidebar while the vault is read', () => {
  it.each(cases)('$name', async (test) => {
    const recorder = recordFrames()
    const control = await mount(test)
    const tree = () => sidebar()?.querySelector('.files') ?? document.body
    const reading = () => sidebar()?.querySelector('.files-status[role="status"]') ?? null

    await expect.poll(treeShows).toBe('placeholder')
    await nextFrames()

    control.list()
    await expect.poll(reading).not.toBeNull()
    if (test.notes > 0) await expect.poll(() => shownIn(tree(), '[role="treeitem"]')).toBe(true)
    await nextFrames()
    const emptyWhileReading = shownIn(tree(), '.files-empty')
    const said = spoken(reading())

    await control.finish()
    await expect.poll(reading).toBeNull()
    await expect
      .poll(() => shownIn(tree(), test.notes === 0 ? '.files-empty' : '[role="treeitem"]'))
      .toBe(true)
    await nextFrames()
    recorder.stop()

    const { frames } = recorder
    // Each frame with the positions it may have: the first frame's, or, where the list may move
    // the foot, the positions of the frame the list arrived in from then on.
    const listed = frames.findIndex((frame) => frame.tree.includes('notes'))
    const allowed = frames.map((frame, at) =>
      line(
        frame,
        test.movesWhenListed && listed !== -1 && at >= listed
          ? frames[listed]?.tops
          : frames[0]?.tops,
      ),
    )
    expect(frames.map((frame) => line(frame))).toEqual(allowed)

    // Still reading, the tree does not say yet that there is nothing in it; what is said about
    // the reading is the whole sentence, though the row shows one word.
    expect(emptyWhileReading).toBe(false)
    expect(said).toBe('Lendo seus dados…')
    const trees = frames.map((frame) => frame.tree)
    expect(trees[0]).toBe('placeholder')
    expect(trees).toContain(test.notes === 0 ? 'placeholder + reading' : 'reading + notes')
    expect(trees.at(-1)).toBe(test.notes === 0 ? 'empty' : 'notes')
  })
})
