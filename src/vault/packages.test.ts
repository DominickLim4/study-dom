import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS, type WriteOptions } from '@/platform/types'
import { extractActivities } from './activities'
import { readCourse } from './courses'
import { readFrontmatter } from './indexer/frontmatter'
import { splitFrontmatter } from './notes'
import { BUNDLE_END, PACKAGE_LIMITS, bundleSeparator, formatBundle } from './package-format'
import { importPackage, inspectPackage, type PackageInput } from './packages'
import { expectUntouched, files, withHooks } from './testing/fs-helpers'
import { buildZip, deflatedZeros } from './testing/raw-zip'
import { writeZip } from './zip'

const COURSE_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'

const courseMd = (id?: string, extra = '') =>
  [
    '---',
    'type: course',
    ...(id === undefined ? [] : [`id: ${id}`]),
    'title: Heaps',
    'level: iniciante',
    'language: pt',
    '---',
    'Um curso curto.',
    '',
    '## Base',
    '',
    '- [[01-intro|Introdução]]',
    '- [[02-heap|Heap binário]]',
    extra,
  ].join('\n')

const lessonMd = (
  options: { id?: string; course?: string; title?: string; cards?: string[] } = {},
) =>
  [
    '---',
    'type: lesson',
    ...(options.id === undefined ? [] : [`id: ${options.id}`]),
    ...(options.course === undefined ? [] : [`course: ${options.course}`]),
    `title: ${options.title ?? 'Introdução'}`,
    '---',
    'Texto da aula.',
    '',
    '```py',
    'print(1)',
    '```',
    '',
    '## Atividades',
    '',
    '```quiz',
    'question: Quanto é 1 + 1?',
    'options: ["1", "2"]',
    'answer: 1',
    '```',
    '',
    ...(options.cards ?? ['```card\nfront: Frente\nback: Verso\n```']),
    '',
  ].join('\n')

const problemMd = (id?: string) =>
  [
    '---',
    'type: problem',
    ...(id === undefined ? [] : [`id: ${id}`]),
    'title: Soma',
    '---',
    'Some.',
    '',
  ].join('\n')

const tests = '{"v":1,"entry":"soma","cases":[{"id":"a","args":[[1,2]],"expected":3}]}'

function text(fileList: { path: string; text: string }[]): PackageInput {
  return { kind: 'text', text: formatBundle(fileList) }
}

const coursePackage = (id?: string) =>
  text([
    { path: 'courses/heap/course.md', text: courseMd(id) },
    { path: 'courses/heap/01-intro.md', text: lessonMd() },
  ])

const problemPackage = (id?: string) =>
  text([
    { path: 'problems/soma/problem.md', text: problemMd(id) },
    { path: 'problems/soma/tests.json', text: tests },
    { path: 'problems/soma/solutions/solucao.py', text: 'def soma(xs):\n    return sum(xs)\n' },
  ])

/** A handle that records the options of every write. */
function recording(fs: VaultFS): {
  fs: VaultFS
  writes: { path: string; opts: WriteOptions | undefined }[]
} {
  const writes: { path: string; opts: WriteOptions | undefined }[] = []
  return {
    writes,
    fs: withHooks(fs, {
      beforeWrite: (path, opts) => {
        writes.push({ path, opts })
      },
    }),
  }
}

async function imported(fs: VaultFS, input: PackageInput) {
  const result = await importPackage(fs, input)
  if (result.status !== 'imported') throw new Error(JSON.stringify(result.problems))
  return result
}

function idsOf(textValue: string) {
  const { frontmatterRaw, body } = splitFrontmatter(textValue)
  return {
    id: readFrontmatter(frontmatterRaw).id,
    activities: extractActivities(body).map((block) => block.id),
  }
}

