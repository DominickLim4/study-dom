// The words of the menu bar's menus, loaded with them (not in the first load).

export const menubarStrings = {
  label: 'Áreas',
  loading: 'Lendo…',
  seeAll: (n: number) => `Ver todos (${n.toLocaleString('pt-BR')})…`,
  home: 'Início',
  daily: 'Nota de hoje',
  profile: 'Perfil',
  tasks: { hoje: 'Hoje', proximas: 'Próximas', 'por-nota': 'Por nota' },
  tasksSpoken: {
    hoje: (n: number) => `Hoje, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'tarefa' : 'tarefas'}`,
    proximas: (n: number) =>
      `Próximas, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'tarefa' : 'tarefas'}`,
    'por-nota': (n: number) =>
      `Por nota, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'nota com tarefas' : 'notas com tarefas'}`,
  },
  reviewNow: 'Revisar agora',
  reviewNowSpoken: (n: number) =>
    `Revisar agora, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'revisão' : 'revisões'}`,
  reviewNone: 'Nenhuma revisão pendente',
  myNotes: 'Minhas notas',
  recent: 'Recentes',
  allNotes: 'Todas as notas recentes',
  noNotes: 'Nenhuma nota ainda',
  noCourses: 'Nenhum curso ainda',
  noCategory: 'Sem categoria',
  nextLesson: 'Próxima aula',
  lessons: 'Aulas',
  allDone: 'Todas as aulas concluídas',
  noLessons: 'O sumário ainda não tem aulas',
  lessonDone: 'concluída',
  lessonPending: 'a gerar',
  openCourse: 'Ver o curso inteiro…',
  progress: (done: number, total: number) =>
    `${done.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')}`,
  progressSpoken: (label: string, done: number, total: number) =>
    `${label}, ${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`,
  noTracks: 'Nenhum roadmap ainda',
  noDecks: 'Nenhum pacote ainda',
  readingQueue: 'Fila de leitura',
  dueSpoken: (label: string, n: number) =>
    `${label}, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'cartão para hoje' : 'cartões para hoje'}`,
  noProblems: 'Nenhum problema ainda',
  questionBank: 'Todos os temas',
  byTopic: 'Por tópico',
  byDifficulty: 'Por dificuldade',
  noTopics: 'Nenhum problema com tópico',
  difficulty: { easy: 'Fácil', medium: 'Médio', hard: 'Difícil' },
  countSpoken: (label: string, n: number) => `${label}, ${n.toLocaleString('pt-BR')}`,
  labels: 'Marcadores',
  noLabels: 'Nenhum marcador ainda',
  noPosts: 'Nenhum post publicado ainda',
} as const
