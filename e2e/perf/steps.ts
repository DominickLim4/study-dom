import type { Page } from '@playwright/test'
import { expect, type AppFixture } from '../app/fixtures'
import { percentile, perfState, resetProbes, summarize, type PerfState } from './probes'

// Steps shared by the performance specs.

export const greeting = /^Bo(m dia|a tarde|a noite)\./

export async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Começar' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

export function noteHash(path: string): string {
  return `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`
}

/**
 * Sets the hash and resolves with the time until the frame after `ready()` first holds,
 * checked every frame in the page. `ready` must be cheap: it runs once a frame.
 */
export async function timeTo(page: Page, hash: string, ready: string): Promise<number> {
  return page.evaluate(
    ([target, check]) =>
      new Promise<number>((resolve, reject) => {
        // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the check is page code given as text
        const test = new Function(`return (${check})`) as () => boolean
        const started = performance.now()
        const limit = setTimeout(() => {
          reject(new Error(`not ready after 120 s: ${check}`))
        }, 120_000)
        const tick = () => {
          if (test()) {
            requestAnimationFrame(() => {
              clearTimeout(limit)
              resolve(performance.now() - started)
            })
            return
          }
          requestAnimationFrame(tick)
        }
        if (target !== '') location.hash = target
        requestAnimationFrame(tick)
      }),
    [hash, ready] as const,
  )
}

export interface KeyTiming {
  /** Key press to the frame after `ready` first held. */
  ready: number
  /** Key press to the first and the last change inside `watch` within the settle time. */
  firstChange: number
  lastChange: number
  changes: number
}

/**
 * Presses `key` and measures from its keydown (the event's own time) to the frame after
 * `ready` holds, and to the changes of the DOM inside `watch` during `settleMs`.
 */
export async function keyTo(
  page: Page,
  key: string,
  ready: string,
  watch: string,
  settleMs = 1500,
): Promise<KeyTiming> {
  await page.evaluate(
    ([check, selector]) => {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the check is page code given as text
      const test = new Function(`return (${check})`) as () => boolean
      const armed = { ready: Number.NaN, changes: [] as number[], observer: null as unknown }
      ;(window as unknown as { __armed: typeof armed }).__armed = armed
      const tick = () => {
        if (test()) {
          requestAnimationFrame(() => {
            armed.ready = performance.now()
          })
          return
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      const observer = new MutationObserver((records) => {
        const scope = document.querySelector(selector)
        if (scope === null) return
        if (records.some((item) => scope.contains(item.target) || item.target.contains(scope))) {
          armed.changes.push(performance.now())
        }
      })
      observer.observe(document.body, { subtree: true, childList: true, characterData: true })
      armed.observer = observer
    },
    [ready, watch] as const,
  )
  await page.keyboard.press(key)
  await page.waitForTimeout(settleMs)
  const name = key.split('+').pop() ?? key
  return page.evaluate((pressed) => {
    const window_ = window as unknown as {
      __armed: { ready: number; changes: number[]; observer: MutationObserver }
      __perf: { keydowns: { key: string; at: number }[] }
    }
    const armed = window_.__armed
    armed.observer.disconnect()
    const down = [...window_.__perf.keydowns].reverse().find((item) => item.key === pressed)
    const at = down?.at ?? Number.NaN
    const round = (value: number) => Math.round(value * 10) / 10
    return {
      ready: round(armed.ready - at),
      firstChange: round((armed.changes[0] ?? Number.NaN) - at),
      lastChange: round((armed.changes[armed.changes.length - 1] ?? Number.NaN) - at),
      changes: armed.changes.length,
    }
  }, name)
}

/** A check for `timeTo`:the note's editor shows its last paragraph, `Fim da nota <marker>.` */
export function noteShown(title: string, marker: string): string {
  return `document.querySelector('[aria-label="Texto da nota ${title}"]')?.lastElementChild?.textContent?.includes('Fim da nota ${marker}.') === true`
}

export function longTasksSince(state: PerfState, since: number) {
  const tasks = state.longtasks.filter((task) => task.at >= since)
  return {
    count: tasks.length,
    totalMs: Math.round(tasks.reduce((sum, task) => sum + task.ms, 0)),
    maxMs: Math.round(tasks.reduce((max, task) => Math.max(max, task.ms), 0)),
    /** The longest time the main thread was held (works where long tasks are not reported). */
    maxGapMs: Math.round(
      state.gaps.filter((gap) => gap.at >= since).reduce((max, gap) => Math.max(max, gap.ms), 0),
    ),
  }
}

const maxMs = (max: number, item: { ms: number }) => Math.max(max, item.ms)

export interface TypingRun {
  keys: number
  /** Key press to the end of the next frame, per key. */
  frameMedian: number
  frameP95: number
  frameMax: number
  /** Event Timing entries of 16 ms or more (keydown, keypress, input, keyup…). */
  slowEvents: number
  slowEventMax: number
  /** Long tasks while typing, and in the seconds after (the save). */
  typingLongTasks: ReturnType<typeof longTasksSince>
  afterLongTasks: ReturnType<typeof longTasksSince>
  /** The longest time the main thread was held while typing, and in the seconds after. */
  typingMaxGap: number
  afterMaxGap: number
  /** React commits and components rendered per key (only when the React probe is on). */
  commitsPerKey: number
  renderedPerKey: number
}

/** Types `text` where the caret is, one key every `delay` ms, then waits `after` ms. */
export async function typeAndMeasure(
  page: Page,
  text: string,
  delay = 80,
  after = 4000,
): Promise<TypingRun> {
  await resetProbes(page)
  const started = await page.evaluate(() => performance.now())
  await page.keyboard.type(text, { delay })
  const typed = await page.evaluate(() => performance.now())
  await page.waitForTimeout(after)
  const state = await perfState(page)
  const frames = state.keys.map((key) => key.frame)
  const slow = state.events.filter((event) => event.at >= started)
  const commits = state.commits.filter((commit) => commit.at >= started && commit.at <= typed + 300)
  const during = {
    ...state,
    longtasks: state.longtasks.filter((task) => task.at <= typed),
    gaps: state.gaps.filter((gap) => gap.at <= typed),
  }
  return {
    keys: frames.length,
    frameMedian: summarize(frames).median,
    frameP95: percentile(frames, 0.95),
    frameMax: summarize(frames).max,
    slowEvents: slow.length,
    slowEventMax: Math.round(slow.reduce((max, event) => Math.max(max, event.ms), 0)),
    typingLongTasks: longTasksSince(during, started),
    afterLongTasks: longTasksSince(state, typed),
    typingMaxGap: Math.round(
      state.gaps.filter((gap) => gap.at >= started && gap.at < typed).reduce(maxMs, 0),
    ),
    afterMaxGap: Math.round(state.gaps.filter((gap) => gap.at >= typed).reduce(maxMs, 0)),
    commitsPerKey: Math.round((commits.length / Math.max(1, frames.length)) * 10) / 10,
    renderedPerKey:
      Math.round(
        (commits.reduce((sum, commit) => sum + commit.rendered, 0) / Math.max(1, frames.length)) *
          10,
      ) / 10,
  }
}

export function summarizeRuns(runs: object[]): Record<string, unknown> {
  const first = runs[0]
  if (first === undefined) return {}
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(first)) {
    const values = runs.map((run) => (run as Record<string, unknown>)[key])
    if (values.every((value) => typeof value === 'number')) {
      result[key] = summarize(values)
    } else if (values.every((value) => typeof value === 'object' && value !== null)) {
      result[key] = summarizeRuns(values)
    }
  }
  return result
}
