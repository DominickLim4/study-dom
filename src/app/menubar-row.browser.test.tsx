import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { DEFAULT_READING, type ReadingPrefs } from '@/features/settings/reading'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache, createVault, type VaultIndexHandle } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { applyReadingToDocument } from './reading-state'
import { createNavModeState } from './shell/nav-mode'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// The menu bar's row (the bar, then the profile chip) never has a top item over the chip or
// another item: not as drawn, and not for whatever runs between two frames either (a hit test, a
// measure). The chip grows when the profile's level is read, a moment after the first screen; the
// bar measures what fits again in that same task. When the window narrows, the bar fits before the
// frame is drawn (the layout has the new width only from the frame on).

let root: Root | undefined
const loopErrors: string[] = []
const onError = (event: ErrorEvent) => {
  if (event.message.includes('ResizeObserver')) loopErrors.push(event.message)
}

beforeEach(() => {
  location.hash = '#/'
  loopErrors.length = 0
  window.addEventListener('error', onError)
})

afterEach(() => {
  window.removeEventListener('error', onError)
  unmount()
  applyReadingToDocument(DEFAULT_READING, false)
})

function unmount() {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
}

/** The real index, with the profile's numbers (the chip's level) held until `release`. */
function heldProfile(index: VaultIndexHandle) {
  let release: () => void = () => undefined
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  const held = new Proxy(index, {
    get(target, key) {
      if (key === 'profile')
        return async (...args: Parameters<VaultIndexHandle['profile']>) => {
          await released
          return target.profile(...args)
        }
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? (value as () => unknown).bind(target) : value
    },
  })
  return {
    index: held,
    release: () => {
      release()
    },
  }
}

async function mount(width: number, textScale: ReadingPrefs['textScale']) {
  await page.viewport(width, 720)
  applyReadingToDocument({ ...DEFAULT_READING, textScale }, true)
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  const opened: { control?: ReturnType<typeof heldProfile> } = {}
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => {
      const control = heldProfile(
        createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
      )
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
      navMode={createNavModeState(platform.local, 'menubar')}
      apple={false}
    />,
  )
  if (opened.control === undefined) throw new Error('no index')
  const control = opened.control
  await expect.poll(bar).not.toBeNull()
  await expect.poll(chip).not.toBeNull()
  await document.fonts.ready
  await frames(5)
  return control
}

const row = () => document.querySelector<HTMLElement>('.app-menubar-row')
const bar = () => row()?.querySelector<HTMLElement>('[role="menubar"]') ?? null
const chip = () => row()?.querySelector<HTMLElement>('.app-menubar-profile .pf-chip') ?? null
const level = () => chip()?.dataset['level']

/** How the bar fits now: its way, and how many areas are in "Mais". */
const fitOf = () =>
  `${bar()?.dataset['fit'] ?? ''}, ${String(bar()?.querySelectorAll('[data-movable][data-overflow]').length)} in Mais`

/**
 * What is wrong with the row as laid out now (as `e2e/navigation-layout.spec.ts` sees it): an item
 * over another, past the row's edge, or not what is found at its own centre.
 */
function clashes(): string[] {
  const element = row()
  if (element === null) return []
  const edge = element.getBoundingClientRect()
  const items = [
    ...element.querySelectorAll<HTMLElement>(
      '.ui-menubar-trigger:not([data-overflow]), .app-menubar-profile .app-nav-item',
    ),
  ].map((item) => ({
    name: item.getAttribute('aria-label') ?? item.innerText.replace(/\s+/gu, ' ').trim(),
    item,
    box: item.getBoundingClientRect(),
  }))
  const found: string[] = []
  items.forEach(({ name, item, box }, index) => {
    if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5)
      found.push(`${name}: past the edge`)
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    if (hit === null || !item.contains(hit)) found.push(`${name}: covered`)
    for (const other of items.slice(index + 1)) {
      const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left)
      if (across > 0.5) found.push(`${name} over ${other.name}`)
    }
  })
  return found
}

type Moment = 'change' | 'frame' | 'painted'

interface Sample {
  /** Milliseconds from `zero()`. */
  at: number
  frame: number
  when: Moment
  found: string[]
}

/**
 * The row's clashes at three moments: right after a change in the row, in the same task
 * ("change": what anything that runs next, before a frame, finds); at the start of each frame,
 * before its layout and resize observers ("frame"); and as each frame is drawn ("painted": a resize
 * observer created after the bar's, so called after it in the frame, on a probe resized every
 * frame). Only the samples with a clash are kept.
 */
function record() {
  const samples: Sample[] = []
  let frame = 0
  let running = true
  let start = performance.now()
  const take = (when: Moment) => {
    const found = clashes()
    if (found.length > 0) samples.push({ at: performance.now() - start, frame, when, found })
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none'
  document.body.append(probe)
  const painted = new ResizeObserver(() => {
    if (running) take('painted')
  })
  painted.observe(probe)
  const changed = new MutationObserver(() => {
    if (running) take('change')
  })
  const watched = row()
  if (watched !== null) {
    changed.observe(watched, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    })
  }
  const tick = () => {
    if (!running) return
    frame += 1
    take('frame')
    probe.style.width = `${String(1 + (frame % 2))}px`
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  return {
    samples,
    zero: () => {
      start = performance.now()
      frame = 0
    },
    stop: () => {
      running = false
      painted.disconnect()
      changed.disconnect()
      probe.remove()
    },
  }
}

const show = (label: string, samples: readonly Sample[], moments: readonly Moment[]) =>
  samples
    .filter((sample) => moments.includes(sample.when))
    .map(
      (sample) =>
        `${label}: ${sample.when}, frame ${String(sample.frame)}, ${sample.at.toFixed(1)} ms: ${sample.found.join(' | ')}`,
    )

function frames(count: number) {
  return new Promise<void>((resolve) => {
    let left = count
    const next = () => {
      left -= 1
      if (left <= 0) resolve()
      else requestAnimationFrame(next)
    }
    requestAnimationFrame(next)
  })
}

describe('the menu bar and the profile chip in one row, text at 150%', () => {
  it('fits again in the task the level arrives in: no item is under the chip, drawn or not', async () => {
    const wrong: string[] = []
    const refitted: number[] = []
    for (let width = 1024; width <= 1344; width += 32) {
      const control = await mount(width, 150)
      expect(level()).toBeUndefined()
      const before = fitOf()
      const recorder = record()
      await frames(2)
      recorder.zero()
      control.release()
      await expect.poll(level).toBeDefined()
      await frames(5)
      recorder.stop()
      if (fitOf() !== before) refitted.push(width)
      wrong.push(...show(String(width), recorder.samples, ['change', 'frame', 'painted']))
      unmount()
    }
    // The level's room made the bar fit another way at some widths (so the moment was there).
    expect(refitted).not.toEqual([])
    expect(wrong).toEqual([])
    expect(loopErrors).toEqual([])
  })

  it('fits before the frame is drawn when the window narrows or widens', async () => {
    const control = await mount(1280, 150)
    control.release()
    await expect.poll(level).toBeDefined()
    await frames(5)
    const recorder = record()
    await frames(2)
    recorder.zero()
    await page.viewport(1024, 720)
    await frames(5)
    await page.viewport(1280, 720)
    await frames(5)
    recorder.stop()
    expect(show('narrow and widen', recorder.samples, ['painted'])).toEqual([])
    expect(loopErrors).toEqual([])
  })
})
