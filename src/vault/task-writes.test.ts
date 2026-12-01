import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { readNote } from './notes'
import {
  captureTask,
  parseTasks,
  toggleTask,
  updateTaskMeta,
  type TaskRef,
  type TaskWriteResult,
} from './tasks'
import { expectUntouched, twoTabs, withHooks } from './testing/fs-helpers'

const NOW = new Date(2026, 11, 1, 10, 30)
const TODAY = '2026-12-01'
const PATH = 'notes/estudo.md'

async function vaultWith(text: string, path: VaultPath = PATH): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(path, text)
  return fs
}

async function text(fs: VaultFS, path: VaultPath = PATH): Promise<string> {
  return (await fs.readText(path)).text
}

/** The ref a task list would hold for the task whose line is `raw` (the first one). */
async function refTo(fs: VaultFS, raw: string, path: VaultPath = PATH): Promise<TaskRef> {
  const note = await readNote(fs, path)
  const task = parseTasks(note.body).find((candidate) => candidate.raw === raw)
  if (task === undefined) throw new Error(`no task ${raw}`)
  return { path, line: task.line, raw: task.raw, stat: note.stat }
}

/** `after` is `before` with exactly the one line `from` replaced by `to`, every other byte equal. */
function expectOneLineChanged(before: string, after: string, from: string, to: string): void {
  const at = before.indexOf(from)
  expect(at).toBeGreaterThanOrEqual(0)
  expect(before.indexOf(from, at + 1)).toBe(-1)
  expect(after).toBe(before.slice(0, at) + to + before.slice(at + from.length))
}

function saved(result: TaskWriteResult): { raw: string; line: number } {
  if (result.status !== 'saved') throw new Error(`expected saved, got ${result.status}`)
  return result
}

// ---- H1: the right line, and only it --------------------------------------------------------

