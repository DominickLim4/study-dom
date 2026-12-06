import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { extractActivities } from '@/vault/lazy'
import { splitFrontmatter } from '@/vault'
import { lessonFront, saveLesson } from './lessons'

const PATH = 'problems/two-sum/problem.md'
const TEXT = '---\ntype: problem\nid: P1\ntitle: Two Sum\n---\nEnunciado.\n'
const LESSON = { front: 'O que não esquecer?', back: 'O caso vazio.' }

async function setup(flushes = true, text: string | null = TEXT) {
  const fs = createMemoryVaultFS()
  if (text !== null) await fs.write(PATH, text)
  const flushed: string[] = []
  const deps = {
    fs,
    flushPending: (path: string) => {
      flushed.push(path)
      return Promise.resolve(flushes)
    },
    now: () => new Date(Date.UTC(2026, 11, 6, 12)),
  }
  return { fs, flushed, deps }
}

const cardsIn = async (fs: VaultFS) =>
  extractActivities(splitFrontmatter((await fs.readText(PATH)).text).body).filter(
    (block) => block.kind === 'card',
  )

describe('saveLesson', () => {
  it('saves what the editor holds first, then adds the card', async () => {
    const { fs, flushed, deps } = await setup()
    const outcome = await saveLesson(deps, PATH, LESSON)
    expect(outcome.kind).toBe('saved')
    expect(flushed).toEqual([PATH])
    expect(await cardsIn(fs)).toHaveLength(1)
  })

  it('writes nothing while the editor holds text it could not save', async () => {
    const { fs, deps } = await setup(false)
    expect(await saveLesson(deps, PATH, LESSON)).toEqual({ kind: 'unsaved' })
    expect((await fs.readText(PATH)).text).toBe(TEXT)
  })

  it('reports a missing problem.md', async () => {
    const { deps } = await setup(true, null)
    expect(await saveLesson(deps, PATH, LESSON)).toEqual({ kind: 'missing' })
  })

  it('reports an empty side without writing', async () => {
    const { fs, deps } = await setup()
    expect(await saveLesson(deps, PATH, { front: 'Pergunta', back: ' ' })).toEqual({
      kind: 'empty',
    })
    expect((await fs.readText(PATH)).text).toBe(TEXT)
  })

  it('reports a file where the card would not be read back', async () => {
    const { deps } = await setup(true, `${TEXT}\`\`\`py\nx = 1\n`)
    expect(await saveLesson(deps, PATH, LESSON)).toEqual({ kind: 'blocked' })
  })

  it('reports a storage failure', async () => {
    const { fs, deps } = await setup()
    const failing: VaultFS = {
      ...fs,
      list: (...args) => fs.list(...args),
      stat: (...args) => fs.stat(...args),
      readText: (...args) => fs.readText(...args),
      readBytes: (...args) => fs.readBytes(...args),
      rename: (...args) => fs.rename(...args),
      remove: (...args) => fs.remove(...args),
      watch: (...args) => fs.watch(...args),
      write: () => Promise.reject(new VaultFsError('quota', PATH)),
    }
    expect(await saveLesson({ ...deps, fs: failing }, PATH, LESSON)).toEqual({ kind: 'error' })
  })
})

describe('lessonFront', () => {
  it('asks about the problem by its title', () => {
    expect(lessonFront('Two Sum')).toBe('O que não posso esquecer em “Two Sum”?')
  })
})
