import { describe, expect, it, vi } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import type { DayCloseFacts } from '@/vault'
import { closeDay, dayCloseDraftKey, parseDayCloseDraft } from './day-close-state'

const NOW = new Date(2026, 11, 6, 20, 0)
const DAILY = 'daily/2026-12-06.md'
const FACTS: DayCloseFacts = {
  focusMinutes: 0,
  reviews: 2,
  problemsTried: 0,
  problemsSolved: 0,
  lessons: 0,
  points: 4,
  tasksDone: [],
  tasksTomorrow: [],
}

describe('the draft of "Como foi?"', () => {
  it('is kept per vault on the device', () => {
    expect(dayCloseDraftKey('01JV')).toBe('day-close-draft:01JV')
  })

  it('reads back what was kept, and nothing from anything else', () => {
    expect(parseDayCloseDraft({ v: 1, text: 'Rendeu.' })).toBe('Rendeu.')
    expect(parseDayCloseDraft(undefined)).toBe('')
    expect(parseDayCloseDraft({ v: 2, text: 'x' })).toBe('')
    expect(parseDayCloseDraft({ v: 1, text: 3 })).toBe('')
  })
})

describe('closeDay', () => {
  it('saves what an editor holds of the daily note first, then appends the closing', async () => {
    const fs = createMemoryVaultFS()
    const flushPending = vi.fn(() => Promise.resolve(true))
    expect(await closeDay({ fs, flushPending, at: NOW }, FACTS, 'Bem.')).toEqual({
      closed: true,
      daily: DAILY,
    })
    expect(flushPending).toHaveBeenCalledWith(DAILY)
    expect((await fs.readText(DAILY)).text).toContain(
      '## Fechamento\n\nHoje: 2 revisões e 4 pontos.\n\nBem.\n',
    )
  })

  it('closes the day its numbers were read for, even once the clock passed midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // The dialog opened at 23:58 and was confirmed at 00:05 of the next day.
      vi.setSystemTime(new Date(2026, 11, 7, 0, 5))
      const fs = createMemoryVaultFS()
      const flushPending = vi.fn(() => Promise.resolve(true))
      const facts = { ...FACTS, tasksTomorrow: ['Revisar grafos'] }

      expect(
        await closeDay({ fs, flushPending, at: new Date(2026, 11, 6, 23, 58) }, facts, 'Tarde.'),
      ).toEqual({ closed: true, daily: DAILY })

      expect(flushPending).toHaveBeenCalledWith(DAILY)
      expect(await fs.stat('daily/2026-12-07.md')).toBeNull()
      // "Para amanhã" is the day after the one closed, as the numbers were.
      expect((await fs.readText(DAILY)).text).toContain(
        '## Fechamento\n\nHoje: 2 revisões e 4 pontos.\n\nPara amanhã: Revisar grafos.\n\nTarde.\n',
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('writes nothing while the daily note has text an editor could not save', async () => {
    const fs = createMemoryVaultFS()
    const outcome = await closeDay(
      { fs, flushPending: () => Promise.resolve(false), at: NOW },
      FACTS,
      '',
    )
    expect(outcome).toEqual({ closed: false, reason: 'unsaved' })
    expect(await fs.stat(DAILY)).toBeNull()
  })

  it('says which side leaves a block open', async () => {
    const fs = createMemoryVaultFS()
    const deps = { fs, flushPending: () => Promise.resolve(true), at: NOW }
    expect(await closeDay(deps, FACTS, '<!--\naberto')).toEqual({
      closed: false,
      reason: 'blocked-text',
    })
    await fs.write(DAILY, '```\naberto\n')
    expect(await closeDay(deps, FACTS, 'ok')).toEqual({ closed: false, reason: 'blocked-daily' })
  })

  it('reports a storage failure as an error', async () => {
    const base = createMemoryVaultFS()
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      write: () => Promise.reject(new VaultFsError('unavailable', DAILY)),
    }
    expect(
      await closeDay({ fs, flushPending: () => Promise.resolve(true), at: NOW }, FACTS, ''),
    ).toEqual({ closed: false, reason: 'error' })
  })
})
