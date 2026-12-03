import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  dailyNotePath,
  localDate,
  readEvents,
  readNote,
  readRoadmapCategories,
  whenIdle,
  type VaultIndexHandle,
} from '@/vault'
import { readBlog } from '@/vault/blog'
import { readProfile, writeProfile } from '@/vault/profile/identity'
import { SAMPLE_DEVICE } from './history'
import { WELCOME_NOTE } from './notes'
import { describeReport, seedSampleContent } from './seed'

const NOW = new Date(2026, 11, 3, 15, 30)
const TODAY = '2026-12-03'

const open: VaultIndexHandle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

async function emptyVault(): Promise<{ fs: VaultFS; vaultId: string }> {
  const memory = createMemoryPlatform()
  const fs = await memory.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  const vault = await createVault(fs)
  return { fs, vaultId: vault.info.vaultId }
}

async function indexOf(fs: VaultFS, vaultId: string): Promise<VaultIndexHandle> {
  const index = createIndex(fs, vaultId, createMemoryIndexCache(), {
    settleMs: 0,
    maxSettleMs: 0,
    saveDelayMs: 0,
    retryDelayMs: 5,
    progressIntervalMs: 0,
  })
  open.push(index)
  await whenIdle(index)
  return index
}

/** Every file and its bytes, to compare two states of the vault. */
async function snapshot(fs: VaultFS): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind !== 'file') continue
    const { bytes } = await fs.readBytes(entry.path)
    files.set(entry.path, Array.from(bytes).join(','))
  }
  return files
}

