import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { APP_MODULES } from '@/app/modules'
import { moduleSlug } from '@/kernel'
import {
  checkLeaks,
  coreFiles,
  findCoreLeaks,
  findLeaks,
  type GuardedModule,
  type LeakException,
} from './core-leaks'

// The guard of the module registry: a module that moved to the registry is not named again by the
// app's core (src/app, src/kernel, src/main.tsx) outside the list of modules. What the core still
// says of a moved module, until the task that moves that part, is listed here, with the count of
// places in each file; a place more and a place less both fail, so the list shrinks with the work.

const EXCEPTIONS: readonly LeakException[] = [
  // The index, the palette's catalog and Saúde dos dados (B2).
  {
    file: 'src/app/commands/findables.ts',
    token: 'readings',
    count: 1,
    until: 'B2',
    why: 'where a reading found by the palette opens (the catalog)',
  },
  {
    file: 'src/app/workers/index-protocol.ts',
    token: 'readings',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the reading queue',
  },
  {
    file: 'src/app/workers/index-host.ts',
    token: 'readings',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the reading queue',
  },
  {
    file: 'src/app/workers/index-client.ts',
    token: 'readings',
    count: 2,
    until: 'B2',
    why: 'the index’s method for the reading queue',
  },
  {
    file: 'src/app/workers/index-protocol.ts',
    token: 'questions',
    count: 4,
    until: 'B2',
    why: 'the index’s method for the bank of questions',
  },
  {
    file: 'src/app/workers/index-host.ts',
    token: 'questions',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the bank of questions',
  },
  {
    file: 'src/app/workers/index-client.ts',
    token: 'questions',
    count: 2,
    until: 'B2',
    why: 'the index’s method for the bank of questions',
  },
  {
    file: 'src/app/workers/index-protocol.ts',
    token: 'problems',
    count: 4,
    until: 'B2',
    why: 'the index’s method for the problems',
  },
  {
    file: 'src/app/workers/index-host.ts',
    token: 'problems',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the problems',
  },
  {
    file: 'src/app/workers/index-client.ts',
    token: 'problems',
    count: 2,
    until: 'B2',
    why: 'the index’s method for the problems',
  },
  {
    file: 'src/app/typed-notes.ts',
    token: 'problems',
    count: 1,
    until: 'B2',
    why: 'the titles of the problems’ statements, read from the index',
  },
  {
    file: 'src/app/focus-host.tsx',
    token: 'problems',
    count: 1,
    until: 'B2',
    why: 'a focus session on a problem names it by its id, read from the index',
  },
  {
    file: 'src/app/study-host.tsx',
    token: 'problems',
    count: 1,
    until: 'B2',
    why: 'Estudar agora reads its problem step’s attempts from the index',
  },
  {
    file: 'src/app/workers/index-protocol.ts',
    token: 'tracks',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the roadmaps',
  },
  {
    file: 'src/app/workers/index-host.ts',
    token: 'tracks',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the roadmaps',
  },
  {
    file: 'src/app/workers/index-client.ts',
    token: 'tracks',
    count: 2,
    until: 'B2',
    why: 'the index’s method for the roadmaps',
  },
  {
    file: 'src/app/typed-notes.ts',
    token: 'tracks',
    count: 1,
    until: 'B2',
    why: 'the titles of the roadmaps’ notes, read from the index (the focus timer names them so)',
  },
  {
    file: 'src/app/study-host.tsx',
    token: 'tracks',
    count: 2,
    until: 'B2',
    why: 'Estudar agora reads the roadmaps from the index for its plan',
  },
  // The sample vault (development only) writes problems and the attempts of its history.
  {
    file: 'src/app/samples/history.ts',
    token: 'problems',
    count: 2,
    until: 'B2',
    why: 'the sample history’s attempts at the sample problems',
  },
  {
    file: 'src/app/samples/seed.ts',
    token: 'problems',
    count: 1,
    until: 'B2',
    why: 'the sample problems handed to the sample history',
  },
  {
    file: 'src/app/workers/index-protocol.ts',
    token: 'tasks',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the tasks of every note',
  },
  {
    file: 'src/app/workers/index-host.ts',
    token: 'tasks',
    count: 3,
    until: 'B2',
    why: 'the index’s method for the tasks of every note',
  },
  {
    file: 'src/app/workers/index-client.ts',
    token: 'tasks',
    count: 2,
    until: 'B2',
    why: 'the index’s method for the tasks of every note',
  },
  {
    file: 'src/app/day-close-host.tsx',
    token: 'tasks',
    count: 1,
    until: 'B2',
    why: 'Fechar o dia reads the day’s tasks from the index',
  },
  {
    file: 'src/app/attention-host.tsx',
    token: 'tasks',
    count: 1,
    until: 'B2',
    why: 'the strip of the Atenção mode takes its steps from the tasks in the index',
  },
  {
    file: 'src/app/routes.tsx',
    token: 'tasks',
    count: 1,
    until: 'B2',
    why: 'the count of tasks in Início’s greeting, read from the index',
  },
]