describe('toggleTask (H1, restriction 17)', () => {
  it('changes only the task line: frontmatter, CRLF, other lines and the missing final break stay', async () => {
    const before = '---\r\nid: x\r\ntags: [a]\r\n---\r\nTexto\r\n- [ ] a\r\n  - [ ] b  \r\n- [ ] c'
    const fs = await vaultWith(before)
    const ref = await refTo(fs, '  - [ ] b  ')

    const result = saved(await toggleTask(fs, ref, true, NOW))

    expect(result).toEqual({
      status: 'saved',
      raw: '  - [x] b @done(2026-12-01)  ',
      line: 2,
      stat: expect.any(Object) as Stat,
    })
    expectOneLineChanged(before, await text(fs), '  - [ ] b  ', '  - [x] b @done(2026-12-01)  ')
  })

  it('keeps a byte order mark and the line endings of a note without frontmatter', async () => {
    const before = '\uFEFF- [ ] a\n- [x] b @done(2026-11-30)\r\n'
    const fs = await vaultWith(before)

    saved(await toggleTask(fs, await refTo(fs, '- [ ] a'), true, NOW))
    saved(await toggleTask(fs, await refTo(fs, '- [x] b @done(2026-11-30)'), false, NOW))

    expect(await text(fs)).toBe('\uFEFF- [x] a @done(2026-12-01)\n- [ ] b\r\n')
  })

  it('rewrites tasks in quotes, nested lists and ordered lists in place', async () => {
    const before = '> - [ ] citada\n- pai\n    1) [ ] aninhada\n'
    const fs = await vaultWith(before)

    saved(await toggleTask(fs, await refTo(fs, '> - [ ] citada'), true, NOW))
    saved(await toggleTask(fs, await refTo(fs, '    1) [ ] aninhada'), true, NOW))

    expect(await text(fs)).toBe(
      '> - [x] citada @done(2026-12-01)\n- pai\n    1) [x] aninhada @done(2026-12-01)\n',
    )
  })

  it('of two identical lines, changes the one the ref points to', async () => {
    const before = '## Segunda\n- [ ] revisar\n## Terça\n- [ ] revisar\n'
    const fs = await vaultWith(before)
    const note = await readNote(fs, PATH)
    const ref: TaskRef = { path: PATH, line: 3, raw: '- [ ] revisar', stat: note.stat }

    expect(saved(await toggleTask(fs, ref, true, NOW)).line).toBe(3)

    expect(await text(fs)).toBe(
      '## Segunda\n- [ ] revisar\n## Terça\n- [x] revisar @done(2026-12-01)\n',
    )
  })

  it('follows a task that moved, when its line is unique', async () => {
    const fs = await vaultWith('- [ ] a\n- [ ] b\n')
    const ref = await refTo(fs, '- [ ] b')
    await fs.write(PATH, 'Novo começo\n\n- [ ] a\n- [ ] b\n')

    const result = saved(await toggleTask(fs, ref, true, NOW))

    expect(result.line).toBe(3)
    expect(await text(fs)).toBe('Novo começo\n\n- [ ] a\n- [x] b @done(2026-12-01)\n')
  })

  it('is stale, writing nothing, when identical lines moved and the right one cannot be told', async () => {
    const fs = await vaultWith('## Segunda\n- [ ] revisar\n## Terça\n- [ ] revisar\n')
    const note = await readNote(fs, PATH)
    const ref: TaskRef = { path: PATH, line: 1, raw: '- [ ] revisar', stat: note.stat }
    // A line above both: the ref's line now holds the other copy.
    await fs.write(PATH, 'topo\n## Segunda\n- [ ] revisar\n## Terça\n- [ ] revisar\n')

    expect(await expectUntouched(fs, () => toggleTask(fs, ref, true, NOW))).toEqual({
      status: 'stale',
    })
    // Without the stat it was taken with, the ref can only trust its line while the text matches.
    const withoutStat: TaskRef = { path: ref.path, line: 0, raw: ref.raw }
    expect(await expectUntouched(fs, () => toggleTask(fs, withoutStat, true, NOW))).toEqual({
      status: 'stale',
    })
  })

  it('does not trust the line of a repeated task once the note changed, unless the ref has no stat', async () => {
    const fs = await vaultWith('- [ ] revisar\n- [ ] revisar\n')
    const note = await readNote(fs, PATH)
    const ref: TaskRef = { path: PATH, line: 1, raw: '- [ ] revisar', stat: note.stat }
    await fs.write(PATH, '- [ ] revisar\n- [ ] revisar\nfim\n')

    expect(await expectUntouched(fs, () => toggleTask(fs, ref, true, NOW))).toEqual({
      status: 'stale',
    })
    const plain: TaskRef = { path: ref.path, line: ref.line, raw: ref.raw }
    expect(saved(await toggleTask(fs, plain, true, NOW)).line).toBe(1)
    expect(await text(fs)).toBe('- [ ] revisar\n- [x] revisar @done(2026-12-01)\nfim\n')
  })

  it('is stale when the line changed, is gone, or is no longer a task', async () => {
    const fs = await vaultWith('- [ ] a\n- [ ] b\n')
    const ref = await refTo(fs, '- [ ] b')

    await fs.write(PATH, '- [ ] a\n- [ ] b editada\n')
    expect(await expectUntouched(fs, () => toggleTask(fs, ref, true, NOW))).toEqual({
      status: 'stale',
    })

    await fs.write(PATH, '- [ ] a\n')
    expect(await toggleTask(fs, ref, true, NOW)).toEqual({ status: 'stale' })

    // Same text on the same line, but now inside a code block.
    await fs.write(PATH, '- [ ] a\n```\n- [ ] b\n```\n')
    expect(await expectUntouched(fs, () => toggleTask(fs, { ...ref, line: 2 }, true, NOW))).toEqual(
      {
        status: 'stale',
      },
    )
  })

  it('passes on a storage error, writing nothing', async () => {
    const fs = await vaultWith('- [ ] a\n')
    const ref = await refTo(fs, '- [ ] a')
    const failing = withHooks(fs, {
      beforeRead: (path) => {
        throw new VaultFsError('io', path, { detail: 'disco' })
      },
    })
    await expect(toggleTask(failing, ref, true, NOW)).rejects.toThrow(VaultFsError)
    expect(await text(fs)).toBe('- [ ] a\n')
  })

  it('is missing when the note is gone or a folder took its place', async () => {
    const fs = await vaultWith('- [ ] a\n')
    const ref = await refTo(fs, '- [ ] a')
    await fs.remove(PATH)
    expect(await toggleTask(fs, ref, true, NOW)).toEqual({ status: 'missing' })
    await fs.write(`${PATH}/dentro.md`, 'x')
    expect(await toggleTask(fs, ref, true, NOW)).toEqual({ status: 'missing' })
  })

  it('writes nothing when the task is already as asked', async () => {
    const fs = await vaultWith('- [x] a @done(2026-11-30)\n- [ ] b\n')
    const done = await refTo(fs, '- [x] a @done(2026-11-30)')
    const open = await refTo(fs, '- [ ] b')

    expect(await expectUntouched(fs, () => toggleTask(fs, done, true, NOW))).toMatchObject({
      status: 'saved',
      raw: '- [x] a @done(2026-11-30)',
      line: 0,
    })
    expect(await expectUntouched(fs, () => toggleTask(fs, open, false, NOW))).toMatchObject({
      status: 'saved',
      raw: '- [ ] b',
    })
  })

  it('dates the check by the local day of `now`', async () => {
    const fs = await vaultWith('- [ ] a\n')
    const zone = process.env['TZ']
    process.env['TZ'] = 'Asia/Tokyo'
    try {
      // 23:30 UTC on 1 December is 2 December in Tokyo.
      saved(
        await toggleTask(fs, await refTo(fs, '- [ ] a'), true, new Date('2026-12-01T23:30:00Z')),
      )
    } finally {
      if (zone === undefined) delete process.env['TZ']
      else process.env['TZ'] = zone
    }
    expect(await text(fs)).toBe('- [x] a @done(2026-12-02)\n')
  })

  it('puts the done date after the box when the end of the line is inside code that goes on', async () => {
    const before = '- [ ] a `x\n  y`\n'
    const fs = await vaultWith(before)

    const result = saved(await toggleTask(fs, await refTo(fs, '- [ ] a `x'), true, NOW))

    expect(result.raw).toBe('- [x] @done(2026-12-01) a `x')
    expect(parseTasks(await text(fs))[0]).toMatchObject({ checked: true, done: TODAY })
    saved(await toggleTask(fs, { path: PATH, line: 0, raw: result.raw }, false, NOW))
    expect(await text(fs)).toBe(before)
  })
})

