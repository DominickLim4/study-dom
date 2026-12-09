import { describe, expect, it } from 'vitest'
import type { VaultFS, WriteOptions } from '@/platform/types'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { extractActivities } from '@/vault/activities'
import { readLessonFrontmatter } from '@/vault/courses'
import { keepBoth, readNote, saveNoteBody, splitFrontmatter } from '@/vault/notes'
import { listTrash, restoreFromTrash } from '@/vault/trash'
import { createCourse, getCourse, writeLesson } from './courses'
import { ToolInputError, ToolStateError } from './errors'
import { createCourseInput, updateLessonInput, type CreateCourseInput } from './inputs'
import { updateLesson } from './lesson-update'
import { memoryVault, sourceOf } from './testing/memory-vault'
import { withVault } from './vault'

const NOW = new Date(Date.UTC(2026, 11, 9, 12))

const QUIZ = [
  '```quiz',
  'question: Qual a complexidade da busca binária?',
  'options: ["O(n)", "O(log n)", "O(1)"]',
  'answer: 1',
  '```',
].join('\n')

const CARD = ['```card', 'front: O que é um heap?', 'back: Uma árvore binária completa.', '```']

const COURSE: CreateCourseInput = {
  title: 'Estruturas',
  modules: [
    {
      title: 'Busca',
      lessons: [
        {
          title: 'Busca binária',
          markdown: `Busca binária divide o intervalo.\n\n${QUIZ}\n\n${CARD.join('\n')}\n`,
        },
        { title: 'Busca em largura' },
      ],
    },
  ],
}

const DIR = 'courses/Estruturas'
const LESSON = `${DIR}/01-busca-binaria.md`

function run<T>(fs: VaultFS, task: Parameters<typeof withVault<T>>[1]) {
  return withVault(sourceOf(fs), task)
}

async function seeded(): Promise<VaultFS> {
  const fs = await memoryVault()
  await run(fs, (vault) => createCourse(vault, createCourseInput.parse(COURSE), NOW))
  return fs
}

/** The lesson as get_course shows it: its body and the revision to edit it with. */
async function read(fs: VaultFS, lesson = 'Busca binária') {
  const shown = await run(fs, (vault) => getCourse(vault, { course: DIR, lesson }))
  const revision = /Revisão: ([0-9a-f]{32})/u.exec(shown.text)?.[1]
  if (revision === undefined) throw new Error(`no revision in: ${shown.text}`)
  const body = splitFrontmatter((await fs.readText(shown.path ?? '')).text).body
  return { revision, body, ids: extractActivities(body).map((block) => block.id ?? '') }
}

function update(fs: VaultFS, input: Record<string, unknown>) {
  return run(fs, (vault) =>
    updateLesson(
      vault,
      updateLessonInput.parse({ course: DIR, lesson: LESSON_TARGET, ...input }),
      NOW,
    ),
  )
}

const LESSON_TARGET = '01-busca-binaria'

/** Everything in the vault, the app's own folder included. */
async function everything(fs: VaultFS): Promise<Record<string, string>> {
  const all: Record<string, string> = {}
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind === 'file') all[entry.path] = (await fs.readText(entry.path)).text
  }
  return all
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a failure')
    },
    (error: unknown) => error,
  )
}

/** `base` with a hook before every write; `log` records the writes, moves and removals asked. */
function watched(base: VaultFS, before?: (path: string, options?: WriteOptions) => Promise<void>) {
  const log: string[] = []
  const fs: VaultFS = {
    list: (dir, opts) => base.list(dir, opts),
    stat: (path) => base.stat(path),
    readText: (path) => base.readText(path),
    readBytes: (path) => base.readBytes(path),
    write: async (path, data, opts) => {
      const condition =
        opts?.ifUnchanged === undefined ? 'always' : opts.ifUnchanged === null ? 'new' : 'over'
      log.push(`write ${condition} ${path}`)
      await before?.(path, opts)
      return base.write(path, data, opts)
    },
    rename: (from, to) => {
      log.push(`rename ${from} -> ${to}`)
      return base.rename(from, to)
    },
    remove: (path) => {
      log.push(`remove ${path}`)
      return base.remove(path)
    },
    watch: (on) => base.watch(on),
  }
  return { fs, log }
}

