const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

export const homeStrings = {
  todayTitle: 'Para hoje',
  startReview: 'Começar revisão',
  retention: {
    title: 'Linha de retenção',
    today: 'hoje',
    empty:
      'Ainda não há dias de estudo nem revisões previstas: a linha começa a se encher com o primeiro estudo registrado.',
    summary: (facts: {
      pastDays: number
      studiedDays: number
      focusMinutes: number
      futureDays: number
      forecastDue: number
    }) =>
      `Estudo em ${count(facts.studiedDays, 'dia', 'dias')} dos últimos ${String(facts.pastDays)}, ${count(facts.focusMinutes, 'minuto', 'minutos')} de foco; ${facts.forecastDue === 0 ? `nenhuma revisão prevista nos próximos ${String(facts.futureDays)} dias` : `${count(facts.forecastDue, 'revisão prevista', 'revisões previstas')} nos próximos ${String(facts.futureDays)} dias`}.`,
    pastDay: (label: string, studied: boolean, minutes: number, due: number | null) =>
      `${label}: ${studied ? (minutes > 0 ? `estudo, ${count(minutes, 'minuto', 'minutos')} de foco` : 'estudo') : 'sem estudo'}${due === null || due === 0 ? '' : `; ${count(due, 'revisão vence', 'revisões vencem')} hoje`}.`,
    futureDay: (label: string, due: number) =>
      `${label}: ${due === 0 ? 'nenhuma revisão prevista' : count(due, 'revisão prevista', 'revisões previstas')}.`,
    daysAgo: (n: number) => (n === 0 ? 'hoje' : `há ${String(n)} ${n === 1 ? 'dia' : 'dias'}`),
    daysAhead: (n: number) => `+${String(n)} ${n === 1 ? 'dia' : 'dias'}`,
  },
  progress: {
    title: 'Progresso',
    loading: 'Lendo o registro de estudo…',
    failed: 'Não foi possível ler o registro de estudo.',
    what: 'O quê',
    today: 'Hoje',
    weekCol: 'Esta semana',
    all: 'Sempre',
    rows: {
      focusMinutes: 'Minutos de foco',
      attempts: 'Tentativas',
      problemsSolved: 'Problemas resolvidos',
      reviews: 'Revisões',
      lessonsDone: 'Aulas concluídas',
      notesStudied: 'Notas estudadas',
      streak: 'Sequência',
    },
    streak: (current: number, longest: number) =>
      `Sequência: ${count(current, 'dia', 'dias')} (a maior: ${count(longest, 'dia', 'dias')})`,
    streakCell: (current: number, longest: number) =>
      `${count(current, 'dia', 'dias')} agora, a maior ${count(longest, 'dia', 'dias')}`,
    weekLine: (minutes: number, reviews: number, attempts: number) =>
      `Esta semana: ${count(minutes, 'minuto', 'minutos')} de foco, ${count(reviews, 'revisão', 'revisões')}, ${count(attempts, 'tentativa', 'tentativas')}`,
  },
  allTasks: 'Todas as tarefas',
  recentTitle: 'Notas recentes',
  noNotes: 'Nenhuma nota ainda.',
  notesLoading: 'Lendo as notas…',
  notesFailed: 'Não foi possível ler as notas do índice.',
  root: 'raiz do vault',
  backupNever:
    'Este vault nunca foi exportado. Ele existe só neste navegador; um .zip exportado é a cópia que sobrevive a uma limpeza dos dados do site.',
  backupOld: (days: number) =>
    `A última exportação foi há ${String(days)} dias. Uma cópia nova guarda o que mudou desde então.`,
  exportAction: 'Exportar vault',
  exported: (fileName: string) => `Exportado: ${fileName}`,
  exportFailed: 'A exportação falhou. O vault não foi alterado.',
} as const
