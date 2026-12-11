import type { TourStep } from '@/kernel'

// What the app shows of Cursos before its screens are loaded: its name, its commands in the palette
// (the three it declares and the ten that follow the course on screen) and in "Novo", its
// balloon in the opening, its row in Configurações, its two guides, the lines of the pane while the
// screens arrive, and what is said when a lesson is done or a link leads nowhere. Small on purpose:
// the first load carries it, never the screens' own texts (./strings); the menu's own words come
// with the menu (./menu).

export const coursesLabels = {
  name: 'Cursos',
  /** The course screen's guide, named as the place it explains. */
  courseArea: 'Curso',
  goCourses: 'Ir para Cursos',
  newCourse: 'Novo curso',
  importPackage: 'Importar curso ou problema',
  concludeLesson: 'Concluir aula',
  writeCourse: 'Escrever no curso',
  readCourse: 'Ler o curso',
  markSelection: 'Marcar trecho selecionado',
  commentSelection: 'Comentar trecho selecionado',
  showMarks: 'Ver marcas da aula',
  notesBeside: 'Abrir notas ao lado do curso',
  closeNotesBeside: 'Fechar notas ao lado do curso',
  swapNotesBeside: 'Trocar curso e notas de lado',
  trashCourse: 'Mover curso para a lixeira…',
  showTopics: 'Mostrar tópicos do curso',
  hideTopics: 'Recolher tópicos do curso',
  /** The words the palette also finds each command by, by its id. */
  keywords: {
    'nav.courses': ['cursos', 'aulas', 'courses', 'estudar'],
    'courses.new': ['curso', 'novo', 'gerar', 'ia', 'assistente', 'course'],
    'courses.import': ['importar', 'pacote', 'zip', 'curso', 'problema', 'import'],
    'courses.conclude': ['concluir', 'aula', 'terminar', 'lesson'],
    'courses.write': ['escrever', 'editar', 'curso', 'aula', 'modo', 'write'],
    'courses.read': ['ler', 'leitura', 'visualizar', 'curso', 'aula', 'modo', 'read'],
    'courses.mark': ['marca-texto', 'marcar', 'destacar', 'grifar', 'trecho', 'highlight'],
    'courses.comment': ['comentar', 'comentário', 'nota', 'trecho', 'marca-texto', 'comment'],
    'courses.marks': ['marcas', 'marca-texto', 'comentários', 'destaques', 'lista'],
    'courses.notesBeside': [
      'notas ao lado',
      'bloco de notas',
      'dividir',
      'tela dividida',
      'anotar',
      'curso',
    ],
    'courses.swapBeside': ['trocar', 'lado', 'notas ao lado', 'inverter', 'curso'],
    'courses.trash': ['apagar', 'excluir', 'deletar', 'remover', 'lixeira', 'curso', 'delete'],
    'courses.topics': ['tópicos', 'topicos', 'sumário', 'barra', 'curso', 'aulas'],
  },
  /** The items of "Novo", and what Início's guide says the first makes. */
  newItem: 'Curso',
  thing: 'um curso',
  importItem: 'Importar curso ou problema…',
  /** Its balloon in the opening. */
  opening: 'Siga aulas no seu ritmo, uma de cada vez.',
  loading: 'Carregando os cursos…',
  loadFailed: 'Não foi possível carregar os cursos.',
  lessonDone: (title: string) => `Aula “${title}” concluída.`,
  lessonDoneQueued:
    'Aula concluída. O registro ficou neste aparelho e vai para seus dados em seguida.',
  recordFailed: 'Não foi possível registrar. Tente de novo.',
  linkMissing: (target: string) => `Nenhuma nota chamada “${target}”.`,
  /** Its row in Configurações › Revisão, and the switch inside it. */
  settings: {
    title: 'Aulas',
    text: 'Vale neste dispositivo.',
    pretest: 'Perguntar antes da aula',
    pretestText:
      'Ao abrir uma aula ainda não concluída, até três perguntas dela aparecem antes do texto.',
  },
}

/**
 * Its two guides, step by step: the list's (the area's, id 'courses') and the course screen's own
 * (id 'course'). The ids stay those: the guides a device has seen stay seen.
 */
export const coursesTours: { list: readonly TourStep[]; course: readonly TourStep[] } = {
  list: [
    {
      title: 'Seus cursos',
      text: 'Um curso junta aulas em ordem, com exemplos e exercícios. Cada curso mostra quantas aulas você já fez e qual é a próxima; Continuar leva direto a ela.',
      target: 'courses-list',
    },
    {
      title: 'Montar um curso',
      text: 'Novo curso monta um curso passo a passo: diga o assunto e o nível, e o app prepara um pedido para você colar numa IA. Cole a resposta de volta e o curso fica pronto.',
      target: 'courses-new',
    },
    {
      title: 'Já tem um curso pronto?',
      text: 'No menu ⋯, Importar curso traz um curso que alguém preparou.',
      target: 'courses-more',
    },
    {
      title: 'Estudar um curso',
      text: 'Ao abrir um curso, as aulas ficam à esquerda e o texto no centro. Leia, faça os exercícios e clique em Concluir aula no fim: o avanço sobe sozinho.',
      target: null,
    },
  ],
  course: [
    {
      title: 'As aulas do curso',
      text: 'À esquerda ficam as aulas, em módulos que abrem e fecham. A aula aberta tem uma barra ao lado; as concluídas, um visto. O filtro acha uma aula pelo nome.',
      target: 'course-topics',
    },
    {
      title: 'Mais espaço para ler',
      text: 'Este botão recolhe as aulas para o texto ocupar a tela, e as traz de volta. Numa tela estreita, elas abrem por cima do texto.',
      target: 'course-topics-toggle',
    },
    {
      title: 'Ler, escrever e a largura',
      text: 'No menu ⋯, Escrever abre a aula no editor, como um post de blog, e Voltar a ler mostra como fica. Ali também fica a largura: Confortável mantém as linhas curtas; Ampla abre espaço para código, tabelas e imagens.',
      target: 'course-mode',
      optional: true,
    },
    {
      title: 'De uma aula para a outra',
      text: 'No fim de cada aula, Concluir aula marca o avanço; Anterior e Próxima levam às aulas vizinhas.',
      target: 'course-steps',
      optional: true,
    },
  ],
}
