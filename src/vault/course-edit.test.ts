import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { Stat, VaultFS, VaultPath } from '@/platform/types'
import {
  addCourseLesson,
  addCourseModule,
  addPendingCourseLesson,
  linkCourseLesson,
  moveCourseLesson,
  moveCourseModule,
  removeCourseLesson,
  removeCourseModule,
  renameCourseLesson,
  renameCourseModule,
  undoRemoveCourseLesson,
  updateCourseInfo,
  writeCourseLessonFile,
} from './course-edit'
import { readOutline } from './course-format'
import { readCourse } from './courses'
import { createLinkResolver } from './links'
import { splitFrontmatter } from './notes'
import { strings } from './strings'
import { listTrash } from './trash'

const DIR = 'courses/Heaps'
const COURSE = `${DIR}/course.md`
const NOW = new Date(Date.UTC(2026, 11, 5, 12, 0))

const COURSE_TEXT = [
  '---',
  'type: course',
  'id: C1',
  'title: "Heaps" # nome',
  '---',
  'Apresentação.',
  '',
  '## Base',
  '',
  '<!-- comentário -->',
  '',
  '- [[01-intro|Introdução]]',
  '- [[02-heap|Heap]]',
  '- [[03-pendente|Pendente]]',
  '',
  '## Prática',
  '',
  '- [[04-pratica|Prática]]',
  '',
].join('\r\n')

const lesson = (id: string, title: string, course = 'C1') =>
  `---\ntype: lesson\nid: ${id}\ncourse: ${course}\ntitle: "${title}" # título\n---\nCorpo de ${title}.\n`

async function seed(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(COURSE, COURSE_TEXT)
  await fs.write(`${DIR}/01-intro.md`, lesson('L1', 'Introdução'))
  await fs.write(`${DIR}/02-heap.md`, lesson('L2', 'Heap'))
  await fs.write(`${DIR}/04-pratica.md`, lesson('L4', 'Prática'))
  await fs.write('notes/Links.md', 'Veja [[02-heap]] e [[01-intro|a intro]].\n')
  return fs
}

async function text(fs: VaultFS, path: VaultPath): Promise<string> {
  return (await fs.readText(path)).text
}

async function outline(fs: VaultFS) {
  const body = splitFrontmatter(await text(fs, COURSE)).body
  const read = readOutline(body)
  return read.lessons.map((entry) => [entry.target, entry.module])
}

/** Every method of `fs`, bound, so a test can replace some of them. */
function wrap(fs: VaultFS): VaultFS {
  return {
    list: (dir, opts) => fs.list(dir, opts),
    stat: (path) => fs.stat(path),
    readText: (path) => fs.readText(path),
    readBytes: (path) => fs.readBytes(path),
    write: (path, data, opts) => fs.write(path, data, opts),
    rename: (from, to) => fs.rename(from, to),
    remove: (path) => fs.remove(path),
    watch: (onChange) => fs.watch(onChange),
  }
}

/** A file system that runs `then` once, right after the first read of `path`. */
function changingAfterRead(fs: VaultFS, path: VaultPath, then: () => Promise<unknown>): VaultFS {
  let done = false
  const after = async <T>(read: Promise<T>, at: VaultPath): Promise<T> => {
    const value = await read
    if (!done && at === path) {
      done = true
      await then()
    }
    return value
  }
  return {
    ...wrap(fs),
    readText: (at) => after(fs.readText(at), at),
    readBytes: (at) => after(fs.readBytes(at), at),
  }
}

/** A file system that runs `then` once, right after the first write of a file in `dir`. */
function changingAfterWriteIn(fs: VaultFS, dir: VaultPath, then: () => Promise<unknown>): VaultFS {
  let done = false
  return {
    ...wrap(fs),
    write: async (path, data, options) => {
      const stat = await fs.write(path, data, options)
      if (!done && path.startsWith(`${dir}/`) && path !== COURSE) {
        done = true
        await then()
      }
      return stat
    },
  }
}

