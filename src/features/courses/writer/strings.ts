import type { CourseEditRefusal, CourseImageRefusal } from '@/vault'

// The words of the course's write mode, in one place (as the feature's other strings).

const plural = (n: number, one: string, many: string) =>
  n === 1 ? `1 ${one}` : `${n.toLocaleString('pt-BR')} ${many}`

export const writerStrings = {
  mode: 'Modo do curso',
  read: 'Ler',
  write: 'Escrever',
  preview: 'Visualizar',
  previewHint: 'Ver a aula como ela vai ser lida',
  openInNotes: 'Abrir no editor de notas',
  details: 'Dados do curso',

  // ---- the lesson panel --------------------------------------------------------------------
  writingLesson: (n: number, total: number) => `Escrevendo a aula ${String(n)} de ${String(total)}`,
  lessonTitle: 'Título da aula',
  lessonTitleHint: 'Enter grava. O nome do arquivo não muda, então os links continuam valendo.',
  module: 'Módulo',
  noModule: 'Sem módulo (antes do primeiro)',
  position: 'Posição',
  positionOf: (n: number, total: number) => `${String(n)}ª de ${String(total)}`,
  outlineSaving: 'Gravando o sumário…',
  outlineSaved: 'Sumário salvo',
  titleSaved: (title: string) => `Título da aula: “${title}”.`,
  moved: (module: string | null, position: number) =>
    module === null
      ? `Aula movida para antes do primeiro módulo, na posição ${String(position)}.`
      : `Aula movida para “${module}”, na posição ${String(position)}.`,
  pendingTitle: 'Esta aula ainda não tem texto',
  pendingText:
    'Ela está no sumário, mas o arquivo dela ainda não existe. Crie-a vazia para escrever aqui, ou gere o texto com uma IA.',
  createEmpty: 'Criar aula vazia',
  created: (title: string) => `Aula “${title}” criada; pode escrever.`,

  // ---- the course with nothing yet, and its overview in write mode --------------------------
  emptyTitle: 'Um curso começa pela primeira aula',
  emptyText:
    'Dê um título à aula e escreva o texto ao lado, com títulos, listas, imagens e atividades. Módulos agrupam aulas quando o curso crescer.',
  firstLesson: 'Adicionar a primeira aula',
  firstLessonMissing: 'Dê um título à aula, com letras ou números.',
  overviewText:
    'Escolha uma aula à esquerda para escrever. Lá também ficam Nova aula, Novo módulo e a ordem das aulas: arraste pela alça ou use ↑ e ↓ nela.',
  noDescription: 'Sem apresentação.',
  noLevel: 'Nível não definido',
  noCategory: 'Sem categoria',

  // ---- the structure in the topics ----------------------------------------------------------
  structure: 'Estrutura do curso',
  newLesson: 'Nova aula',
  newModule: 'Novo módulo',
  newLessonIn: (module: string) => `Nova aula em ${module}`,
  lessonName: 'Título da nova aula',
  moduleName: 'Nome do módulo',
  renameLesson: 'Renomear',
  renameModule: 'Renomear módulo',
  renameField: (name: string) => `Novo título de ${name}`,
  renameModuleField: (name: string) => `Novo nome de ${name}`,
  renameHint: 'Enter grava, Esc cancela.',
  lessonMenu: (title: string) => `Ações da aula ${title}`,
  moduleMenu: (name: string) => `Ações do módulo ${name}`,
  handle: (title: string) => `Mover ${title}`,
  moduleHandle: (name: string) => `Mover o módulo ${name}`,
  handleHint: 'Arraste, ou use ↑ e ↓ para mudar de lugar.',
  moveTo: 'Mover para…',
  moveUp: 'Mover para cima',
  moveDown: 'Mover para baixo',
  loose: 'Antes do primeiro módulo',
  trash: 'Mover para a lixeira',
  removeModule: 'Remover módulo',
  removeModuleTitle: (name: string) => `Remover o módulo “${name}”?`,
  removeModuleText: (lessons: number, into: string | null) =>
    lessons === 0
      ? 'O módulo está vazio: só o título sai do sumário.'
      : into === null
        ? `Só o título sai do sumário. ${plural(lessons, 'aula passa', 'aulas passam')} para antes do primeiro módulo; nenhuma aula é apagada.`
        : `Só o título sai do sumário. ${plural(lessons, 'aula passa', 'aulas passam')} para o módulo “${into}”, o anterior; nenhuma aula é apagada.`,
  removeModuleConfirm: 'Remover módulo',
  moduleRemoved: (name: string) => `Módulo “${name}” removido; as aulas dele continuam no curso.`,
  lessonAdded: (title: string) => `Aula “${title}” criada.`,
  moduleAdded: (name: string) => `Módulo “${name}” criado.`,
  moduleRenamed: (name: string) => `Módulo renomeado para “${name}”.`,
  moduleMoved: (name: string, n: number, total: number) =>
    `Módulo ${name}: ${String(n)} de ${String(total)}.`,
  lessonTrashed: (title: string) => `Aula “${title}” foi para a lixeira.`,
  lessonUnlinked: (title: string) =>
    `Aula “${title}” saiu do sumário; o arquivo ficou onde estava, porque não é só deste curso.`,
  undo: 'Desfazer',
  dismiss: 'Dispensar',
  pendingShort: 'a gerar',
  undone: (title: string) => `Aula “${title}” voltou ao curso.`,
  dropHere: 'Soltar aqui',
  moduleEmpty: 'Nenhuma aula neste módulo. Arraste uma para cá ou use Nova aula.',
  orphanTitle: 'A aula foi criada, mas não entrou no sumário',
  orphanText: (name: string) =>
    `O curso mudou enquanto a aula era criada (em outra aba, por exemplo). O arquivo “${name}” está na pasta do curso.`,
  orphanRetry: 'Tentar de novo',
  orphanTrash: 'Mover para a lixeira',
  orphanLinked: 'A aula entrou no sumário.',
  orphanTrashed: 'O arquivo da aula foi para a lixeira.',

  // ---- what an operation answered --------------------------------------------------------------
  conflict:
    'O curso mudou fora daqui (outra aba ou outro aparelho). A estrutura foi lida de novo; confira e repita, se ainda quiser.',
  missing: 'O arquivo do curso ou da aula não está mais lá. A estrutura foi lida de novo.',
  partly: (title: string) =>
    `O título da aula “${title}” foi gravado, mas o sumário mudou fora daqui e ficou com o nome antigo. Tente de novo.`,
  failed: 'Não foi possível gravar agora. Nada se perdeu; tente de novo.',
  refused: {
    'not-found': 'Essa aula ou esse módulo não está mais no sumário.',
    invalid: 'Esse nome não pode ser usado: escreva ao menos uma letra ou número, numa linha só.',
    limit: 'O curso chegou ao limite de aulas ou módulos.',
    repeated:
      'Esta aula aparece mais de uma vez no sumário. Corrija no editor de notas antes de movê-la.',
    unsafe:
      'O sumário deste curso tem uma forma que o app não sabe mudar com segurança. Edite-o no editor de notas.',
    frontmatter:
      'O cabeçalho do arquivo do curso tem uma forma que o app não sabe mudar. Edite-o no editor de notas.',
    presentation:
      'A apresentação deste curso tem mais de um parágrafo; edite-a no editor de notas.',
    'course-id':
      'Este curso não tem identificador, então uma aula nova não saberia de que curso é. Abra o curso no editor de notas e acrescente uma linha “id”.',
    unsaved:
      'Há texto não salvo neste curso ou nesta aula. Ele foi mantido; resolva o aviso da aula e tente de novo.',
  } satisfies Record<CourseEditRefusal, string>,

  // ---- course details ----------------------------------------------------------------------
  detailsTitle: 'Dados do curso',
  detailsIntro: 'Como o curso aparece na lista e na apresentação.',
  courseTitle: 'Título do curso',
  description: 'Apresentação',
  descriptionHint: 'Um parágrafo sobre o que o curso ensina.',
  descriptionLocked:
    'A apresentação deste curso tem mais de um parágrafo, então ela é editada no editor de notas.',
  level: 'Nível',
  category: 'Categoria',
  categoryHint: 'Do mais amplo ao mais específico, separados por /. Ex.: Backend/Python',
  categoryInvalid:
    'Use de 1 a 4 nomes separados por /, cada um com letras, números, espaço ou . , + # & ( ) - (até 60 caracteres).',
  titleMissing: 'O curso precisa de um título.',
  save: 'Salvar',
  cancel: 'Cancelar',
  detailsSaved: 'Dados do curso salvos.',

  // ---- the toolbar's activity tool and its forms ---------------------------------------------
  activity: 'Atividade',
  activityMenu: 'Inserir uma atividade',
  kinds: { quiz: 'Pergunta de múltipla escolha', card: 'Cartão', exercise: 'Exercício' },
  insertTitle: {
    quiz: 'Nova pergunta de múltipla escolha',
    card: 'Novo cartão',
    exercise: 'Novo exercício',
  },
  editTitle: { quiz: 'Editar pergunta', card: 'Editar cartão', exercise: 'Editar exercício' },
  insert: 'Inserir',
  apply: 'Salvar atividade',
  editActivity: 'Editar atividade',
  activitySaved: 'Atividade atualizada.',
  inserted: (kind: string) => `${kind} inserida na aula.`,
  form: {
    question: 'Pergunta',
    questionHint: 'O que a pessoa vai responder.',
    options: 'Opções',
    optionsHint: 'Marque as certas. Mais de uma pode estar certa.',
    option: (n: number) => `Opção ${String(n)}`,
    right: (n: number) => `Opção ${String(n)} está certa`,
    addOption: 'Adicionar opção',
    removeOption: (n: number) => `Remover a opção ${String(n)}`,
    explanation: 'Explicação',
    explanationHint: 'Mostrada depois de responder. Opcional.',
    front: 'Frente',
    frontHint: 'A pergunta ou o termo.',
    back: 'Verso',
    backHint: 'A resposta.',
    imageKept: 'A imagem deste lado do cartão continua como está.',
    prompt: 'Enunciado',
    promptHint: 'O que a função deve fazer.',
    lang: 'Linguagem',
    entry: 'Nome da função',
    entryHint: 'A função que os casos chamam. Ex.: soma',
    starter: 'Código inicial',
    starterHint: 'O que aparece no editor antes de a pessoa escrever. Opcional.',
    cases: 'Casos de teste',
    casesHint: 'Cada linha é uma chamada: os argumentos como numa chamada e o resultado esperado.',
    caseName: 'Nome',
    caseArgs: 'Argumentos',
    caseExpected: 'Esperado',
    caseNameOf: (n: number) => `Nome do caso ${String(n)}`,
    caseArgsOf: (n: number) => `Argumentos do caso ${String(n)}`,
    caseExpectedOf: (n: number) => `Resultado esperado do caso ${String(n)}`,
    addCase: 'Adicionar caso',
    removeCase: (n: number) => `Remover o caso ${String(n)}`,
    casesTable: 'Casos de teste do exercício',
    argsPlaceholder: '[2, 7], 9',
    expectedPlaceholder: '[0, 1]',
  },
  errors: {
    text: 'Escreva este campo (até 4.000 caracteres).',
    options: 'Escreva ao menos duas opções.',
    tooMany: 'No máximo dez opções.',
    answer: 'Marque ao menos uma opção certa.',
    entry: 'Use só letras, números e _, começando por letra. Ex.: soma_dois',
    starter: 'O código inicial é grande demais.',
    cases: 'Escreva ao menos um caso.',
    tooManyCases: 'No máximo cem casos.',
    json: 'Não é um valor válido. Confira aspas duplas, vírgulas e colchetes.',
    quotes: 'Textos usam aspas duplas: "texto".',
    python: 'Escreva true, false e null (não True, False ou None).',
    empty: 'Escreva o resultado esperado, como 42, "texto", [1, 2] ou null.',
    name: 'Nome longo demais.',
    block: 'A atividade não pôde ser lida de volta. Confira os campos.',
  },

  // ---- images (refusals of the course's assets) ---------------------------------------------
  imageRefused: {
    place: 'Esta aula não está na pasta de um curso, então a imagem não tem onde ficar.',
    type: 'Esse tipo de arquivo não é aceito. Use PNG, JPEG, WebP, GIF ou SVG.',
    content: 'O arquivo não é uma imagem válida desse tipo (o conteúdo não confere).',
    'too-large': 'A imagem passa de 2 MB. Reduza o tamanho e tente de novo.',
    'course-full': 'As imagens deste curso já somam 8 MB, o limite de um curso.',
  } satisfies Record<CourseImageRefusal, string>,
} as const
