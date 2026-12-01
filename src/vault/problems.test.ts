import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { readFrontmatter } from './indexer/frontmatter'
import { splitFrontmatter } from './notes'
import {
  ProblemInputError,
  TESTS_LIMITS,
  createProblem,
  createSolution,
  entryFromTitle,
  isJsonValue,
  isProblemPath,
  isValidEntry,
  listSolutions,
  parseTests,
  problemFiles,
  readProblem,
  readProblemFrontmatter,
  readTests,
  saveTests,
  solutionLang,
  solutionStub,
  testsText,
  type ProblemTests,
} from './problems'
import { expectUntouched, files, withHooks } from './testing/fs-helpers'

// Q5: a broken tests.json or frontmatter never brings down the list of problems or the screen:
// reading reports what is wrong and never throws on content.

const NOW = new Date(Date.UTC(2026, 11, 1, 10, 0))
const DIR = 'problems/Two Sum'

function tests(cases: ProblemTests['cases'] = []): ProblemTests {
  return { v: 1, entry: 'twoSum', cases }
}

async function withTests(content: string | Uint8Array): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(`${DIR}/tests.json`, content)
  return fs
}

describe('problems: creating', () => {
  it('writes problem.md with its frontmatter and sections, and tests.json without cases', async () => {
    const fs = createMemoryVaultFS()

    const created = await createProblem(
      fs,
      {
        title: 'Two Sum',
        difficulty: 'easy',
        topics: ['arrays', 'hash'],
        patterns: ['complemento'],
        source: 'https://leetcode.com/problems/two-sum/',
      },
      NOW,
    )

    expect(created).toMatchObject({
      dir: DIR,
      path: `${DIR}/problem.md`,
      tests: `${DIR}/tests.json`,
      solutions: `${DIR}/solutions`,
      entry: 'twoSum',
    })
    expect(Object.keys(await files(fs)).sort()).toEqual([`${DIR}/problem.md`, `${DIR}/tests.json`])
    const text = (await fs.readText(created.path)).text
    const { frontmatterRaw, body } = splitFrontmatter(text)
    expect(readProblemFrontmatter(frontmatterRaw)).toEqual({
      id: created.id,
      title: 'Two Sum',
      difficulty: 'easy',
      topics: ['arrays', 'hash'],
      patterns: ['complemento'],
      source: 'https://leetcode.com/problems/two-sum/',
      issues: [],
    })
    expect(readFrontmatter(frontmatterRaw)).toMatchObject({
      id: created.id,
      created: NOW.toISOString(),
    })
    expect(created.id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u)
    expect(body).toBe('## Enunciado\n\n## Anotações\n')
    expect((await fs.readText(created.tests)).text).toBe(
      '{\n  "v": 1,\n  "entry": "twoSum",\n  "cases": []\n}\n',
    )
    expect(await readTests(fs, DIR)).toMatchObject({ status: 'ok', tests: tests() })
  })

  it('numbers the folder when the name is taken, also ignoring case', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('problems/two sum/notas.md', 'outra coisa')

    const first = await createProblem(fs, { title: 'Two Sum' }, NOW)
    const second = await createProblem(fs, { title: 'Two Sum' }, NOW)

    expect([first.dir, second.dir]).toEqual(['problems/Two Sum 2', 'problems/Two Sum 3'])
    expect(first.id).not.toBe(second.id)
  })

  it('gives two tabs creating the same title at once two problems', async () => {
    const fs = createMemoryVaultFS()
    let raced = false
    const racing = withHooks(fs, {
      beforeWrite: async (path) => {
        if (raced || !path.endsWith('problem.md')) return
        raced = true
        await createProblem(fs, { title: 'Two Sum' }, NOW)
      },
    })

    const created = await createProblem(racing, { title: 'Two Sum' }, NOW)

    expect(created.dir).toBe('problems/Two Sum 2')
    expect((await readProblem(fs, DIR)).title).toBe('Two Sum')
    expect((await readProblem(fs, created.dir)).id).toBe(created.id)
  })

  it('makes a folder name from the title by the vault naming rules', async () => {
    const fs = createMemoryVaultFS()
    expect((await createProblem(fs, { title: 'C# : árvore [AVL]?' }, NOW)).dir).toBe(
      'problems/C árvore AVL',
    )
    expect((await createProblem(fs, { title: 'CON' }, NOW)).dir).toBe('problems/CON_')
    await expect(createProblem(fs, { title: '???' }, NOW)).rejects.toMatchObject({
      code: 'invalid-path',
    })
  })

  it('keeps a title YAML would misread as written', async () => {
    const fs = createMemoryVaultFS()
    for (const title of ['---', 'a: b', '"x" #1', 'true', '- item', 'linha\nquebrada']) {
      const created = await createProblem(fs, { title }, NOW)
      const raw = splitFrontmatter((await fs.readText(created.path)).text).frontmatterRaw
      expect(readProblemFrontmatter(raw).title, title).toBe(title.replace('\n', ' '))
      expect(readProblemFrontmatter(raw).issues).toEqual([])
    }
  })

  it('refuses fields it cannot store, before writing anything', async () => {
    const fs = createMemoryVaultFS()
    const refused = [
      { title: 'A', entry: 'class' },
      { title: 'A', entry: '2sum' },
      { title: 'A', source: 'javascript:alert(1)' },
      { title: 'A', difficulty: 'brutal' as 'hard' },
      { title: 'A', topics: [''] },
    ]
    for (const input of refused) {
      await expect(createProblem(fs, input, NOW)).rejects.toThrow(ProblemInputError)
    }
    expect(await fs.list('')).toEqual([])
  })

  it('takes the entry from the title, or a given one', async () => {
    expect(entryFromTitle('Two Sum')).toBe('twoSum')
    expect(entryFromTitle('Árvore de busca binária')).toBe('arvoreDeBuscaBinaria')
    expect(entryFromTitle('3Sum')).toBe('solve')
    expect(entryFromTitle('class')).toBe('solve')
    expect(entryFromTitle('???')).toBe('solve')
    const fs = createMemoryVaultFS()
    const created = await createProblem(fs, { title: 'Two Sum', entry: 'pair_sum' }, NOW)
    expect(created.entry).toBe('pair_sum')
  })

  it('leaves a problem without tests.json when that write fails', async () => {
    const fs = createMemoryVaultFS()
    const failing = withHooks(fs, {
      beforeWrite: (path) => {
        if (path.endsWith('tests.json')) throw new VaultFsError('quota', path)
      },
    })
    await expect(createProblem(failing, { title: 'Two Sum' }, NOW)).rejects.toThrow(VaultFsError)
    expect(await readTests(fs, DIR)).toEqual({ status: 'missing' })
    expect((await readProblem(fs, DIR)).title).toBe('Two Sum')
  })
})