// ---- H2: racing with other writers -----------------------------------------------------------

describe('toggleTask and updateTaskMeta racing other writers (H2)', () => {
  it('redoes the change once from the new version when the note changed meanwhile', async () => {
    const fs = await vaultWith('- [ ] a\n- [ ] b\n')
    const ref = await refTo(fs, '- [ ] b')
    let interfere = true
    const racing = withHooks(fs, {
      beforeWrite: async (path) => {
        if (!interfere) return
        interfere = false
        // Another tab edits another line between this read and this write.
        await fs.write(path, '- [ ] a editada\n- [ ] b\n')
      },
    })

    saved(await toggleTask(racing, ref, true, NOW))

    expect(await text(fs)).toBe('- [ ] a editada\n- [x] b @done(2026-12-01)\n')
  })

  it('gives up as stale, keeping the other writer’s text, when the note changes on every try', async () => {
    const fs = await vaultWith('- [ ] a\n- [ ] b\n')
    const ref = await refTo(fs, '- [ ] b')
    let edits = 0
    const busy = withHooks(fs, {
      beforeWrite: async (path) => {
        edits++
        await fs.write(path, `- [ ] a ${String(edits)}\n- [ ] b\n`)
      },
    })

    expect(await toggleTask(busy, ref, true, NOW)).toEqual({ status: 'stale' })
    expect(edits).toBe(2)
    expect(await text(fs)).toBe('- [ ] a 2\n- [ ] b\n')
  })

  it('reports missing when the note is deleted between the read and the write', async () => {
    const fs = await vaultWith('- [ ] a\n')
    const ref = await refTo(fs, '- [ ] a')
    const deleting = withHooks(fs, { beforeWrite: (path) => fs.remove(path) })

    expect(await toggleTask(deleting, ref, true, NOW)).toEqual({ status: 'missing' })
  })

  it('applies both of two tabs ticking two tasks of one note at the same moment', async () => {
    const platform = createMemoryPlatform()
    const [tab1, tab2] = await twoTabs(platform)
    await tab1.write(PATH, '- [ ] a\n- [ ] b\n- [ ] c\n')
    const refA = await refTo(tab1, '- [ ] a')
    const refC = await refTo(tab2, '- [ ] c')

    const results = await Promise.all([
      toggleTask(tab1, refA, true, NOW),
      toggleTask(tab2, refC, true, NOW),
    ])

    expect(results.map((result) => result.status)).toEqual(['saved', 'saved'])
    expect(await text(tab1)).toBe('- [x] a @done(2026-12-01)\n- [ ] b\n- [x] c @done(2026-12-01)\n')
  })

  it('never loses an edit made by an editor between the read and the write', async () => {
    const fs = await vaultWith('# Nota\n\n- [ ] a\n')
    const ref = await refTo(fs, '- [ ] a')
    const editor = await readNote(fs, PATH)

    saved(await toggleTask(fs, ref, true, NOW))

    // The editor, holding the old version, now gets a conflict instead of overwriting the tick.
    await expect(
      fs.write(PATH, '# Nota\n\nTexto novo.\n- [ ] a\n', { ifUnchanged: editor.stat }),
    ).rejects.toThrow(VaultFsError)
    expect(await text(fs)).toBe('# Nota\n\n- [x] a @done(2026-12-01)\n')
  })
})