const guarded: GuardedModule[] = APP_MODULES.map((definition) => ({
  id: definition.id,
  slug: moduleSlug(definition),
}))

const readings: GuardedModule[] = [{ id: 'readings', slug: 'leituras' }]
const tokens = (text: string, file = 'src/app/x.ts') =>
  findLeaks(file, text, readings).map((leak) => leak.token)

describe('the core of the app and the modules of the registry', () => {
  it('reads the whole core', () => {
    const files = coreFiles(ts.sys.getCurrentDirectory())
    expect(files).toContain('src/main.tsx')
    expect(files).toContain('src/app/router.ts')
    expect(files).toContain('src/kernel/registry.ts')
    expect(files.some((file) => file.includes('.test.') || file.startsWith('src/features/'))).toBe(
      false,
    )
    expect(files.some((file) => file.startsWith('src/app/testing/'))).toBe(false)
  })

  it('names a module of the registry only in the list of modules and the listed exceptions', () => {
    expect(guarded.map((module) => module.id)).toContain('readings')
    expect(guarded.map((module) => module.id)).toContain('questions')
    expect(guarded.map((module) => module.id)).toContain('problems')
    expect(guarded.map((module) => module.id)).toContain('tracks')
    expect(guarded.map((module) => module.id)).toContain('tasks')
    const leaks = findCoreLeaks(ts.sys.getCurrentDirectory(), guarded)
    expect(checkLeaks(leaks, EXCEPTIONS)).toEqual({ unlisted: [], leftover: [] })
  })

  it('lists each exception once, with the task that removes it', () => {
    const keys = EXCEPTIONS.map((entry) => `${entry.file} ${entry.token}`)
    expect(new Set(keys).size).toBe(keys.length)
    for (const entry of EXCEPTIONS) {
      expect(entry.until).toMatch(/^(T\d+|B\d+)$/u)
      expect(entry.count).toBeGreaterThan(0)
      expect(entry.why.trim()).not.toBe('')
    }
  })
})