describe('problems: frontmatter (Q5)', () => {
  const block = (...lines: string[]) => `---\n${lines.join('\n')}\n---\n`

  it('reads what it can from a wrong frontmatter and says what is wrong', () => {
    const facts = readProblemFrontmatter(
      block(
        'type: note',
        'id: [1]',
        'title: 7',
        'difficulty: impossível',
        'topics: [grafos, {a: 1}, "", grafos, GRAFOS, 12]',
        'patterns: dois ponteiros',
        'source: ftp://x',
      ),
    )
    expect(facts).toEqual({
      topics: ['grafos', '12'],
      patterns: ['dois ponteiros'],
      issues: [
        { field: 'type', message: 'type is not "problem"' },
        { field: 'id', message: 'the id is not usable text' },
        { field: 'title', message: 'the title is not text' },
        { field: 'difficulty', message: 'difficulty is not easy, medium or hard' },
        { field: 'topics', message: 'some items are not short pieces of text' },
        { field: 'source', message: 'source is not an http(s) link' },
      ],
    })
  })

  it('never throws on any frontmatter and always says what is missing', () => {
    const inputs = [
      null,
      '---\n---\n',
      block(': ['),
      block('- lista'),
      block('a: &x [*x]'),
      block(`title: ${'x'.repeat(70_000)}`),
      block('__proto__: {type: problem}'),
      block(`topics: [${Array.from({ length: 150 }, (_, i) => `t${String(i)}`).join(', ')}]`),
      'sem frontmatter',
    ]
    for (const raw of inputs) {
      const facts = readProblemFrontmatter(raw)
      expect(facts.issues.length, String(raw).slice(0, 30)).toBeGreaterThan(0)
      expect(facts.topics.length).toBeLessThanOrEqual(100)
    }
    expect(readProblemFrontmatter(null).issues.map((issue) => issue.field)).toEqual(['type', 'id'])
    expect(readProblemFrontmatter(block(': [')).issues.map((issue) => issue.field)).toEqual([
      'frontmatter',
    ])
  })

  it('accepts a missing title, difficulty, topics, patterns and source without an issue', () => {
    expect(
      readProblemFrontmatter(block('type: problem', 'id: x', 'difficulty: Hard', 'source: ""')),
    ).toEqual({ id: 'x', difficulty: 'hard', topics: [], patterns: [], issues: [] })
  })

  it('reads a problem whose problem.md is not UTF-8 and fails on a missing one', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(`${DIR}/problem.md`, Uint8Array.of(0xc3, 0x28))
    expect(await readProblem(fs, DIR)).toMatchObject({
      dir: DIR,
      issues: [{ field: 'file', message: 'problem.md is not UTF-8 text' }],
    })
    await expect(readProblem(fs, 'problems/nada')).rejects.toMatchObject({ code: 'not-found' })
  })

  it('knows a problem.md by its place', () => {
    expect(isProblemPath('problems/Two Sum/problem.md')).toBe(true)
    expect(isProblemPath('Problems/x/Problem.md')).toBe(true)
    expect(isProblemPath('problems/problem.md')).toBe(false)
    expect(isProblemPath('problems/x/y/problem.md')).toBe(false)
    expect(isProblemPath('notes/x/problem.md')).toBe(false)
  })
})

