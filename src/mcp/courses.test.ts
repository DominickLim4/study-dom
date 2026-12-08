import { describe, expect, it } from 'vitest'
import type { VaultFS } from '@/platform/types'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { extractActivities } from '@/vault/activities'
import { readCourse, readLessonFrontmatter } from '@/vault/courses'
import { splitFrontmatter } from '@/vault/notes'
import { ToolInputError, ToolStateError } from './errors'
import { addLesson, createCourse, getCourse, listCourses, writeLesson } from './courses'
import { createCourseInput, type CreateCourseInput } from './inputs'
import { memoryVault, sourceOf, vaultFiles } from './testing/memory-vault'
import { withVault } from './vault'

const NOW = new Date(Date.UTC(2026, 11, 8, 12))

const QUIZ = [
  '```quiz',
  'question: Qual a complexidade da busca binária?',
  'options: ["O(n)", "O(log n)", "O(1)"]',
  'answer: 1',
  'explanation: O intervalo cai pela metade a cada passo.',
  '```',
].join('\n')

const CARD = [
  '```card',
  'front: O que é um heap?',
  'back: Uma árvore binária completa.',
  '```',
].join('\n')

const LESSON_ONE = `Busca binária divide o intervalo ao meio.\n\n## Atividades\n\n${QUIZ}\n\n${CARD}\n`

const HEAPS: CreateCourseInput = {
  title: 'Estruturas de dados',
  level: 'iniciante',
  category: 'Algoritmos/Básico',
  language: 'pt-BR',
  description: 'Listas, heaps e grafos, do zero.',
  modules: [
    {
      title: 'Busca',
      lessons: [{ title: 'Busca binária', markdown: LESSON_ONE }, { title: 'Busca em largura' }],
    },
    { title: 'Heaps', lessons: [{ title: 'Heap binário', markdown: 'Um heap é uma árvore.\n' }] },
  ],
}

const DIR = 'courses/Estruturas de dados'

function run<T>(fs: VaultFS, task: Parameters<typeof withVault<T>>[1]) {
  return withVault(sourceOf(fs), task)
}

function create(fs: VaultFS, input: unknown) {
  return run(fs, (vault) => createCourse(vault, createCourseInput.parse(input), NOW))
}

async function indexed(fs: VaultFS, dir: string) {
  const index = createIndex(fs, 'test', createMemoryIndexCache())
  try {
    const course = (await index.courses()).find((item) => item.dir === dir)
    if (course === undefined) throw new Error(`no course at ${dir}`)
    return course
  } finally {
    index.dispose()
  }
}

