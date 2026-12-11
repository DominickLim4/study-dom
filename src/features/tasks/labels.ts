// What the app shows of Tarefas before its screen is loaded: its name, its commands in the palette
// and in "Novo", its balloon in the opening, its count in the navigation, its guide, the lines of
// the pane while the screen arrives and the capture dialog's name. Small on purpose: the first
// load carries it (through ./module); the menu's own words come with the menu (./menu).

const number = (n: number) => n.toLocaleString('pt-BR')

export const tasksLabels = {
  name: 'Tarefas',
  goTasks: 'Ir para Tarefas',
  capture: 'Anotar tarefa',
  /** The item of "Novo", and what Início's guide says it makes. */
  newItem: 'Tarefa',
  thing: 'uma tarefa',
  /** Its balloon in the opening. */
  opening: 'Anote o que precisa fazer e marque o que fez.',
  /** What its count in the navigation adds to its name: "3 tarefas para hoje". */
  countSpoken: (n: number) => `${number(n)} ${n === 1 ? 'tarefa para hoje' : 'tarefas para hoje'}`,
  loading: 'Carregando as tarefas…',
  loadFailed: 'Não foi possível carregar as tarefas.',
  /** Its guide, step by step. */
  tour: {
    list: {
      title: 'Tudo o que você tem para fazer',
      text: 'Aqui aparecem as tarefas de todas as suas notas, juntas. Clique no quadradinho para marcar como feita; o menu de cada tarefa muda a data e a prioridade.',
    },
    views: {
      title: 'Três jeitos de ver',
      text: 'Hoje mostra o que vence hoje e o que ficou atrasado. Próximas mostra o que vem depois. Por nota junta as tarefas pela nota onde foram escritas.',
    },
    capture: {
      title: 'Anotar uma tarefa',
      text: 'Escreva a tarefa e ela vai para a nota do dia. Dica: dentro de qualquer nota, uma linha que começa com “[ ] ” também vira tarefa.',
    },
    keyboard: {
      title: 'Pelo teclado',
      text: 'Com uma tarefa escolhida, as setas andam pela lista, Espaço marca como feita e Enter abre a nota onde ela está.',
    },
  },
}
