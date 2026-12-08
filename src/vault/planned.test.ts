import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import {
  CourseInputError,
  lessonFileName,
  lessonSlug,
  planCourse,
  presentationText,
} from './course-create'
import { readCourse, readLesson } from './courses'
import { firstFreeName } from './names'
import { createPlannedFolder, plannedFolder, type FolderPlan } from './planned'
import { createPlannedProblem, planProblem, readProblem, readTests } from './problems'
import { createPlannedTrack, planTrack, plannedTrackPath, readTrackItems } from './tracks'
import { splitFrontmatter } from './notes'
import { files, withHooks } from './testing/fs-helpers'

// K4: a guided screen shows a plan (the folder or file it will create, and every file's text)
// before creating; what is written must be exactly that, and nothing that exists is overwritten.

const NOW = new Date(Date.UTC(2026, 11, 2, 9, 30))

/** What a preview shows: the final folder and each file's full path and text. */
async function preview(fs: VaultFS, plan: FolderPlan): Promise<Record<VaultPath, string>> {
  const dir = await plannedFolder(fs, plan)
  return Object.fromEntries(plan.files.map((file) => [`${dir}/${file.name}`, file.text]))
}

/** The files of the vault under `dir`. */
async function under(fs: VaultFS, dir: VaultPath): Promise<Record<VaultPath, string>> {
  return Object.fromEntries(
    Object.entries(await files(fs)).filter(([path]) => path.startsWith(`${dir}/`)),
  )
}

describe('firstFreeName', () => {
  it('is the name a creation would take: the plain one, else the next free number', async () => {
    const fs = createMemoryVaultFS()
    expect(await firstFreeName(fs, 'courses', { stem: 'Grafos', ext: '' })).toBe('courses/Grafos')
    await fs.write('courses/grafos/course.md', 'x')
    await fs.write('courses/Grafos 2/course.md', 'x')
    expect(await firstFreeName(fs, 'courses', { stem: 'Grafos', ext: '' })).toBe('courses/Grafos 3')
    expect(await firstFreeName(fs, 'tracks', { stem: 'Plano', ext: '.md' })).toBe('tracks/Plano.md')
  })
})

describe('createPlannedFolder', () => {
  const plan: FolderPlan = {
    parent: 'things',
    stem: 'Coisa',
    files: [
      { name: 'main.md', text: 'principal\n' },
      { name: 'sub/a.txt', text: 'a\n' },
    ],
  }

  it('writes exactly the files of the plan in the folder the preview named', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('things/Coisa/outra.md', 'de outra pessoa')
    const shown = await preview(fs, plan)
    const created = await createPlannedFolder(fs, plan)
    expect(created.dir).toBe('things/Coisa 2')
    expect(await under(fs, created.dir)).toEqual(shown)
    expect(created.written).toEqual(['things/Coisa 2/main.md', 'things/Coisa 2/sub/a.txt'])
    expect((await fs.readText('things/Coisa/outra.md')).text).toBe('de outra pessoa')
  })

  it('moves to the next number when the folder is taken between preview and creation', async () => {
    const fs = createMemoryVaultFS()
    const shown = await plannedFolder(fs, plan)
    let raced = false
    const racing = withHooks(fs, {
      beforeWrite: async () => {
        if (raced) return
        raced = true
        await fs.write(`${shown}/main.md`, 'chegou antes')
      },
    })
    const created = await createPlannedFolder(racing, plan)
    expect(created.dir).toBe('things/Coisa 2')
    expect((await fs.readText(`${shown}/main.md`)).text).toBe('chegou antes')
  })

  it('never overwrites a file another writer put in the new folder first', async () => {
    const fs = createMemoryVaultFS()
    const racing = withHooks(fs, {
      beforeWrite: async (path) => {
        if (path === 'things/Coisa/sub/a.txt') await fs.write(path, 'outro texto')
      },
    })
    const created = await createPlannedFolder(racing, plan)
    expect(created.skipped).toEqual(['things/Coisa/sub/a.txt'])
    expect((await fs.readText('things/Coisa/sub/a.txt')).text).toBe('outro texto')
  })

  it('refuses a plan without files, with a path out of the folder, or a file twice', async () => {
    const fs = createMemoryVaultFS()
    const bad: FolderPlan[] = [
      { ...plan, files: [] },
      { ...plan, files: [{ name: '../fora.md', text: '' }] },
      {
        ...plan,
        files: [
          { name: 'a.md', text: '' },
          { name: 'A.md', text: '' },
        ],
      },
    ]
    for (const item of bad) {
      await expect(createPlannedFolder(fs, item)).rejects.toThrow(VaultFsError)
    }
    expect(await files(fs)).toEqual({})
  })
})

