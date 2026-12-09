import type { ActivityProblem } from '@/vault'

/** Zero is written as zero ("0 questões"): "nenhuma" would not agree with every noun. */
const count = (value: number) => value.toLocaleString('pt-BR')
const plural = (value: number, one: string, many: string) =>
  `${count(value)} ${value === 1 ? one : many}`

const questions = (value: number) => plural(value, 'questão', 'questões')

/** "A", "B", … the letter of an option. */
export const letter = (index: number) => String.fromCharCode(65 + index)

export const questionsStrings = {
  title: 'Questões',
  more: 'Mais ações de Questões',
  practice: 'Praticar',
  newTopic: 'Novo tema',
  newQuestion: 'Nova questão',
  importQuestions: 'Importar questões…',
  generate: 'Gerar com IA',

  loading: 'Lendo as questões…',
  loadError: 'Não foi possível ler as questões.',
  retry: 'Tentar de novo',
  empty:
    'Nenhuma questão ainda. Um tema é um arquivo em questions/ com questões de múltipla escolha ou de certo ou errado; as questões das aulas aparecem aqui sozinhas.',
  searchLabel: 'Buscar tema',
  searchPlaceholder: 'Buscar tema…',
  searchEmpty: (query: string) => `Nenhum tema com “${query}”.`,

  mine: 'Meus temas',
  fromCourses: 'Dos cursos',
  mineEmpty: 'Nenhum tema seu ainda.',

  resumeWrong: (wrong: number, topic: string) => `Você errou ${questions(wrong)} de ${topic}.`,
  redo: 'Refazer',
  resumeSession: (at: number, total: number) =>
    `Você parou na questão ${count(at)} de ${count(total)}.`,
  continue: 'Continuar',
  discard: 'Descartar',

  stats: {
    total: (value: number) => questions(value),
    answered: (value: number) => plural(value, 'respondida', 'respondidas'),
    percent: (value: number | null) => (value === null ? '—' : `${String(value)}%`),
    percentLabel: (value: number | null) =>
      value === null ? 'Nenhuma respondida' : `${String(value)}% de acerto`,
    wrong: (value: number) => plural(value, 'errada', 'erradas'),
    problems: (value: number) => plural(value, 'questão com problema', 'questões com problema'),
    broken: (value: number) =>
      plural(value, 'bloco não pôde ser lido', 'blocos não puderam ser lidos'),
  },

  chooseTopic: (title: string) => `Escolher ${title}`,
  chooseGroup: (name: string) => `Escolher tudo em ${name}`,
  openTopic: (title: string) => `Abrir ${title}`,

  panel: {
    title: 'Montar a prática',
    chosen: (value: number) => plural(value, 'tema escolhido', 'temas escolhidos'),
    none: 'Marque um ou mais temas na lista.',
    clear: 'Limpar escolha',
    adjust: 'Ajustar',
    mix: 'Misturar temas',
    mixOn: 'As questões dos temas vêm embaralhadas.',
    mixOff: 'Um tema por vez, na ordem do arquivo.',
    amount: 'Quantidade',
    all: 'Todas',
    which: 'Quais',
    whichAll: 'Todas',
    whichNew: 'Não respondidas',
    whichWrong: 'Que errei',
    check: 'Correção',
    checkNow: 'Na hora',
    checkEnd: 'No fim',
    start: (value: number) => `Começar (${questions(value)})`,
    nothing: 'Nenhuma questão com essa escolha.',
    open: 'Montar a prática',
    close: 'Fechar',
  },

  session: {
    label: 'Prática',
    progress: (at: number, total: number) => `${count(at)} de ${count(total)}`,
    progressLabel: (at: number, total: number) => `Questão ${count(at)} de ${count(total)}`,
    options: 'Alternativas',
    pickMany: 'Marque todas as certas.',
    answer: 'Responder',
    next: 'Próxima',
    finish: 'Ver resultado',
    leave: 'Sair da prática',
    right: 'Você acertou.',
    wrong: 'Você errou.',
    rightAnswer: (letters: string) => `Resposta: ${letters}.`,
    statementIs: (truth: boolean) => `A afirmação está ${truth ? 'certa' : 'errada'}.`,
    loadError: 'Não foi possível abrir as questões desta prática.',
    gone: 'As questões desta prática não estão mais nos arquivos.',
    back: 'Voltar às questões',
    /** The keys that choose, for `options` options: digits up to 9, letters for all of them. */
    keys: (options: number, letters: boolean) => {
      if (!letters)
        return `${options === 2 ? '1 ou 2' : `1 a ${count(options)}`} marcam; Enter responde.`
      if (options === 2) return '1, 2, A ou B marcam; Enter responde.'
      const last = letter(options - 1)
      return `1 a ${count(Math.min(options, 9))} ou A a ${last} marcam; Enter responde.`
    },
    notSaved: 'A resposta não foi registrada. As outras continuam valendo.',
  },

  result: {
    title: 'Resultado',
    score: (right: number, total: number) => `${count(right)} de ${count(total)}`,
    scoreUnit: 'certas',
    scoreLabel: (right: number, total: number) =>
      `Você acertou ${count(right)} de ${questions(total)}.`,
    byTopic: 'Por tema',
    wrongTitle: 'As que você errou',
    allRight: 'Você acertou todas.',
    yourAnswer: (letters: string) => `Você marcou ${letters}.`,
    noAnswer: 'Sem resposta.',
    redoWrong: 'Refazer as que errei',
    back: 'Voltar às questões',
  },

  topic: {
    back: 'Questões',
    more: (title: string) => `Mais ações de ${title}`,
    practiceThis: 'Praticar este tema',
    edit: 'Editar questão',
    trash: 'Mover para a lixeira',
    trashed: 'Questão movida para a lixeira.',
    undo: 'Desfazer',
    restored: 'Questão de volta no tema.',
    editFile: 'Editar arquivo',
    openLesson: 'Abrir a aula',
    fromLesson: 'Estas questões são de uma aula: para mudá-las, abra a aula.',
    empty: 'Nenhuma questão neste tema ainda.',
    missing: 'Este tema não está mais no lugar. Ele pode ter sido movido ou apagado.',
    loadError: 'Não foi possível ler este tema.',
    questionMenu: (n: number) => `Ações da questão ${count(n)}`,
    changed:
      'Esta questão mudou fora daqui. Nada foi gravado; feche e abra de novo para ver como está.',
    gone: 'Esta questão não está mais no arquivo.',
    failed: 'Não foi possível gravar. Tente de novo.',
    stateNew: 'Não respondida',
    stateRight: 'Acertou da última vez',
    stateWrong: 'Errou da última vez',
  },

  form: {
    newTitle: 'Nova questão',
    editTitle: 'Editar questão',
    topic: 'Tema',
    topicHint: 'O arquivo em questions/ onde a questão fica.',
    newTopicOption: 'Novo tema…',
    newTopicName: 'Nome do novo tema',
    kind: 'Tipo',
    choice: 'Múltipla escolha',
    truefalse: 'Certo ou errado',
    question: 'Enunciado',
    statement: 'Afirmação',
    questionHint: 'Aceita negrito, itálico, código e links.',
    options: 'Alternativas',
    optionsHint: 'De 2 a 10. Marque a certa; pode haver mais de uma.',
    option: (n: number) => `Alternativa ${letter(n - 1)}`,
    right: (n: number) => `Alternativa ${letter(n - 1)} é certa`,
    removeOption: (n: number) => `Remover alternativa ${letter(n - 1)}`,
    addOption: 'Mais uma alternativa',
    truth: 'A afirmação está',
    certo: 'Certo',
    errado: 'Errado',
    explanation: 'Explicação',
    explanationHint: 'Aparece depois da resposta.',
    cancel: 'Cancelar',
    save: 'Gravar questão',
    saveAndNew: 'Gravar e escrever outra',
    apply: 'Gravar alterações',
    saved: 'Questão gravada.',
    errors: {
      question: 'Escreva o enunciado (até 4.000 caracteres).',
      option: 'Até 4.000 caracteres.',
      options: 'Escreva ao menos duas alternativas.',
      tooMany: 'No máximo dez alternativas.',
      answer: 'Marque ao menos uma alternativa certa.',
      truth: 'Diga se a afirmação está certa ou errada.',
      explanation: 'Até 4.000 caracteres.',
      block: 'A questão não pôde ser lida de volta. Confira os campos.',
      topic: 'Escolha um tema ou dê nome a um novo.',
    },
  },

  topicDialog: {
    title: 'Novo tema',
    description: 'Um tema é um arquivo de questões. Matérias são pastas dentro de questions/.',
    name: 'Nome do tema',
    namePlaceholder: 'Ex.: Redes de computadores',
    group: 'Matéria',
    groupHint: 'Opcional. Ex.: Informática',
    create: 'Criar tema',
    created: (title: string) => `Tema “${title}” criado.`,
    nameMissing: 'Dê um nome ao tema.',
    nameTooLong: 'Até 200 caracteres.',
    groupInvalid: 'Use um nome de pasta sem / nem \\.',
    failed: 'Não foi possível criar o tema. Tente de novo.',
  },

  paste: {
    importTitle: 'Importar questões',
    generateTitle: 'Gerar com IA',
    importDescription:
      'Cole blocos quiz (o formato das aulas). Nada é gravado antes de você conferir.',
    generateDescription:
      'Copie o pedido, cole numa IA de sua escolha e traga a resposta para cá. Nada é enviado pelo app.',
    about: 'Assunto',
    aboutHint: 'Do que as questões tratam. Ex.: camadas do modelo OSI',
    aboutMissing: 'Escreva o assunto para montar o pedido.',
    count: 'Quantas',
    kind: 'Tipo',
    kindBoth: 'Os dois',
    copy: 'Copiar pedido',
    copied: 'Pedido copiado.',
    copyFailed: 'Não foi possível copiar. Selecione o texto do pedido e copie.',
    prompt: 'Pedido',
    reply: 'Resposta',
    replyHint: 'Cole aqui os blocos de questão.',
    destination: 'Gravar em',
    preview: 'Prévia',
    ready: (value: number) =>
      value === 1
        ? '1 questão pronta para gravar.'
        : `${count(value)} questões prontas para gravar.`,
    problem: (line: number, message: string) => `Linha ${count(line + 1)}: ${message}`,
    problemCode: {
      size: 'o bloco é grande demais.',
      yaml: 'o texto do bloco não é YAML válido.',
      shape: 'um campo está faltando ou não tem o formato certo.',
      id: 'o bloco não tem um id que possa ser usado.',
      'duplicate-id': 'outro bloco já usa este id.',
      unclosed: 'o bloco não tem a linha de fechamento (```).',
      nested: 'o bloco está dentro de uma lista ou citação.',
      limit: 'há blocos demais.',
    } satisfies Record<ActivityProblem['code'], string>,
    field: (where: string) => ` Campo: ${where}.`,
    ignored: (value: number) =>
      `${plural(value, 'bloco de outro tipo foi deixado', 'blocos de outro tipo foram deixados')} de fora.`,
    leftOut: (value: number) =>
      `${plural(value, 'questão passou', 'questões passaram')} do limite de 200 e ${value === 1 ? 'ficou' : 'ficaram'} de fora.`,
    nothing: 'Nenhuma questão no texto colado.',
    tooLarge: 'O texto passa de 512 KB. Cole em partes.',
    write: (value: number) =>
      value === 1 ? 'Gravar 1 questão' : `Gravar ${count(value)} questões`,
    written: (value: number, topic: string) =>
      `${questions(value)} ${value === 1 ? 'gravada' : 'gravadas'} em ${topic}.`,
    failed: 'Não foi possível gravar. Nada foi mudado.',
    missingTopic: 'O tema escolhido não está mais no lugar. Escolha outro.',
  },
} as const