describe('updateTaskMeta', () => {
  it('sets, changes and removes fields on the one line', async () => {
    const before = '---\nid: x\n---\n- [ ] a\n- [ ] b @priority(low)\n'
    const fs = await vaultWith(before)

    const set = saved(
      await updateTaskMeta(fs, await refTo(fs, '- [ ] a'), { due: '2026-12-05', priority: 'high' }),
    )
    expect(set.raw).toBe('- [ ] a @due(2026-12-05) @priority(high)')
    saved(await updateTaskMeta(fs, await refTo(fs, '- [ ] b @priority(low)'), { priority: null }))

    expect(await text(fs)).toBe(
      '---\nid: x\n---\n- [ ] a @due(2026-12-05) @priority(high)\n- [ ] b\n',
    )
    saved(await updateTaskMeta(fs, await refTo(fs, set.raw), { due: null }))
    expect(await text(fs)).toBe('---\nid: x\n---\n- [ ] a @priority(high)\n- [ ] b\n')
  })

  it('writes nothing when the fields already hold the values', async () => {
    const fs = await vaultWith('- [ ] a @due(2026-12-05)\n')
    const ref = await refTo(fs, '- [ ] a @due(2026-12-05)')
    expect(
      await expectUntouched(fs, () =>
        updateTaskMeta(fs, ref, { due: '2026-12-05', priority: null }),
      ),
    ).toMatchObject({
      status: 'saved',
    })
  })

  it('is stale or missing like toggleTask, and refuses invalid values before reading', async () => {
    const fs = await vaultWith('- [ ] a\n')
    const ref = await refTo(fs, '- [ ] a')
    expect(await updateTaskMeta(fs, { ...ref, raw: '- [ ] outra' }, { due: '2026-12-05' })).toEqual(
      { status: 'stale' },
    )
    await expect(updateTaskMeta(fs, ref, { due: '2026-02-30' })).rejects.toThrow()
    await fs.remove(PATH)
    expect(await updateTaskMeta(fs, ref, { due: '2026-12-05' })).toEqual({ status: 'missing' })
  })
})

