import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { extractActivities } from './activities'
import { createIndex, whenIdle } from './indexer/core'
import { createMemoryIndexCache } from './indexer/memory-cache'
import type { VaultIndexHandle } from './indexer/types'
import { splitFrontmatter } from './notes'
import { ProblemLessonError, addProblemLesson, withLessonCard } from './problem-lessons'
import { expectUntouched, withHooks } from './testing/fs-helpers'

const NOW = new Date(Date.UTC(2026, 11, 6, 15, 0))
const PATH = 'problems/two-sum/problem.md'
const FRONT =
  '---\ntype: problem\nid: 01JF0000000000000000000P01\ntitle: Two Sum\npatterns: [hash map]\n---\n'
const LESSON = {
  front: 'O que não esquecer em "Two Sum"?',
  back: 'Guardar o índice antes de olhar o par.',
}

const block = (id: string, front = 'F', back = 'V') =>
  `\`\`\`card\nid: ${id}\nfront: ${front}\nback: ${back}\n\`\`\`\n`

function cards(text: string) {
  return extractActivities(splitFrontmatter(text).body).flatMap((item) =>
    item.activity?.kind === 'card' ? [item.activity] : [],
  )
}

async function seed(text: string): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(PATH, text)
  return fs
}

describe('withLessonCard', () => {
  it('adds a "## Lições" heading at the end when the body has none', () => {
    const text = `${FRONT}# Two Sum\n\nDado um vetor…\n`
    expect(withLessonCard(text, block('c-1'))).toBe(`${text}\n## Lições\n\n${block('c-1')}`)
  })

  it('ends an unterminated last line before adding', () => {
    const text = `${FRONT}Enunciado sem quebra no fim`
    expect(withLessonCard(text, block('c-1'))).toBe(`${text}\n\n## Lições\n\n${block('c-1')}`)
  })

  it('adds the heading to an empty body', () => {
    expect(withLessonCard(FRONT, block('c-1'))).toBe(`${FRONT}## Lições\n\n${block('c-1')}`)
    expect(withLessonCard('', block('c-1'))).toBe(`## Lições\n\n${block('c-1')}`)
  })

  it('puts the card after the last lesson of an existing section at the end', () => {
    const text = `${FRONT}Enunciado.\n\n## Lições\n\n${block('c-1')}\n\n`
    expect(withLessonCard(text, block('c-2'))).toBe(
      `${FRONT}Enunciado.\n\n## Lições\n\n${block('c-1')}\n${block('c-2')}\n\n`,
    )
  })

  it('puts the card at the end of the section when another section follows it', () => {
    const text = `${FRONT}Enunciado.\n\n## Lições\n\n${block('c-1')}\n## Notas\n\nTexto.\n`
    expect(withLessonCard(text, block('c-2'))).toBe(
      `${FRONT}Enunciado.\n\n## Lições\n\n${block('c-1')}\n${block('c-2')}\n## Notas\n\nTexto.\n`,
    )
  })

  it('keeps deeper headings inside the section', () => {
    const text = `## Lições\n\n### Antigas\n\nTexto.\n## Depois\n`
    expect(withLessonCard(text, block('c-2'))).toBe(
      `## Lições\n\n### Antigas\n\nTexto.\n\n${block('c-2')}\n## Depois\n`,
    )
  })

  it('finds the heading without case and with closing hashes', () => {
    const text = `  ## lições ##\nTexto.\n`
    expect(withLessonCard(text, block('c-1'))).toBe(`  ## lições ##\nTexto.\n\n${block('c-1')}`)
  })

  it('does not take a "## Lições" inside a code block for the heading', () => {
    const text = `\`\`\`md\n## Lições\n\`\`\`\n`
    expect(withLessonCard(text, block('c-1'))).toBe(`${text}\n## Lições\n\n${block('c-1')}`)
  })

  it('does not take a "# Lições" of another level for the heading', () => {
    const text = `# Lições\n`
    expect(withLessonCard(text, block('c-1'))).toBe(`${text}\n## Lições\n\n${block('c-1')}`)
  })

  it('writes the line breaks the file uses', () => {
    const text = '---\r\ntype: problem\r\n---\r\nEnunciado.\r\n'
    expect(withLessonCard(text, block('c-1'))).toBe(
      `${text}\r\n## Lições\r\n\r\n${block('c-1').replaceAll('\n', '\r\n')}`,
    )
  })
})

