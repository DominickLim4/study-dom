import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { Stat, VaultFS, VaultPath, WriteOptions } from '@/platform/types'
import {
  DAY_CLOSE_HEADING,
  appendDayClose,
  countDayClosings,
  dayCloseFacts,
  dayCloseSection,
  type DayCloseFacts,
} from './day-close'
import { DailyAppendError } from './explanations'
import type { IndexedTask } from './indexer/types'
import { emptyDayStats } from './profile/model'

// "Fechar o dia": the day's numbers in a short sentence, the tasks done today and those for
// tomorrow, and what the person wrote, appended to today's daily note under '## Fechamento'. Only
// appended: every byte the daily note held stays, and closing again adds another section.

const NOW = new Date(2026, 11, 6, 21, 10)
const DAILY = 'daily/2026-12-06.md'

const NOTHING: DayCloseFacts = {
  focusMinutes: 0,
  reviews: 0,
  problemsTried: 0,
  problemsSolved: 0,
  lessons: 0,
  points: 0,
  tasksDone: [],
  tasksTomorrow: [],
}

const BUSY: DayCloseFacts = {
  focusMinutes: 45,
  reviews: 12,
  problemsTried: 3,
  problemsSolved: 2,
  lessons: 1,
  points: 1087,
  tasksDone: ['Revisar BFS', 'Ler o capítulo 3'],
  tasksTomorrow: ['Estudar heaps'],
}

async function text(fs: VaultFS, path: VaultPath = DAILY): Promise<string> {
  return (await fs.readText(path)).text
}

describe('dayCloseSection', () => {
  it('says the day in one sentence, then the tasks, then what the person wrote', () => {
    expect(dayCloseSection(BUSY, 'Rendeu.\n\nAmanhã cedo.', { before: 0, time: '21:10' })).toBe(
      [
        '## Fechamento',
        '',
        'Hoje: 45 minutos de foco, 12 revisões, 3 problemas tentados (2 resolvidos), 1 aula concluída e 1.087 pontos.',
        '',
        'Tarefas concluídas: Revisar BFS; Ler o capítulo 3.',
        '',
        'Para amanhã: Estudar heaps.',
        '',
        'Rendeu.',
        '',
        'Amanhã cedo.',
        '',
      ].join('\n'),
    )
  })

  it('leaves out what did not happen, and says so when nothing did', () => {
    expect(dayCloseSection(NOTHING, '  \n ', { before: 0, time: '18:00' })).toBe(
      '## Fechamento\n\nHoje: nenhum estudo registrado.\n',
    )
    expect(
      dayCloseSection({ ...NOTHING, reviews: 1, problemsTried: 1 }, '', {
        before: 0,
        time: '18:00',
      }),
    ).toBe('## Fechamento\n\nHoje: 1 revisão e 1 problema tentado.\n')
  })

  it('names the time when the day was already closed', () => {
    expect(dayCloseSection(NOTHING, 'De novo.', { before: 1, time: '22:05' })).toBe(
      `## ${DAY_CLOSE_HEADING} (22:05)\n\nHoje: nenhum estudo registrado.\n\nDe novo.\n`,
    )
  })

  it('lists a few tasks and counts the rest, each on one line', () => {
    const many = Array.from({ length: 11 }, (_, at) => `Tarefa ${String(at + 1)}`)
    const section = dayCloseSection({ ...NOTHING, tasksDone: [' Uma\n  quebrada ', ...many] }, '', {
      before: 0,
      time: '20:00',
    })
    expect(section).toContain(
      'Tarefas concluídas: Uma quebrada; Tarefa 1; Tarefa 2; Tarefa 3; Tarefa 4; Tarefa 5; Tarefa 6; Tarefa 7; e mais 4.',
    )
  })

  it('writes the text with LF line breaks and no trailing spaces', () => {
    expect(dayCloseSection(NOTHING, 'Um.  \r\nDois.\r\n', { before: 0, time: '19:00' })).toBe(
      '## Fechamento\n\nHoje: nenhum estudo registrado.\n\nUm.\nDois.\n',
    )
  })
})

describe('countDayClosings', () => {
  it('counts the closing headings, with or without a time', () => {
    expect(countDayClosings('Manhã.\n\n## Fechamento\n\nx\n\n## Fechamento (22:05)\n')).toBe(2)
  })

  it('does not count a heading in a code block, another heading or an inline mention', () => {
    expect(
      countDayClosings(
        '```md\n## Fechamento\n```\n\n### Fechamento\n\nO ## Fechamento de ontem.\n## Fechamentos\n',
      ),
    ).toBe(0)
  })
})