describe('create_course', () => {
  it('writes a course the app reads as its own: ids, outline, written and pending lessons', async () => {
    const fs = await memoryVault()
    const result = await create(fs, HEAPS)
    expect(result.path).toBe(DIR)

    const course = await readCourse(fs, DIR)
    expect(course).toMatchObject({
      title: 'Estruturas de dados',
      level: 'iniciante',
      language: 'pt-BR',
      category: ['Algoritmos', 'Básico'],
      origin: { by: 'generated', at: '2026-12-08' },
      modules: ['Busca', 'Heaps'],
      issues: [],
    })
    expect(course.id).toMatch(/^[0-9A-Z]{26}$/u)
    expect(course.lessons.map((lesson) => [lesson.target, lesson.path])).toEqual([
      ['01-busca-binaria', `${DIR}/01-busca-binaria.md`],
      ['02-busca-em-largura', null],
      ['03-heap-binario', `${DIR}/03-heap-binario.md`],
    ])
    expect(course.pending.map((entry) => entry.target)).toEqual(['02-busca-em-largura'])

    const text = (await fs.readText(`${DIR}/01-busca-binaria.md`)).text
    const { frontmatterRaw, body } = splitFrontmatter(text)
    const facts = readLessonFrontmatter(frontmatterRaw)
    expect(facts).toMatchObject({ title: 'Busca binária', course: course.id, issues: [] })
    expect(facts.id).toMatch(/^[0-9A-Z]{26}$/u)
    const blocks = extractActivities(body)
    expect(blocks.map((block) => [block.kind, block.problems])).toEqual([
      ['quiz', []],
      ['card', []],
    ])
    expect(blocks.map((block) => block.id)).toEqual([
      expect.stringMatching(/^q-/u),
      expect.stringMatching(/^c-/u),
    ])
    expect(body).toContain('Busca binária divide o intervalo ao meio.')

    const shown = await indexed(fs, DIR)
    expect(shown.total).toBe(3)
    expect(
      shown.lessons.map((lesson) => [
        lesson.title,
        lesson.activities.length,
        lesson.brokenActivities,
      ]),
    ).toEqual([
      ['Busca binária', 2, 0],
      ['Busca em largura', 0, 0],
      ['Heap binário', 0, 0],
    ])
  })

  it('reports an invalid activity by lesson and writes nothing', async () => {
    const fs = await memoryVault()
    const bad = QUIZ.replace('answer: 1', 'answer: 7')
    const failure = await create(fs, {
      ...HEAPS,
      modules: [
        { title: 'M', lessons: [{ title: 'Quiz quebrado', markdown: `Texto.\n\n${bad}\n` }] },
      ],
    }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ToolInputError)
    expect((failure as Error).message).toContain('Quiz quebrado')
    expect((failure as Error).message).toMatch(/atividade 1 \(quiz/u)
    expect(await vaultFiles(fs)).toEqual({})
  })

  it.each([
    ['an activity inside a list item', `- item\n\n  ${QUIZ.replaceAll('\n', '\n  ')}\n`],
    ['an activity never closed', 'Texto.\n\n```card\nfront: a\nback: b\n'],
    ['a frontmatter of its own', '---\ntype: lesson\n---\nTexto.\n'],
  ])('refuses a lesson with %s', async (_case, markdown) => {
    const fs = await memoryVault()
    await expect(
      create(fs, { ...HEAPS, modules: [{ title: 'M', lessons: [{ title: 'A', markdown }] }] }),
    ).rejects.toBeInstanceOf(ToolInputError)
    expect(await vaultFiles(fs)).toEqual({})
  })

  it('puts a course with a taken title beside the first, never into it', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    const before = await vaultFiles(fs)
    const second = await create(fs, HEAPS)
    expect(second.path).toBe(`${DIR} 2`)
    const after = await vaultFiles(fs)
    for (const [path, text] of Object.entries(before)) expect(after[path]).toBe(text)
  })

  it('keeps hostile titles inside courses/ (R1)', async () => {
    const fs = await memoryVault()
    const lessons = [{ title: 'A', markdown: 'a\n' }]
    const made = []
    for (const title of ['../../fora', 'NUL', '.oculto']) {
      made.push((await create(fs, { title, modules: [{ title: 'M', lessons }] })).path)
    }
    expect(made).toEqual(['courses/fora', 'courses/NUL_', 'courses/oculto'])
    await expect(
      create(fs, { title: '///', modules: [{ title: 'M', lessons }] }),
    ).rejects.toBeInstanceOf(ToolInputError)
  })

  it('refuses inputs the schema bounds (R1)', () => {
    const one = { title: 'A' }
    const cases = [
      { ...HEAPS, owner: 'x' },
      { ...HEAPS, modules: [] },
      { ...HEAPS, modules: [{ title: 'M', lessons: [] }] },
      { ...HEAPS, modules: [{ title: 'M', lessons: Array.from({ length: 200 }, () => one) }] },
      {
        ...HEAPS,
        modules: [{ title: 'M', lessons: [{ title: 'A', markdown: 'x'.repeat(1024 * 1024) }] }],
      },
      { ...HEAPS, modules: [{ title: 'M', lessons: [{ title: 'A', id: 'L1' }] }] },
    ]
    for (const input of cases) expect(createCourseInput.safeParse(input).success).toBe(false)
  })
})

describe('list_courses and get_course', () => {
  it('lists courses and reads the outline and a lesson', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    const listed = await run(fs, (vault) => listCourses(vault))
    expect(listed.text).toContain('Estruturas de dados')
    expect(listed.text).toContain(DIR)
    expect(listed.text).toContain('1 pendente')

    const outline = await run(fs, (vault) => getCourse(vault, { course: 'Estruturas de dados' }))
    expect(outline.text).toContain('## Busca')
    expect(outline.text).toContain('02-busca-em-largura')
    expect(outline.text).toContain('pendente')

    const lesson = await run(fs, (vault) =>
      getCourse(vault, { course: DIR, lesson: 'Busca binária' }),
    )
    expect(lesson.text).toContain('Busca binária divide o intervalo ao meio.')
    expect(lesson.path).toBe(`${DIR}/01-busca-binaria.md`)

    await expect(
      run(fs, (vault) => getCourse(vault, { course: DIR, lesson: 'Busca em largura' })),
    ).rejects.toBeInstanceOf(ToolInputError)
    await expect(
      run(fs, (vault) => getCourse(vault, { course: 'courses/Nada' })),
    ).rejects.toBeInstanceOf(ToolInputError)
  })
})

