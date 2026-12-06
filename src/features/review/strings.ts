import type { ReviewRating } from '@/vault'

const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`
const dayMonth = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

/** A local 'AAAA-MM-DD' as a date at noon. */
function dateOf(text: string): Date {
  const [year = 1970, month = 1, day = 1] = text.split('-').map(Number)
  const date = new Date(2000, month - 1, day, 12)
  date.setFullYear(year)
  return date
}

/** How long until a rating's next review, short: '1 min', '10 min', '3 h', '4 dias', '2 meses'. */
export function intervalText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${num.format(minutes)} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${num.format(hours)} h`
  const days = Math.round(hours / 24)
  if (days < 30) return count(days, 'dia', 'dias')
  const months = Math.round(days / 30)
  if (months < 12) return count(months, 'mês', 'meses')
  return count(Math.round(days / 365), 'ano', 'anos')
}

/** Time spent, plainly: '45 s', '6 min', '1 h 5 min'. */
export function durationText(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${num.format(seconds)} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${num.format(minutes)} min`
  return `${num.format(Math.floor(minutes / 60))} h ${num.format(minutes % 60)} min`
}

export const reviewStrings = {
  title: 'Revisão',
  loading: 'Montando a fila de hoje…',
  loadError: 'Não foi possível ler a fila de revisão agora.',
  retry: 'Tentar de novo',
  due: 'Vencidos',
  fresh: 'Novos',
  doneToday: 'Feitos hoje',
  start: 'Começar revisão',
  startHint: 'Enter',
  nothingToday: 'Nada para revisar agora.',
  nextDay: (date: string, due: number) =>
    `A próxima revisão vence ${dayMonth.format(dateOf(date))}: ${count(due, 'item', 'itens')}.`,
  laterToday: (n: number) =>
    `${count(n, 'cartão volta', 'cartões voltam')} mais tarde hoje, no fim dos passos de aprendizado.`,
  noneSoon:
    'Nenhum cartão vence nos próximos 30 dias. Crie um pacote de flashcards, ou digite /Cartão dentro de uma nota para escrever um cartão.',
  howToWrite: 'Para escrever um cartão, digite /Cartão numa nota.',
  duplicates: (n: number) =>
    n === 1
      ? 'Um cartão tem o mesmo id em mais de uma nota: é um cartão só, com várias fontes.'
      : `${String(n)} cartões têm o mesmo id em mais de uma nota: cada um é um cartão só, com várias fontes.`,
  broken: (n: number) =>
    n === 1
      ? 'Um bloco “card” não pôde ser lido e fica fora da fila.'
      : `${String(n)} blocos “card” não puderam ser lidos e ficam fora da fila.`,
  at: (title: string, line: number) => `${title}, linha ${String(line + 1)}`,
  mix: 'Misturar assuntos',
  mixHint:
    'Alterna notas, tópicos e padrões a cada item e acrescenta algumas perguntas de aulas que você já concluiu. Vale só neste aparelho.',
  mixLoading: 'Separando perguntas de aulas concluídas…',

  session: {
    label: 'Sessão de revisão',
    progress: (done: number, left: number) =>
      `${count(done, 'feita', 'feitas')} · ${count(left, 'na fila', 'na fila')}`,
    end: 'Encerrar',
    endKey: 'Esc',
    card: 'Cartão',
    from: (title: string) => `de ${title}`,
    sources: (n: number) =>
      `Este cartão está em ${String(n)} notas (o mesmo id); a revisão vale para todas.`,
    gone: 'Este cartão já foi revisado em outro lugar. Avaliar de novo registra outra revisão.',
    show: 'Mostrar resposta',
    showKey: 'Espaço',
    answer: 'Resposta',
    ratings: { 1: 'De novo', 2: 'Difícil', 3: 'Bom', 4: 'Fácil' } satisfies Record<
      ReviewRating,
      string
    >,
    /** Under each rating, when the item comes back; the button's name is what it shows. */
    ratingInterval: (interval: string) => `volta em ${interval}`,
    openSource: 'Abrir a fonte',
    openSourceKey: 'F',
    problem: 'Problema para refazer',
    problemHint:
      'Resolva de novo no espaço do problema e conclua a tentativa: a tentativa é a revisão.',
    openProblem: 'Abrir o problema',
    openProblemKey: 'Enter',
    skipProblem: 'Deixar para depois',
    skipKey: 'P',
    waiting: 'Lendo a fila…',
    recordFailed: 'A avaliação não pôde ser registrada. O cartão continua na fila.',
    queued: 'Avaliação guardada neste aparelho; vai para seus dados em seguida.',
    keys: 'Espaço mostra a resposta · 1 a 4 avaliam · F abre a fonte ao lado · Esc encerra',
    problemKeys: 'Enter abre o problema ao lado · P deixa para depois · Esc encerra',
    frontImage: 'Imagem da frente do cartão',
    backImage: 'Imagem do verso do cartão',
    imageLoading: 'Carregando imagem…',
    imageProblem: 'A imagem deste cartão não pôde ser mostrada.',
    practice: 'Prática solta',
    practiceFrom: (lesson: string, course: string) => `de ${lesson}, ${course}`,
    practiceHint:
      'Fora da revisão espaçada: responder não muda quando nada volta. A resposta fica no histórico da aula, como se respondesse lá.',
    continue: 'Continuar',
    continueKey: 'Enter',
    practiceKeys: 'Responda e siga com Continuar · Esc encerra',
  },

  summary: {
    title: 'Sessão encerrada',
    reviewed: 'Revisados',
    byRating: 'Por avaliação',
    problems: 'Problemas refeitos',
    practiced: 'Prática solta',
    time: 'Tempo',
    remaining: 'Restam hoje',
    back: 'Voltar',
  },
}

export { count as countText }
