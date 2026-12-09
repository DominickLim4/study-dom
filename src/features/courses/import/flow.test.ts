import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { formatBundle } from '@/vault'
import { withHooks } from '@/vault/testing/fs-helpers'
import {
  courseOf,
  createImportFlow,
  fileCounts,
  isNothingNew,
  lessonOf,
  textInput,
  type ImportFlowState,
} from './flow'
import { courseWorkRunning } from '@/features/courses/work'

// The import flow over the real package reader and importer, on an in-memory vault: each outcome
// of the report, a reply cut off, a broken package, a storage failure, and checks that supersede
// each other.

const DIR = 'courses/grafos'

function course(outline: string[] = ['01-intro|Introdução', '02-bfs|Busca em largura']): string {
  return [
    '---',
    'type: course',
    'title: "Grafos"',
    'level: "iniciante"',
    'language: pt',
    'origin: { by: generated, at: "2026-12-01" }',
    '---',
    'Um curso curto sobre grafos.',
    '',
    '## Fundamentos',
    '',
    ...outline.map((item) => `- [[${item}]]`),
  ].join('\n')
}

function lesson(title: string, extra = ''): string {
  return [
    '---',
    'type: lesson',
    `title: ${title}`,
    '---',
    'Texto da aula.',
    '',
    '```quiz',
    'question: Um grafo tem o quê?',
    'options: ["Vértices e arestas", "Só vértices"]',
    'answer: 0',
    '```',
    extra,
  ].join('\n')
}

function coursePackage(): string {
  return formatBundle([
    { path: `${DIR}/course.md`, text: course() },
    { path: `${DIR}/01-intro.md`, text: lesson('Introdução') },
  ])
}

function settled(flow: ReturnType<typeof createImportFlow>): ImportFlowState {
  return flow.getState()
}

async function checked(fs: VaultFS, text: string) {
  const flow = createImportFlow(fs)
  await flow.check(textInput(text))
  return flow
}

