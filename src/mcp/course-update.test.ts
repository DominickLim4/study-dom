import { describe, expect, it } from 'vitest'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { readCourse, readLessonFrontmatter } from '@/vault/courses'
import { frontmatterKeyValue } from '@/vault/frontmatter-edit'
import { splitFrontmatter } from '@/vault/notes'
import { listTrash, restoreFromTrash } from '@/vault/trash'
import { createCourse, getCourse } from './courses'
import { updateCourse } from './course-update'
import { ToolInputError, ToolStateError } from './errors'
import { createCourseInput, updateCourseInput, type CreateCourseInput } from './inputs'
import { memoryVault, sourceOf } from './testing/memory-vault'
import { withVault } from './vault'

const NOW = new Date(Date.UTC(2026, 11, 9, 12))
const DIR = 'courses/Redes'
const COURSE_MD = `${DIR}/course.md`

const COURSE: CreateCourseInput = {
  title: 'Redes',
  level: 'iniciante',
  category: 'Infra/Redes',
  description: 'Do cabo ao HTTP.',
  modules: [
    {
      title: 'Base',
      lessons: [
        { title: 'Camadas', markdown: 'Sete camadas.\n' },
        { title: 'Endereços', markdown: 'IPv4 e IPv6.\n' },
      ],
    },
    {
      title: 'Transporte',
      lessons: [{ title: 'TCP', markdown: 'Conexões.\n' }, { title: 'UDP' }],
    },
  ],
}

function run<T>(fs: VaultFS, task: Parameters<typeof withVault<T>>[1]) {
  return withVault(sourceOf(fs), task)
}

async function seeded(): Promise<VaultFS> {
  const fs = await memoryVault()
  await run(fs, (vault) => createCourse(vault, createCourseInput.parse(COURSE), NOW))
  return fs
}

async function revisionOf(fs: VaultFS): Promise<string> {
  const shown = await run(fs, (vault) => getCourse(vault, { course: DIR }))
  const revision = /Revisão: ([0-9a-f]{32})/u.exec(shown.text)?.[1]
  if (revision === undefined) throw new Error(`no revision in ${shown.text}`)
  return revision
}

function update(fs: VaultFS, input: Record<string, unknown>) {
  return run(fs, (vault) =>
    updateCourse(vault, updateCourseInput.parse({ course: DIR, ...input }), NOW),
  )
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a failure')
    },
    (error: unknown) => error,
  )
}

async function everything(fs: VaultFS): Promise<Record<string, string>> {
  const all: Record<string, string> = {}
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind === 'file') all[entry.path] = (await fs.readText(entry.path)).text
  }
  return all
}

function outline(course: Awaited<ReturnType<typeof readCourse>>) {
  return course.lessons.map((lesson) => [
    course.modules[lesson.module] ?? null,
    lesson.target,
    lesson.title,
  ])
}

const ALL_LESSONS = (titles: string[][]) =>
  titles.map(([title, ...lessons]) => ({ title, lessons: lessons.map((lesson) => ({ lesson })) }))

describe('get_course for editing', () => {
  it('gives the revision of course.md with the outline', async () => {
    const fs = await seeded()
    expect(await revisionOf(fs)).toMatch(/^[0-9a-f]{32}$/u)
  })
})