// ---- quick capture ---------------------------------------------------------------------------

describe('captureTask', () => {
  const DAILY = 'daily/2026-12-01.md'

  it('creates the daily note when missing and returns a ref that can be ticked', async () => {
    const fs = createMemoryVaultFS()

    const ref = await captureTask(fs, 'estudar heaps', { due: '2026-12-05' }, NOW)

    expect(ref).toEqual({
      path: DAILY,
      line: 0,
      raw: '- [ ] estudar heaps @due(2026-12-05)',
      stat: expect.any(Object) as Stat,
    })
    const note = await readNote(fs, DAILY)
    expect(note.frontmatterRaw).toMatch(/^---\nid: \S{26}\ncreated: /u)
    expect(note.body).toBe('- [ ] estudar heaps @due(2026-12-05)\n')
    saved(await toggleTask(fs, ref, true, NOW))
    expect((await readNote(fs, DAILY)).body).toBe(
      '- [x] estudar heaps @due(2026-12-05) @done(2026-12-01)\n',
    )
  })

  it.each([
    ['a note ending with a line break', 'Texto.\n', 'Texto.\n- [ ] nova\n', 1],
    ['a note without a final line break', 'Texto.', 'Texto.\n- [ ] nova\n', 1],
    ['a note with CRLF', 'a\r\nb\r\n', 'a\r\nb\r\n- [ ] nova\r\n', 2],
    ['a note ending with a list', '- [ ] a\n- b\n', '- [ ] a\n- b\n- [ ] nova\n', 2],
    ['a note ending with blank lines', 'a\n\n\n', 'a\n\n\n- [ ] nova\n', 3],
    ['a note ending with an ordered list', '1. a\n', '1. a\n- [ ] nova\n', 1],
    ['a note ending in a quote', '> citação\n', '> citação\n- [ ] nova\n', 1],
    [
      'a note ending with a %% line nothing closes',
      '%%\nrascunho\n',
      '%%\nrascunho\n- [ ] nova\n',
      2,
    ],
    ['a note ending in an HTML block', '<div>\nx\n', '<div>\nx\n\n- [ ] nova\n', 3],
    ['an empty body', '', '- [ ] nova\n', 0],
  ])('appends one task line to %s', async (_name, body, expected, line) => {
    const fs = await vaultWith(`---\nid: x\n---\n${body}`, DAILY)

    const ref = await captureTask(fs, 'nova', undefined, NOW)

    expect(await text(fs, DAILY)).toBe(`---\nid: x\n---\n${expected}`)
    expect(ref).toMatchObject({ path: DAILY, line, raw: '- [ ] nova' })
    const tasks = parseTasks((await readNote(fs, DAILY)).body)
    expect(tasks.at(-1)).toMatchObject({ line, raw: '- [ ] nova', text: 'nova' })
  })

  it('appends after a frontmatter that ends the file without a line break', async () => {
    const fs = await vaultWith('---\nid: x\n---', DAILY)
    await captureTask(fs, 'nova', undefined, NOW)
    expect(await text(fs, DAILY)).toBe('---\nid: x\n---\n- [ ] nova\n')
  })

  it('writes nothing and fails when the note ends inside a block the line would join', async () => {
    for (const body of ['```\ncódigo\n', '<!--\nrascunho\n']) {
      const fs = await vaultWith(`---\nid: x\n---\n${body}`, DAILY)
      await expectUntouched(fs, () =>
        expect(captureTask(fs, 'nova', undefined, NOW)).rejects.toThrow(),
      )
    }
  })

  it('keeps a text with line breaks, # , backticks and %% on one task line', async () => {
    const fs = await vaultWith('%%\nrascunho\n', DAILY)

    const ref = await captureTask(fs, '# ideia\ncom `código` e %%nota%%', { priority: 'low' }, NOW)

    expect(ref.raw).toBe('- [ ] # ideia com `código` e %\\%nota%\\% @priority(low)')
    expect(parseTasks(await text(fs, DAILY))).toEqual([
      {
        line: 2,
        raw: ref.raw,
        checked: false,
        text: '# ideia com `código` e %\\%nota%\\%',
        priority: 'low',
        depth: 0,
      },
    ])
  })

  it('uses the local date for the daily note', async () => {
    const fs = createMemoryVaultFS()
    const zone = process.env['TZ']
    try {
      process.env['TZ'] = 'America/Sao_Paulo'
      const late = await captureTask(fs, 'noite', undefined, new Date('2026-12-02T02:00:00Z'))
      process.env['TZ'] = 'Asia/Tokyo'
      const early = await captureTask(fs, 'manhã', undefined, new Date('2026-12-01T23:30:00Z'))
      expect([late.path, early.path]).toEqual(['daily/2026-12-01.md', 'daily/2026-12-02.md'])
    } finally {
      if (zone === undefined) delete process.env['TZ']
      else process.env['TZ'] = zone
    }
  })

  it('appends again from the new version when the note changed, without duplicating', async () => {
    const fs = await vaultWith('a\n', DAILY)
    let interfere = true
    const racing = withHooks(fs, {
      beforeWrite: async (path, opts) => {
        if (!interfere || opts?.ifUnchanged == null) return
        interfere = false
        await fs.write(path, 'a\n- [ ] de outra aba\n')
      },
    })

    const ref = await captureTask(racing, 'minha', undefined, NOW)

    expect(await text(fs, DAILY)).toBe('a\n- [ ] de outra aba\n- [ ] minha\n')
    expect(ref.line).toBe(2)
  })

  it('does not try again after a failure other than a conflict, even if the write landed', async () => {
    const fs = await vaultWith('a\n', DAILY)
    let writes = 0
    const flaky: VaultFS = {
      ...withHooks(fs, {}),
      write: async (path, data, opts) => {
        writes++
        await fs.write(path, data, opts)
        throw new VaultFsError('io', path, { detail: 'resposta perdida' })
      },
    }

    await expect(captureTask(flaky, 'uma vez', undefined, NOW)).rejects.toThrow(VaultFsError)

    expect(writes).toBe(1)
    expect(await text(fs, DAILY)).toBe('a\n- [ ] uma vez\n')
  })

  it('from two tabs at once, writes two lines', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())

    const refs = await Promise.all([
      captureTask(tab1, 'primeira', undefined, NOW),
      captureTask(tab2, 'segunda', undefined, NOW),
    ])

    const tasks = parseTasks((await readNote(tab1, DAILY)).body)
    expect(tasks.map((task) => task.text).sort()).toEqual(['primeira', 'segunda'])
    expect(refs.map((ref) => ref.line).sort()).toEqual([0, 1])
  })

  it('gives up with a conflict when the note changes on every try', async () => {
    const fs = await vaultWith('a\n', DAILY)
    let edits = 0
    const busy = withHooks(fs, {
      beforeWrite: async (path, opts) => {
        if (opts?.ifUnchanged == null) return
        edits++
        await fs.write(path, `a ${String(edits)}\n`)
      },
    })

    await expect(captureTask(busy, 'nova', undefined, NOW)).rejects.toThrow(VaultFsError)
    expect(await text(fs, DAILY)).toBe(`a ${String(edits)}\n`)
  })

  it('refuses an empty text without writing', async () => {
    const fs = createMemoryVaultFS()
    await expectUntouched(fs, () =>
      expect(captureTask(fs, '  \n ', undefined, NOW)).rejects.toThrow(),
    )
  })
})