describe('problems: tests.json (Q5)', () => {
  it('reads valid cases, keeping fields it does not know', async () => {
    const content = {
      v: 1,
      entry: 'twoSum',
      timeoutMs: 500,
      cases: [
        { id: 'a', name: 'básico', args: [[2, 7, 11, 15], 9], expected: [0, 1], nota: 'x' },
        { id: 'b', args: [], expected: { k: [null, true, -0.5, 'ü'] } },
      ],
    }
    const fs = await withTests(`\uFEFF${JSON.stringify(content)}`)
    expect(await readTests(fs, DIR)).toMatchObject({ status: 'ok', tests: content })
  })

  const bad: [string, string | Uint8Array, string][] = [
    ['not UTF-8', Uint8Array.of(0x7b, 0xff, 0x7d), 'encoding'],
    ['not JSON', '{"v": 1,', 'json'],
    ['empty', '', 'json'],
    ['an array', '[]', 'shape'],
    ['a newer version', '{"v": 2, "entry": "f", "cases": [], "new": true}', 'version'],
    ['no version', '{"entry": "f", "cases": []}', 'shape'],
    ['a reserved entry', '{"v": 1, "entry": "def", "cases": []}', 'shape'],
    ['an entry with $', '{"v": 1, "entry": "$f", "cases": []}', 'shape'],
    [
      'args not an array',
      '{"v": 1, "entry": "f", "cases": [{"id": "a", "args": 1, "expected": 1}]}',
      'shape',
    ],
    ['no expected', '{"v": 1, "entry": "f", "cases": [{"id": "a", "args": []}]}', 'shape'],
    [
      'an empty id',
      '{"v": 1, "entry": "f", "cases": [{"id": "", "args": [], "expected": 1}]}',
      'shape',
    ],
    ['cases not an array', '{"v": 1, "entry": "f", "cases": {}}', 'shape'],
    [
      'too deep',
      `{"v": 1, "entry": "f", "cases": [{"id": "a", "args": [], "expected": ${'['.repeat(100)}${']'.repeat(100)}}]}`,
      'shape',
    ],
    ['far too deep', `${'['.repeat(400_000)}${']'.repeat(400_000)}`, 'shape'],
    ['too large', `{"v": 1, "pad": "${'x'.repeat(TESTS_LIMITS.maxBytes)}"}`, 'size'],
  ]
  for (const [name, content, code] of bad) {
    it(`reports a tests.json that is ${name}`, async () => {
      const fs = await withTests(content)
      const read = await expectUntouched(fs, () => readTests(fs, DIR))
      expect(read.status).toBe('invalid')
      expect(read.status === 'invalid' && read.problems[0]?.code).toBe(code)
    })
  }

  it('says which cases share an id', async () => {
    const fs = await withTests(
      JSON.stringify(
        tests([
          { id: 'a', args: [], expected: 1 },
          { id: 'b', args: [], expected: 1 },
          { id: 'a', args: [], expected: 2 },
        ]),
      ),
    )
    expect(await readTests(fs, DIR)).toMatchObject({
      status: 'invalid',
      problems: [{ code: 'shape', where: 'cases.2.id' }],
    })
  })

  it('refuses more cases or arguments than the limits', () => {
    const many = Array.from({ length: TESTS_LIMITS.maxCases + 1 }, (_, i) => ({
      id: String(i),
      args: [],
      expected: null,
    }))
    expect(parseTests(tests(many)).ok).toBe(false)
    const args = Array.from({ length: TESTS_LIMITS.maxArgs + 1 }, () => 1)
    expect(parseTests(tests([{ id: 'a', args, expected: 1 }])).ok).toBe(false)
  })

  it('reports a missing tests.json as missing', async () => {
    expect(await readTests(createMemoryVaultFS(), DIR)).toEqual({ status: 'missing' })
  })

  it('tells JSON values from what JSON cannot hold', () => {
    for (const value of [null, true, 0, -0, 'x', [], {}, { a: [1, { b: null }] }]) {
      expect(isJsonValue(value)).toBe(true)
    }
    for (const value of [undefined, Number.NaN, Infinity, () => 1, new Date(), [undefined], 1n]) {
      expect(isJsonValue(value)).toBe(false)
    }
    const cycle: unknown[] = []
    cycle.push(cycle)
    expect(isJsonValue(cycle)).toBe(false)
  })
})

