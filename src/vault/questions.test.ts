import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { QUESTION_LIMITS } from './question-format'
import {
  QuestionInputError,
  addQuestions,
  createQuestionTopic,
  readPastedQuestions,
  readTopicQuestions,
  removeQuestion,
  undoRemoveQuestion,
  updateQuestion,
  type QuestionContent,
} from './questions'
import { listTrash } from './trash'

const NOW = new Date(Date.UTC(2026, 11, 9, 12, 0))

const TCP: QuestionContent = {
  question: 'Quantas etapas tem o handshake do TCP?',
  options: ['Duas', 'Três', 'Quatro'],
  answer: [1],
  explanation: 'SYN, SYN-ACK e ACK.',
}
const UDP: QuestionContent = {
  question: 'O UDP garante a entrega dos pacotes.',
  options: ['Certo', 'Errado'],
  answer: [1],
}

const TOPIC = 'questions/Redes/TCP.md'
const WRITTEN = [
  '# TCP',
  '',
  'Notas sobre o tema.',
  '',
  '```quiz',
  'id: q-1',
  'question: Quantas etapas tem o handshake do TCP?',
  'options: [Duas, Três, Quatro]',
  'answer: 1',
  'explanation: SYN, SYN-ACK e ACK.',
  '```',
  '',
  '```quiz',
  'id: q-2',
  'question: O UDP garante a entrega dos pacotes.',
  'options: [Certo, Errado]',
  'answer: 1',
  '```',
  '',
  'Fim.',
  '',
].join('\n')

async function vault(files: Record<string, string>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  return fs
}

async function read(fs: VaultFS, path: string): Promise<string> {
  return (await fs.readText(path)).text
}

function contents(text: string): QuestionContent[] {
  return readTopicQuestions(text).questions.map(({ content }) => content)
}

describe('readTopicQuestions', () => {
  it('reads every valid quiz of a topic with its id and line, in file order', () => {
    const reading = readTopicQuestions(WRITTEN)
    expect(reading.questions.map(({ id, line }) => [id, line])).toEqual([
      ['q-1', 4],
      ['q-2', 12],
    ])
    expect(reading.questions[0]?.content).toEqual(TCP)
    expect(reading.questions[1]?.content).toEqual(UDP)
    expect(reading.broken).toEqual([])
  })

  it('counts a block it cannot read as a problem with its line, and keeps the others', () => {
    const text = `${WRITTEN}\n\`\`\`quiz\nid: q-3\nquestion: Sem opções\n\`\`\`\n`
    const reading = readTopicQuestions(text)
    expect(reading.questions).toHaveLength(2)
    expect(reading.broken).toEqual([
      { line: 21, id: 'q-3', message: expect.stringContaining('options') as string },
    ])
  })

  it('ignores cards and exercises, and reads a file with frontmatter by its body', () => {
    const text = `---\nid: 01J\n---\n# Tema\n\n\`\`\`card\nid: c-1\nfront: a\nback: b\n\`\`\`\n`
    expect(readTopicQuestions(text)).toEqual({ questions: [], broken: [] })
  })
})

describe('createQuestionTopic', () => {
  it('creates the topic under its subjects, named by its title, as its heading', async () => {
    const fs = createMemoryVaultFS()
    const created = await createQuestionTopic(fs, { title: 'TCP/IP: básico', groups: ['Redes'] })
    expect(created.path).toBe('questions/Redes/TCP IP básico.md')
    expect(await read(fs, created.path)).toBe('# TCP/IP: básico\n')
  })

  it('numbers the file when the name is taken, never writing over it', async () => {
    const fs = await vault({ 'questions/TCP.md': 'meu\n' })
    const created = await createQuestionTopic(fs, { title: 'TCP', groups: [] })
    expect(created.path).toBe('questions/TCP 2.md')
    expect(await read(fs, 'questions/TCP.md')).toBe('meu\n')
  })

  it('refuses a title or subject it cannot hold', async () => {
    const fs = createMemoryVaultFS()
    await expect(createQuestionTopic(fs, { title: '   ', groups: [] })).rejects.toMatchObject({
      code: 'title',
    })
    await expect(
      createQuestionTopic(fs, {
        title: 'x'.repeat(QUESTION_LIMITS.maxTitleLength + 1),
        groups: [],
      }),
    ).rejects.toBeInstanceOf(QuestionInputError)
    await expect(createQuestionTopic(fs, { title: 'A', groups: ['???'] })).rejects.toBeInstanceOf(
      VaultFsError,
    )
    await expect(
      createQuestionTopic(fs, { title: 'A', groups: ['a', 'b', 'c', 'd', 'e'] }),
    ).rejects.toMatchObject({ code: 'place' })
  })
})