describe('what counts as naming a module', () => {
  it('an import of its feature', () => {
    expect(tokens("import { a } from '@/features/readings'")).toEqual(['@/features/readings'])
    expect(tokens("import type { A } from '@/features/readings/module'")).toEqual([
      '@/features/readings/module',
    ])
    expect(tokens("export { a } from '@/features/readings/route'")).toEqual([
      '@/features/readings/route',
    ])
    expect(tokens("const m = import('@/features/readings/route')")).toEqual([
      '@/features/readings/route',
    ])
    expect(tokens("type M = typeof import('@/features/readings')")).toEqual(['@/features/readings'])
    expect(tokens("import { a } from '@/features/readingsx'")).toEqual([])
  })

  it('its id, a command of it, its address, as text', () => {
    expect(tokens("const a = 'readings'")).toEqual(['readings'])
    expect(tokens('const a = `readings`')).toEqual(['readings'])
    expect(tokens("type A = 'home' | 'readings'")).toEqual(['readings'])
    expect(tokens("run('nav.readings')")).toEqual(['nav.readings'])
    expect(tokens("run('readings.new')")).toEqual(['readings.new'])
    expect(tokens("const a = '/leituras'")).toEqual(['/leituras'])
    expect(tokens("const a = '#/leituras'")).toEqual(['#/leituras'])
    expect(tokens("const a = '/leituras/notes/a.md'")).toEqual(['/leituras/notes/a.md'])
    expect(tokens("const a = '#/leituras?x=1'")).toEqual(['#/leituras?x=1'])
    expect(tokens('const a = `#/leituras/${path}`')).toEqual(['#/leituras/'])
  })

  it('its id as the name of a property', () => {
    expect(tokens('const icons = { readings: Icon }')).toEqual(['readings'])
    expect(tokens('const a = { readings }')).toEqual(['readings'])
    expect(tokens('interface A { readings: string }')).toEqual(['readings'])
    expect(tokens('index.readings()')).toEqual(['readings'])
    expect(tokens('const { readings } = strings.nav')).toEqual(['readings'])
    expect(tokens("const a = { 'readings': 1 }")).toEqual(['readings'])
  })

  it('not a word that only resembles it, nor a comment', () => {
    expect(tokens("const a = 'reading'")).toEqual([])
    expect(tokens('function ReadingProvider() {}')).toEqual([])
    expect(tokens('const readings = 1; use(readings)')).toEqual([])
    expect(tokens("const a = 'Leituras'")).toEqual([])
    expect(tokens("const a = 'notes/leituras/a.md'")).toEqual([])
    expect(tokens("const a = '/leiturasx'")).toEqual([])
    expect(tokens("const a = 'nav.readingsx'")).toEqual([])
    expect(tokens("const a = 'readings-new'")).toEqual([])
    expect(tokens("// 'readings' and '#/leituras'\nconst a = 1")).toEqual([])
  })

  it('anything in the list of modules but its import', () => {
    const file = 'src/app/modules.ts'
    expect(tokens("import { readingsModule } from '@/features/readings'", file)).toEqual([])
    expect(tokens("const AREAS = ['readings']", file)).toEqual(['readings'])
  })

  it('in a module without an address, only its id and commands', () => {
    const quiet: GuardedModule[] = [{ id: 'quieto', slug: null }]
    expect(findLeaks('src/app/x.ts', "'/quieto'; 'quieto'", quiet).map((l) => l.token)).toEqual([
      'quieto',
    ])
  })
})

describe('the comparison with the exceptions', () => {
  const at = (file: string, token: string, line = 1) => ({ file, token, line })
  const exception = (file: string, token: string, count: number): LeakException => ({
    file,
    token,
    count,
    until: 'T6',
    why: 'test',
  })

  it('passes when each file names a module as often as listed', () => {
    const leaks = [at('a.ts', 'readings', 1), at('a.ts', 'readings', 9)]
    expect(checkLeaks(leaks, [exception('a.ts', 'readings', 2)])).toEqual({
      unlisted: [],
      leftover: [],
    })
  })

  it('fails with a place that is not listed, or one more than listed', () => {
    const leaks = [at('a.ts', 'readings', 1), at('a.ts', 'readings', 9), at('b.ts', 'x', 3)]
    expect(checkLeaks(leaks, [exception('a.ts', 'readings', 1)])).toEqual({
      unlisted: [
        { file: 'a.ts', token: 'readings', found: 2, listed: 1, lines: [1, 9] },
        { file: 'b.ts', token: 'x', found: 1, listed: 0, lines: [3] },
      ],
      leftover: [],
    })
  })

  it('fails with an exception that is left over, whole or in part', () => {
    const leaks = [at('a.ts', 'readings', 4)]
    expect(
      checkLeaks(leaks, [exception('a.ts', 'readings', 2), exception('c.ts', 'readings', 1)]),
    ).toEqual({
      unlisted: [],
      leftover: [
        { file: 'a.ts', token: 'readings', found: 1, listed: 2, until: 'T6' },
        { file: 'c.ts', token: 'readings', found: 0, listed: 1, until: 'T6' },
      ],
    })
  })
})
