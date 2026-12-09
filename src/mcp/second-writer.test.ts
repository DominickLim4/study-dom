import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { SecondWriterRefusal, secondWriter } from './second-writer'

// The MCP server is a second writer beside the app (docs/architecture.md, "Servidor MCP"). It
// creates files only in tracks/ and in a course folder; it writes over a course.md, a lesson file
// right in a course folder and a roadmap, always over the version it read; before that it keeps the
// version it replaces in the trash (new files under .studydom/trash/<id>/), and it moves a course's
// lesson into the trash the way the app does. Whatever the code above it asks, the vault it gets
// refuses anything else.

const ID = '01JF0000000000000000000000'
const NEW_ID = '01JF0000000000000000000001'
const STAT = { size: 1, mtime: 1 }

async function seeded() {
  const base = createMemoryVaultFS()
  await base.write('.studydom/vault.json', '{}')
  await base.write('notes/a.md', 'a')
  await base.write('courses/Python/course.md', 'curso')
  await base.write('courses/Python/01-intro.md', 'aula')
  await base.write('courses/Python/assets/a.png', 'png')
  await base.write('courses/Python/sub/a.md', 'a')
  await base.write('courses/Python/a.txt', 'a')
  await base.write('courses/solto.md', 's')
  await base.write('.studydom/settings.json', '{}')
  await base.write('.studydom/log/x/2026-12.jsonl', '')
  await base.write(`.studydom/trash/${ID}/manifest.json`, '{}')
  await base.write('tracks/Git.md', 'trilha')
  return { base, fs: secondWriter(base) }
}