describe('addQuestions', () => {
  it('appends each question as a quiz block with a new id, after a blank line, leaving the rest', async () => {
    const fs = await vault({ [TOPIC]: '# TCP\n\nNotas.\n' })
    const result = await addQuestions(fs, TOPIC, [TCP, UDP], NOW)
    expect(result.kind).toBe('saved')
    if (result.kind !== 'saved') return
    expect(result.ids).toHaveLength(2)
    expect(result.ids.every((id) => /^q-[0-9A-Z]{26}$/u.test(id))).toBe(true)
    const text = await read(fs, TOPIC)
    expect(text.startsWith('# TCP\n\nNotas.\n\n```quiz\n')).toBe(true)
    expect(contents(text)).toEqual([TCP, UDP])
    expect(readTopicQuestions(text).questions.map(({ id }) => id)).toEqual(result.ids)
  })

  it('keeps a CRLF topic CRLF and writes several right options as a list', async () => {
    const fs = await vault({ [TOPIC]: '# TCP\r\n' })
    const many = { ...TCP, answer: [0, 2] }
    await addQuestions(fs, TOPIC, [many], NOW)
    const text = await read(fs, TOPIC)
    expect(text).not.toMatch(/[^\r]\n/u)
    expect(text).toContain('answer: [0, 2]\r\n')
    expect(contents(text)).toEqual([many])
  })

  it('refuses a question the format cannot hold, writing nothing', async () => {
    const fs = await vault({ [TOPIC]: '# TCP\n' })
    for (const wrong of [
      { ...TCP, question: ' ' },
      { ...TCP, options: ['Só uma'], answer: [0] },
      { ...TCP, answer: [] },
      { ...TCP, answer: [5] },
    ]) {
      await expect(addQuestions(fs, TOPIC, [TCP, wrong], NOW)).rejects.toMatchObject({
        code: 'question',
      })
    }
    expect(await read(fs, TOPIC)).toBe('# TCP\n')
  })

  it('says so when the topic is gone', async () => {
    const fs = createMemoryVaultFS()
    expect(await addQuestions(fs, TOPIC, [TCP], NOW)).toEqual({ kind: 'missing-file' })
  })
})

describe('updateQuestion', () => {
  it('rewrites only that block, keeping its id', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const next = { ...UDP, options: ['Certo', 'Errado'], answer: [0], explanation: 'Mudou.' }
    const result = await updateQuestion(fs, TOPIC, 'q-2', next, UDP)
    expect(result.kind).toBe('saved')
    const text = await read(fs, TOPIC)
    const reading = readTopicQuestions(text)
    expect(reading.questions.map(({ id }) => id)).toEqual(['q-1', 'q-2'])
    expect(contents(text)).toEqual([TCP, next])
    expect(text.slice(0, WRITTEN.indexOf('```quiz\nid: q-2'))).toBe(
      WRITTEN.slice(0, WRITTEN.indexOf('```quiz\nid: q-2')),
    )
    expect(text.endsWith('```\n\nFim.\n')).toBe(true)
  })

  it('writes nothing when the question is not what the screen showed, or is gone', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const changed = await updateQuestion(fs, TOPIC, 'q-2', TCP, { ...UDP, answer: [0] })
    expect(changed).toEqual({ kind: 'question-changed', current: UDP })
    expect(await updateQuestion(fs, TOPIC, 'q-9', TCP, UDP)).toEqual({ kind: 'missing-question' })
    expect(await read(fs, TOPIC)).toBe(WRITTEN)
  })

  it('never writes over a change made between reading and writing', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const realWrite = fs.write.bind(fs)
    let once = true
    fs.write = async (path, data, options) => {
      if (once && path === TOPIC) {
        once = false
        await realWrite(TOPIC, WRITTEN.replace('Fim.', 'Outra aba.'))
      }
      return realWrite(path, data, options)
    }
    const result = await updateQuestion(fs, TOPIC, 'q-1', { ...TCP, answer: [2] }, TCP)
    expect(result.kind).toBe('saved')
    const text = await read(fs, TOPIC)
    expect(text).toContain('Outra aba.')
    expect(contents(text)[0]?.answer).toEqual([2])
  })
})