describe('planCourse', () => {
  const input = {
    title: 'Grafos do zero',
    level: 'iniciante',
    description: 'O que são grafos e como percorrê-los.',
    modules: [
      {
        title: 'Fundamentos',
        lessons: [{ title: 'O que é um grafo' }, { title: 'Busca em largura' }],
      },
      { title: 'Prática', lessons: [{ title: 'Caminhos [curtos] | Dijkstra' }] },
    ],
  }

  it('writes the course and its lessons exactly as previewed, and reads back as a course', async () => {
    const fs = createMemoryVaultFS()
    const planned = planCourse(input, NOW)
    const shown = await preview(fs, planned.plan)
    const created = await createPlannedFolder(fs, planned.plan)
    expect(created.dir).toBe('courses/Grafos do zero')
    expect(await under(fs, created.dir)).toEqual(shown)

    const course = await readCourse(fs, created.dir)
    expect(course).toMatchObject({
      id: planned.id,
      title: 'Grafos do zero',
      level: 'iniciante',
      modules: ['Fundamentos', 'Prática'],
      issues: [],
      pending: [],
    })
    expect(course.origin).toBeUndefined()
    expect(course.lessons.map((lesson) => [lesson.target, lesson.title, lesson.module])).toEqual([
      ['01-o-que-e-um-grafo', 'O que é um grafo', 0],
      ['02-busca-em-largura', 'Busca em largura', 0],
      ['03-caminhos-curtos-dijkstra', 'Caminhos curtos Dijkstra', 1],
    ])
    const lesson = await readLesson(fs, `${created.dir}/03-caminhos-curtos-dijkstra.md`)
    expect(lesson).toMatchObject({ title: 'Caminhos [curtos] | Dijkstra', course: planned.id })
    expect(lesson.issues).toEqual([])
    expect(lesson.id).toBe(planned.lessons[2]?.id)
    expect(new Set(planned.lessons.map((item) => item.id)).size).toBe(3)
    const body = splitFrontmatter((await fs.readText(`${created.dir}/course.md`)).text).body
    expect(body.startsWith('O que são grafos e como percorrê-los.\n\n## Fundamentos\n')).toBe(true)
  })

  it('keeps a presentation from turning into modules or lessons', () => {
    expect(presentationText('## Não é módulo')).toBe('\\## Não é módulo')
    expect(presentationText('- [[aula]]\n\nsegunda linha')).toBe('\\- \\[\\[aula]] segunda linha')
    const planned = planCourse({ ...input, description: '- [[falsa]]' }, NOW)
    const course = planned.plan.files[0]?.text ?? ''
    expect(course).toContain('\\- \\[\\[falsa]]')
  })

  it('names lesson files in order, in ASCII, wide enough for the count', () => {
    expect(lessonSlug('Árvore de busca: AVL!')).toBe('arvore-de-busca-avl')
    expect(lessonSlug('???')).toBe('aula')
    expect(lessonFileName(3, 9, 'Heap')).toBe('03-heap.md')
    expect(lessonFileName(7, 120, 'Heap')).toBe('007-heap.md')
  })

  it('writes a language and a generated origin when given, in the order the app writes fields', async () => {
    const fs = createMemoryVaultFS()
    const planned = planCourse(
      {
        ...input,
        category: 'Algoritmos',
        language: 'pt-BR',
        origin: { by: 'generated', at: '2026-12-08' },
      },
      NOW,
    )
    const courseText = planned.plan.files[0]?.text ?? ''
    expect(splitFrontmatter(courseText).frontmatterRaw).toBe(
      `---\ntype: course\nid: ${planned.id}\ntitle: "Grafos do zero"\nlevel: "iniciante"\nlanguage: "pt-BR"\norigin: { by: "generated", at: "2026-12-08" }\ncategory: "Algoritmos"\n---\n`,
    )
    const created = await createPlannedFolder(fs, planned.plan)
    const course = await readCourse(fs, created.dir)
    expect(course).toMatchObject({
      language: 'pt-BR',
      origin: { by: 'generated', at: '2026-12-08' },
      category: ['Algoritmos'],
      issues: [],
    })
  })

  it('refuses what it cannot write, before anything is written', () => {
    const bad = [
      { ...input, language: 'português' },
      { ...input, origin: { by: 'x'.repeat(101), at: '2026-12-08' } },
      { ...input, title: '???' },
      { ...input, title: '' },
      { ...input, modules: [] },
      { ...input, modules: [{ title: '', lessons: [{ title: 'A' }] }] },
      { ...input, modules: [{ title: 'M', lessons: [{ title: ' [ | ] ' }] }] },
      { ...input, level: 'x'.repeat(51) },
    ]
    for (const item of bad) expect(() => planCourse(item, NOW)).toThrow(CourseInputError)
  })
})

