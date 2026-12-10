import type { ReadingKind, ReadingStatus } from '@/vault'

const num = new Intl.NumberFormat('pt-BR')
const dayFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' })
const yearFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

/** "5 dez", or "5 dez 2025" when it is not this year. */
export function addedText(date: string, today: Date = new Date()): string {
  const [year, month, day] = date.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) return date
  const value = new Date(year, month - 1, day)
  const text = (year === today.getFullYear() ? dayFormat : yearFormat).format(value)
  return text.replaceAll('.', '').replaceAll(' de ', ' ')
}

export const readingStrings = {
  title: 'Leituras',
  count: (n: number) => `${num.format(n)} ${n === 1 ? 'leitura' : 'leituras'}`,
  newReading: 'Nova leitura',
  shelves: 'Leituras por estado',
  shelfCount: (n: number) => num.format(n),
  shelf: {
    lendo: 'Lendo',
    quero: 'Quero ler',
    lido: 'Lidos',
  } satisfies Record<ReadingStatus, string>,
  shelfEmpty: {
    lendo: 'Nada em leitura agora.',
    quero: 'Nada na fila.',
    lido: 'Nada lido ainda.',
  } satisfies Record<ReadingStatus, string>,
  kind: {
    artigo: 'Artigo',
    video: 'Vídeo',
    livro: 'Livro',
    curso: 'Curso',
  } satisfies Record<ReadingKind, string>,
  /** The one quick action of a row, by the state it moves to. */
  move: {
    lendo: 'Começar',
    lido: 'Marcar como lido',
  },
  moveLabel: (action: string, title: string) => `${action}: ${title}`,
  stateMenu: (title: string) => `Mais ações de ${title}`,
  stateGroup: 'Estado',
  stateChoice: {
    quero: 'Quero ler',
    lendo: 'Lendo',
    lido: 'Lido',
  } satisfies Record<ReadingStatus, string>,
  openNote: 'Abrir a anotação',
  openLink: 'Abrir o link',
  openLinkLabel: (host: string) => `Abrir o link (${host}, em outra aba)`,
  added: (when: string) => `desde ${when}`,
  noLink: 'Sem link',
  badLink: 'Link ignorado: não é http nem https',
  empty: 'Nenhuma leitura ainda. Guarde aqui o artigo, o vídeo ou o livro que quer ler depois.',
  loading: 'Carregando as leituras…',
  building: (done: number, total: number) =>
    `Lendo seus dados: ${num.format(done)} de ${num.format(total)}…`,
  loadError: 'Não foi possível carregar as leituras.',
  retry: 'Tentar de novo',
  dialog: {
    title: 'Nova leitura',
    description: 'O app não abre o link: você abre quando quiser. A anotação fica numa nota.',
    titleField: 'Título',
    titleHint: 'Como você vai reconhecer. Ex.: “Grafos para iniciantes”.',
    urlField: 'Link',
    urlHint: 'Começa com https:// ou http://. Deixe em branco para um livro.',
    kindField: 'Tipo',
    titleMissing: 'Escreva um título.',
    urlInvalid: 'Use um link que comece com https:// ou http://.',
    cancel: 'Cancelar',
    create: 'Criar leitura',
    failed: 'Não foi possível criar a leitura. Tente de novo.',
  },
  /** What the status line says once a reading is created or moved. */
  outcome: {
    created: (title: string) => `Leitura “${title}” criada.`,
    openCreated: 'Abrir a anotação',
    moved: (title: string, shelf: string) => `“${title}” agora está em ${shelf}.`,
    studiedQueued:
      'Leitura marcada como lida. O registro do estudo será gravado assim que possível.',
    recordFailed: 'Leitura marcada como lida, mas o registro do estudo não pôde ser gravado.',
    unsaved: 'A anotação tem alterações que ainda não foram salvas. Tente de novo em instantes.',
    missing: 'Essa leitura não existe mais: ela foi movida ou apagada.',
    refused:
      'O cabeçalho dessa nota não pode ser mudado por aqui. Abra a anotação e mude o estado nela.',
    changed: 'A nota mudou enquanto o estado era gravado. Nada foi mudado; tente de novo.',
    failed: 'Não foi possível mudar o estado da leitura.',
  },
}
