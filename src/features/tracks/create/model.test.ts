import { describe, expect, it } from 'vitest'
import { OUTLINE_EXAMPLE, readRoadmap, roadmapPrompt } from '@/vault'
import {
  EMPTY_AI,
  aiRequestKey,
  blankRoadmap,
  checkReply,
  clampBlocks,
  emptyDraftFor,
  emptyGuideDraft,
  guideDraftKeys,
  isGuideDirty,
  nameError,
  outcomeOf,
  planOf,
  promptInput,
  proposedAiTitle,
  readAiDraft,
  sizeOf,
  spineOf,
  stepNames,
  type AiDraft,
  type RoadmapGuideDraft,
} from './model'
import { createStrings } from './strings'
import { readTemplate } from './templates'

const MESSY_REPLY = [
  'Claro! Aqui está o seu roadmap de Docker:',
  '',
  '```markdown',
  '# Docker na prática',
  '',
  '1. **Fundamentos**: o que é um contêiner',
  '   - Imagens e contêineres',
  '   - Instalação [Docs](https://docs.docker.com/get-started/)',
  '2. **Imagens**',
  '   - Dockerfile',
  '   - Camadas [guia](ftp://exemplo.org/camadas)',
  '3. **Compose**',
  '   - Vários serviços',
  '```',
  '',
  'Espero que ajude! Quer que eu detalhe algum bloco?',
].join('\n')

function draftOf(patch: Partial<RoadmapGuideDraft>): RoadmapGuideDraft {
  return { ...emptyGuideDraft(), ...patch }
}

function bodyOf(text: string): string {
  return text.slice(text.indexOf('\n---\n') + '\n---\n'.length)
}

describe('the AI request', () => {
  it('clamps the number of blocks and leaves out what the person did not say', () => {
    expect(clampBlocks(1)).toBe(2)
    expect(clampBlocks(99)).toBe(30)
    expect(clampBlocks(7.4)).toBe(7)
    expect(clampBlocks(Number.NaN)).toBe(EMPTY_AI.form.blocks)
    const input = promptInput({ ...EMPTY_AI.form, topic: 'Docker', blocks: 50, knows: '  ' })
    expect(input).toEqual({
      topic: 'Docker',
      level: 'iniciante',
      language: 'pt',
      blocks: 30,
      depth: 1,
    })
    expect(promptInput({ ...EMPTY_AI.form, topic: 'Docker', knows: 'Linux' }).knows).toBe('Linux')
    expect(roadmapPrompt(input)).toMatch(/^Monte um roadmap de estudo sobre: Docker\./u)
  })

  it('takes a stored draft back field by field', () => {
    expect(readAiDraft(null)).toBeNull()
    expect(readAiDraft('texto')).toBeNull()
    expect(readAiDraft({ reply: 'x' })).toBeNull()
    expect(
      readAiDraft({
        form: { topic: 'Go', level: 3, language: 'fr', blocks: 500, depth: 3, knows: null },
        reply: 42,
      }),
    ).toEqual({
      form: { topic: 'Go', level: 'iniciante', language: 'pt', blocks: 30, depth: 1, knows: '' },
      reply: '',
    } satisfies AiDraft)
    const kept: AiDraft = {
      form: { topic: 'Go', level: 'avançado', language: 'en', blocks: 5, depth: 2, knows: 'C' },
      reply: 'resposta',
    }
    expect(readAiDraft(kept)).toEqual(kept)
    expect(aiRequestKey('v1')).toBe('roadmap-request:v1')
  })
})