describe('removeQuestion and its undo', () => {
  it('removes the block and the blank line before it, keeping the previous version in the trash', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const result = await removeQuestion(fs, TOPIC, 'q-1', TCP, NOW)
    expect(result.kind).toBe('saved')
    if (result.kind !== 'saved') return
    const text = await read(fs, TOPIC)
    expect(readTopicQuestions(text).questions.map(({ id }) => id)).toEqual(['q-2'])
    expect(text.startsWith('# TCP\n\nNotas sobre o tema.\n\n```quiz\nid: q-2')).toBe(true)
    const [item] = await listTrash(fs)
    expect(item).toMatchObject({ originalPath: TOPIC, replaced: true })
    expect(await read(fs, `.studydom/trash/${item?.id ?? ''}/files/${TOPIC}`)).toBe(WRITTEN)
  })

  it('writes nothing when the question changed meanwhile', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const result = await removeQuestion(fs, TOPIC, 'q-1', { ...TCP, answer: [0] }, NOW)
    expect(result).toEqual({ kind: 'question-changed', current: TCP })
    expect(await read(fs, TOPIC)).toBe(WRITTEN)
    expect(await listTrash(fs)).toEqual([])
  })

  it('puts the file back as it was when nothing changed since, and drops the trash copy', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const removed = await removeQuestion(fs, TOPIC, 'q-1', TCP, NOW)
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    expect(await undoRemoveQuestion(fs, TOPIC, removed.undo)).toBe('restored')
    expect(await read(fs, TOPIC)).toBe(WRITTEN)
    expect(await listTrash(fs)).toEqual([])
  })

  it('keeps one previous version, the one replaced, when the file changed between tries', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const realWrite = fs.write.bind(fs)
    const elsewhere = WRITTEN.replace('Fim.', 'Outra aba.')
    let once = true
    fs.write = async (path, data, options) => {
      if (once && path === TOPIC) {
        once = false
        await realWrite(TOPIC, elsewhere)
      }
      return realWrite(path, data, options)
    }
    const removed = await removeQuestion(fs, TOPIC, 'q-1', TCP, NOW)
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    const trash = await listTrash(fs)
    expect(trash).toHaveLength(1)
    expect(trash[0]?.id).toBe(removed.undo.trashId)
    expect(await read(fs, `.studydom/trash/${removed.undo.trashId}/files/${TOPIC}`)).toBe(elsewhere)

    expect(await undoRemoveQuestion(fs, TOPIC, removed.undo)).toBe('restored')
    expect(await read(fs, TOPIC)).toBe(elsewhere)
    expect(await listTrash(fs)).toEqual([])
  })

  it('keeps no copy when the removal could not be written', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const realWrite = fs.write.bind(fs)
    fs.write = (path, data, options) =>
      path === TOPIC ? Promise.reject(new Error('disk full')) : realWrite(path, data, options)
    await expect(removeQuestion(fs, TOPIC, 'q-1', TCP, NOW)).rejects.toThrow('disk full')
    expect(await listTrash(fs)).toEqual([])
    expect(await read(fs, TOPIC)).toBe(WRITTEN)
  })

  it('appends the block again when the file changed since, unless it is back already', async () => {
    const fs = await vault({ [TOPIC]: WRITTEN })
    const removed = await removeQuestion(fs, TOPIC, 'q-1', TCP, NOW)
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    await fs.write(TOPIC, `${await read(fs, TOPIC)}Mais uma linha.\n`)
    expect(await undoRemoveQuestion(fs, TOPIC, removed.undo)).toBe('appended')
    const text = await read(fs, TOPIC)
    expect(readTopicQuestions(text).questions.map(({ id }) => id)).toEqual(['q-2', 'q-1'])
    expect(text).toContain('Mais uma linha.\n\n```quiz\nid: q-1')
    expect(await undoRemoveQuestion(fs, TOPIC, removed.undo)).toBe('present')
  })
})