describe('secondWriter', () => {
  it('reads anything the vault holds', async () => {
    const { fs } = await seeded()
    expect((await fs.readText('notes/a.md')).text).toBe('a')
    expect(await fs.stat('tracks/Git.md')).not.toBeNull()
    expect((await fs.list('', { recursive: true })).length).toBeGreaterThan(3)
  })

  it('creates new files in tracks/ and in a course folder', async () => {
    const { base, fs } = await seeded()
    await fs.write('tracks/Rust.md', 'novo', { ifUnchanged: null })
    await fs.write('courses/Rust/course.md', 'novo', { ifUnchanged: null })
    await fs.write('courses/Rust/01-intro.md', 'novo', { ifUnchanged: null })
    expect((await base.readText('courses/Rust/01-intro.md')).text).toBe('novo')
  })

  it.each(['courses/Python/course.md', 'courses/Python/01-intro.md', 'tracks/Git.md'])(
    'writes over %s, only over the version it read',
    async (path) => {
      const { base, fs } = await seeded()
      const { stat } = await fs.readText(path)
      await fs.write(path, 'novo', { ifUnchanged: stat })
      expect((await base.readText(path)).text).toBe('novo')
      await expect(fs.write(path, 'outro', { ifUnchanged: stat })).rejects.toMatchObject({
        code: 'changed',
      })
      expect((await base.readText(path)).text).toBe('novo')
    },
  )

  it('keeps a previous version in the trash: new files of one item, and its manifest', async () => {
    const { base, fs } = await seeded()
    await fs.write(`.studydom/trash/${NEW_ID}/files/courses/Python/01-intro.md`, 'antes', {
      ifUnchanged: null,
    })
    await fs.write(`.studydom/trash/${NEW_ID}/files/courses/Python/course.md`, 'antes', {
      ifUnchanged: null,
    })
    await fs.write(`.studydom/trash/${NEW_ID}/files/tracks/Git.md`, 'antes', { ifUnchanged: null })
    await fs.write(`.studydom/trash/${NEW_ID}/manifest.json`, '{}', { ifUnchanged: null })
    expect((await base.readText(`.studydom/trash/${NEW_ID}/files/tracks/Git.md`)).text).toBe(
      'antes',
    )
  })

  it("moves a course's lesson into the trash under its own path, as the app does", async () => {
    const { base, fs } = await seeded()
    await fs.rename(
      'courses/Python/01-intro.md',
      `.studydom/trash/${ID}/files/courses/Python/01-intro.md`,
    )
    expect(await base.stat('courses/Python/01-intro.md')).toBeNull()
  })

  it.each([
    ['an unconditional write', 'tracks/Git.md', undefined],
    ['an unconditional new file', 'tracks/Novo.md', undefined],
    ['an unconditional lesson', 'courses/Python/01-intro.md', undefined],
    ['a note', 'notes/b.md', null],
    ['a rewrite of a note', 'notes/a.md', STAT],
    ['a rewrite of a course image', 'courses/Python/assets/a.png', STAT],
    ['a rewrite deeper in a course', 'courses/Python/sub/a.md', STAT],
    ['a rewrite of a text file in a course', 'courses/Python/a.txt', STAT],
    ['a rewrite at the top of courses/', 'courses/solto.md', STAT],
    ['the vault data', '.studydom/log/x/2026-12.jsonl', null],
    ['a rewrite of the log', '.studydom/log/x/2026-12.jsonl', STAT],
    ['the settings', '.studydom/settings.json', null],
    ['a rewrite of the settings', '.studydom/settings.json', STAT],
    ['a rewrite of vault.json', '.studydom/vault.json', STAT],
    ['a file at the top of courses/', 'courses/solto.md', null],
    ['a file at the root', 'solto.md', null],
    ['a trash item that is not an id', '.studydom/trash/x/files/tracks/Git.md', null],
    ['a copy of a note in the trash', `.studydom/trash/${ID}/files/notes/a.md`, null],
    ['a copy of the log in the trash', `.studydom/trash/${ID}/files/.studydom/vault.json`, null],
    ['another file in a trash item', `.studydom/trash/${ID}/other.json`, null],
    ['a rewrite in the trash', `.studydom/trash/${ID}/manifest.json`, STAT],
    ['an unconditional trash copy', `.studydom/trash/${ID}/files/tracks/Git.md`, undefined],
  ] as const)('refuses %s', async (_case, path, ifUnchanged) => {
    const { base, fs } = await seeded()
    const before = await base.list('', { recursive: true })
    await expect(
      fs.write(path, 'x', ifUnchanged === undefined ? {} : { ifUnchanged }),
    ).rejects.toBeInstanceOf(SecondWriterRefusal)
    expect(await base.list('', { recursive: true })).toEqual(before)
  })

  it.each([
    ['a note', 'notes/a.md', 'notes/b.md'],
    ['a note into the trash', 'notes/a.md', `.studydom/trash/${ID}/files/notes/a.md`],
    ['a lesson elsewhere', 'courses/Python/01-intro.md', 'courses/Python/02-intro.md'],
    ['a lesson out of the course', 'courses/Python/01-intro.md', 'notes/01-intro.md'],
    [
      'a lesson to another path in the trash',
      'courses/Python/01-intro.md',
      `.studydom/trash/${ID}/files/courses/Outro/01-intro.md`,
    ],
    [
      'course.md into the trash',
      'courses/Python/course.md',
      `.studydom/trash/${ID}/files/courses/Python/course.md`,
    ],
    ['a course folder', 'courses/Python', 'courses/Python 2'],
    [
      'a course folder into the trash',
      'courses/Python',
      `.studydom/trash/${ID}/files/courses/Python`,
    ],
    ['a roadmap', 'tracks/Git.md', `.studydom/trash/${ID}/files/tracks/Git.md`],
    [
      'out of the trash',
      `.studydom/trash/${ID}/files/courses/Python/01-intro.md`,
      'courses/Python/01-intro.md',
    ],
  ] as const)('never moves %s', async (_case, from, to) => {
    const { base, fs } = await seeded()
    const before = await base.list('', { recursive: true })
    await expect(fs.rename(from, to)).rejects.toBeInstanceOf(SecondWriterRefusal)
    expect(await base.list('', { recursive: true })).toEqual(before)
  })

  it('never removes anything, the trash included', async () => {
    const { base, fs } = await seeded()
    for (const path of ['notes/a.md', 'courses/Python/01-intro.md', '.studydom/trash', '']) {
      await expect(fs.remove(path)).rejects.toBeInstanceOf(SecondWriterRefusal)
    }
    expect((await base.readText('notes/a.md')).text).toBe('a')
  })

  it('does not watch the folder', async () => {
    const { fs } = await seeded()
    let calls = 0
    const stop = fs.watch(() => {
      calls++
    })
    await fs.write('tracks/Outro.md', 'x', { ifUnchanged: null })
    stop()
    expect(calls).toBe(0)
  })
})