describe('checkReply', () => {
  it('reads the example and counts its blocks and topics', () => {
    const reply = checkReply(OUTLINE_EXAMPLE)
    expect(reply.title).toBe('Git do zero')
    expect(reply.usable).toBe(true)
    expect(reply.blocks).toBe(3)
    expect(reply.topics).toBe(8)
    expect(reply.notes).toEqual([])
  })

  it('takes a messy reply: chatter, numbering, bold and a bad address are left out and said', () => {
    const reply = checkReply(MESSY_REPLY)
    expect(reply.usable).toBe(true)
    expect(reply.title).toBe('Docker na prática')
    expect(spineOf(reply.roadmap).map((block) => block.title)).toEqual([
      'Fundamentos',
      'Imagens',
      'Compose',
    ])
    expect(reply.roadmap.nodes[0]?.body).toBe('o que é um contêiner')
    expect(reply.roadmap.nodes.flatMap((node) => node.resources.map((r) => r.url))).toEqual([
      'https://docs.docker.com/get-started/',
    ])
    expect(reply.notes).toEqual([
      {
        line: 11,
        message: createStrings.problem['bad-address'],
        quote: 'Camadas [guia](ftp://exemplo.org/camadas)',
      },
    ])
  })

  it('says what was left out of an unfenced reply, line by line', () => {
    const reply = checkReply('Segue o plano:\n- A\n  - a1\n- B\n  - b1\nBom estudo!')
    expect(reply.usable).toBe(true)
    expect(reply.notes.map((note) => [note.line, note.quote])).toEqual([
      [1, 'Segue o plano:'],
      [6, 'Bom estudo!'],
    ])
    expect(reply.notes[0]?.message).toBe(createStrings.problem['ignored-line'])
  })

  it('finds nothing in an empty or chatty reply', () => {
    for (const text of ['', 'Desculpe, não posso ajudar com isso.']) {
      const reply = checkReply(text)
      expect(reply.usable).toBe(false)
      expect(reply.blocks).toBe(0)
      expect(reply.notes.some((note) => note.message === createStrings.problem['no-outline'])).toBe(
        true,
      )
    }
  })

  it('names a generated roadmap after the reply, else after the topic', () => {
    const form = { ...EMPTY_AI.form, topic: ' Docker ' }
    expect(proposedAiTitle(checkReply(MESSY_REPLY), form)).toBe('Docker na prática')
    expect(proposedAiTitle(checkReply('- A\n- B'), form)).toBe('Docker')
  })
})

describe('the guide draft', () => {
  const ai: AiDraft = { ...EMPTY_AI, reply: MESSY_REPLY }

  it('has the steps of each way, the way first and the preview last', () => {
    expect(stepNames(null)).toEqual(createStrings.steps.blank)
    expect(stepNames('template').at(-1)).toBe('Conferir')
    expect(stepNames('ai')).toHaveLength(5)
  })

  it('is dirty only when something was typed or chosen', () => {
    expect(isGuideDirty(emptyGuideDraft(), null)).toBe(false)
    expect(isGuideDirty(draftOf({ way: 'blank' }), null)).toBe(false)
    expect(
      isGuideDirty(draftOf({ way: 'blank', blank: { title: 'X', description: '' } }), null),
    ).toBe(true)
    expect(
      isGuideDirty(draftOf({ way: 'blank', blank: { title: '', description: 'y' } }), null),
    ).toBe(true)
    expect(isGuideDirty(draftOf({ way: 'template' }), null)).toBe(false)
    expect(
      isGuideDirty(draftOf({ way: 'template', template: { id: 'git', title: '' } }), null),
    ).toBe(true)
    expect(isGuideDirty(draftOf({ way: 'ai' }), null)).toBe(false)
    expect(isGuideDirty(draftOf({ way: 'ai' }), EMPTY_AI)).toBe(false)
    expect(isGuideDirty(draftOf({ way: 'ai' }), ai)).toBe(true)
  })

  it('"Importar roadmap…" starts at the paste, on drafts of its own', () => {
    expect(stepNames('import')).toEqual(['Colar a resposta', 'Conferir'])
    expect(emptyDraftFor('import')).toEqual({ ...emptyGuideDraft(), way: 'import', step: 0 })
    expect(emptyDraftFor('new')).toEqual(emptyGuideDraft())
    const imported = guideDraftKeys('import', 'v1')
    const created = guideDraftKeys('new', 'v1')
    expect(created).toEqual({ session: 'roadmap-guide:v1', device: aiRequestKey('v1') })
    expect(imported.session).not.toBe(created.session)
    expect(imported.device).not.toBe(created.device)
    expect(isGuideDirty(emptyDraftFor('import'), null)).toBe(false)
    expect(isGuideDirty(emptyDraftFor('import'), EMPTY_AI)).toBe(false)
    expect(isGuideDirty(emptyDraftFor('import'), ai)).toBe(true)
  })

  it('checks a name a file can hold', () => {
    expect(nameError('Grafos')).toBeNull()
    expect(nameError('   ')).toBe(createStrings.nameMissing)
    expect(nameError('///')).toBe(createStrings.nameMissing)
  })
})