describe('planProblem', () => {
  it('writes statement, cases and a first solution exactly as previewed', async () => {
    const fs = createMemoryVaultFS()
    const planned = planProblem(
      {
        title: 'Dobro',
        difficulty: 'easy',
        statement: 'Devolva o **dobro** de `n`.\r\n\r\nExemplo: 2 → 4.',
        entry: 'dobro',
        lang: 'py',
        cases: [
          { name: 'zero', args: [0], expected: 0 },
          { args: [21], expected: 42 },
        ],
      },
      NOW,
    )
    const shown = await preview(fs, planned.plan)
    const created = await createPlannedProblem(fs, planned)
    expect(created.dir).toBe('problems/Dobro')
    expect(await under(fs, created.dir)).toEqual(shown)
    expect(Object.keys(shown)).toEqual([
      'problems/Dobro/problem.md',
      'problems/Dobro/tests.json',
      'problems/Dobro/solutions/solucao.py',
    ])
    const body = splitFrontmatter(shown['problems/Dobro/problem.md'] ?? '').body
    expect(body).toBe(
      '## Enunciado\n\nDevolva o **dobro** de `n`.\n\nExemplo: 2 → 4.\n\n## Anotações\n',
    )
    expect(await readTests(fs, created.dir)).toMatchObject({
      status: 'ok',
      tests: {
        entry: 'dobro',
        cases: [
          { id: 'c1', name: 'zero', args: [0], expected: 0 },
          { id: 'c2', args: [21], expected: 42 },
        ],
      },
    })
    expect((await readProblem(fs, created.dir)).id).toBe(planned.id)
    expect(shown['problems/Dobro/solutions/solucao.py']).toBe(
      'def dobro(*args):\n    return None\n',
    )
  })
})

describe('planTrack', () => {
  it('writes the track exactly as previewed, with its description and items', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/Plano.md', 'outra trilha')
    const plan = planTrack(
      {
        title: 'Plano',
        description: 'Do básico ao [[avançado]].',
        targets: ['Grafos', 'problems/Dobro'],
      },
      NOW,
    )
    const shown = await plannedTrackPath(fs, plan)
    const created = await createPlannedTrack(fs, plan)
    expect([shown, created.path]).toEqual(['tracks/Plano 2.md', 'tracks/Plano 2.md'])
    const text = (await fs.readText(created.path)).text
    expect(text).toBe(plan.text)
    const { body } = splitFrontmatter(text)
    expect(body).toBe('Do básico ao \\[\\[avançado]].\n\n- [[Grafos]]\n- [[problems/Dobro]]\n')
    expect(readTrackItems(body).map((item) => item.target)).toEqual(['Grafos', 'problems/Dobro'])
    expect((await fs.readText('tracks/Plano.md')).text).toBe('outra trilha')
  })
})