describe('dayCloseFacts', () => {
  const task = (fields: Partial<IndexedTask>): IndexedTask => ({
    line: 0,
    raw: '',
    checked: false,
    text: 'tarefa',
    depth: 0,
    path: 'notes/a.md',
    title: 'a',
    stat: { size: 1, mtime: 1 },
    ...fields,
  })

  it('takes the numbers of the day and the tasks done today and due tomorrow', () => {
    const stats = {
      ...emptyDayStats('2026-12-06'),
      focusMinutes: 30,
      reviews: 4,
      problemsTried: 2,
      problemsPassed: 1,
      lessons: 1,
      points: 70,
    }
    const facts = dayCloseFacts(
      stats,
      [
        task({ checked: true, done: '2026-12-06', text: 'feita hoje' }),
        task({ checked: true, done: '2026-12-05', text: 'feita ontem' }),
        task({ checked: false, due: '2026-12-07', text: 'para amanhã' }),
        task({ checked: true, due: '2026-12-07', done: '2026-12-06', text: 'adiantada' }),
        task({ checked: false, due: '2026-12-08', text: 'depois' }),
      ],
      '2026-12-06',
    )
    expect(facts).toEqual({
      focusMinutes: 30,
      reviews: 4,
      problemsTried: 2,
      problemsSolved: 1,
      lessons: 1,
      points: 70,
      tasksDone: ['feita hoje', 'adiantada'],
      tasksTomorrow: ['para amanhã'],
    })
  })

  it('reads a day without study as zeros, and turns the month and the year', () => {
    const facts = dayCloseFacts(
      undefined,
      [task({ due: '2027-01-01', text: 'ano novo' })],
      '2026-12-31',
    )
    expect(facts).toEqual({ ...NOTHING, tasksTomorrow: ['ano novo'] })
  })
})

describe('appendDayClose', () => {
  it("creates today's daily note when it is missing, with the section as its body", async () => {
    const fs = createMemoryVaultFS()
    const result = await appendDayClose(fs, BUSY, 'Bom dia.', NOW)
    expect(result.path).toBe(DAILY)
    const written = await text(fs)
    expect(written).toMatch(/^---\nid: [0-9A-Z]{26}\ncreated: .+\n---\n## Fechamento\n\nHoje: /u)
    expect(written.endsWith('\n\nBom dia.\n')).toBe(true)
  })

  it('adds a second section with its time when the day is closed again, keeping the first', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Manhã.\r\n')
    await appendDayClose(fs, NOTHING, 'Primeiro.', new Date(2026, 11, 6, 19, 0))
    await appendDayClose(fs, NOTHING, 'Segundo.', new Date(2026, 11, 6, 22, 5))
    expect(await text(fs)).toBe(
      [
        'Manhã.',
        '',
        '## Fechamento',
        '',
        'Hoje: nenhum estudo registrado.',
        '',
        'Primeiro.',
        '',
        '## Fechamento (22:05)',
        '',
        'Hoje: nenhum estudo registrado.',
        '',
        'Segundo.',
        '',
      ].join('\r\n'),
    )
  })

  it('writes nothing for text that leaves a code block open', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Manhã.\n')
    const refused = await appendDayClose(fs, NOTHING, 'Veja:\n\n```js\nconst a = 1', NOW).catch(
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(DailyAppendError)
    expect((refused as DailyAppendError).where).toBe('text')
    expect(await text(fs)).toBe('Manhã.\n')
  })

  it('writes nothing when the daily note ends inside an open comment', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Manhã.\n\n%%\nsegredo\n')
    const refused = await appendDayClose(fs, NOTHING, 'Fim.', NOW).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(DailyAppendError)
    expect((refused as DailyAppendError).where).toBe('daily')
    expect(await text(fs)).toBe('Manhã.\n\n%%\nsegredo\n')
  })

  it('appends to the newer version when the daily note changed in between', async () => {
    const base = createMemoryVaultFS()
    await base.write(DAILY, 'Antes.\n')
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path: string, data: string | Uint8Array, options?: WriteOptions): Promise<Stat> {
        if (!raced && path === DAILY) {
          raced = true
          // Another tab closed the day meanwhile: this one becomes the second closing.
          await base.write(DAILY, 'Antes.\n\n## Fechamento\n\nOutra aba.\n')
        }
        return base.write(path, data, options)
      },
    }
    await appendDayClose(fs, NOTHING, 'Esta aba.', NOW)
    expect(await text(base)).toBe(
      'Antes.\n\n## Fechamento\n\nOutra aba.\n\n## Fechamento (21:10)\n\nHoje: nenhum estudo registrado.\n\nEsta aba.\n',
    )
  })
})
