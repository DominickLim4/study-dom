import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { Stat, VaultFS, WriteOptions } from '@/platform/types'
import { arrangeHomeBlocks, readHomeLayout, writeHomeBlocks } from './home-layout'
import { SETTINGS_PATH, SettingsUnreadableError } from './settings'

// Início's blocks, in the order and with the visibility the person chose, in the vault's shared
// settings (`.studydom/settings.json`, `home.blocks`): a list of {id, hidden?}. It follows the vault
// to every device. An id this version does not know is kept where it is and not shown; a block of
// the app the list does not name comes in at its default place.

const DEFAULTS = ['study-now', 'first-steps', 'retention', 'today', 'continue', 'close-day']

async function settings(fs: VaultFS): Promise<unknown> {
  return JSON.parse((await fs.readText(SETTINGS_PATH)).text) as unknown
}

describe('arrangeHomeBlocks', () => {
  it('is the default order, every block shown, when nothing was chosen', () => {
    expect(arrangeHomeBlocks(null, DEFAULTS)).toEqual(DEFAULTS.map((id) => ({ id, hidden: false })))
  })

  it('follows the chosen order and hides what was hidden', () => {
    expect(
      arrangeHomeBlocks(
        [
          { id: 'today' },
          { id: 'retention', hidden: true },
          { id: 'study-now' },
          { id: 'first-steps' },
          { id: 'continue' },
          { id: 'close-day' },
        ],
        DEFAULTS,
      ),
    ).toEqual([
      { id: 'today', hidden: false },
      { id: 'retention', hidden: true },
      { id: 'study-now', hidden: false },
      { id: 'first-steps', hidden: false },
      { id: 'continue', hidden: false },
      { id: 'close-day', hidden: false },
    ])
  })

  it('leaves out ids it does not know, and a repeated id after its first place', () => {
    expect(
      arrangeHomeBlocks(
        [{ id: 'weather' }, { id: 'today' }, { id: 'today', hidden: true }],
        ['today'],
      ),
    ).toEqual([{ id: 'today', hidden: false }])
  })

  it('puts a block the list does not name after the block that comes before it by default', () => {
    // 'first-steps' and 'continue' are new to this list; 'study-now' leads by default.
    expect(
      arrangeHomeBlocks(
        [{ id: 'close-day' }, { id: 'retention' }, { id: 'today' }, { id: 'study-now' }],
        DEFAULTS,
      ).map((block) => block.id),
    ).toEqual(['close-day', 'retention', 'today', 'continue', 'study-now', 'first-steps'])
    expect(arrangeHomeBlocks([{ id: 'today' }], DEFAULTS).map((block) => block.id)).toEqual([
      'study-now',
      'first-steps',
      'retention',
      'today',
      'continue',
      'close-day',
    ])
  })
})

describe('readHomeLayout', () => {
  it('reads no choice from a vault without settings, or settings without the key', async () => {
    const fs = createMemoryVaultFS()
    expect(await readHomeLayout(fs)).toEqual({ blocks: null, unreadable: false })
    await fs.write(SETTINGS_PATH, '{"review":{"newPerDay":5}}')
    expect(await readHomeLayout(fs)).toEqual({ blocks: null, unreadable: false })
  })

  it('reads the entries that are blocks and skips the rest', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({
        home: {
          blocks: [
            { id: 'today', hidden: true, note: 'x' },
            'retention',
            { id: 'Bad Id' },
            { id: 'continue', hidden: 'yes' },
          ],
        },
      }),
    )
    expect(await readHomeLayout(fs)).toEqual({
      blocks: [{ id: 'today', hidden: true }, { id: 'continue' }],
      unreadable: false,
    })
  })

  it('reads only the first 100 entries for the screen', async () => {
    const fs = createMemoryVaultFS()
    const blocks = [...Array.from({ length: 100 }, () => 'x'), { id: 'today' }]
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ home: { blocks: [{ id: 'continue' }, ...blocks] } }),
    )
    expect(await readHomeLayout(fs)).toEqual({ blocks: [{ id: 'continue' }], unreadable: false })
  })

  it('says when the file cannot be read', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"home":')
    expect(await readHomeLayout(fs)).toEqual({ blocks: null, unreadable: true })
  })
})

