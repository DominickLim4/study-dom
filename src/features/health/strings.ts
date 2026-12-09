import type { HealthGroup, HealthKind } from '@/vault'

const num = new Intl.NumberFormat('pt-BR')

interface KindWords {
  /** The section's heading. */
  title: string
  one: string
  many: string
  /** What the section lists and why it matters, in one sentence. */
  about: string
}

export const kindWords: Record<HealthKind, KindWords> = {
  'broken-link': {
    title: 'Links quebrados',
    one: 'link quebrado',
    many: 'links quebrados',
    about:
      'Links que não levam a nenhum arquivo. Crie a nota que falta ou corrija o nome no texto.',
  },
  orphan: {
    title: 'Notas soltas',
    one: 'nota solta',
    many: 'notas soltas',
    about:
      'Notas sem nenhum link de entrada nem de saída. Diário, blog, roadmaps, cursos e aulas, problemas, flashcards, leituras e temas de questões ficam de fora: cada um tem o seu lugar.',
  },
  'broken-card': {
    title: 'Cartões com defeito',
    one: 'cartão com defeito',
    many: 'cartões com defeito',
    about: 'Blocos de cartão que a revisão não consegue usar até serem corrigidos.',
  },
  'duplicate-card': {
    title: 'Cartões repetidos',
    one: 'cartão repetido',
    many: 'cartões repetidos',
    about: 'O mesmo cartão escrito em mais de um lugar. Ele é revisado uma vez só.',
  },
  'empty-file': {
    title: 'Arquivos vazios',
    one: 'arquivo vazio',
    many: 'arquivos vazios',
    about: 'Arquivos sem nenhum conteúdo.',
  },
  problem: {
    title: 'Problemas com erro',
    one: 'problema com erro',
    many: 'problemas com erro',
    about: 'Problemas com algo no enunciado que não pôde ser lido por inteiro.',
  },
  'track-item': {
    title: 'Itens de roadmap sem destino',
    one: 'item de roadmap sem destino',
    many: 'itens de roadmap sem destino',
    about: 'Itens de roadmap que apontam para algo que não existe.',
  },
  reading: {
    title: 'Leituras com problema',
    one: 'leitura com problema',
    many: 'leituras com problema',
    about: 'Leituras com um link que não é http nem https, ou com um campo que o app não entende.',
  },
}

function counted(group: HealthGroup): string {
  const words = kindWords[group.kind]
  return `${num.format(group.count)} ${group.count === 1 ? words.one : words.many}`
}

function joined(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} e ${parts.at(-1) ?? ''}`
}

/** The screen's one sentence, said from the report: the kinds with most findings first. */
export function healthSummary(groups: readonly HealthGroup[]): string {
  const total = groups.reduce((sum, group) => sum + group.count, 0)
  if (total === 0) return 'Tudo em ordem.'
  const largest = [...groups].sort((a, b) => b.count - a.count)
  const head = total === 1 ? 'Uma coisa para arrumar' : `${num.format(total)} coisas para arrumar`
  if (largest.length <= 3) return `${head}: ${joined(largest.map(counted))}.`
  const named = largest.slice(0, 2)
  const rest = total - named.reduce((sum, group) => sum + group.count, 0)
  return `${head}: ${named.map(counted).join(', ')} e mais ${num.format(rest)}.`
}

export function lineText(line: number): string {
  return `Linha ${num.format(line + 1)}`
}

/** Files a link names that are not notes: offering to create a note for them would be wrong. */
const NOT_A_NOTE =
  /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico|pdf|excalidraw|mp3|mp4|webm|ogg|wav|zip|json|txt|csv)$/iu

/** A broken link "Criar a nota" fits: a link (not an embed) to what would be a note. */
export function canCreateNote(link: { target: string; embed: boolean }): boolean {
  if (link.embed || link.target.trim() === '') return false
  return !NOT_A_NOTE.test(link.target.trim())
}

/** A problem's issue, in words; the field names are those of problem.md and tests.json. */
export function problemIssueText(issue: { field: string; message: string }): string {
  switch (issue.field) {
    case 'file':
      return 'o enunciado não pôde ser lido como texto'
    case 'frontmatter':
      return 'o cabeçalho do enunciado não pode ser lido'
    case 'type':
      return 'falta "type: problem" no cabeçalho'
    case 'id':
      return 'sem id no cabeçalho: tentativas não são registradas'
    case 'title':
      return 'o título não é texto'
    case 'difficulty':
      return 'a dificuldade não é easy, medium ou hard'
    case 'topics':
    case 'patterns':
      return 'há tópicos ou padrões que não são texto curto'
    case 'source':
      return 'a fonte não é um link http(s)'
    default:
      return issue.message
  }
}

/** A reading's issue, in words. */
export function readingIssueText(issue: { field: string; message: string }): string {
  switch (issue.field) {
    case 'url':
      return 'o link não é http nem https e foi ignorado'
    case 'kind':
      return 'o tipo não é artigo, vídeo, livro nem curso'
    case 'status':
      return 'o estado não é quero, lendo nem lido'
    case 'added':
      return 'a data em que foi adicionada não é uma data'
    case 'title':
      return 'o título não está numa linha só'
    default:
      return issue.message
  }
}

export const healthStrings = {
  title: 'Saúde dos dados',
  quiet:
    'Tirado do que o app já sabe das suas notas, sem abrir nenhum arquivo. Nada muda sem você clicar.',
  calm: 'Links, notas soltas, cartões, arquivos vazios, problemas, roadmaps e leituras: nada a arrumar.',
  count: (n: number) => num.format(n),
  createNote: 'Criar a nota',
  createNoteLabel: (target: string, title: string) =>
    `Criar a nota “${target}”, citada em ${title}`,
  wants: (target: string) => `Procura “${target}”`,
  embed: (target: string) => `Mostra “${target}”`,
  inFolder: (folder: string) => (folder === '' ? 'Na raiz' : `Em ${folder}`),
  cardId: (id: string) => `Cartão ${id}`,
  showAll: (n: number) => `Mostrar todos (${num.format(n)})`,
  loading: 'Conferindo seus dados…',
  building: (done: number, total: number) =>
    `Lendo seus dados: ${num.format(done)} de ${num.format(total)}…`,
  loadError: 'Não foi possível conferir seus dados.',
  retry: 'Tentar de novo',
}