describe('addCourseLesson', () => {
  it('creates the lesson from the template, then links it at its place', async () => {
    const fs = await seed()
    const result = await addCourseLesson(
      fs,
      DIR,
      { title: 'Filas [extra]', module: 0, position: 1 },
      {},
      NOW,
    )
    expect(result).toMatchObject({
      kind: 'saved',
      path: `${DIR}/05-filas-extra.md`,
      target: '05-filas-extra',
    })
    const created = await text(fs, `${DIR}/05-filas-extra.md`)
    const front = splitFrontmatter(created)
    expect(front.body).toBe(strings.lessonTemplate)
    expect(front.frontmatterRaw).toMatch(
      /^---\ntype: lesson\nid: [0-9A-Z]{26}\ncourse: C1\ntitle: "Filas \[extra\]"\n---\n$/u,
    )
    expect(await text(fs, COURSE)).toBe(
      COURSE_TEXT.replace(
        '- [[02-heap|Heap]]',
        '- [[05-filas-extra|Filas extra]]\r\n- [[02-heap|Heap]]',
      ),
    )
    const course = await readCourse(fs, DIR)
    expect(course.lessons.map((entry) => entry.path)).toContain(`${DIR}/05-filas-extra.md`)
  })

  it('takes the next free name', async () => {
    const fs = await seed()
    await fs.write(`${DIR}/05-filas.md`, 'outro arquivo\n')
    const result = await addCourseLesson(
      fs,
      DIR,
      { title: 'Filas', module: 1, position: 1 },
      {},
      NOW,
    )
    expect(result).toMatchObject({ kind: 'saved', target: '05-filas 2' })
    expect(await text(fs, `${DIR}/05-filas.md`)).toBe('outro arquivo\n')
  })

  it('writes nothing when the course changed since it was shown, or the edit is refused', async () => {
    const fs = await seed()
    const stale: Stat = { size: 1, mtime: 1 }
    expect(
      await addCourseLesson(
        fs,
        DIR,
        { title: 'X', module: 0, position: 0 },
        { expected: stale },
        NOW,
      ),
    ).toEqual({ kind: 'conflict', path: COURSE })
    expect(await addCourseLesson(fs, DIR, { title: 'X', module: 5, position: 0 }, {}, NOW)).toEqual(
      { kind: 'refused', reason: 'not-found' },
    )
    expect(
      await addCourseLesson(fs, DIR, { title: ' | ', module: 0, position: 0 }, {}, NOW),
    ).toEqual({ kind: 'refused', reason: 'invalid' })
    expect((await fs.list(DIR)).map((entry) => entry.path).sort()).toEqual([
      `${DIR}/01-intro.md`,
      `${DIR}/02-heap.md`,
      `${DIR}/04-pratica.md`,
      COURSE,
    ])
    expect(
      await addCourseLesson(fs, 'courses/Nada', { title: 'X', module: -1, position: 0 }, {}, NOW),
    ).toEqual({ kind: 'missing', path: 'courses/Nada/course.md' })
  })

  it('refuses a course without an id a lesson could name', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(COURSE, '---\ntype: course\ntitle: Sem id\n---\n## Um\n')
    expect(await addCourseLesson(fs, DIR, { title: 'X', module: 0, position: 0 }, {}, NOW)).toEqual(
      {
        kind: 'refused',
        reason: 'course-id',
      },
    )
  })

  it('reports the lesson it created when the course changed before it was linked, and links it on a retry', async () => {
    const base = await seed()
    const fs = changingAfterWriteIn(base, DIR, () =>
      base.write(COURSE, `${COURSE_TEXT}Mais texto.\r\n`),
    )
    const result = await addCourseLesson(
      fs,
      DIR,
      { title: 'Filas', module: 1, position: 0 },
      {},
      NOW,
    )
    expect(result).toEqual({ kind: 'conflict', path: COURSE, changed: [`${DIR}/05-filas.md`] })
    expect(await text(base, COURSE)).toBe(`${COURSE_TEXT}Mais texto.\r\n`)
    expect(await text(base, `${DIR}/05-filas.md`)).toContain('title: "Filas"')
    const retry = await linkCourseLesson(base, DIR, {
      path: `${DIR}/05-filas.md`,
      title: 'Filas',
      module: 1,
      position: 0,
    })
    expect(retry).toMatchObject({ kind: 'saved', target: '05-filas' })
    expect(await outline(base)).toContainEqual(['05-filas', 1])
    expect(
      await linkCourseLesson(base, DIR, {
        path: 'notes/Links.md',
        title: 'X',
        module: 0,
        position: 0,
      }),
    ).toEqual({ kind: 'refused', reason: 'invalid' })
  })
})

