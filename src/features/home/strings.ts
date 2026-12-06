const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

export const homeStrings = {
  todayTitle: 'Para hoje',
  startReview: 'Começar revisão',
  studyNow: 'Estudar agora',
  studyNowHint: 'Revisões, um problema e a próxima aula, uma etapa de cada vez.',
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
  allTasks: 'Todas as tarefas',
  continueTitle: 'Continuar',
  recentTitle: 'Notas recentes',
  reviewsDue: (n: number) => `${count(n, 'revisão espera', 'revisões esperam')} por você hoje.`,
  noReviews: 'Nenhuma revisão para hoje.',
  reviewsLoading: 'Lendo as revisões…',
  noNotes: 'Nenhuma nota ainda. A última que você escrever fica aqui, para continuar.',
  notesLoading: 'Lendo as notas…',
  notesFailed: 'Não foi possível ler as notas agora.',
  backupNever: 'Você ainda não fez uma cópia de segurança dos seus dados.',
  backupOld: (days: number) => `Sua última cópia de segurança foi há ${String(days)} dias.`,
  exportAction: 'Fazer cópia agora',
  exporting: 'Fazendo a cópia…',
  exported: (fileName: string) => `Cópia de segurança salva: ${fileName}`,
  exportFailed: 'Não foi possível fazer a cópia. Seus dados não foram alterados.',
} as const