describe('update_lesson', () => {
  it('replaces the body, keeping the lesson id, its course and the ids of activities that stay', async () => {
    const fs = await seeded()
    const before = await fs.readText(LESSON)
    const { revision, body, ids } = await read(fs)
    const [quizId, cardId] = ids
    // The model keeps the quiz as read, removes the card on purpose and writes a new card.
    const quizBlock = body.slice(
      body.indexOf('```quiz'),
      body.indexOf('```\n', body.indexOf('```quiz')) + 4,
    )
    const markdown = `Texto novo sobre busca binária.\n\n${quizBlock}\n${CARD.slice(0, 1).join('')}\nfront: Pior caso?\nback: O(log n)\n\`\`\`\n`

    const result = await update(fs, { revision, markdown, dropActivities: [cardId] })

    const after = await fs.readText(LESSON)
    const split = splitFrontmatter(after.text)
    expect(split.frontmatterRaw).toBe(splitFrontmatter(before.text).frontmatterRaw)
    const facts = readLessonFrontmatter(split.frontmatterRaw)
    expect(facts.issues).toEqual([])
    const blocks = extractActivities(split.body)
    expect(blocks.map((block) => block.problems)).toEqual([[], []])
    expect(blocks[0]?.id).toBe(quizId)
    expect(blocks[1]?.id).toMatch(/^c-[0-9A-Z]{26}$/u)
    expect(blocks[1]?.id).not.toBe(cardId)
    expect(split.body.startsWith('Texto novo sobre busca binária.\n')).toBe(true)
    expect(result.path).toBe(LESSON)
    expect(result.text).toContain('lixeira')

    const index = createIndex(fs, 'check', createMemoryIndexCache())
    try {
      const [course] = await index.courses()
      expect(course?.lessons[0]?.activities.map((activity) => activity.id)).toEqual(
        blocks.map((block) => block.id),
      )
    } finally {
      index.dispose()
    }
  })

  it('keeps the version it replaces in the trash, where the app restores it beside the new one (rule 3)', async () => {
    const fs = await seeded()
    const old = (await fs.readText(LESSON)).text
    const { revision } = await read(fs)
    const { ids } = await read(fs)
    await update(fs, { revision, markdown: 'Só texto agora.\n', dropActivities: ids })

    const [item] = await listTrash(fs)
    expect(item).toMatchObject({ originalPath: LESSON, kind: 'file' })
    const restored = await restoreFromTrash(fs, item?.id ?? '')
    expect(restored).toBe(`${DIR}/01-busca-binaria 2.md`)
    expect((await fs.readText(restored)).text).toBe(old)
    expect(splitFrontmatter((await fs.readText(LESSON)).text).body).toBe('Só texto agora.\n')
  })

  it('refuses a stale or foreign revision and changes nothing, asking to read again (rule 1)', async () => {
    const fs = await seeded()
    const { revision } = await read(fs)
    const other = await run(fs, (vault) =>
      writeLesson(vault, { course: DIR, lesson: 'Busca em largura', markdown: 'Fila.\n' }),
    )
    expect(other.path).toBe(`${DIR}/02-busca-em-largura.md`)
    const foreign = (await read(fs, 'Busca em largura')).revision
    // The person edits the lesson in the app after the model read it.
    const { text } = await fs.readText(LESSON)
    await fs.write(LESSON, `${text}Uma linha da pessoa.\n`)
    const all = await everything(fs)

    for (const stale of [revision, foreign, '0'.repeat(32)]) {
      const failure = await failureOf(update(fs, { revision: stale, markdown: 'Outro.\n' }))
      expect(failure).toBeInstanceOf(ToolStateError)
      expect((failure as Error).message).toContain('get_course')
    }
    expect(await everything(fs)).toEqual(all)
  })

  it('never writes over a lesson that changes between its read and the write (rule 2)', async () => {
    const base = await seeded()
    const { revision, ids } = await read(base)
    const { fs } = watched(base, async (path, opts) => {
      if (path === LESSON && opts?.ifUnchanged !== null && opts?.ifUnchanged !== undefined) {
        await base.write(LESSON, 'escrito pelo app\n')
      }
    })
    const failure = await failureOf(
      run(fs, (vault) =>
        updateLesson(
          vault,
          updateLessonInput.parse({
            course: DIR,
            lesson: LESSON_TARGET,
            revision,
            markdown: 'Do modelo.\n',
            dropActivities: ids,
          }),
          NOW,
        ),
      ),
    )
    expect(failure).toBeInstanceOf(ToolStateError)
    expect((failure as Error).message).toContain('nada foi gravado')
    expect((await base.readText(LESSON)).text).toBe('escrito pelo app\n')
  })

  it('writes the lesson only by a conditional write: no move, no removal, nothing in the log (rules 4 and 7)', async () => {
    const base = await seeded()
    const logBefore = Object.entries(await everything(base)).filter(([path]) =>
      path.startsWith('.studydom/log'),
    )
    const { revision, ids } = await read(base)
    const { fs, log } = watched(base)
    await run(fs, (vault) =>
      updateLesson(
        vault,
        updateLessonInput.parse({
          course: DIR,
          lesson: LESSON_TARGET,
          revision,
          markdown: 'Novo.\n',
          dropActivities: ids,
        }),
        NOW,
      ),
    )
    expect(log.filter((entry) => !entry.includes('.studydom/trash/'))).toEqual([
      `write over ${LESSON}`,
    ])
    expect(
      log.every((entry) => entry.startsWith('write over') || entry.startsWith('write new')),
    ).toBe(true)
    expect(
      Object.entries(await everything(base)).filter(([path]) => path.startsWith('.studydom/log')),
    ).toEqual(logBefore)
  })

  it('is, to the app, an outside change: an editor open with unsaved text meets a conflict and keeps both (rule 7)', async () => {
    const fs = await seeded()
    const opened = await readNote(fs, LESSON)
    const { revision, ids } = await read(fs)
    await update(fs, { revision, markdown: 'Do modelo.\n', dropActivities: ids })

    const mine = `${opened.body}Minha linha não salva.\n`
    const saved = await saveNoteBody(fs, opened, mine)
    expect(saved.status).toBe('conflict')
    if (saved.status !== 'conflict') return
    expect(saved.current.body).toBe('Do modelo.\n')
    const copy = await keepBoth(fs, opened, mine, NOW)
    expect((await fs.readText(copy.path)).text).toContain('Minha linha não salva.')
    expect(splitFrontmatter((await fs.readText(LESSON)).text).body).toBe('Do modelo.\n')
  })

  describe('identity of activities (rule 4)', () => {
    it('refuses to drop an activity silently, naming the ids', async () => {
      const fs = await seeded()
      const { revision, ids } = await read(fs)
      const all = await everything(fs)
      const failure = await failureOf(update(fs, { revision, markdown: 'Sem atividades.\n' }))
      expect(failure).toBeInstanceOf(ToolInputError)
      for (const id of ids) expect((failure as Error).message).toContain(id)
      expect((failure as Error).message).toContain('dropActivities')
      expect(await everything(fs)).toEqual(all)
    })

    it('refuses an id the lesson does not have (invented, or from another lesson)', async () => {
      const fs = await seeded()
      const { revision, ids } = await read(fs)
      const markdown = `Texto.\n\n${CARD[0] ?? ''}\nid: c-01JF00000000000000000000ZZ\nfront: a\nback: b\n\`\`\`\n`
      const failure = await failureOf(update(fs, { revision, markdown, dropActivities: ids }))
      expect(failure).toBeInstanceOf(ToolInputError)
      expect((failure as Error).message).toContain('c-01JF00000000000000000000ZZ')
    })

    it('refuses an id written twice', async () => {
      const fs = await seeded()
      const { revision, body, ids } = await read(fs)
      const cardStart = body.indexOf('```card')
      const card = body.slice(cardStart, body.indexOf('```\n', cardStart + 3) + 4)
      const failure = await failureOf(
        update(fs, { revision, markdown: `${body}\n${card}`, dropActivities: [] }),
      )
      expect(failure).toBeInstanceOf(ToolInputError)
      expect((failure as Error).message).toContain(ids[1] ?? '')
    })

    it('refuses to drop an id that is still in the text, or one the lesson never had', async () => {
      const fs = await seeded()
      const { revision, body, ids } = await read(fs)
      for (const drop of [[ids[0] ?? ''], ['q-nada']]) {
        const failure = await failureOf(
          update(fs, { revision, markdown: body, dropActivities: drop }),
        )
        expect(failure).toBeInstanceOf(ToolInputError)
      }
    })

    it('writes nothing when the text is the same', async () => {
      const fs = await seeded()
      const { revision, body } = await read(fs)
      const all = await everything(fs)
      const result = await update(fs, { revision, markdown: body })
      expect(result.text).toContain('Nada mudou')
      expect(await everything(fs)).toEqual(all)
    })
  })

  describe('the same checks as creation (rule 5)', () => {
    it.each([
      ['a frontmatter of its own', '---\ntitle: x\n---\nTexto.\n'],
      ['an activity the app does not read', '```quiz\nquestion: Só a pergunta?\n```\n'],
      ['an activity inside a list', '- item\n\n  ```card\n  front: a\n  back: b\n  ```\n'],
      ['nothing', '   \n'],
    ])('refuses %s and changes nothing', async (_case, markdown) => {
      const fs = await seeded()
      const { revision, ids } = await read(fs)
      const all = await everything(fs)
      const failure = await failureOf(update(fs, { revision, markdown, dropActivities: ids }))
      expect(failure).toBeInstanceOf(ToolInputError)
      expect(await everything(fs)).toEqual(all)
    })

    it('fails loudly when the file does not read back as what was written', async () => {
      const base = await seeded()
      const { revision, ids } = await read(base)
      const fs: VaultFS = {
        ...base,
        list: (dir, opts) => base.list(dir, opts),
        stat: (path) => base.stat(path),
        readText: (path) => base.readText(path),
        readBytes: (path) => base.readBytes(path),
        rename: (from, to) => base.rename(from, to),
        remove: (path) => base.remove(path),
        watch: (on) => base.watch(on),
        write: async (path, data, opts) => {
          const stat = await base.write(path, data, opts)
          // Something rewrites the file right after (a sync tool, a broken disk).
          if (path === LESSON && typeof data === 'string') return base.write(path, `${data}x`)
          return stat
        },
      }
      const failure = await failureOf(
        run(fs, (vault) =>
          updateLesson(
            vault,
            updateLessonInput.parse({
              course: DIR,
              lesson: LESSON_TARGET,
              revision,
              markdown: 'Novo.\n',
              dropActivities: ids,
            }),
            NOW,
          ),
        ),
      )
      expect(failure).toBeInstanceOf(ToolStateError)
      expect((failure as Error).message).toContain('ao relê-la')
    })

    it.each([
      ['a wrong revision format', { revision: 'abc' }],
      ['a huge text', { markdown: 'x'.repeat(2_000_000) }],
      ['control characters', { markdown: 'a\u0007b' }],
      ['bidi overrides', { markdown: 'a‮b' }],
      ['an unknown key', { extra: 1 }],
    ])('the schema refuses %s', (_case, change) => {
      const input = {
        course: DIR,
        lesson: LESSON_TARGET,
        revision: '0'.repeat(32),
        markdown: 'ok',
        ...change,
      }
      expect(updateLessonInput.safeParse(input).success).toBe(false)
    })
  })

  describe('what stays refused (rule 6)', () => {
    it('a pending lesson, pointing to write_lesson', async () => {
      const fs = await seeded()
      const failure = await failureOf(
        run(fs, (vault) =>
          updateLesson(
            vault,
            updateLessonInput.parse({
              course: DIR,
              lesson: 'Busca em largura',
              revision: '0'.repeat(32),
              markdown: 'x',
            }),
            NOW,
          ),
        ),
      )
      expect(failure).toBeInstanceOf(ToolInputError)
      expect((failure as Error).message).toContain('write_lesson')
    })

    it('a path that leaves the course, or a lesson that is not there', async () => {
      const fs = await seeded()
      for (const lesson of ['../../notes/a', '.studydom/settings', 'Nada']) {
        const failure = await failureOf(
          run(fs, (vault) =>
            updateLesson(
              vault,
              updateLessonInput.parse({
                course: DIR,
                lesson,
                revision: '0'.repeat(32),
                markdown: 'x',
              }),
              NOW,
            ),
          ),
        )
        expect(failure).toBeInstanceOf(ToolInputError)
      }
    })

    it('a note the outline links outside the course folder, and a lesson of another course', async () => {
      const fs = await seeded()
      await fs.write('notes/Solta.md', '---\ntype: lesson\ntitle: Solta\n---\nTexto da nota.\n')
      const coursePath = `${DIR}/course.md`
      const { text } = await fs.readText(coursePath)
      await fs.write(coursePath, `${text}- [[notes/Solta|Solta]]\n`)
      const { text: lesson } = await fs.readText(LESSON)
      await fs.write(
        LESSON,
        lesson.replace(/^course: .*$/mu, 'course: "01JF0000000000000000000000"'),
      )
      const all = await everything(fs)
      for (const [name, path] of [
        ['Solta', 'notes/Solta.md'],
        ['Busca binária', LESSON],
      ] as const) {
        const revision = (await read(fs, name)).revision
        const failure = await failureOf(
          run(fs, (vault) =>
            updateLesson(
              vault,
              updateLessonInput.parse({ course: DIR, lesson: name, revision, markdown: 'x' }),
              NOW,
            ),
          ),
        )
        expect(failure, path).toBeInstanceOf(ToolInputError)
        expect((failure as Error).message).toContain('app')
      }
      expect(await everything(fs)).toEqual(all)
    })

    it('a lesson too long to be shown whole, which therefore has no revision', async () => {
      const fs = await seeded()
      const { text } = await fs.readText(LESSON)
      await fs.write(LESSON, `${text}${'palavra '.repeat(30_000)}\n`)
      const shown = await run(fs, (vault) =>
        getCourse(vault, { course: DIR, lesson: LESSON_TARGET }),
      )
      expect(shown.text).toContain('Revisão: nenhuma')
    })
  })
})