describe('addPendingCourseLesson', () => {
  it('links a new lesson at its place without writing a file: the lesson is pending', async () => {
    const fs = await seed()
    const before = (await fs.list(DIR)).map((entry) => entry.path).sort()
    const result = await addPendingCourseLesson(fs, DIR, {
      title: 'Filas [extra]',
      module: 0,
      position: 1,
    })
    expect(result).toMatchObject({ kind: 'saved', target: '05-filas-extra' })
    expect(await text(fs, COURSE)).toBe(
      COURSE_TEXT.replace(
        '- [[02-heap|Heap]]',
        '- [[05-filas-extra|Filas extra]]\r\n- [[02-heap|Heap]]',
      ),
    )
    expect((await fs.list(DIR)).map((entry) => entry.path).sort()).toEqual(before)
    const course = await readCourse(fs, DIR)
    expect(course.pending.map((entry) => entry.target)).toContain('05-filas-extra')
  })

  it('takes a name no file has', async () => {
    const fs = await seed()
    await fs.write(`${DIR}/05-filas.md`, 'outro arquivo\n')
    const result = await addPendingCourseLesson(fs, DIR, { title: 'Filas', module: 1, position: 1 })
    expect(result).toMatchObject({ kind: 'saved', target: '05-filas 2' })
    expect(await text(fs, `${DIR}/05-filas.md`)).toBe('outro arquivo\n')
  })

  it('writes nothing over a course that changed after it was read', async () => {
    const base = await seed()
    const fs = changingAfterRead(base, COURSE, () =>
      base.write(COURSE, `${COURSE_TEXT}Mais texto.\r\n`),
    )
    expect(
      await addPendingCourseLesson(fs, DIR, { title: 'Filas', module: 1, position: 0 }),
    ).toEqual({ kind: 'conflict', path: COURSE })
    expect(await text(base, COURSE)).toBe(`${COURSE_TEXT}Mais texto.\r\n`)
  })

  it('refuses what the outline cannot take, and a course without an id', async () => {
    const fs = await seed()
    expect(await addPendingCourseLesson(fs, DIR, { title: 'X', module: 5, position: 0 })).toEqual({
      kind: 'refused',
      reason: 'not-found',
    })
    const bare = createMemoryVaultFS()
    await bare.write(COURSE, '---\ntype: course\ntitle: Sem id\n---\n## Um\n')
    expect(await addPendingCourseLesson(bare, DIR, { title: 'X', module: 0, position: 0 })).toEqual(
      { kind: 'refused', reason: 'course-id' },
    )
    expect(
      await addPendingCourseLesson(fs, 'courses/Nada', { title: 'X', module: -1, position: 0 }),
    ).toEqual({ kind: 'missing', path: 'courses/Nada/course.md' })
  })
})