describe('problems: saving tests.json', () => {
  const one = tests([{ id: 'a', name: 'básico', args: [[1, 2], 3], expected: [0, 1] }])

  it('saves over the version it was read from', async () => {
    const fs = createMemoryVaultFS()
    await createProblem(fs, { title: 'Two Sum' }, NOW)
    const read = await readTests(fs, DIR)
    if (read.status !== 'ok') throw new Error('expected tests')

    const saved = await saveTests(fs, DIR, one, read)

    expect(saved).toMatchObject({ status: 'saved', tests: one, text: testsText(one) })
    expect(await readTests(fs, DIR)).toMatchObject({ status: 'ok', tests: one })
  })

  it('writes nothing when the text would not change', async () => {
    const fs = await withTests(testsText(one))
    const read = await readTests(fs, DIR)
    if (read.status !== 'ok') throw new Error('expected tests')
    const result = await expectUntouched(fs, () => saveTests(fs, DIR, read.tests, read))
    expect(result).toMatchObject({ status: 'saved', stat: read.stat })
  })

  it('reports a conflict, writing nothing, when the file changed since it was read', async () => {
    const fs = await withTests(testsText(tests()))
    const read = await readTests(fs, DIR)
    if (read.status !== 'ok') throw new Error('expected tests')
    const theirs = tests([{ id: 'z', args: [], expected: 0 }])
    await fs.write(`${DIR}/tests.json`, testsText(theirs))

    const result = await saveTests(fs, DIR, one, read)

    expect(result).toMatchObject({ status: 'conflict', current: { status: 'ok', tests: theirs } })
    expect((await fs.readText(`${DIR}/tests.json`)).text).toBe(testsText(theirs))
  })

  it('counts as saved when the file changed to this very text', async () => {
    const fs = await withTests(testsText(tests()))
    const read = await readTests(fs, DIR)
    if (read.status !== 'ok') throw new Error('expected tests')
    await fs.write(`${DIR}/tests.json`, testsText(one))
    expect((await saveTests(fs, DIR, one, read)).status).toBe('saved')
  })

  it('reports a deleted file, or a folder in its place, as missing', async () => {
    const fs = await withTests(testsText(tests()))
    const read = await readTests(fs, DIR)
    if (read.status !== 'ok') throw new Error('expected tests')
    await fs.remove(`${DIR}/tests.json`)
    expect(await saveTests(fs, DIR, one, read)).toEqual({ status: 'missing' })
    await fs.write(`${DIR}/tests.json/x`, '')
    expect(await saveTests(fs, DIR, one, read)).toEqual({ status: 'missing' })
    expect(await saveTests(fs, DIR, one, null)).toEqual({ status: 'missing' })
  })

  it('creates the file when there is none, and reports one that appeared meanwhile', async () => {
    const fs = createMemoryVaultFS()
    expect((await saveTests(fs, DIR, one, null)).status).toBe('saved')
    expect(await saveTests(fs, DIR, tests(), null)).toMatchObject({
      status: 'conflict',
      current: { status: 'ok', tests: one },
    })
  })

  it('replaces an invalid file only from the version that was read', async () => {
    const fs = await withTests('{ quebrado')
    const read = await readTests(fs, DIR)
    if (read.status !== 'invalid') throw new Error('expected invalid')
    expect((await saveTests(fs, DIR, one, read)).status).toBe('saved')
  })

  it('refuses tests that are not valid, writing nothing', async () => {
    const fs = createMemoryVaultFS()
    const refused: unknown[] = [
      tests([{ id: 'a', args: [Number.NaN], expected: 1 }]),
      tests([{ id: 'a', args: [], expected: undefined as unknown as null }]),
      { ...tests(), entry: 'return' },
      tests([{ id: 'a', args: [], expected: 'x'.repeat(TESTS_LIMITS.maxBytes) }]),
    ]
    for (const value of refused) {
      await expect(saveTests(fs, DIR, value as ProblemTests, null)).rejects.toThrow(
        ProblemInputError,
      )
    }
    expect(await fs.list('')).toEqual([])
  })
})

