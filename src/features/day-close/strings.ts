const num = new Intl.NumberFormat('pt-BR')

export const dayCloseStrings = {
  title: 'Fechar o dia',
  loading: 'Lendo o seu dia…',
  loadFailed: 'Não foi possível ler os números de hoje. Tente abrir de novo daqui a pouco.',
  todayHeading: 'Hoje',
  facts: {
    focus: 'Foco',
    focusValue: (minutes: number) => `${num.format(minutes)} min`,
    reviews: 'Revisões',
    problems: 'Problemas',
    problemsValue: (tried: number, solved: number) =>
      tried === 0
        ? '0'
        : `${num.format(tried)} ${tried === 1 ? 'tentado' : 'tentados'}, ${num.format(solved)} ${solved === 1 ? 'resolvido' : 'resolvidos'}`,
    lessons: 'Aulas concluídas',
    points: 'Pontos',
  },
  value: (n: number) => num.format(n),
  doneHeading: 'Concluídas hoje',
  doneEmpty: 'Nenhuma tarefa concluída hoje.',
  tomorrowHeading: 'Para amanhã',
  tomorrowEmpty: 'Nada marcado para amanhã.',
  more: (n: number) => `e mais ${num.format(n)}`,
  howLabel: 'Como foi?',
  howHint:
    'O que rendeu, o que travou, o que fica para amanhã. Fica neste aparelho até você fechar.',
  closedBefore:
    'Você já fechou o dia hoje. Fechar de novo acrescenta outro fechamento à nota de hoje; o anterior fica como está.',
  where: 'O resumo e o seu texto vão para a nota de hoje, numa seção “Fechamento”.',
  later: 'Agora não',
  close: 'Fechar o dia',
  blocked: {
    text: 'O texto deixa um bloco de código ou um comentário aberto. Feche-o e tente de novo.',
    daily:
      'A nota de hoje termina dentro de um bloco de código ou comentário aberto. Feche-o na nota e tente de novo.',
  },
  unsaved:
    'A nota de hoje tem alterações que ainda não foram salvas. Salve a nota e tente de novo.',
  failed: 'Não foi possível escrever na nota de hoje. Nada foi alterado.',
} as const
