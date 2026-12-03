const count = new Intl.NumberFormat('pt-BR')

function plural(value: number, one: string, many: string): string {
  return `${count.format(value)} ${value === 1 ? one : many}`
}

export const tasksStrings = {
  title: 'Tarefas',
  views: {
    label: 'Visão',
    hoje: 'Hoje',
    proximas: 'Próximas',
    'por-nota': 'Por nota',
  },

  sections: {
    overdue: 'Atrasadas',
    today: 'Vence hoje',
    undated: 'Sem data',
  },

  row: {
    actions: (task: string) => `Ações da tarefa: ${task}`,
    openNote: (title: string) => `Abrir a nota ${title}`,
    overdue: 'atrasada',
    priority: { high: 'Prioridade alta', medium: 'Prioridade média', low: 'Prioridade baixa' },
    untitled: 'Tarefa sem texto',
  },

  menu: {
    date: 'Data',
    today: 'Hoje',
    tomorrow: 'Amanhã',
    nextWeek: 'Próxima semana',
    noDate: 'Sem data',
    priority: 'Prioridade',
    high: 'Alta',
    medium: 'Média',
    low: 'Baixa',
    noPriority: 'Sem prioridade',
    open: 'Abrir nota',
  },

  folded: {
    show: (done: number) => `Mostrar ${plural(done, 'concluída', 'concluídas')}`,
    hide: (done: number) => `Ocultar ${plural(done, 'concluída', 'concluídas')}`,
  },

  counts: {
    open: (value: number) => plural(value, 'aberta', 'abertas'),
    tasks: (value: number) => plural(value, 'tarefa', 'tarefas'),
  },

  states: {
    none: 'Nenhuma tarefa ainda. Aqui fica o que você tem para fazer, por dia ou por nota.',
    howTo:
      'Use “Anotar tarefa” para escrever a primeira. Dentro de uma nota, uma linha que começa com “[ ] ” também vira tarefa.',
    nothingToday: 'Nada vence hoje.',
    nothingUpcoming: 'Nenhuma tarefa aberta com data futura ou sem data.',
    allDone: 'Todas as tarefas das notas estão concluídas.',
    building: 'Lendo as notas; as tarefas aparecem em seguida.',
    loading: 'Lendo as tarefas…',
    error: 'Não foi possível ler as tarefas agora.',
    retry: 'Tentar de novo',
  },

  hint: 'Setas movem, Espaço marca, Enter abre a nota; Shift+F10 abre o menu da tarefa.',

  status: {
    done: 'Tarefa concluída.',
    reopened: 'Tarefa reaberta.',
    updated: 'Tarefa atualizada.',
    stale: 'A nota mudou; a lista foi atualizada',
    missing: (title: string) => `A nota ${title} não existe mais; a tarefa não foi alterada.`,
    unsaved: (title: string) =>
      `A nota ${title} tem texto que não pôde ser salvo; a tarefa não foi alterada.`,
    writeFailed: 'Não foi possível gravar a tarefa.',
    retry: 'Tentar de novo',
    captured: 'Tarefa anotada na nota de hoje.',
    openNote: 'Abrir nota',
    captureUnsaved: 'A nota de hoje tem texto que não pôde ser salvo; a tarefa não foi anotada.',
    captureBlocked:
      'A nota de hoje termina dentro de um bloco de código ou comentário aberto; a tarefa não foi anotada.',
    captureFailed: 'Não foi possível anotar a tarefa; o texto continua no campo.',
  },

  capture: {
    title: 'Anotar tarefa',
    field: 'Tarefa',
    placeholder: 'Anotar uma tarefa…',
    submit: 'Anotar',
    date: 'Data da tarefa',
    priority: 'Prioridade da tarefa',
    /** Short enough for the date choices to fit a phone. */
    nextWeek: 'Próx. semana',
  },
} as const