describe('problems: solutions', () => {
  it('lists the solution files with their language, by name', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(`${DIR}/solutions/otima.ts`, '')
    await fs.write(`${DIR}/solutions/ingenua.PY`, '')
    await fs.write(`${DIR}/solutions/a.js`, '')
    await fs.write(`${DIR}/solutions/leia.md`, '')
    await fs.write(`${DIR}/solutions/sub/b.js`, '')

    expect(await listSolutions(fs, DIR)).toEqual([
      { path: `${DIR}/solutions/a.js`, name: 'a.js', lang: 'js' },
      { path: `${DIR}/solutions/ingenua.PY`, name: 'ingenua.PY', lang: 'py' },
      { path: `${DIR}/solutions/otima.ts`, name: 'otima.ts', lang: 'ts' },
    ])
    expect(await listSolutions(fs, 'problems/nada')).toEqual([])
    expect(solutionLang('x.tsx')).toBeNull()
  })

  it('creates a solution with a stub that defines the entry, numbered when taken', async () => {
    const fs = createMemoryVaultFS()
    const first = await createSolution(fs, DIR, 'py', 'twoSum')
    const second = await createSolution(fs, DIR, 'py', 'twoSum')
    const named = await createSolution(fs, DIR, 'ts', 'twoSum', 'ótima: O(n)')
    const unnamed = await createSolution(fs, DIR, 'js', 'twoSum', '???')

    expect([first.name, second.name, named.name, unnamed.name]).toEqual([
      'solucao.py',
      'solucao 2.py',
      'ótima O(n).ts',
      'solucao.js',
    ])
    expect((await fs.readText(first.path)).text).toBe(solutionStub('py', 'twoSum'))
    expect(solutionStub('py', 'twoSum')).toContain('def twoSum(')
    expect(solutionStub('js', 'twoSum')).toContain('function twoSum(')
    expect(solutionStub('ts', 'twoSum')).toContain('function twoSum(')
    expect((await listSolutions(fs, DIR)).map((file) => file.name)).toEqual([
      'solucao 2.py',
      'solucao.js',
      'solucao.py',
      'ótima O(n).ts',
    ])
  })

  it('refuses an entry or language it cannot write', async () => {
    const fs = createMemoryVaultFS()
    await expect(createSolution(fs, DIR, 'py', 'not')).rejects.toThrow(ProblemInputError)
    await expect(createSolution(fs, DIR, 'rb' as 'py', 'f')).rejects.toThrow(ProblemInputError)
    expect(await fs.list('')).toEqual([])
  })

  it('accepts as entry only names every language accepts', () => {
    for (const name of ['f', 'twoSum', '_x', 'a1', 'print', 'match', 'x'.repeat(64)]) {
      expect(isValidEntry(name), name).toBe(true)
    }
    for (const name of ['', '1a', 'a-b', '$a', 'á', 'None', 'await', 'eval', 'x'.repeat(65)]) {
      expect(isValidEntry(name), name).toBe(false)
    }
    expect(problemFiles('problems/x').tests).toBe('problems/x/tests.json')
  })
})