describe('what the guide writes', () => {
  it('a blank roadmap: the description and one first block', () => {
    const roadmap = blankRoadmap('  Do básico até Dijkstra.  ')
    expect(roadmap.description).toBe('Do básico até Dijkstra.')
    expect(sizeOf(roadmap)).toEqual({ blocks: 1, topics: 0, links: 0 })
    const outcome = outcomeOf(
      draftOf({ way: 'blank', blank: { title: ' Grafos ', description: 'Do básico.' } }),
      null,
    )
    expect(outcome?.title).toBe('Grafos')
    const plan = planOf(outcome)
    expect(plan?.name).toEqual({ stem: 'Grafos', ext: '.md' })
    const back = readRoadmap(bodyOf(plan?.text ?? ''))
    expect(back.format).toBe('roadmap')
    expect(back.roadmap.description).toBe('Do básico.')
    expect(back.roadmap.nodes.map((node) => node.title)).toEqual([createStrings.firstBlock])
  })

  it('a template under the name the person gave it', () => {
    const draft = draftOf({ way: 'template', template: { id: 'git', title: 'Meu Git' } })
    const plan = planOf(outcomeOf(draft, null))
    expect(plan?.text).toMatch(/^---\ntype: track\nid: \S+\ntitle: "Meu Git"\n---\n/u)
    const back = readRoadmap(bodyOf(plan?.text ?? ''))
    expect(back.roadmap.nodes).toHaveLength(readTemplate('git')?.roadmap.nodes.length ?? -1)
    expect(outcomeOf(draftOf({ way: 'template' }), null)).toBeNull()
    expect(
      outcomeOf(draftOf({ way: 'template', template: { id: 'x', title: 'X' } }), null),
    ).toBeNull()
  })

  it('a generated roadmap only from a usable reply', () => {
    const draft = draftOf({ way: 'ai', ai: { title: 'Docker', from: 'Docker' } })
    expect(outcomeOf(draft, null)).toBeNull()
    expect(outcomeOf(draft, { ...EMPTY_AI, reply: 'nada aqui' })).toBeNull()
    const outcome = outcomeOf(draft, { ...EMPTY_AI, reply: MESSY_REPLY })
    expect(outcome?.roadmap.nodes.filter((node) => node.kind === 'main')).toHaveLength(3)
    expect(planOf(outcome)?.name.stem).toBe('Docker')
  })

  it('an imported roadmap from the pasted text, named after its title', () => {
    const pasted: AiDraft = { ...EMPTY_AI, reply: MESSY_REPLY }
    const reply = checkReply(pasted.reply)
    // No form in an import: the name comes from the pasted title, else the person writes one.
    expect(proposedAiTitle(reply, EMPTY_AI.form)).toBe('Docker na prática')
    expect(proposedAiTitle(checkReply(['- Um', '- Dois'].join('\n')), EMPTY_AI.form)).toBe('')
    const draft = draftOf({
      way: 'import',
      ai: { title: 'Docker na prática', from: 'Docker na prática' },
    })
    expect(outcomeOf(draft, null)).toBeNull()
    expect(outcomeOf(draft, { ...EMPTY_AI, reply: 'só conversa' })).toBeNull()
    const plan = planOf(outcomeOf(draft, pasted))
    expect(plan?.name.stem).toBe('Docker na prática')
    expect(readRoadmap(bodyOf(plan?.text ?? '')).roadmap.nodes).toHaveLength(
      reply.roadmap.nodes.length,
    )
    expect(planOf(outcomeOf(draftOf({ way: 'import' }), pasted))).toBeNull()
  })

  it('no file without a usable name or way', () => {
    expect(planOf(null)).toBeNull()
    expect(outcomeOf(emptyGuideDraft(), null)).toBeNull()
    expect(planOf({ title: '', roadmap: blankRoadmap('') })).toBeNull()
    // A roadmap a file cannot hold (a repeated key) is not planned either.
    const roadmap = blankRoadmap('')
    const twice = { ...roadmap, nodes: [...roadmap.nodes, ...roadmap.nodes] }
    expect(planOf({ title: 'X', roadmap: twice })).toBeNull()
  })

  it('the spine counts the topics under each main block, subtopics included', () => {
    const python = readTemplate('python')
    const spine = spineOf(python?.roadmap ?? blankRoadmap(''))
    expect(spine[0]?.title).toBe('Primeiros passos')
    expect(spine[0]?.topics).toBe(3)
    expect(spine[1]?.topics).toBe(6)
  })
})