describe('importPackage: what goes in (C1)', () => {
  it('creates a new course with every id assigned, each write a creation', async () => {
    const vault = createMemoryVaultFS()
    const { fs, writes } = recording(vault)
    const result = await imported(fs, coursePackage())
    expect(result.groups).toEqual([
      {
        kind: 'course',
        from: 'courses/heap',
        to: 'courses/heap',
        outcome: 'created',
        files: [
          { from: 'courses/heap/course.md', to: 'courses/heap/course.md', outcome: 'created' },
          { from: 'courses/heap/01-intro.md', to: 'courses/heap/01-intro.md', outcome: 'created' },
        ],
      },
    ])
    expect(writes.map((write) => write.opts)).toEqual([
      { ifUnchanged: null },
      { ifUnchanged: null },
    ])
    const course = await readCourse(vault, 'courses/heap')
    expect(course.issues).toEqual([])
    expect(course.id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u)
    const lesson = (await files(vault))['courses/heap/01-intro.md'] ?? ''
    expect(lesson).toMatch(
      /^---\ntype: lesson\nid: [0-9A-Z]{26}\ncourse: [0-9A-Z]{26}\ntitle: Introdução\n---\n/u,
    )
    const ids = idsOf(lesson)
    expect(ids.activities).toEqual([expect.stringMatching(/^q-/u), expect.stringMatching(/^c-/u)])
    expect(result.ids.map((change) => [change.path, change.where, change.reason])).toEqual([
      ['courses/heap/course.md', 'id', 'missing'],
      ['courses/heap/01-intro.md', 'activity 1 (line 13)', 'missing'],
      ['courses/heap/01-intro.md', 'activity 2 (line 19)', 'missing'],
      ['courses/heap/01-intro.md', 'id', 'missing'],
      ['courses/heap/01-intro.md', 'course', 'course'],
    ])
    expect(course.lessons.map((entry) => entry.lesson?.course)).toEqual([course.id, undefined])
    expect(course.pending.map((entry) => entry.target)).toEqual(['02-heap'])
  })

  it('creates a problem and keeps its files as they are', async () => {
    const fs = createMemoryVaultFS()
    const result = await imported(fs, problemPackage('P1'))
    expect(result.groups.map((group) => [group.kind, group.to, group.outcome])).toEqual([
      ['problem', 'problems/soma', 'created'],
    ])
    expect(await files(fs)).toEqual({
      'problems/soma/problem.md': problemMd('P1'),
      'problems/soma/tests.json': `${tests}\n`,
      'problems/soma/solutions/solucao.py': 'def soma(xs):\n    return sum(xs)\n',
    })
  })

  it('writes nothing for a package with any problem, and says what is wrong per file', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/a.md', 'mine\n')
    const bad = text([
      { path: 'courses/heap/course.md', text: courseMd() },
      { path: 'courses/heap/01-intro.md', text: lessonMd({ cards: ['```card\nfront: [\n```'] }) },
      { path: 'notes/fora.md', text: 'x' },
      { path: '.studydom/log/x.jsonl', text: 'x' },
      { path: 'courses/../notes/a.md', text: 'x' },
      { path: 'courses/heap/sub/x.md', text: 'x' },
      { path: 'courses/heap/x.txt', text: 'x' },
      { path: 'courses/heap/assets/a.png', text: 'x' },
      { path: 'courses/heap/a#b.md', text: lessonMd() },
      { path: 'problems/soma/tests.json', text: '{"v":1,"entry":"class","cases":[]}' },
      { path: 'problems/soma/solutions/s.py', text: '  ' },
      { path: 'problems/outro/solutions/s.rb', text: 'x' },
      { path: 'courses/c2/course.md', text: '---\ntype: course\ntitle: [\n---\n' },
      {
        path: 'courses/c3/course.md',
        text: '---\ntype: course\ntitle: T\n---\n- [[../fora]]\n- [[course]]\n',
      },
      {
        path: 'courses/c4/01.md',
        text: '---\ntitle: T\n---\n```card\nid: a\nfront: a\nback: b\n```\n',
      },
    ])
    const result = await expectUntouched(fs, () => importPackage(fs, bad))
    expect(result.status).toBe('invalid')
    if (result.status !== 'invalid') return
    expect(result.problems.map((problem) => [problem.path, problem.code, problem.where])).toEqual([
      ['problems/soma/solutions/s.py', 'empty', undefined],
      ['courses/heap/01-intro.md', 'content', 'activity 2 (card, line 19)'],
      ['notes/fora.md', 'path', undefined],
      ['.studydom/log/x.jsonl', 'path', undefined],
      ['courses/../notes/a.md', 'path', undefined],
      ['courses/heap/sub/x.md', 'type', undefined],
      ['courses/heap/x.txt', 'type', undefined],
      ['courses/heap/assets/a.png', 'type', undefined],
      ['courses/heap/a#b.md', 'path', undefined],
      ['problems/soma/tests.json', 'content', 'entry'],
      ['problems/outro/solutions/s.rb', 'type', undefined],
      ['courses/c2/course.md', 'content', 'frontmatter'],
      ['courses/c2/course.md', 'content', 'outline'],
      ['courses/c3/course.md', 'content', 'outline'],
      ['courses/c3/course.md', 'content', 'outline'],
      ['courses/c4/01.md', 'content', 'type'],
      ['problems/soma', 'content', undefined],
    ])
    expect(
      result.problems.every(
        (problem) => problem.line !== undefined || problem.path === 'problems/soma',
      ),
    ).toBe(true)
  })

  it('refuses lessons whose course is nowhere', async () => {
    const fs = createMemoryVaultFS()
    const orphan = text([{ path: 'courses/x/01-a.md', text: lessonMd({ course: 'NINGUEM' }) }])
    const result = await expectUntouched(fs, () => importPackage(fs, orphan))
    expect(result).toMatchObject({
      status: 'invalid',
      problems: [{ path: 'courses/x', code: 'course' }],
    })
    const noCourse = text([{ path: 'courses/x/01-a.md', text: lessonMd() }])
    expect(await importPackage(fs, noCourse)).toMatchObject({
      status: 'invalid',
      problems: [{ code: 'course' }],
    })
  })

  it('refuses a cut-off reply, and imports nothing of it', async () => {
    const fs = createMemoryVaultFS()
    const whole = formatBundle([
      { path: 'courses/heap/course.md', text: courseMd() },
      { path: 'courses/heap/01-intro.md', text: lessonMd() },
    ])
    const cut = whole.slice(0, whole.indexOf('## Atividades'))
    const result = await expectUntouched(fs, () => importPackage(fs, { kind: 'text', text: cut }))
    expect(result).toMatchObject({ status: 'invalid', problems: [{ code: 'truncated' }] })
  })

  it('reads zips within their limits and refuses bombs and unsafe paths', async () => {
    const fs = createMemoryVaultFS()
    const encode = (value: string) => new TextEncoder().encode(value)
    const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3)
    const zip = writeZip([
      {
        path: 'courses/heap/course.md',
        bytes: encode(courseMd().replaceAll('\n', '\r\n')),
        mtime: 0,
      },
      { path: 'courses/heap/01-intro.md', bytes: encode(`\uFEFF${lessonMd()}`), mtime: 0 },
      { path: 'courses/heap/assets/figura.png', bytes: png, mtime: 0 },
      { path: '__MACOSX/courses/._x', bytes: encode('x'), mtime: 0 },
      { path: 'courses/heap/.DS_Store', bytes: encode('x'), mtime: 0 },
      { path: 'courses/heap/._01-intro.md', bytes: encode('x'), mtime: 0 },
      { path: 'courses/heap/.localized', bytes: encode('x'), mtime: 0 },
    ])
    const result = await imported(fs, { kind: 'zip', bytes: zip })
    expect(result.notices).toHaveLength(4)
    const listed = await fs.list('', { recursive: true })
    expect(
      listed
        .filter((entry) => entry.kind === 'file')
        .map((entry) => entry.path)
        .sort(),
    ).toEqual([
      'courses/heap/01-intro.md',
      'courses/heap/assets/figura.png',
      'courses/heap/course.md',
    ])
    expect((await fs.readText('courses/heap/course.md')).text).not.toContain('\r')
    expect((await fs.readText('courses/heap/01-intro.md')).text.startsWith('---')).toBe(true)
    expect((await fs.readBytes('courses/heap/assets/figura.png')).bytes).toEqual(png)

    const other = createMemoryVaultFS()
    const bomb = buildZip([
      {
        name: 'courses/a/course.md',
        method: 8,
        stored: deflatedZeros(PACKAGE_LIMITS.maxTextBytes + 1),
        declaredSize: 10,
      },
    ])
    expect(
      await expectUntouched(other, () => importPackage(other, { kind: 'zip', bytes: bomb })),
    ).toMatchObject({
      status: 'invalid',
      problems: [{ code: 'format' }],
    })
    const big = buildZip([
      { name: 'courses/a/course.md', data: new Uint8Array(PACKAGE_LIMITS.maxTextBytes + 1) },
    ])
    expect(await importPackage(other, { kind: 'zip', bytes: big })).toMatchObject({
      problems: [{ code: 'size' }],
    })
    const traversal = buildZip([{ name: '../courses/a/course.md', data: encode('x') }])
    expect(await importPackage(other, { kind: 'zip', bytes: traversal })).toMatchObject({
      problems: [{ code: 'path' }],
    })
    expect(await importPackage(other, { kind: 'zip', bytes: encode('não é zip') })).toMatchObject({
      problems: [{ code: 'format' }],
    })
    const badImage = writeZip([
      { path: 'courses/heap/course.md', bytes: encode(courseMd()), mtime: 0 },
      { path: 'courses/heap/assets/x.jpg', bytes: encode('<script>'), mtime: 0 },
      { path: 'courses/heap/01-intro.md', bytes: Uint8Array.of(0xff, 0xfe), mtime: 0 },
    ])
    expect(await importPackage(other, { kind: 'zip', bytes: badImage })).toMatchObject({
      problems: [
        { path: 'courses/heap/01-intro.md', code: 'encoding' },
        { path: 'courses/heap/assets/x.jpg', code: 'content' },
      ],
    })
    expect(await files(other)).toEqual({})
  })

  it('applies the limits on count and size', async () => {
    const fs = createMemoryVaultFS()
    const small = { ...PACKAGE_LIMITS, maxFiles: 1, maxTotalBytes: 50, maxInputBytes: 400 }
    expect(await importPackage(fs, coursePackage(), small)).toMatchObject({
      problems: [{ code: 'size' }],
    })
    const two = text([
      { path: 'problems/a/problem.md', text: problemMd() },
      { path: 'problems/b/problem.md', text: problemMd() },
    ])
    expect(await importPackage(fs, two, { ...small, maxInputBytes: 10_000 })).toMatchObject({
      problems: [{ code: 'limit' }],
    })
    expect(
      await importPackage(fs, problemPackage(), { ...PACKAGE_LIMITS, maxTotalBytes: 50 }),
    ).toMatchObject({ problems: [{ code: 'limit' }] })
    expect(
      await importPackage(fs, problemPackage(), { ...PACKAGE_LIMITS, maxTextBytes: 50 }),
    ).toMatchObject({ problems: [{ path: 'problems/soma/tests.json', code: 'size' }] })
    const zip = writeZip([
      { path: 'problems/a/problem.md', bytes: new TextEncoder().encode(problemMd()), mtime: 0 },
      { path: 'problems/b/problem.md', bytes: new TextEncoder().encode(problemMd()), mtime: 0 },
    ])
    expect(
      await importPackage(fs, { kind: 'zip', bytes: zip }, { ...small, maxInputBytes: 100 }),
    ).toMatchObject({ problems: [{ code: 'size' }] })
    expect(
      await importPackage(fs, { kind: 'zip', bytes: zip }, { ...small, maxInputBytes: 10_000 }),
    ).toMatchObject({
      problems: [{ code: 'limit' }],
    })
    expect(
      await importPackage(
        fs,
        { kind: 'zip', bytes: zip },
        { ...PACKAGE_LIMITS, maxTotalBytes: 60 },
      ),
    ).toMatchObject({ problems: [{ code: 'limit' }] })
    expect(await importPackage(fs, { kind: 'zip', bytes: writeZip([]) })).toMatchObject({
      problems: [{ code: 'format', message: 'the package has no file' }],
    })
    expect(await files(fs)).toEqual({})
  })
})

