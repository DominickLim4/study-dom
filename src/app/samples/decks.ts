import { DECKS_DIR, activityBlock, folderName, type DeckColor } from '@/vault'
import { deckText } from '@/vault/decks'
import {
  ENGLISH_DECK,
  GIF,
  JAVASCRIPT_DECK,
  PNG,
  PYTHON_DECK,
  SAMPLE_DECKS,
  SVG,
} from '@/vault/testing/deck-sample'
import { stableId, type SampleFile, type SampleWriter } from './writer'

// Flashcard packs of the example content: the three sample packs the tests and the development
// screens use (one with images), and four more across Programação, Idiomas and Conhecimentos
// gerais. Every pack is written as the app writes one: deck.md from deckText, cards as blocks.

interface SamplePack {
  categories: string[]
  title: string
  description: string
  color: DeckColor
  cards: [id: string, front: string, back: string][]
}

const PACKS: SamplePack[] = [
  {
    categories: ['Programação', 'Ferramentas'],
    title: 'Comandos Git',
    description: 'Os comandos do dia a dia, do status ao rebase.',
    color: 'orange',
    cards: [
      ['c-ex-git-status', 'Ver o que mudou e o que está no stage', '`git status`'],
      ['c-ex-git-log', 'Histórico resumido, em uma linha por commit', '`git log --oneline`'],
      ['c-ex-git-switch', 'Criar uma branch e ir para ela', '`git switch -c nome`'],
      ['c-ex-git-restore', 'Descartar as mudanças de um arquivo', '`git restore arquivo`'],
      ['c-ex-git-stash', 'Guardar mudanças sem commitar', '`git stash`'],
      ['c-ex-git-fetch', 'Diferença entre fetch e pull', '`fetch` só traz; `pull` traz e junta.'],
      ['c-ex-git-amend', 'Corrigir a mensagem do último commit', '`git commit --amend`'],
      ['c-ex-git-blame', 'Quem mudou cada linha de um arquivo', '`git blame arquivo`'],
    ],
  },
  {
    categories: ['Idiomas', 'Espanhol'],
    title: 'Espanhol básico',
    description: 'Palavras que confundem quem fala português.',
    color: 'red',
    cards: [
      ['c-ex-es-exquisito', 'exquisito', 'delicioso (não "esquisito")'],
      ['c-ex-es-embarazada', 'embarazada', 'grávida'],
      ['c-ex-es-oficina', 'oficina', 'escritório'],
      ['c-ex-es-rato', 'rato', 'um momento, um pouco de tempo'],
      ['c-ex-es-polvo', 'polvo', 'pó, poeira'],
      ['c-ex-es-pelo', 'pelo', 'cabelo'],
    ],
  },
  {
    categories: ['Conhecimentos gerais', 'Geografia'],
    title: 'Capitais do mundo',
    description: 'Capitais que costumam cair em quiz.',
    color: 'teal',
    cards: [
      ['c-ex-cap-australia', 'Capital da Austrália', 'Camberra'],
      ['c-ex-cap-canada', 'Capital do Canadá', 'Ottawa'],
      ['c-ex-cap-turquia', 'Capital da Turquia', 'Ancara'],
      ['c-ex-cap-nigeria', 'Capital da Nigéria', 'Abuja'],
      ['c-ex-cap-myanmar', 'Capital de Mianmar', 'Naipidau'],
      ['c-ex-cap-suica', 'Capital da Suíça', 'Berna'],
      ['c-ex-cap-marrocos', 'Capital do Marrocos', 'Rabat'],
      ['c-ex-cap-nova-zelandia', 'Capital da Nova Zelândia', 'Wellington'],
    ],
  },
  {
    categories: ['Conhecimentos gerais', 'História'],
    title: 'História da computação',
    description: 'Pessoas e marcos que vale saber.',
    color: 'purple',
    cards: [
      [
        'c-ex-hist-lovelace',
        'Quem escreveu o primeiro algoritmo para uma máquina?',
        'Ada Lovelace, para a Máquina Analítica de Babbage.',
      ],
      [
        'c-ex-hist-turing',
        'O que é a máquina de Turing?',
        'Um modelo abstrato de computação, de 1936.',
      ],
      ['c-ex-hist-eniac', 'Em que ano o ENIAC foi apresentado?', '1946'],
      [
        'c-ex-hist-hopper',
        'Grace Hopper é lembrada por…',
        'O primeiro compilador e a linguagem COBOL.',
      ],
      ['c-ex-hist-unix', 'Onde nasceu o Unix?', 'Nos Bell Labs, em 1969.'],
      ['c-ex-hist-www', 'Quem criou a World Wide Web?', 'Tim Berners-Lee, no CERN.'],
      ['c-ex-hist-linux', 'Em que ano saiu a primeira versão do Linux?', '1991'],
    ],
  },
]