describe('writeHomeBlocks', () => {
  it('writes the blocks, keeping every other key of the file and of `home`', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ review: { newPerDay: 5 }, home: { density: 2 } }),
    )
    const written = await writeHomeBlocks(fs, [{ id: 'today' }, { id: 'retention', hidden: true }])
    expect(written).toEqual([{ id: 'today' }, { id: 'retention', hidden: true }])
    expect(await settings(fs)).toEqual({
      review: { newPerDay: 5 },
      home: { density: 2, blocks: [{ id: 'today' }, { id: 'retention', hidden: true }] },
    })
  })

  it('keeps an unknown entry in its place, and what each entry holds besides id and hidden', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({
        home: {
          blocks: [
            { id: 'today', size: 'wide' },
            { id: 'weather', hidden: true },
            'not-an-entry',
            { id: 'retention', hidden: true },
          ],
        },
      }),
    )
    await writeHomeBlocks(fs, [{ id: 'retention' }, { id: 'today', hidden: true }, { id: 'new' }])
    expect(await settings(fs)).toEqual({
      home: {
        blocks: [
          { id: 'retention' },
          { id: 'weather', hidden: true },
          'not-an-entry',
          { id: 'today', size: 'wide', hidden: true },
          { id: 'new' },
        ],
      },
    })
  })

  it('keeps every entry of a list longer than the screen reads, and finds a block past that point', async () => {
    const fs = createMemoryVaultFS()
    const later = Array.from({ length: 130 }, (_, i) => ({ id: `futuro-${String(i)}` }))
    const blocks = [...later.slice(0, 120), { id: 'today', size: 'wide' }, ...later.slice(120)]
    await fs.write(SETTINGS_PATH, JSON.stringify({ home: { blocks } }))

    await writeHomeBlocks(fs, [{ id: 'today', hidden: true }])

    expect(await settings(fs)).toEqual({
      home: {
        blocks: [
          ...later.slice(0, 120),
          { id: 'today', size: 'wide', hidden: true },
          ...later.slice(120),
        ],
      },
    })
  })

  it('writes nothing when nothing changes', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"home":{"blocks":[{"id":"today"}]}}')
    const before = await fs.stat(SETTINGS_PATH)
    await writeHomeBlocks(fs, [{ id: 'today', hidden: false }])
    expect(await fs.stat(SETTINGS_PATH)).toEqual(before)
    expect((await fs.readText(SETTINGS_PATH)).text).toBe('{"home":{"blocks":[{"id":"today"}]}}')
  })

  it('never writes over a settings file it cannot read', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"themes":')
    await expect(writeHomeBlocks(fs, [{ id: 'today' }])).rejects.toBeInstanceOf(
      SettingsUnreadableError,
    )
    expect((await fs.readText(SETTINGS_PATH)).text).toBe('{"themes":')
  })

  it('refuses an id that is not one, before reading anything', async () => {
    const fs = createMemoryVaultFS()
    await expect(writeHomeBlocks(fs, [{ id: 'Não' }])).rejects.toBeInstanceOf(RangeError)
    expect(await fs.stat(SETTINGS_PATH)).toBeNull()
  })

  it('applies the change again over a change made elsewhere in between', async () => {
    const base = createMemoryVaultFS()
    await base.write(SETTINGS_PATH, '{"review":{"newPerDay":5}}')
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path: string, data: string | Uint8Array, options?: WriteOptions): Promise<Stat> {
        if (!raced) {
          raced = true
          await base.write(SETTINGS_PATH, '{"review":{"newPerDay":9}}')
        }
        return base.write(path, data, options)
      },
    }
    await writeHomeBlocks(fs, [{ id: 'today', hidden: true }])
    expect(await settings(base)).toEqual({
      review: { newPerDay: 9 },
      home: { blocks: [{ id: 'today', hidden: true }] },
    })
  })
})
