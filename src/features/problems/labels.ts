// What the app shows of Problemas before its screens are loaded: its name, its commands in the
// palette and in "Novo", its balloon in the opening, its menu in the menu bar, its guide, the lines
// of the pane while the screens arrive, and what is said when a problem is made or its changes are
// recovered. Small on purpose: the first load carries it (through ./module), never the screens'
// own texts (./strings).
export const problemsLabels = {
  name: 'Problemas',
  goProblems: 'Ir para Problemas',
  newProblem: 'Novo problema',
  runTests: 'Executar testes',
  concludeAttempt: 'Concluir tentativa',
  /** The item of "Novo". */
  newItem: 'Problema',
  /** Its balloon in the opening. */
  opening: 'Pratique resolvendo exercícios de código.',
  loading: 'Carregando os problemas…',
  loadFailed: 'Não foi possível carregar os problemas.',
  retry: 'Tentar de novo',
  created: (title: string) => `Problema “${title}” criado.`,
  recovered: (name: string) => `Alterações recuperadas e salvas em ${name}.`,
  recoveryNeedsYou: (name: string) =>
    `${name} tem alterações recuperadas que precisam da sua escolha: abra o problema.`,
  /** Its menu in the menu bar. */
  menu: {
    reading: 'Lendo…',
    none: 'Nenhum problema ainda',
    byTopic: 'Por tópico',
    byDifficulty: 'Por dificuldade',
    noTopics: 'Nenhum problema com tópico',
    difficulty: { easy: 'Fácil', medium: 'Médio', hard: 'Difícil' },
    recent: 'Recentes',
    /** "grafos, 2": a topic or a difficulty and its count, as said. */
    countSpoken: (label: string, n: number) => `${label}, ${n.toLocaleString('pt-BR')}`,
  },
  /** Its guide, step by step. */
  tour: {
    list: {
      title: 'Treino de algoritmos',
      text: 'Cada problema tem um enunciado, uma função para você escrever e casos de teste que rodam aqui mesmo. A lista mostra a dificuldade e como foram suas tentativas.',
    },
    create: {
      title: 'Novo problema',
      text: 'Guia você passo a passo pelo enunciado, pela função e pelos casos de teste.',
    },
    filters: {
      title: 'Achar o próximo',
      text: 'Filtre por tópico, padrão, dificuldade ou situação para escolher o que treinar agora.',
    },
    more: {
      title: 'Importar',
      text: 'No menu ⋯, Importar problemas traz uma lista pronta.',
    },
    solve: {
      title: 'Resolver',
      text: 'Abra um problema, escreva a solução e clique em Executar para rodar os testes. No fim, Concluir tentativa guarda como foi, e o problema volta na Revisão para você refazer.',
    },
  },
}