describe('write_lesson', () => {
  it('writes a pending lesson as a new file that the outline already links', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    const result = await run(fs, (vault) =>
      writeLesson(vault, {
        course: DIR,
        lesson: '02-busca-em-largura',
        markdown: `Uma fila guia a busca.\n\n${CARD}\n`,
      }),
    )
    expect(result.path).toBe(`${DIR}/02-busca-em-largura.md`)
    const course = await readCourse(fs, DIR)
    expect(course.pending).toEqual([])
    const shown = await indexed(fs, DIR)
    expect(shown.lessons[1]).toMatchObject({ title: 'Busca em largura', brokenActivities: 0 })
    expect(shown.lessons[1]?.activities).toHaveLength(1)
  })

  it('refuses a lesson that already has its file, and never writes over it', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    const before = (await fs.readText(`${DIR}/01-busca-binaria.md`)).text
    await expect(
      run(fs, (vault) =>
        writeLesson(vault, { course: DIR, lesson: 'Busca binária', markdown: 'outro\n' }),
      ),
    ).rejects.toBeInstanceOf(ToolInputError)
    expect((await fs.readText(`${DIR}/01-busca-binaria.md`)).text).toBe(before)
  })

  it('never replaces a file that appears between the check and the write (R2)', async () => {
    const base = await memoryVault()
    await create(base, HEAPS)
    const target = `${DIR}/02-busca-em-largura.md`
    let raced = false
    const fs: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: (path) => base.readText(path),
      readBytes: (path) => base.readBytes(path),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: async (path, data, opts) => {
        if (!raced && path === target) {
          raced = true
          await base.write(path, 'escrito pelo app\n')
        }
        return base.write(path, data, opts)
      },
    }
    const outcome = await run(fs, (vault) =>
      writeLesson(vault, { course: DIR, lesson: '02-busca-em-largura', markdown: 'minha\n' }),
    ).catch((error: unknown) => error)
    expect(outcome).toBeInstanceOf(ToolStateError)
    expect((await base.readText(target)).text).toBe('escrito pelo app\n')
  })
})

describe('add_lesson', () => {
  it('links a new lesson at the end of a module and writes its file', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    const result = await run(fs, (vault) =>
      addLesson(vault, {
        course: DIR,
        title: 'Heap mínimo',
        module: 'heaps',
        markdown: 'Texto.\n',
      }),
    )
    expect(result.path).toBe(`${DIR}/04-heap-minimo.md`)
    const course = await readCourse(fs, DIR)
    expect(course.lessons.map((lesson) => [lesson.target, lesson.module])).toEqual([
      ['01-busca-binaria', 0],
      ['02-busca-em-largura', 0],
      ['03-heap-binario', 1],
      ['04-heap-minimo', 1],
    ])
    expect(course.pending.map((entry) => entry.target)).toEqual(['02-busca-em-largura'])
    const facts = readLessonFrontmatter(
      splitFrontmatter((await fs.readText(`${DIR}/04-heap-minimo.md`)).text).frontmatterRaw,
    )
    expect(facts).toMatchObject({ course: course.id, title: 'Heap mínimo', issues: [] })
  })

  it('adds a pending lesson at a position when there is no text', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    await run(fs, (vault) =>
      addLesson(vault, { course: DIR, title: 'Introdução', module: 'Busca', position: 1 }),
    )
    const course = await readCourse(fs, DIR)
    expect(course.lessons[0]).toMatchObject({ target: '04-introducao', path: null, module: 0 })
  })

  it('names the modules when the one asked is not there', async () => {
    const fs = await memoryVault()
    await create(fs, HEAPS)
    const failure = await run(fs, (vault) =>
      addLesson(vault, { course: DIR, title: 'X', module: 'Grafos' }),
    ).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ToolInputError)
    expect((failure as Error).message).toContain('"Busca"')
    expect((failure as Error).message).toContain('"Heaps"')
  })

  it('writes nothing when course.md changed after it was read (R2)', async () => {
    const base = await memoryVault()
    await create(base, HEAPS)
    const coursePath = `${DIR}/course.md`
    let changed = false
    const fs: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: async (path) => {
        const read = await base.readText(path)
        // The index has read the course; the app edits it before the tool writes.
        if (!changed && path === coursePath) {
          changed = true
          await base.write(coursePath, `${read.text}\nTexto novo do app.\n`)
        }
        return read
      },
      readBytes: (path) => base.readBytes(path),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: (path, data, opts) => base.write(path, data, opts),
    }
    const before = await vaultFiles(base)
    const failure = await run(fs, (vault) =>
      addLesson(vault, { course: DIR, title: 'Nova', markdown: 'x\n' }),
    ).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ToolStateError)
    expect(await vaultFiles(base)).toEqual({
      ...before,
      [coursePath]: `${before[coursePath] ?? ''}\nTexto novo do app.\n`,
    })
  })
})