describe('addProblemLesson', () => {
  it('appends a card with a new id and keeps every byte before it', async () => {
    const text = `${FRONT}# Two Sum\n\nDado um vetor…\n`
    const fs = await seed(text)
    const result = await addProblemLesson(fs, PATH, LESSON, NOW)
    expect(result.kind).toBe('saved')
    if (result.kind !== 'saved') return
    expect(result.id).toMatch(/^c-[0-9A-HJKMNP-TV-Z]{26}$/u)
    const written = (await fs.readText(PATH)).text
    expect(written).toBe(result.text)
    expect(written.startsWith(text)).toBe(true)
    expect(cards(written)).toEqual([{ kind: 'card', id: result.id, ...LESSON }])
  })

  it('gives each lesson its own id', async () => {
    const fs = await seed(FRONT)
    const first = await addProblemLesson(fs, PATH, LESSON, NOW)
    const second = await addProblemLesson(fs, PATH, { front: 'Outra?', back: 'Outra.' }, NOW)
    if (first.kind !== 'saved' || second.kind !== 'saved') throw new Error('not saved')
    expect(first.id).not.toBe(second.id)
    const written = (await fs.readText(PATH)).text
    expect(cards(written).map((card) => card.id)).toEqual([first.id, second.id])
    expect(written.match(/## Lições/gu)).toHaveLength(1)
  })

  it('keeps lessons written on several lines', async () => {
    const fs = await seed(FRONT)
    const lesson = { front: 'Por quê?\nPense no caso vazio.', back: 'Linha 1\n\nLinha 3: "aspas"' }
    const result = await addProblemLesson(fs, PATH, lesson, NOW)
    if (result.kind !== 'saved') throw new Error('not saved')
    expect(cards(result.text)).toEqual([{ kind: 'card', id: result.id, ...lesson }])
  })

  it('applies the change again to a file that changed between reading and writing', async () => {
    const base = createMemoryVaultFS()
    await base.write(PATH, `${FRONT}Enunciado.\n`)
    let changed = false
    const fs = withHooks(base, {
      beforeWrite: async (path, opts) => {
        if (changed || path !== PATH || opts?.ifUnchanged === undefined) return
        changed = true
        await base.write(PATH, `${FRONT}Enunciado editado no outro lugar.\n`)
      },
    })
    const result = await addProblemLesson(fs, PATH, LESSON, NOW)
    expect(result.kind).toBe('saved')
    const written = (await base.readText(PATH)).text
    expect(written.startsWith(`${FRONT}Enunciado editado no outro lugar.\n`)).toBe(true)
    expect(cards(written)).toHaveLength(1)
  })

  it('reports a missing problem.md and writes nothing', async () => {
    const fs = createMemoryVaultFS()
    expect(await addProblemLesson(fs, PATH, LESSON, NOW)).toEqual({ kind: 'missing-file' })
    expect(await fs.stat(PATH)).toBeNull()
  })

  it('refuses a side without text and writes nothing', async () => {
    const fs = await seed(FRONT)
    await expectUntouched(fs, async () => {
      await expect(addProblemLesson(fs, PATH, { front: 'F', back: '  ' }, NOW)).rejects.toThrow(
        ProblemLessonError,
      )
    })
  })

  it('refuses a body where the card would not be read back, and writes nothing', async () => {
    const fs = await seed(`${FRONT}\`\`\`py\nprint(1)\n`)
    await expectUntouched(fs, async () => {
      const error = await addProblemLesson(fs, PATH, LESSON, NOW).catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(ProblemLessonError)
      expect((error as ProblemLessonError).code).toBe('block')
    })
  })
})

describe('a lesson in the index', () => {
  const open: VaultIndexHandle[] = []
  afterEach(() => {
    for (const index of open.splice(0)) index.dispose()
  })

  it('is a card of problem.md, new in the review queue like any other', async () => {
    const fs = await seed(`${FRONT}# Two Sum

Dado um vetor…
`)
    const result = await addProblemLesson(fs, PATH, LESSON, NOW)
    if (result.kind !== 'saved') throw new Error('not saved')
    const index = createIndex(fs, '01JE5Z1AXRQ2N4V6B8D0F2H4K6', createMemoryIndexCache(), {
      settleMs: 0,
      maxSettleMs: 0,
      saveDelayMs: 0,
      retryDelayMs: 5,
      progressIntervalMs: 0,
    })
    open.push(index)
    await whenIdle(index)
    const queue = await index.reviewQueue('2026-12-06T16:00:00.000Z', 'UTC')
    expect(queue.broken).toEqual([])
    expect(queue.fresh.map((item) => item.id)).toEqual([result.id])
    expect(queue.fresh[0]?.card).toMatchObject({
      front: LESSON.front,
      back: LESSON.back,
      sources: [{ path: PATH, title: 'problem' }],
    })
    // The problem itself is still read from the same file.
    const [problem] = await index.problems()
    expect(problem).toMatchObject({ path: PATH, title: 'Two Sum', patterns: ['hash map'] })
  })
})