describe('renameCourseLesson', () => {
  it('changes the title line of the lesson and the title of its link; the file and links stay', async () => {
    const fs = await seed()
    const before = await text(fs, `${DIR}/02-heap.md`)
    const result = await renameCourseLesson(fs, DIR, { target: '02-heap', title: 'Heap binário' })
    expect(result).toMatchObject({ kind: 'saved', lesson: `${DIR}/02-heap.md` })
    expect(await text(fs, `${DIR}/02-heap.md`)).toBe(
      before.replace('title: "Heap" # título', 'title: "Heap binário" # título'),
    )
    expect(await text(fs, COURSE)).toBe(
      COURSE_TEXT.replace('[[02-heap|Heap]]', '[[02-heap|Heap binário]]'),
    )
    const files = (await fs.list('', { recursive: true })).map((entry) => entry.path)
    expect(createLinkResolver(files).resolve('02-heap', 'notes/Links.md')?.path).toBe(
      `${DIR}/02-heap.md`,
    )
    expect(await text(fs, 'notes/Links.md')).toBe('Veja [[02-heap]] e [[01-intro|a intro]].\n')
  })

  it('renames a pending lesson in its link only', async () => {
    const fs = await seed()
    expect(
      await renameCourseLesson(fs, DIR, { target: '03-pendente', title: 'Ainda' }),
    ).toMatchObject({
      kind: 'saved',
      lesson: null,
    })
    expect(await text(fs, COURSE)).toBe(COURSE_TEXT.replace('|Pendente]]', '|Ainda]]'))
  })

  it('writes nothing when the lesson changed between reading and writing', async () => {
    const base = await seed()
    const fs = changingAfterRead(base, `${DIR}/02-heap.md`, () =>
      base.write(`${DIR}/02-heap.md`, lesson('L2', 'Mudada por fora')),
    )
    expect(await renameCourseLesson(fs, DIR, { target: '02-heap', title: 'Nova' })).toEqual({
      kind: 'conflict',
      path: `${DIR}/02-heap.md`,
    })
    expect(await text(base, `${DIR}/02-heap.md`)).toBe(lesson('L2', 'Mudada por fora'))
    expect(await text(base, COURSE)).toBe(COURSE_TEXT)
  })

  it('says the lesson was saved when only the course changed in between', async () => {
    const base = await seed()
    const fs = changingAfterWriteIn(base, DIR, () => base.write(COURSE, `${COURSE_TEXT}x\r\n`))
    expect(await renameCourseLesson(fs, DIR, { target: '02-heap', title: 'Nova' })).toEqual({
      kind: 'conflict',
      path: COURSE,
      changed: [`${DIR}/02-heap.md`],
    })
  })
})