describe('importPackage: never over what is there (C2)', () => {
  it('skips a package already imported, even one whose ids were assigned', async () => {
    const fs = createMemoryVaultFS()
    await imported(fs, coursePackage())
    await imported(fs, problemPackage())
    const before = await files(fs)
    const again = await expectUntouched(fs, () => imported(fs, coursePackage()))
    expect(again.groups.map((group) => [group.to, group.outcome])).toEqual([
      ['courses/heap', 'skipped'],
    ])
    expect(again.ids).toEqual([])
    const problem = await expectUntouched(fs, () => imported(fs, problemPackage()))
    expect(problem.groups.map((group) => [group.to, group.outcome])).toEqual([
      ['problems/soma', 'skipped'],
    ])
    expect(await files(fs)).toEqual(before)
  })

  it('puts a changed course beside the edited one and leaves the original exactly as it was', async () => {
    const fs = createMemoryVaultFS()
    await imported(fs, coursePackage(COURSE_ID))
    const edited = `${(await fs.readText('courses/heap/01-intro.md')).text}\nMinhas notas.\n`
    await fs.write('courses/heap/01-intro.md', edited)
    const before = await files(fs)
    const result = await imported(fs, coursePackage(COURSE_ID))
    expect(result.groups).toMatchObject([
      { kind: 'course', from: 'courses/heap', to: 'courses/heap 2', outcome: 'beside' },
    ])
    const after = await files(fs)
    for (const [path, content] of Object.entries(before)) expect(after[path]).toBe(content)
    const copy = await readCourse(fs, 'courses/heap 2')
    expect(copy.id).not.toBe(COURSE_ID)
    expect(copy.lessons[0]?.path).toBe('courses/heap 2/01-intro.md')
    expect(copy.lessons[0]?.lesson?.course).toBe(copy.id)
    const original = idsOf(before['courses/heap/01-intro.md'] ?? '')
    const placed = idsOf(after['courses/heap 2/01-intro.md'] ?? '')
    expect(placed.id).not.toBe(original.id)
    expect(placed.activities.filter((id) => original.activities.includes(id))).toEqual([])
    // The course's id was taken by the original; the rest had none and get new ones for this place.
    expect(result.ids.filter((change) => change.reason === 'taken')).toEqual([
      {
        path: 'courses/heap 2/course.md',
        where: 'id',
        from: COURSE_ID,
        to: copy.id,
        reason: 'taken',
      },
    ])
    // A third import goes to the next free number.
    const third = await imported(fs, coursePackage(COURSE_ID))
    expect(third.groups[0]?.to).toBe('courses/heap 3')
  })

  it('adds the lessons the same course lacks, and only those', async () => {
    const fs = createMemoryVaultFS()
    await imported(fs, coursePackage(COURSE_ID))
    const before = await files(fs)
    const more = text([
      { path: 'courses/heap/course.md', text: courseMd(COURSE_ID) },
      { path: 'courses/heap/01-intro.md', text: lessonMd() },
      { path: 'courses/heap/02-heap.md', text: lessonMd({ title: 'Heap binário' }) },
    ])
    const result = await imported(fs, more)
    expect(result.groups).toEqual([
      {
        kind: 'course',
        from: 'courses/heap',
        to: 'courses/heap',
        outcome: 'added',
        files: [
          { from: 'courses/heap/course.md', to: 'courses/heap/course.md', outcome: 'skipped' },
          { from: 'courses/heap/01-intro.md', to: 'courses/heap/01-intro.md', outcome: 'skipped' },
          { from: 'courses/heap/02-heap.md', to: 'courses/heap/02-heap.md', outcome: 'created' },
        ],
      },
    ])
    const after = await files(fs)
    for (const [path, content] of Object.entries(before)) expect(after[path]).toBe(content)
    expect((await readCourse(fs, 'courses/heap')).pending).toEqual([])
    expect(result.ids.every((change) => change.path === 'courses/heap/02-heap.md')).toBe(true)
  })

  it('takes a lesson-only package into its course, and a changed lesson beside the old one', async () => {
    const fs = createMemoryVaultFS()
    await imported(fs, coursePackage(COURSE_ID))
    await fs.rename('courses/heap', 'courses/Meu curso')
    const intro = (await fs.readText('courses/Meu curso/01-intro.md')).text
    const lessons = text([
      {
        path: 'courses/heap/02-heap.md',
        text: lessonMd({ course: COURSE_ID, title: 'Heap binário' }),
      },
      {
        path: 'courses/heap/01-intro.md',
        text: lessonMd({ course: COURSE_ID, title: 'Outra versão' }),
      },
    ])
    const check = await expectUntouched(fs, () => inspectPackage(fs, lessons))
    const result = await imported(fs, lessons)
    expect(check).toMatchObject({ status: 'ready', groups: result.groups })
    expect(result.groups).toEqual([
      {
        kind: 'lessons',
        from: 'courses/heap',
        to: 'courses/Meu curso',
        outcome: 'beside',
        files: [
          {
            from: 'courses/heap/02-heap.md',
            to: 'courses/Meu curso/02-heap.md',
            outcome: 'created',
          },
          {
            from: 'courses/heap/01-intro.md',
            to: 'courses/Meu curso/01-intro 2.md',
            outcome: 'beside',
          },
        ],
      },
    ])
    expect((await fs.readText('courses/Meu curso/01-intro.md')).text).toBe(intro)
    const again = await expectUntouched(fs, () => imported(fs, lessons))
    expect(again.groups[0]?.outcome).toBe('skipped')
  })

  it('takes lessons into the folder of the same name when its course has their id or none', async () => {
    const fs = createMemoryVaultFS()
    await imported(fs, coursePackage(COURSE_ID))
    const result = await imported(
      fs,
      text([{ path: 'courses/HEAP/02-heap.md', text: lessonMd({ title: 'Heap' }) }]),
    )
    expect(result.groups[0]).toMatchObject({ to: 'courses/heap', outcome: 'added' })
    expect(idsOf((await fs.readText('courses/heap/02-heap.md')).text).id).toBeDefined()
    expect((await readCourse(fs, 'courses/heap')).lessons[1]?.lesson?.course).toBe(COURSE_ID)
  })

  it('refuses lessons for a course id two folders share', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('courses/a/course.md', courseMd('DUP'))
    await fs.write('courses/b/course.md', courseMd('DUP'))
    const result = await importPackage(
      fs,
      text([{ path: 'courses/c/01.md', text: lessonMd({ course: 'DUP' }) }]),
    )
    expect(result).toMatchObject({ status: 'invalid', problems: [{ code: 'course' }] })
    const mixed = await importPackage(
      fs,
      text([
        { path: 'courses/c/01.md', text: lessonMd({ course: 'DUP' }) },
        { path: 'courses/c/02.md', text: lessonMd({ course: 'OUTRO' }) },
      ]),
    )
    expect(mixed).toMatchObject({ status: 'invalid', problems: [{ code: 'course' }] })
  })

  it('puts a different problem beside the existing one', async () => {
    const fs = createMemoryVaultFS()
    await imported(fs, problemPackage('P1'))
    await fs.write('problems/soma/solutions/minha.ts', 'export {}\n')
    const before = await files(fs)
    const changed = text([
      { path: 'problems/soma/problem.md', text: problemMd('P1') },
      { path: 'problems/soma/tests.json', text: tests.replace('3}', '4}') },
    ])
    const result = await imported(fs, changed)
    expect(result.groups.map((group) => [group.to, group.outcome])).toEqual([
      ['problems/soma 2', 'beside'],
    ])
    expect(result.ids).toMatchObject([
      { path: 'problems/soma 2/problem.md', from: 'P1', reason: 'taken' },
    ])
    const after = await files(fs)
    for (const [path, content] of Object.entries(before)) expect(after[path]).toBe(content)
  })

  it('places the package beside a file that took the folder name', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('problems/soma', 'um arquivo\n')
    const result = await imported(fs, problemPackage())
    expect(result.groups[0]?.to).toBe('problems/soma 2')
  })

  it('moves to the next number when another writer claims the folder while importing', async () => {
    const vault = createMemoryVaultFS()
    let raced = false
    const fs = withHooks(vault, {
      beforeWrite: async (path) => {
        if (!raced && path === 'courses/heap/course.md') {
          raced = true
          await vault.write('courses/heap/course.md', 'de outra aba\n')
        }
      },
    })
    const result = await imported(fs, coursePackage())
    expect(result.groups.map((group) => [group.to, group.outcome])).toEqual([
      ['courses/heap 2', 'beside'],
    ])
    expect((await vault.readText('courses/heap/course.md')).text).toBe('de outra aba\n')
    expect(Object.keys(await files(vault)).sort()).toEqual([
      'courses/heap 2/01-intro.md',
      'courses/heap 2/course.md',
      'courses/heap/course.md',
    ])
  })

  it('stops at a storage failure and reports what was written', async () => {
    const vault = createMemoryVaultFS()
    const fs = withHooks(vault, {
      beforeWrite: (path) => {
        if (path.endsWith('01-intro.md')) throw new VaultFsError('quota', path)
      },
    })
    const result = await imported(
      fs,
      text([
        ...[{ path: 'problems/soma/problem.md', text: problemMd() }],
        { path: 'courses/heap/course.md', text: courseMd() },
        { path: 'courses/heap/01-intro.md', text: lessonMd() },
      ]),
    )
    expect(result.failed).toMatchObject({ path: 'courses/heap/01-intro.md' })
    expect(result.groups.map((group) => [group.to, group.files.map((file) => file.to)])).toEqual([
      ['problems/soma', ['problems/soma/problem.md']],
      ['courses/heap', ['courses/heap/course.md']],
    ])
    expect(Object.keys(await files(vault)).sort()).toEqual([
      'courses/heap/course.md',
      'problems/soma/problem.md',
    ])
  })

  it('leaves a file that appeared meanwhile alone', async () => {
    const vault = createMemoryVaultFS()
    const fs = withHooks(vault, {
      beforeWrite: async (path) => {
        if (path === 'courses/heap/01-intro.md') await vault.write(path, 'de outra aba\n')
      },
    })
    const result = await imported(fs, coursePackage())
    expect(result.failed?.path).toBe('courses/heap/01-intro.md')
    expect((await vault.readText('courses/heap/01-intro.md')).text).toBe('de outra aba\n')
  })
})

