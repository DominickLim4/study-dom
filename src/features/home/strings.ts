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
  blocks: {
    'study-now': {
      name: 'Estudar agora',
      description: 'O botão que monta uma sessão com revisões, um problema e a próxima aula.',
    },
    'first-steps': {
      name: 'Primeiros passos',
      description: 'Os três primeiros passos, enquanto ainda faltam.',
    },
    retention: {
      name: 'Linha de retenção',
      description: 'Os dias de estudo para trás e as revisões previstas para a frente.',
    },
    today: { name: 'Para hoje', description: 'As tarefas de hoje e o campo para anotar uma nova.' },
    continue: {
      name: 'Continuar',
      description: 'As revisões que esperam e as notas mexidas por último.',
    },
    'close-day': {
      name: 'Fechar o dia',
      description: 'O resumo do dia e um espaço para dizer como foi; aparece mais à noite.',
    },
  },
  arrange: {
    open: 'Organizar Início',
    title: 'Organizar Início',
    intro:
      'Desligue o que não quer ver e arraste para mudar a ordem. Vale para todos os aparelhos com estes dados.',
    list: 'Blocos do Início',
    restore: 'Restaurar o padrão',
    restored: 'Ordem e blocos do Início de volta ao padrão.',
    done: 'Pronto',
    loading: 'Abrindo a organização do Início…',
    loadFailed: 'Não foi possível abrir a organização do Início.',
    unreadable:
      'As configurações dos seus dados não puderam ser lidas, então a ordem do Início não pode ser salva agora. O Início continua no padrão.',
    nothingShown:
      'Todos os blocos estão escondidos. Use “Organizar Início” para mostrar algum de novo.',
  },
  closeDay: {
    title: 'Fechar o dia',
    early: 'Quando terminar de estudar, feche o dia com um resumo na nota de hoje.',
    evening: 'O dia está acabando. Veja o que você estudou e escreva como foi, na nota de hoje.',
    closed: 'Você já fechou o dia hoje. Dá para fechar de novo; o fechamento anterior fica.',
    action: 'Fechar o dia',
  },
} as const
