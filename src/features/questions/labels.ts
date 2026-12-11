// What the app shows of Questões before its screen is loaded: its name, its commands in the palette
// and in "Novo", its menu in the menu bar, its guide, the lines of the pane while the screen arrives
// and what is said once a dialog wrote something. Small on purpose: the first load carries it
// (through ./module), never the screen's own texts (./strings).
export const questionsLabels = {
  name: 'Questões',
  goQuestions: 'Ir para Questões',
  newQuestion: 'Nova questão',
  newQuestionTopic: 'Novo tema de questões',
  importQuestions: 'Importar questões…',
  generateQuestions: 'Gerar questões com IA',
  /** The items of "Novo". */
  newItem: 'Questão',
  newTopicItem: 'Tema de questões',
  /** The item of its menu in the menu bar. */
  bank: 'Todos os temas',
  /** The action offered once a dialog wrote questions or made a topic. */
  openTopic: 'Abrir o tema',
  /** Its guide, step by step. */
  tour: {
    topics: {
      title: 'Temas de questões',
      text: 'Cada tema é um arquivo de questões, de múltipla escolha ou de certo ou errado. As questões das aulas aparecem sozinhas em Dos cursos. Ao lado de cada tema: quantas há, quantas você respondeu e o acerto.',
    },
    practice: {
      title: 'Praticar',
      text: 'Marque um ou mais temas e monte a prática: quantas questões, quais delas e quando ver a correção.',
    },
    write: {
      title: 'Escrever e importar',
      text: 'No menu ⋯ ficam Novo tema, Importar questões e Gerar com IA, que prepara um pedido para você colar numa IA de sua escolha.',
    },
    answer: {
      title: 'Responder',
      text: 'Na prática, o número ou a letra de uma alternativa a marca e Enter responde. Se sair no meio, a prática fica guardada neste aparelho para você continuar.',
    },
  },
  loading: 'Lendo as questões…',
  loadFailed: 'Não foi possível carregar as questões.',
}