describe('the import flow', () => {
  it('starts empty, and blank text is nothing to check', async () => {
    const flow = createImportFlow(createMemoryVaultFS())
    expect(flow.getState()).toEqual({ phase: 'empty' })
    expect(textInput('  \n ')).toBeNull()
    await flow.check(textInput('   '))
    expect(flow.getState()).toEqual({ phase: 'empty' })
  })

  it('shows what a new course would create, writes nothing until asked, then imports it', async () => {
    const fs = createMemoryVaultFS()
    const flow = await checked(fs, coursePackage())
    const ready = settled(flow)
    expect(ready.phase).toBe('ready')
    if (ready.phase !== 'ready') return
    expect(ready.nothingNew).toBe(false)
    expect(ready.groups.map((group) => [group.kind, group.to, group.outcome])).toEqual([
      ['course', DIR, 'created'],
    ])
    expect(await fs.stat(`${DIR}/course.md`)).toBeNull()

    const seen: string[] = []
    flow.subscribe(() => seen.push(flow.getState().phase))
    await flow.run()
    expect(seen).toEqual(['importing', 'imported'])
    const done = settled(flow)
    expect(done.phase).toBe('imported')
    if (done.phase !== 'imported') return
    expect(done.failed).toBeUndefined()
    expect(fileCounts(done.groups)).toEqual({ created: 2, skipped: 0, beside: 0 })
    expect(courseOf(done.groups)).toBe(DIR)
    expect(lessonOf(done.groups)).toBe(`${DIR}/01-intro.md`)
    // The importer gave the course, the lesson and the quiz their ids.
    expect(done.ids.map((change) => change.reason)).toContain('missing')
    expect((await fs.readText(`${DIR}/course.md`)).text).toMatch(/^id: /m)
  })

  it('reports the same reply pasted again as already there, and does not import it', async () => {
    const fs = createMemoryVaultFS()
    const first = await checked(fs, coursePackage())
    await first.run()
    const again = await checked(fs, coursePackage())
    const state = settled(again)
    expect(state).toMatchObject({ phase: 'ready', nothingNew: true })
    if (state.phase === 'ready') expect(isNothingNew(state.groups)).toBe(true)
    const before = await fs.list('', { recursive: true })
    await again.run()
    expect(settled(again).phase).toBe('ready')
    expect(await fs.list('', { recursive: true })).toEqual(before)
  })

  it('adds a lesson asked for later to its course (outcome added), leaving the rest alone', async () => {
    const fs = createMemoryVaultFS()
    const first = await checked(fs, coursePackage())
    await first.run()
    const courseText = (await fs.readText(`${DIR}/course.md`)).text
    const id = /^id: (.+)$/m.exec(courseText)?.[1]?.replace(/"/g, '')
    expect(id).toBeDefined()
    const reply = formatBundle([
      {
        path: `${DIR}/02-bfs.md`,
        text: lesson('Busca em largura').replace(
          'type: lesson',
          `type: lesson\ncourse: "${String(id)}"`,
        ),
      },
    ])
    const flow = await checked(fs, reply)
    const ready = settled(flow)
    expect(ready).toMatchObject({ phase: 'ready', nothingNew: false })
    await flow.run()
    const done = settled(flow)
    expect(done.phase).toBe('imported')
    if (done.phase !== 'imported') return
    expect(done.groups.map((group) => [group.kind, group.outcome])).toEqual([['lessons', 'added']])
    expect(lessonOf(done.groups)).toBe(`${DIR}/02-bfs.md`)
    expect(courseOf(done.groups)).toBe(DIR)
    expect((await fs.readText(`${DIR}/course.md`)).text).toBe(courseText)
  })

  it('puts a different course with the same folder beside the existing one', async () => {
    const fs = createMemoryVaultFS()
    const first = await checked(fs, coursePackage())
    await first.run()
    const other = formatBundle([
      { path: `${DIR}/course.md`, text: course(['01-intro|Outra introdução']) },
      { path: `${DIR}/01-intro.md`, text: lesson('Outra introdução') },
    ])
    const flow = await checked(fs, other)
    expect(settled(flow)).toMatchObject({ phase: 'ready' })
    await flow.run()
    const done = settled(flow)
    expect(done.phase).toBe('imported')
    if (done.phase !== 'imported') return
    expect(done.groups.map((group) => [group.outcome, group.to])).toEqual([
      ['beside', 'courses/grafos 2'],
    ])
    expect(fileCounts(done.groups).created).toBe(2)
  })

  it('refuses a reply that was cut off, saying so, and writes nothing', async () => {
    const fs = createMemoryVaultFS()
    const cut = coursePackage().replace('=== fim ===\n', '')
    const flow = await checked(fs, cut)
    const state = settled(flow)
    expect(state.phase).toBe('invalid')
    if (state.phase !== 'invalid') return
    expect(state.problems.map((problem) => problem.code)).toContain('truncated')
    await flow.run()
    expect(await fs.list('', { recursive: true })).toEqual([])
  })

  it('refuses a broken package with a problem per file, and writes nothing', async () => {
    const fs = createMemoryVaultFS()
    const broken = formatBundle([
      { path: `${DIR}/course.md`, text: course() },
      { path: 'notes/fora.md', text: 'Fora de courses/.' },
    ])
    const flow = await checked(fs, broken)
    const state = settled(flow)
    expect(state.phase).toBe('invalid')
    if (state.phase !== 'invalid') return
    expect(state.problems).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'path', path: 'notes/fora.md' })]),
    )
    expect(courseOf([])).toBeNull()
    expect(lessonOf([])).toBeNull()
    expect(await fs.list('', { recursive: true })).toEqual([])
  })

  it('reports storage that fails while checking or importing', async () => {
    const base = createMemoryVaultFS()
    const failing: VaultFS = {
      ...base,
      list: () => Promise.reject(new VaultFsError('unavailable', '')),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      write: (...args) => base.write(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
    }
    const flow = await checked(failing, coursePackage())
    expect(settled(flow)).toMatchObject({ phase: 'error', during: 'check' })

    let fail = false
    const flaky: VaultFS = {
      ...base,
      list: (...args) => (fail ? Promise.reject(new Error('gone')) : base.list(...args)),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      write: (...args) => base.write(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
    }
    const later = await checked(flaky, coursePackage())
    fail = true
    await later.run()
    expect(settled(later)).toMatchObject({ phase: 'error', during: 'import', message: 'gone' })
  })

  it('reports a write that fails part of the way with what was written', async () => {
    const base = createMemoryVaultFS()
    const partial: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      write: (path, data, opts) =>
        path.endsWith('01-intro.md')
          ? Promise.reject(new VaultFsError('quota', path))
          : base.write(path, data, opts),
    }
    const flow = await checked(partial, coursePackage())
    await flow.run()
    const state = settled(flow)
    expect(state.phase).toBe('imported')
    if (state.phase !== 'imported') return
    expect(state.failed?.path).toBe(`${DIR}/01-intro.md`)
  })

  it('keeps only the latest check when they overlap', async () => {
    const fs = createMemoryVaultFS()
    const flow = createImportFlow(fs)
    const first = flow.check(textInput(coursePackage().replace('=== fim ===\n', '')))
    const second = flow.check(textInput(coursePackage()))
    await Promise.all([first, second])
    expect(flow.getState().phase).toBe('ready')
    await flow.check(null)
    expect(flow.getState()).toEqual({ phase: 'empty' })
  })

  it('says a course write is under way while it imports, and not after, even when it fails', async () => {
    const fs = createMemoryVaultFS()
    const flow = await checked(fs, coursePackage())
    const during: boolean[] = []
    flow.subscribe(() => during.push(courseWorkRunning()))
    await flow.run()
    expect(during).toEqual([true, false])
    expect(courseWorkRunning()).toBe(false)

    const broken = withHooks(createMemoryVaultFS(), {
      beforeWrite: () => {
        throw new Error('disk gone')
      },
    })
    const failing = await checked(broken, coursePackage())
    await failing.run()
    expect(courseWorkRunning()).toBe(false)
  })
})