describe('update_course', () => {
  it('changes title, level, category and presentation, keeping the folder and the rest byte for byte', async () => {
    const fs = await seeded()
    const before = (await fs.readText(COURSE_MD)).text
    const revision = await revisionOf(fs)
    const result = await update(fs, {
      revision,
      title: 'Redes de computadores',
      level: null,
      category: 'Infra/Redes/Básico',
      description: 'Do cabo ao HTTP, com prática.',
    })
    expect(result.path).toBe(DIR)
    const after = (await fs.readText(COURSE_MD)).text
    const course = await readCourse(fs, DIR)
    expect(course).toMatchObject({
      title: 'Redes de computadores',
      category: ['Infra', 'Redes', 'Básico'],
      issues: [],
    })
    expect(course.level).toBeUndefined()
    expect(after).toContain('Do cabo ao HTTP, com prática.')
    expect(frontmatterKeyValue(after, 'id')).toBe(frontmatterKeyValue(before, 'id'))
    expect(splitFrontmatter(after).body.split('## Base')[1]).toBe(
      splitFrontmatter(before).body.split('## Base')[1],
    )
    expect(result.text).toContain('lixeira')
  })

  it('renames and reorders modules, moves and retitles lessons, keeping every lesson id', async () => {
    const fs = await seeded()
    const ids = async (): Promise<(string | undefined)[]> => {
      const found: (string | undefined)[] = []
      for (const name of ['01-camadas', '02-enderecos', '03-tcp']) {
        const { text } = await fs.readText(`${DIR}/${name}.md`)
        found.push(readLessonFrontmatter(splitFrontmatter(text).frontmatterRaw).id)
      }
      return found
    }
    const idsBefore = await ids()
    const revision = await revisionOf(fs)
    await update(fs, {
      revision,
      modules: [
        {
          title: 'Protocolos',
          from: 'Transporte',
          lessons: [{ lesson: 'UDP' }, { lesson: '03-tcp', title: 'TCP em detalhe' }],
        },
        { title: 'Fundamentos', from: 'Base', lessons: [{ lesson: 'Camadas' }] },
        { title: 'Endereçamento', lessons: [{ lesson: 'Endereços' }] },
      ],
    })
    const course = await readCourse(fs, DIR)
    expect(course.modules).toEqual(['Protocolos', 'Fundamentos', 'Endereçamento'])
    expect(outline(course)).toEqual([
      ['Protocolos', '04-udp', 'UDP'],
      ['Protocolos', '03-tcp', 'TCP em detalhe'],
      ['Fundamentos', '01-camadas', 'Camadas'],
      ['Endereçamento', '02-enderecos', 'Endereços'],
    ])
    expect(await ids()).toEqual(idsBefore)
    const tcp = (await fs.readText(`${DIR}/03-tcp.md`)).text
    expect(frontmatterKeyValue(tcp, 'title')).toBe('TCP em detalhe')
    expect(splitFrontmatter(tcp).body).toBe('Conexões.\n')
    // The previous course.md and the previous lesson file are in the trash.
    expect((await listTrash(fs)).map((item) => item.originalPath).sort()).toEqual([
      `${DIR}/03-tcp.md`,
      COURSE_MD,
    ])
  })

  it('takes a lesson out of the outline and moves its file to the trash, as the app does', async () => {
    const fs = await seeded()
    const lesson = (await fs.readText(`${DIR}/02-enderecos.md`)).text
    const revision = await revisionOf(fs)
    const result = await update(fs, { revision, removeLessons: ['Endereços'] })
    expect(result.text).toContain('02-enderecos')
    const course = await readCourse(fs, DIR)
    expect(course.lessons.map((entry) => entry.target)).toEqual(['01-camadas', '03-tcp', '04-udp'])
    expect(await fs.stat(`${DIR}/02-enderecos.md`)).toBeNull()
    const moved = (await listTrash(fs)).find(
      (item) => item.originalPath === `${DIR}/02-enderecos.md`,
    )
    expect(moved).toBeDefined()
    expect(await restoreFromTrash(fs, moved?.id ?? '')).toBe(`${DIR}/02-enderecos.md`)
    expect((await fs.readText(`${DIR}/02-enderecos.md`)).text).toBe(lesson)
  })

  it('removes a pending lesson from the outline, with no file to move', async () => {
    const fs = await seeded()
    const revision = await revisionOf(fs)
    await update(fs, { revision, removeLessons: ['04-udp'] })
    const course = await readCourse(fs, DIR)
    expect(course.pending).toEqual([])
    expect((await listTrash(fs)).map((item) => item.originalPath)).toEqual([COURSE_MD])
  })

  it('unlinks a note the outline links outside the course, leaving the note where it is (rule 6)', async () => {
    const fs = await seeded()
    await fs.write('notes/Extra.md', '---\ntitle: Extra\n---\nTexto meu.\n')
    const { text } = await fs.readText(COURSE_MD)
    await fs.write(COURSE_MD, `${text}- [[notes/Extra|Extra]]\n`)
    const note = (await fs.readText('notes/Extra.md')).text
    const revision = await revisionOf(fs)
    const result = await update(fs, { revision, removeLessons: ['Extra'] })
    expect((await fs.readText('notes/Extra.md')).text).toBe(note)
    expect(result.text).toContain('notes/Extra.md')
    expect((await readCourse(fs, DIR)).lessons.map((entry) => entry.target)).not.toContain(
      'notes/Extra',
    )
  })

  it('refuses an outline that would lose, repeat or invent a lesson, and changes nothing', async () => {
    const fs = await seeded()
    const revision = await revisionOf(fs)
    const all = await everything(fs)
    const cases: Record<string, unknown>[] = [
      { modules: ALL_LESSONS([['Base', 'Camadas', 'Endereços']]) },
      { modules: ALL_LESSONS([['Base', 'Camadas', 'Camadas', 'Endereços', 'TCP', 'UDP']]) },
      {
        modules: ALL_LESSONS([['Base', 'Camadas', 'Endereços', 'TCP', 'UDP']]),
        removeLessons: ['UDP'],
      },
      { modules: ALL_LESSONS([['Base', 'Camadas', 'Endereços', 'TCP', 'UDP', 'Nada']]) },
      {
        modules: [
          { title: 'Base', from: 'Nada', lessons: [{ lesson: 'Camadas' }] },
          { title: 'X', lessons: ['Endereços', 'TCP', 'UDP'].map((lesson) => ({ lesson })) },
        ],
      },
      {
        modules: [
          { title: 'A', from: 'Base', lessons: [{ lesson: 'Camadas' }] },
          {
            title: 'B',
            from: 'Base',
            lessons: ['Endereços', 'TCP', 'UDP'].map((lesson) => ({ lesson })),
          },
        ],
      },
      {
        modules: [
          { title: 'A', lessons: [{ lesson: 'Camadas' }] },
          { lessons: ['Endereços', 'TCP', 'UDP'].map((lesson) => ({ lesson })) },
        ],
      },
      { removeLessons: ['../../notes/a'] },
      { removeLessons: ['.studydom/settings'] },
    ]
    for (const input of cases) {
      const failure = await failureOf(update(fs, { revision, ...input }))
      expect(failure, JSON.stringify(input)).toBeInstanceOf(ToolInputError)
    }
    expect(await everything(fs)).toEqual(all)
  })

  it('refuses a stale revision, writing nothing (rule 1)', async () => {
    const fs = await seeded()
    const revision = await revisionOf(fs)
    const { text } = await fs.readText(COURSE_MD)
    await fs.write(COURSE_MD, `${text}\nNota da pessoa.\n`)
    const all = await everything(fs)
    const failure = await failureOf(update(fs, { revision, title: 'Outro' }))
    expect(failure).toBeInstanceOf(ToolStateError)
    expect((failure as Error).message).toContain('get_course')
    expect(await everything(fs)).toEqual(all)
  })

  it('never writes over course.md changed between its read and the write, and then touches no lesson (rule 2)', async () => {
    const base = await seeded()
    const revision = await revisionOf(base)
    const fs: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: (path) => base.readText(path),
      readBytes: (path) => base.readBytes(path),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: async (path, data, opts) => {
        if (path === COURSE_MD) await base.write(COURSE_MD, 'do app\n')
        return base.write(path, data, opts)
      },
    }
    const lesson = (await base.readText(`${DIR}/02-enderecos.md`)).text
    const failure = await failureOf(
      run(fs, (vault) =>
        updateCourse(
          vault,
          updateCourseInput.parse({
            course: DIR,
            revision,
            removeLessons: ['Endereços'],
            modules: ALL_LESSONS([['Base', 'Camadas', 'TCP', 'UDP']]).map((module) => ({
              ...module,
              from: 'Base',
            })),
          }),
          NOW,
        ),
      ),
    )
    expect(failure).toBeInstanceOf(ToolStateError)
    expect((await base.readText(COURSE_MD)).text).toBe('do app\n')
    expect((await base.readText(`${DIR}/02-enderecos.md`)).text).toBe(lesson)
  })

  it('stopped half-way, leaves no outline item without its file and says how to finish (rule 8)', async () => {
    const base = await seeded()
    const revision = await revisionOf(base)
    let failMoves = true
    const fs: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: (path) => base.readText(path),
      readBytes: (path) => base.readBytes(path),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: (path, data, opts) => base.write(path, data, opts),
      rename: (from, to) => {
        if (failMoves) return Promise.reject(new VaultFsError('io', from))
        return base.rename(from, to)
      },
    }
    const failure = await failureOf(
      run(fs, (vault) =>
        updateCourse(
          vault,
          updateCourseInput.parse({
            course: DIR,
            revision,
            removeLessons: ['Endereços'],
            modules: [
              {
                title: 'Base',
                from: 'Base',
                lessons: [{ lesson: 'Camadas', title: 'As camadas' }],
              },
              {
                title: 'Transporte',
                from: 'Transporte',
                lessons: [{ lesson: 'TCP' }, { lesson: 'UDP' }],
              },
            ],
          }),
          NOW,
        ),
      ),
    )
    expect(failure).toBeInstanceOf(ToolStateError)
    const message = (failure as Error).message
    expect(message).toContain('02-enderecos')
    expect(message).toContain('removeLessons')

    // The outline changed whole, every item still has its file (UDP was pending before), the
    // lesson that could not move is still in its folder, outside the outline.
    const course = await readCourse(base, DIR)
    expect(course.lessons.map((entry) => [entry.target, entry.title])).toEqual([
      ['01-camadas', 'As camadas'],
      ['03-tcp', 'TCP'],
      ['04-udp', 'UDP'],
    ])
    expect(course.pending.map((entry) => entry.target)).toEqual(['04-udp'])
    expect(await base.stat(`${DIR}/02-enderecos.md`)).not.toBeNull()
    expect(frontmatterKeyValue((await base.readText(`${DIR}/01-camadas.md`)).text, 'title')).toBe(
      'As camadas',
    )

    // Finishing: the tools take the loose lesson file to the trash by its name.
    failMoves = false
    const again = await revisionOf(base)
    await run(fs, (vault) =>
      updateCourse(
        vault,
        updateCourseInput.parse({ course: DIR, revision: again, removeLessons: ['02-enderecos'] }),
        NOW,
      ),
    )
    expect(await base.stat(`${DIR}/02-enderecos.md`)).toBeNull()
    expect(
      (await listTrash(base)).some((item) => item.originalPath === `${DIR}/02-enderecos.md`),
    ).toBe(true)
  })

  it('a title line that could not be written is finished by the same call again (rule 8)', async () => {
    const base = await seeded()
    let failLessonWrites = true
    const fs: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: (path) => base.readText(path),
      readBytes: (path) => base.readBytes(path),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: (path, data, opts) => {
        if (failLessonWrites && path === `${DIR}/01-camadas.md`) {
          return Promise.reject(new VaultFsError('io', path))
        }
        return base.write(path, data, opts)
      },
    }
    const modules = [
      {
        title: 'Base',
        from: 'Base',
        lessons: [{ lesson: 'Camadas', title: 'As camadas' }, { lesson: 'Endereços' }],
      },
      { title: 'Transporte', from: 'Transporte', lessons: [{ lesson: 'TCP' }, { lesson: 'UDP' }] },
    ]
    const call = async () =>
      run(fs, async (vault) =>
        updateCourse(
          vault,
          updateCourseInput.parse({ course: DIR, revision: await revisionOf(base), modules }),
          NOW,
        ),
      )
    const failure = await failureOf(call())
    expect(failure).toBeInstanceOf(ToolStateError)
    expect((failure as Error).message).toContain(`${DIR}/01-camadas.md`)
    expect((await readCourse(base, DIR)).lessons[0]?.title).toBe('As camadas')
    expect(frontmatterKeyValue((await base.readText(`${DIR}/01-camadas.md`)).text, 'title')).toBe(
      'Camadas',
    )

    failLessonWrites = false
    const finished = await call()
    expect(finished.text).toContain('01-camadas')
    expect(frontmatterKeyValue((await base.readText(`${DIR}/01-camadas.md`)).text, 'title')).toBe(
      'As camadas',
    )
  })

  it('never takes out, as a loose file, a lesson the outline links by its path', async () => {
    const fs = await seeded()
    const { text } = await fs.readText(COURSE_MD)
    await fs.write(COURSE_MD, text.replace('[[01-camadas|', `[[${DIR}/01-camadas|`))
    const revision = await revisionOf(fs)
    // "01-camadas" is not the outline's target any more ("courses/Redes/01-camadas" is), but its
    // file is still linked: it is never taken out alone, leaving the outline pointing at nothing.
    const all = await everything(fs)
    const failure = await failureOf(update(fs, { revision, removeLessons: ['01-camadas'] }))
    expect(failure).toBeInstanceOf(ToolInputError)
    expect((failure as Error).message).toContain(`${DIR}/01-camadas`)
    expect(await everything(fs)).toEqual(all)
  })

  it('refuses to take a lesson file of another course out of the folder (rule 6)', async () => {
    const fs = await seeded()
    await fs.write(
      `${DIR}/99-outra.md`,
      '---\ntype: lesson\ncourse: "01JF0000000000000000000000"\ntitle: "Outra"\n---\nTexto.\n',
    )
    const revision = await revisionOf(fs)
    const all = await everything(fs)
    const failure = await failureOf(update(fs, { revision, removeLessons: ['99-outra'] }))
    expect(failure).toBeInstanceOf(ToolInputError)
    expect(await everything(fs)).toEqual(all)
  })

  it('writes nothing when nothing changes', async () => {
    const fs = await seeded()
    const revision = await revisionOf(fs)
    const all = await everything(fs)
    const result = await update(fs, { revision, title: 'Redes' })
    expect(result.text).toContain('Nada mudou')
    expect(await everything(fs)).toEqual(all)
  })

  it.each([
    ['an unknown key', { folder: 'x' }],
    ['a title with control characters', { title: 'a\u0000b' }],
    ['a title with a bidi isolate', { title: 'a⁦b' }],
    [
      'too many modules',
      { modules: Array.from({ length: 102 }, () => ({ title: 'm', lessons: [] })) },
    ],
    ['a revision that is not one', { revision: 'nope' }],
  ])('the schema refuses %s', (_case, change) => {
    expect(
      updateCourseInput.safeParse({ course: DIR, revision: '0'.repeat(32), ...change }).success,
    ).toBe(false)
  })
})