describe('moveCourseLesson and modules', () => {
  it('moves and reorders lessons, touching only their lines', async () => {
    const fs = await seed()
    expect(
      await moveCourseLesson(fs, DIR, { target: '01-intro', module: 1, position: 1 }),
    ).toMatchObject({
      kind: 'saved',
    })
    expect(await outline(fs)).toEqual([
      ['02-heap', 0],
      ['03-pendente', 0],
      ['04-pratica', 1],
      ['01-intro', 1],
    ])
    expect(await text(fs, COURSE)).toBe(
      COURSE_TEXT.replace('- [[01-intro|Introdução]]\r\n', '').replace(
        '- [[04-pratica|Prática]]\r\n',
        '- [[04-pratica|Prática]]\r\n- [[01-intro|Introdução]]\r\n',
      ),
    )
  })

  it('adds, renames, moves and removes modules without losing a lesson', async () => {
    const fs = await seed()
    expect(await addCourseModule(fs, DIR, { name: 'Extra', position: 1 })).toMatchObject({
      kind: 'saved',
    })
    expect(await renameCourseModule(fs, DIR, { index: 0, name: 'Fundamentos' })).toMatchObject({
      kind: 'saved',
    })
    expect(await moveCourseModule(fs, DIR, { from: 2, to: 0 })).toMatchObject({ kind: 'saved' })
    let course = await readCourse(fs, DIR)
    expect(course.modules).toEqual(['Prática', 'Fundamentos', 'Extra'])
    expect(await removeCourseModule(fs, DIR, { index: 1 })).toEqual(
      expect.objectContaining({ kind: 'saved', into: 0, lessons: 3 }),
    )
    course = await readCourse(fs, DIR)
    expect(course.modules).toEqual(['Prática', 'Extra'])
    expect(course.lessons.map((entry) => [entry.target, entry.module])).toEqual([
      ['04-pratica', 0],
      ['01-intro', 0],
      ['02-heap', 0],
      ['03-pendente', 0],
    ])
    expect(await text(fs, COURSE)).toMatch(
      /^---\r\ntype: course\r\nid: C1\r\ntitle: "Heaps" # nome\r\n---\r\nApresentação\.\r\n\r\n## Prática\r\n/u,
    )
    expect(await text(fs, COURSE)).toContain('<!-- comentário -->\r\n')
  })

  it('refuses when the course changed since the screen read it', async () => {
    const fs = await seed()
    const { stat } = await fs.readText(COURSE)
    await fs.write(COURSE, `${COURSE_TEXT}Outra aba.\r\n`)
    expect(
      await moveCourseLesson(
        fs,
        DIR,
        { target: '01-intro', module: 1, position: 0 },
        { expected: stat },
      ),
    ).toEqual({ kind: 'conflict', path: COURSE })
    expect(await text(fs, COURSE)).toBe(`${COURSE_TEXT}Outra aba.\r\n`)
  })

  it('writes nothing when the course changes between reading and writing', async () => {
    const base = await seed()
    const fs = changingAfterRead(base, COURSE, () =>
      base.write(COURSE, `${COURSE_TEXT}Outra aba.\r\n`),
    )
    expect(await addCourseModule(fs, DIR, { name: 'X', position: 0 })).toEqual({
      kind: 'conflict',
      path: COURSE,
    })
    expect(await text(base, COURSE)).toBe(`${COURSE_TEXT}Outra aba.\r\n`)
  })
})