/** The card ids of the sample packs taken from the deck sample, as written there. */
const SAMPLE_CARDS = {
  python: ['c-py-lista', 'c-py-loop', 'c-py-saida', 'c-py-figura'],
  javascript: ['c-js-const', 'c-js-igual', 'c-js-map'],
  english: ['c-en-go', 'c-en-see', 'c-en-take'],
} as const

/** Extra cards for the English pack, so it has a few more than the sample's three. */
const ENGLISH_EXTRA: [string, string, string][] = [
  ['c-ex-en-buy', 'buy', 'bought · bought'],
  ['c-ex-en-think', 'think', 'thought · thought'],
  ['c-ex-en-write', 'write', 'wrote · written'],
  ['c-ex-en-begin', 'begin', 'began · begun'],
]

const cardBlock = ([id, front, back]: [string, string, string]) =>
  activityBlock({ kind: 'card', id, front, back })

function idOf(text: string): string {
  return /^id: (\S+)$/mu.exec(text)?.[1] ?? ''
}

/** Writes the packs; returns every card id of the packs this content owns. */
export async function writeDecks(writer: SampleWriter): Promise<string[]> {
  const cards: string[] = []
  const pack = async (files: SampleFile[], id: string, ids: readonly string[]) => {
    await writer.item('pacotes', files, id)
    writer.own(id, ids)
    if (writer.owned.has(id)) cards.push(...ids)
  }

  const english = `${ENGLISH_DECK}\n${ENGLISH_EXTRA.map(cardBlock).join('\n')}`
  await pack(
    [
      { path: `${SAMPLE_DECKS.python}/deck.md`, data: PYTHON_DECK },
      { path: `${SAMPLE_DECKS.python}/media/capa.svg`, data: SVG },
      { path: `${SAMPLE_DECKS.python}/media/laco.gif`, data: GIF },
      { path: `${SAMPLE_DECKS.python}/media/saida.png`, data: PNG },
    ],
    idOf(PYTHON_DECK),
    SAMPLE_CARDS.python,
  )
  await pack(
    [{ path: `${SAMPLE_DECKS.javascript}/deck.md`, data: JAVASCRIPT_DECK }],
    idOf(JAVASCRIPT_DECK),
    SAMPLE_CARDS.javascript,
  )
  await pack([{ path: `${SAMPLE_DECKS.english}/deck.md`, data: english }], idOf(ENGLISH_DECK), [
    ...SAMPLE_CARDS.english,
    ...ENGLISH_EXTRA.map(([id]) => id),
  ])

  for (const sample of PACKS) {
    const folder = folderName(sample.title) ?? sample.title
    const dir = [DECKS_DIR, ...sample.categories, folder].join('/')
    const id = stableId(`pacote-${sample.title}`)
    const text = `${deckText(
      { title: sample.title, description: sample.description, color: sample.color },
      id,
    )}\n${sample.cards.map(cardBlock).join('\n')}`
    await pack(
      [
        { path: `${dir}/deck.md`, data: text },
        { path: `${dir}/media/.keep`, data: '' },
      ],
      id,
      sample.cards.map(([cardId]) => cardId),
    )
  }
  return cards
}