describe('the example content', () => {
  it('is read by the app as written: no broken course, track, pack, problem or event', async () => {
    const { fs, vaultId } = await emptyVault()
    const report = await seedSampleContent(fs, NOW)
    expect(report.added).toMatchObject({
      notas: 13,
      diarias: 4,
      desenhos: 2,
      problemas: 8,
      cursos: 3,
      trilhas: 4,
      pacotes: 7,
      posts: 3,
    })
    expect(report.profile).toBe(true)
    expect(report.events).toBeGreaterThan(300)
    expect(describeReport(report)).toMatch(/^Conteúdo de exemplo carregado: 13 notas, /u)

    const log = await readEvents(fs)
    expect(log.skipped).toEqual([])
    expect(log.events.length).toBe(report.events)
    expect(log.events.every((event) => event.device === SAMPLE_DEVICE)).toBe(true)
    expect(log.events.every((event) => event.at <= NOW.toISOString())).toBe(true)

    const index = await indexOf(fs, vaultId)
    const notes = await index.notes()
    expect(notes.filter((note) => note.issue !== undefined)).toEqual([])

    const problems = await index.problems()
    expect(problems).toHaveLength(8)
    expect(problems.flatMap((problem) => problem.issues)).toEqual([])
    expect(new Set(problems.map((problem) => problem.difficulty))).toEqual(
      new Set(['easy', 'medium', 'hard']),
    )
    expect(problems.filter((problem) => problem.status === 'solved').length).toBeGreaterThan(3)

    const courses = await index.courses()
    expect(courses).toHaveLength(3)
    expect(courses.flatMap((course) => course.issues)).toEqual([])
    expect(courses.flatMap((course) => course.lessons.flatMap((lesson) => lesson.issues))).toEqual(
      [],
    )
    expect(courses.map((course) => [course.title, course.done, course.total]).sort()).toEqual([
      ['Estruturas de dados', 1, 5],
      ['Git e GitHub', 4, 4],
      ['Python do zero', 3, 6],
    ])

    const tracks = await index.tracks()
    expect(tracks).toHaveLength(4)
    expect(tracks.flatMap((track) => track.issues)).toEqual([])
    expect(tracks.every((track) => track.format === 'roadmap')).toBe(true)
    // Grouped in the list: every roadmap has a category, and the list has their order.
    expect(tracks.map((track) => track.category).sort()).toEqual([
      'Carreira',
      'Fundamentos',
      'Linguagens',
      'Linguagens',
    ])
    expect((await readRoadmapCategories(fs)).names).toEqual([
      'Linguagens',
      'Fundamentos',
      'Carreira',
      'Ferramentas',
    ])
    // Every roadmap has a spine and topics; the big one has subtopics, both sides and hand marks.
    for (const track of tracks) {
      expect(track.nodes.filter((node) => node.kind === 'main').length).toBeGreaterThan(2)
      expect(track.nodes.some((node) => node.kind === 'topic')).toBe(true)
      expect(track.roadmap.done).toBeGreaterThan(0)
      expect(track.roadmap.done).toBeLessThan(track.roadmap.total)
    }
    const python = tracks.find((track) => track.title === 'Python')
    expect(python?.nodes.filter((node) => node.kind === 'main')).toHaveLength(9)
    expect(
      python?.nodes.filter((node) => node.source === 'mark').map((node) => node.status),
    ).toEqual(expect.arrayContaining(['done', 'doing', 'skip']))
    expect(python?.nodes.filter((node) => node.source === 'mark')).toHaveLength(8)
    const items = tracks.flatMap((track) => track.items)
    expect(items.filter((item) => item.kind === 'unresolved')).toEqual([])
    expect(new Set(items.map((item) => item.kind))).toEqual(
      new Set(['note', 'lesson', 'problem', 'course']),
    )
    expect(tracks.every((track) => track.done > 0 && track.done < track.total)).toBe(true)

    const library = await index.decks(NOW.toISOString())
    const decks = library.decks
    expect(decks).toHaveLength(7)
    expect(decks.flatMap((deck) => deck.issues)).toEqual([])
    expect(decks.every((deck) => deck.broken === 0)).toBe(true)
    expect(new Set(decks.map((deck) => deck.categories[0]))).toEqual(
      new Set(['Programação', 'Idiomas', 'Conhecimentos gerais']),
    )

    const queue = await index.reviewQueue(NOW.toISOString())
    expect(queue.broken).toEqual([])
    expect(queue.duplicates).toEqual([])
    expect(queue.skipped).toEqual([])
    const dueDays = queue.due.map((item) => localDate(new Date(item.memory?.due ?? NOW)))
    expect(dueDays.some((day) => day < TODAY)).toBe(true)
    expect(dueDays.some((day) => day === TODAY)).toBe(true)
    expect(queue.counts.fresh).toBeGreaterThan(0)
    expect(queue.forecast.slice(1).some((day) => day.due > 0)).toBe(true)

    const tasks = await index.tasks()
    const dues = tasks.flatMap((task) => (task.due === undefined ? [] : [task.due]))
    expect(dues.some((due) => due < TODAY)).toBe(true)
    expect(dues).toContain(TODAY)
    expect(dues.some((due) => due > TODAY)).toBe(true)
    expect(tasks.some((task) => task.priority === 'high')).toBe(true)

    const activity = await index.activity(NOW.toISOString())
    expect(activity.totals.today.focusMinutes).toBeGreaterThan(0)
    expect(activity.streak.current).toBeGreaterThanOrEqual(14)

    const profile = await index.profile(NOW.toISOString())
    expect(profile.level.level).toBeGreaterThan(5)
    const unlocked = profile.badges.filter((badge) => badge.tier !== null).map((badge) => badge.id)
    expect(unlocked).toEqual(
      expect.arrayContaining(['sequencia', 'revisoes', 'cursos', 'problemas-dificeis', 'blog']),
    )

    const blog = await readBlog(fs)
    expect(blog.posts.map((post) => post.draft).sort()).toEqual([false, false, true])
    const identity = await readProfile(fs)
    expect(identity.name).toBe('Lia Andrade')
    expect(identity.bio).not.toBe('')
    const daily = await readNote(fs, dailyNotePath(NOW))
    expect(daily.body).toContain('# Diário')
  })

  it('writes nothing the second time, and never touches what was already there', async () => {
    const { fs } = await emptyVault()
    await fs.write(WELCOME_NOTE.replace('Comece aqui', 'Minha nota'), 'minha\n')
    await fs.write('problems/Soma de dois/problem.md', '---\ntype: problem\nid: meu\n---\nMeu.\n')
    await writeProfile(fs, { name: 'Dona do vault' })
    const first = await seedSampleContent(fs, NOW)
    expect(first.added.problemas).toBe(7)
    expect(first.kept).toBe(1)
    expect((await fs.readText('problems/Soma de dois/problem.md')).text).toContain('id: meu')
    expect(await readProfile(fs)).toMatchObject({ name: 'Dona do vault' })
    const log = await readEvents(fs)
    // The history leaves out the problem that is not this content's own.
    expect(log.events.some((event) => event.type === 'attempt' && event.problem === 'meu')).toBe(
      false,
    )

    const before = await snapshot(fs)
    const later = new Date(NOW.getTime() + 40 * 86_400_000)
    const second = await seedSampleContent(fs, later)
    expect(second).toMatchObject({ added: {}, events: 0, profile: false })
    expect(describeReport(second)).toBe(
      'O conteúdo de exemplo já estava no vault; nada foi alterado.',
    )
    expect(await snapshot(fs)).toEqual(before)
  })
})