describe('removeCourseLesson and its undo', () => {
  it('takes the item out, moves the file to the trash, and undo puts both back exactly', async () => {
    const fs = await seed()
    const lessonText = await text(fs, `${DIR}/02-heap.md`)
    const removed = await removeCourseLesson(fs, DIR, { target: '02-heap' }, {}, NOW)
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    expect(removed.file).toMatchObject({ kind: 'trashed', path: `${DIR}/02-heap.md` })
    expect(await fs.stat(`${DIR}/02-heap.md`)).toBeNull()
    expect(await text(fs, COURSE)).toBe(COURSE_TEXT.replace('- [[02-heap|Heap]]\r\n', ''))
    expect(await listTrash(fs)).toHaveLength(1)

    const undone = await undoRemoveCourseLesson(fs, removed.undo)
    expect(undone).toMatchObject({ kind: 'saved', path: `${DIR}/02-heap.md` })
    expect(await text(fs, COURSE)).toBe(COURSE_TEXT)
    expect(await text(fs, `${DIR}/02-heap.md`)).toBe(lessonText)
    expect(await listTrash(fs)).toHaveLength(0)
  })

  it('puts the item back at its place when the course changed meanwhile', async () => {
    const fs = await seed()
    const removed = await removeCourseLesson(fs, DIR, { target: '02-heap' }, {}, NOW)
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    await fs.write(COURSE, (await text(fs, COURSE)).replace('Apresentação.', 'Outra apresentação.'))
    expect(await undoRemoveCourseLesson(fs, removed.undo)).toMatchObject({ kind: 'saved' })
    expect(await text(fs, COURSE)).toBe(COURSE_TEXT.replace('Apresentação.', 'Outra apresentação.'))
  })

  it('links the restored file under its new name when its place was taken', async () => {
    const fs = await seed()
    const removed = await removeCourseLesson(fs, DIR, { target: '02-heap' }, {}, NOW)
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    await fs.write(`${DIR}/02-heap.md`, 'outra nota\n')
    const undone = await undoRemoveCourseLesson(fs, removed.undo)
    expect(undone).toMatchObject({ kind: 'saved', path: `${DIR}/02-heap 2.md` })
    expect(await text(fs, COURSE)).toBe(
      COURSE_TEXT.replace('[[02-heap|Heap]]', '[[02-heap 2|Heap]]'),
    )
  })

  it('keeps a file that is not this course’s lesson, and removes a pending one from the outline only', async () => {
    const fs = await seed()
    await fs.write(`${DIR}/02-heap.md`, lesson('L2', 'Heap', 'OUTRO'))
    const other = await removeCourseLesson(fs, DIR, { target: '02-heap' }, {}, NOW)
    expect(other).toMatchObject({
      kind: 'saved',
      file: { kind: 'kept', path: `${DIR}/02-heap.md`, reason: 'other-course' },
    })
    expect(await fs.stat(`${DIR}/02-heap.md`)).not.toBeNull()

    await fs.write(COURSE, `${COURSE_TEXT}- [[notes/Links|Fora]]\r\n`)
    const outside = await removeCourseLesson(fs, DIR, { target: 'notes/Links' }, {}, NOW)
    expect(outside).toMatchObject({ kind: 'saved', file: { kind: 'kept', reason: 'outside' } })
    expect(await fs.stat('notes/Links.md')).not.toBeNull()

    const pending = await removeCourseLesson(fs, DIR, { target: '03-pendente' }, {}, NOW)
    expect(pending).toMatchObject({ kind: 'saved', file: { kind: 'none' } })
    if (pending.kind !== 'saved') throw new Error(pending.kind)
    expect(await undoRemoveCourseLesson(fs, pending.undo)).toMatchObject({
      kind: 'saved',
      path: null,
    })
    expect(await outline(fs)).toContainEqual(['03-pendente', 0])
  })

  it('in a course without an id, keeps a lesson that names a course and trashes one that names none', async () => {
    const fs = await seed()
    await fs.write(COURSE, COURSE_TEXT.replace('id: C1\r\n', ''))
    // Its own `course` names a course: whose it is cannot be told, so it stays.
    await fs.write(`${DIR}/02-heap.md`, lesson('L2', 'Heap', 'OUTRO'))
    const named = await removeCourseLesson(fs, DIR, { target: '02-heap' }, {}, NOW)
    expect(named).toMatchObject({
      kind: 'saved',
      file: { kind: 'kept', path: `${DIR}/02-heap.md`, reason: 'other-course' },
    })
    expect(await fs.stat(`${DIR}/02-heap.md`)).not.toBeNull()

    // No `course` field either: a lesson of this folder, trashed as before.
    await fs.write(`${DIR}/01-intro.md`, '---\ntype: lesson\nid: L1\n---\nCorpo.\n')
    const unnamed = await removeCourseLesson(fs, DIR, { target: '01-intro' }, {}, NOW)
    expect(unnamed).toMatchObject({ kind: 'saved', file: { kind: 'trashed' } })
    expect(await fs.stat(`${DIR}/01-intro.md`)).toBeNull()
  })

  it('writes nothing when the course changed in between', async () => {
    const base = await seed()
    const fs = changingAfterRead(base, COURSE, () => base.write(COURSE, `${COURSE_TEXT}x\r\n`))
    expect(await removeCourseLesson(fs, DIR, { target: '02-heap' }, {}, NOW)).toEqual({
      kind: 'conflict',
      path: COURSE,
    })
    expect(await base.stat(`${DIR}/02-heap.md`)).not.toBeNull()
    expect(await listTrash(base)).toHaveLength(0)
  })
})