describe('readPastedQuestions', () => {
  const block = (yaml: string) => `\`\`\`quiz\n${yaml}\n\`\`\``

  it('reads the quiz blocks of a pasted text, ids or not, and ignores the text around them', () => {
    const pasted = [
      'Aqui estão as questões:',
      block('question: Qual porta usa o HTTPS?\noptions: ["80", "443"]\nanswer: 1'),
      block('id: q-qualquer\nquestion: O DNS usa UDP.\noptions: [Certo, Errado]\nanswer: 0'),
    ].join('\n\n')
    const read = readPastedQuestions(pasted)
    expect(read).toEqual({
      questions: [
        { question: 'Qual porta usa o HTTPS?', options: ['80', '443'], answer: [1] },
        { question: 'O DNS usa UDP.', options: ['Certo', 'Errado'], answer: [0] },
      ],
      problems: [],
      ignored: 0,
      leftOut: 0,
    })
  })

  it('reports each block it cannot use with its line, and counts other kinds as ignored', () => {
    const pasted = [
      block('question: Sem resposta\noptions: [a, b]'),
      '```card\nfront: a\nback: b\n```',
      '```quiz\nquestion: aberto\noptions: [a, b]\nanswer: 0',
    ].join('\n')
    const read = readPastedQuestions(pasted)
    if ('error' in read) throw new Error(read.error)
    expect(read.questions).toEqual([])
    expect(read.ignored).toBe(1)
    expect(read.problems.map(({ line, code }) => [line, code])).toEqual([
      [0, 'shape'],
      [8, 'unclosed'],
    ])
    expect(read.problems[0]?.where).toBe('answer')
    expect(read.problems[0]?.message).toContain('answer')
  })

  it('reads a block whose own id cannot be used, as if it had none', () => {
    const read = readPastedQuestions(
      [
        block('id: 1\nquestion: O DNS usa UDP.\noptions: [Certo, Errado]\nanswer: 0'),
        block('question: Qual porta usa o SSH?\nid: dois ids\noptions: ["22", "80"]\nanswer: 0'),
      ].join('\n\n'),
    )
    if ('error' in read) throw new Error(read.error)
    expect(read.problems).toEqual([])
    expect(read.questions).toEqual([
      { question: 'O DNS usa UDP.', options: ['Certo', 'Errado'], answer: [0] },
      { question: 'Qual porta usa o SSH?', options: ['22', '80'], answer: [0] },
    ])
  })

  it('refuses an empty or too large paste and leaves out what passes the limit', () => {
    expect(readPastedQuestions('  \n')).toEqual({ error: 'empty' })
    expect(readPastedQuestions('x'.repeat(QUESTION_LIMITS.maxPasteBytes + 1))).toEqual({
      error: 'too-large',
    })
    const many = Array.from({ length: QUESTION_LIMITS.maxImport + 3 }, (_, index) =>
      block(`question: Q${String(index)}\noptions: [a, b]\nanswer: 0`),
    ).join('\n')
    const read = readPastedQuestions(many)
    if ('error' in read) throw new Error(read.error)
    expect(read.questions).toHaveLength(QUESTION_LIMITS.maxImport)
    expect(read.leftOut).toBe(3)
  })

  it('keeps markup as text: nothing in a question is read as HTML', () => {
    const read = readPastedQuestions(
      block('question: "<img src=x onerror=alert(1)>"\noptions: [a, b]\nanswer: 0'),
    )
    if ('error' in read) throw new Error(read.error)
    expect(read.questions[0]?.question).toBe('<img src=x onerror=alert(1)>')
  })
})