describe('importPackage: ids', () => {
  it('replaces ids repeated inside the package and inside a lesson', async () => {
    const fs = createMemoryVaultFS()
    const card = '```card\nid: c-same\nfront: a\nback: b\n```'
    const result = await imported(
      fs,
      text([
        { path: 'courses/heap/course.md', text: courseMd('SAME') },
        {
          path: 'courses/heap/01-intro.md',
          text: lessonMd({ id: 'SAME', cards: [card, '', card] }),
        },
        { path: 'courses/heap/02-heap.md', text: lessonMd({ id: 'L2', cards: [card] }) },
      ]),
    )
    expect(
      result.ids.map((change) => [change.path, change.where, change.from, change.reason]),
    ).toEqual([
      ['courses/heap/01-intro.md', 'activity 1 (line 14)', undefined, 'missing'],
      ['courses/heap/01-intro.md', 'activity 3 (line 26)', 'c-same', 'repeated'],
      ['courses/heap/01-intro.md', 'id', 'SAME', 'repeated'],
      ['courses/heap/01-intro.md', 'course', undefined, 'course'],
      ['courses/heap/02-heap.md', 'activity 1 (line 14)', undefined, 'missing'],
      ['courses/heap/02-heap.md', 'activity 2 (line 20)', 'c-same', 'repeated'],
      ['courses/heap/02-heap.md', 'course', undefined, 'course'],
    ])
    const written = await files(fs)
    const all = Object.values(written).flatMap((value) => {
      const ids = idsOf(value)
      return [ids.id, ...ids.activities]
    })
    expect(new Set(all).size).toBe(all.length)
    expect(idsOf(written['courses/heap/01-intro.md'] ?? '').activities[1]).toBe('c-same')
  })

  it('rewrites an unusable id in place and keeps the rest of the block', async () => {
    const fs = createMemoryVaultFS()
    const card = '```card\nid: "não serve"   # comentário\nfront: a\nback: b\nextra: x\n```'
    const empty = '```card\nid:\nfront: c\nback: d\n```'
    await imported(
      fs,
      text([
        { path: 'courses/heap/course.md', text: courseMd() },
        { path: 'courses/heap/01-intro.md', text: lessonMd({ cards: [card, '', empty] }) },
      ]),
    )
    const lesson = (await fs.readText('courses/heap/01-intro.md')).text
    expect(lesson).toMatch(
      /```card\nid: "c-[0-9A-Z]{26}" {3}# comentário\nfront: a\nback: b\nextra: x\n```/u,
    )
    expect(lesson).toMatch(/```card\nid: "c-[0-9A-Z]{26}"\nfront: c\nback: d\n```/u)
  })

  it('refuses ids it cannot write without rewriting the block', async () => {
    const fs = createMemoryVaultFS()
    const flow = '```card\n{ front: a, back: b }\n```'
    const result = await expectUntouched(fs, () =>
      importPackage(
        fs,
        text([
          { path: 'courses/heap/course.md', text: courseMd() },
          { path: 'courses/heap/01-intro.md', text: lessonMd({ cards: [flow] }) },
        ]),
      ),
    )
    expect(result).toMatchObject({
      status: 'invalid',
      problems: [{ path: 'courses/heap', code: 'content' }],
    })
    const indented = '  ```card\n  front: a\n  back: b\n  ```'
    expect(
      await importPackage(
        fs,
        text([
          { path: 'courses/heap/course.md', text: courseMd() },
          { path: 'courses/heap/01-intro.md', text: lessonMd({ cards: [indented] }) },
        ]),
      ),
    ).toMatchObject({ status: 'invalid' })
  })

  it('says what importing would do without writing', async () => {
    const fs = createMemoryVaultFS()
    const result = await expectUntouched(fs, () => inspectPackage(fs, coursePackage()))
    expect(result).toMatchObject({
      status: 'ready',
      groups: [{ to: 'courses/heap', outcome: 'created' }],
    })
    expect(await inspectPackage(fs, { kind: 'text', text: 'nada' })).toMatchObject({
      status: 'invalid',
    })
  })
})

describe('the text form, end to end', () => {
  it('imports a reply wrapped in a chat preamble and a code fence', async () => {
    const fs = createMemoryVaultFS()
    const reply = `Claro! Segue o pacote.\n\n\`\`\`\n${bundleSeparator('problems/soma/problem.md')}\n${problemMd()}\n${BUNDLE_END}\n\`\`\`\n`
    const result = await imported(fs, { kind: 'text', text: reply })
    expect(result.notices.map((notice) => notice.message)).toEqual([
      '1 line(s) before the first file were ignored',
    ])
    expect(Object.keys(await files(fs))).toEqual(['problems/soma/problem.md'])
  })
})