describe('paths that are no course', () => {
  it('writes nothing for a folder that is not a course, or a path that leaves the vault', async () => {
    const fs = await seed()
    for (const dir of ['courses/../notes', 'notes', 'courses', `${DIR}/sub`, '../x']) {
      expect(await addCourseModule(fs, dir, { name: 'X', position: 0 }), dir).toMatchObject({
        kind: 'missing',
      })
    }
    expect(
      await linkCourseLesson(fs, DIR, {
        path: `${DIR}/../x.md`,
        title: 'X',
        module: 0,
        position: 0,
      }),
    ).toEqual({ kind: 'refused', reason: 'invalid' })
    expect(await text(fs, COURSE)).toBe(COURSE_TEXT)
  })
})

describe('updateCourseInfo', () => {
  it('changes title, level, category and presentation on their own lines', async () => {
    const fs = await seed()
    const result = await updateCourseInfo(fs, DIR, {
      title: 'Heaps e filas',
      level: 'intermediário',
      category: ['Algoritmos', 'Estruturas'],
      description: 'Uma frase nova.',
    })
    expect(result).toMatchObject({ kind: 'saved' })
    const course = await readCourse(fs, DIR)
    expect(course.title).toBe('Heaps e filas')
    expect(course.level).toBe('intermediário')
    expect(course.category).toEqual(['Algoritmos', 'Estruturas'])
    const written = await text(fs, COURSE)
    expect(written).toContain('title: "Heaps e filas" # nome\r\n')
    expect(written).toContain('\r\n---\r\nUma frase nova.\r\n\r\n## Base')
    expect(written.slice(written.indexOf('## Base'))).toBe(
      COURSE_TEXT.slice(COURSE_TEXT.indexOf('## Base')),
    )
  })

  it('refuses what it cannot write', async () => {
    const fs = await seed()
    expect(await updateCourseInfo(fs, DIR, { title: '' })).toEqual({
      kind: 'refused',
      reason: 'invalid',
    })
    expect(await updateCourseInfo(fs, 'courses/Nada', { title: 'x' })).toEqual({
      kind: 'missing',
      path: 'courses/Nada/course.md',
    })
  })
})

describe('writeCourseLessonFile (a pending lesson written from the course screen)', () => {
  it('creates the file the outline names, from the template, and leaves the outline as it was', async () => {
    const fs = await seed()
    const before = await text(fs, COURSE)

    const result = await writeCourseLessonFile(
      fs,
      DIR,
      { target: '03-pendente', title: 'Pendente' },
      NOW,
    )

    expect(result).toEqual({ kind: 'saved', path: `${DIR}/03-pendente.md` })
    expect(await text(fs, COURSE)).toBe(before)
    const written = await text(fs, `${DIR}/03-pendente.md`)
    expect(written).toContain('type: lesson\n')
    expect(written).toContain('course: C1\n')
    expect(written).toContain('title: "Pendente"\n')
    expect(written).toContain(strings.lessonTemplate)
    const read = await readCourse(fs, DIR)
    expect(read.lessons.find((entry) => entry.target === '03-pendente')?.path).toBe(
      `${DIR}/03-pendente.md`,
    )
  })

  it('refuses a lesson that is written, not in the outline, or not a plain name', async () => {
    const fs = await seed()
    for (const target of ['02-heap', 'nao-existe', '../fora', 'sub/03-pendente']) {
      const result = await writeCourseLessonFile(fs, DIR, { target, title: 'X' }, NOW)
      expect(result.kind).toBe('refused')
    }
    expect(await fs.stat(`${DIR}/nao-existe.md`)).toBeNull()
  })

  it('never writes over a file that appeared meanwhile', async () => {
    const fs = await seed()
    await fs.write(`${DIR}/03-pendente.md`, 'escrito por fora\n')
    const result = await writeCourseLessonFile(
      fs,
      DIR,
      { target: '03-pendente', title: 'Pendente' },
      NOW,
    )
    expect(result.kind).toBe('refused')
    expect(await text(fs, `${DIR}/03-pendente.md`)).toBe('escrito por fora\n')
  })
})
