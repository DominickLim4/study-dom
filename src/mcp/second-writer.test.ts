import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { SecondWriterRefusal, secondWriter } from './second-writer'

// The MCP server is a second writer beside the app: it reads, and only creates files in tracks/
// and courses/, except for linking a lesson in a course's course.md over the version it read.
// Whatever the code above it asks, the vault it gets refuses anything else.

async function seeded() {
  const base = createMemoryVaultFS()
  await base.write('.studydom/vault.json', '{}')
  await base.write('notes/a.md', 'a')
  await base.write('courses/Python/course.md', 'curso')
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

  it('rewrites only a course.md, and only over the version it read', async () => {
    const { base, fs } = await seeded()
    const { stat } = await fs.readText('courses/Python/course.md')
    await fs.write('courses/Python/course.md', 'curso + aula', { ifUnchanged: stat })
    expect((await base.readText('courses/Python/course.md')).text).toBe('curso + aula')
  })

  it.each([
    ['an unconditional write', 'tracks/Git.md', undefined],
    ['an unconditional new file', 'tracks/Novo.md', undefined],
    ['a rewrite of a roadmap', 'tracks/Git.md', { size: 6, mtime: 1 }],
    ['a rewrite of a lesson', 'courses/Python/01-intro.md', { size: 1, mtime: 1 }],
    ['a note', 'notes/b.md', null],
    ['the vault data', '.studydom/log/x/2026-12.jsonl', null],
    ['the settings', '.studydom/settings.json', null],
    ['a file at the top of courses/', 'courses/solto.md', null],
    ['a file at the root', 'solto.md', null],
  ] as const)('refuses %s', async (_case, path, ifUnchanged) => {
    const { base, fs } = await seeded()
    const before = await base.list('', { recursive: true })
    await expect(
      fs.write(path, 'x', ifUnchanged === undefined ? {} : { ifUnchanged }),
    ).rejects.toBeInstanceOf(SecondWriterRefusal)
    expect(await base.list('', { recursive: true })).toEqual(before)
  })

  it('never renames or removes', async () => {
    const { base, fs } = await seeded()
    await expect(fs.rename('notes/a.md', 'notes/b.md')).rejects.toBeInstanceOf(SecondWriterRefusal)
    await expect(fs.remove('notes/a.md')).rejects.toBeInstanceOf(SecondWriterRefusal)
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
