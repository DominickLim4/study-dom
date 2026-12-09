import type { PackageProblem } from '@/vault/lazy'
import type { ActivityKind, ActivityProblem } from '@/vault'

const count = (n: number, one: string, many: string) =>
  n === 1 ? `1 ${one}` : `${n.toLocaleString('pt-BR')} ${many}`

export const coursesStrings = {
  title: 'Cursos',
  count: (n: number) => count(n, 'curso', 'cursos'),
  newCourse: 'Novo curso',
  importPackage: 'Importar curso…',
  more: 'Mais ações de Cursos',
  empty:
    'Nenhum curso ainda. Um curso junta aulas em ordem, com exemplos e exercícios; “Novo curso” guia você passo a passo.',
  loading: 'Lendo os cursos…',
  building: (done: number, total: number) =>
    total === 0
      ? 'Lendo seus dados…'
      : `Lendo seus dados: ${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} notas`,
  loadError: 'Não foi possível ler os cursos agora.',
  retry: 'Tentar de novo',
  progress: (done: number, total: number) =>
    `${done.toLocaleString('pt-BR')} de ${count(total, 'aula', 'aulas')}`,
  progressLabel: (title: string) => `Avanço em ${title}`,
  pending: (n: number) => (n === 1 ? '1 aula a gerar' : `${String(n)} aulas a gerar`),
  next: (title: string) => `Próxima: ${title}`,
  resumeAt: (title: string) => `Onde parou: ${title}`,
  allDone: 'Todas as aulas concluídas',
  continue: 'Continuar',
  generateNext: 'Gerar a próxima',
  noLessons: 'O sumário ainda não tem aulas.',
  broken: 'Este curso tem problemas no course.md',
  level: (level: string) => `Nível ${level}`,
  language: { pt: 'Português', en: 'Inglês' } as Record<string, string>,
  origin: (at: string | undefined) =>
    at === undefined ? 'Conteúdo gerado' : `Conteúdo gerado em ${at}`,
  originHint: 'Pode conter erros: corrija a aula como corrige qualquer nota.',

  /** The list: where you stopped, the tools over the cards, a card's menu. */
  list: {
    resume: 'Continuar de onde parei',
    resumeAction: 'Continuar',
    generateAction: 'Gerar a próxima aula',
    others: 'Também em andamento',
    othersLabel: 'Outros cursos em andamento',
    tools: 'Organizar os cursos',
    search: 'Buscar curso',
    searchPlaceholder: 'Buscar por nome ou categoria…',
    filter: 'Mostrar',
    filters: {
      all: 'Todos',
      doing: 'Em andamento',
      new: 'Não começados',
      done: 'Concluídos',
    },
    sort: 'Ordem',
    sorts: { touched: 'Mexidos por último', name: 'Nome', progress: 'Progresso' },
    /** Nothing shown: the search typed (if any) and the state chosen ('Todos' says nothing). */
    noMatch: (query: string, state: string | null) => {
      const words = query.trim()
      if (words === '') return state === null ? 'Nenhum curso.' : `Nenhum curso em “${state}”.`
      return state === null
        ? `Nenhum curso com “${words}”.`
        : `Nenhum curso com “${words}” em “${state}”.`
    },
    /** Said politely as the search or the filter changes what is shown. */
    results: (n: number) => (n === 0 ? 'Nenhum curso encontrado' : count(n, 'curso', 'cursos')),
    showAll: 'Mostrar todos',
    cardMore: (title: string) => `Mais ações de ${title}`,
    open: 'Abrir',
    write: 'Escrever',
    moveTo: 'Mover para categoria…',
    trash: 'Mover para a lixeira',
    sectionCount: (shown: number, total: number) =>
      shown === total
        ? count(total, 'curso', 'cursos')
        : `${shown.toLocaleString('pt-BR')} de ${count(total, 'curso', 'cursos')}`,
  },
  /** The step to go on with, as a sentence: the lesson and, when it has one, its module. */
  step: {
    next: 'Próxima aula',
    first: 'Primeira aula',
    resume: 'Onde parou',
    module: (module: string) => `no módulo ${module}`,
    /** After the lesson's name (and its module) when it is not written yet. */
    pending: '(ainda a gerar)',
  },
  moduleProgress: (module: string, done: number, total: number) =>
    `${module}: ${String(done)} de ${count(total, 'aula concluída', 'aulas concluídas')}`,

  category: {
    none: 'Sem categoria',
    path: 'Caminho da categoria',
    narrower: 'Categorias dentro desta',
    empty: 'Nenhum curso nesta categoria.',
    all: 'Todos os cursos',
    count: (n: number) => count(n, 'curso', 'cursos'),
    menu: 'Mais ações do curso',
    set: 'Definir categoria…',
    dialogTitle: 'Categoria do curso',
    dialogText:
      'Agrupa o curso na lista e no menu de Cursos. Use “/” para uma categoria dentro de outra.',
    field: 'Categoria',
    hint: 'Por exemplo: Backend/Python. Deixe vazio para tirar a categoria.',
    invalid: 'Use de 1 a 4 nomes separados por “/”, sem nome vazio entre as barras.',
    save: 'Salvar categoria',
    cancel: 'Cancelar',
    saved: (category: string | null) =>
      category === null ? 'Categoria removida.' : `Categoria: ${category}.`,
    refused:
      'O course.md tem um cabeçalho que o app não edita linha a linha; edite a categoria no arquivo.',
    changed: 'O course.md mudou enquanto era salvo; nada foi gravado. Tente de novo.',
    failed: 'Não foi possível salvar a categoria.',
    guideField: 'Categoria',
    guideHint: 'Opcional. Por exemplo: Backend/Python.',
  },

  course: {
    back: 'Cursos',
    notFound: 'Este curso não foi encontrado (ou o app ainda não terminou de ler seus dados).',
    openFile: 'Editar curso',
    outline: 'Sumário',
    module: (n: number) => `Módulo ${String(n)}`,
    noModule: 'Aulas',
    moduleEmpty: 'Este módulo ainda não tem aulas.',
    lessonNumber: (n: number) => String(n).padStart(2, '0'),
    done: 'Concluída',
    pending: 'a gerar',
    generate: 'Gerar esta aula',
    activities: (n: number) => count(n, 'atividade', 'atividades'),
    brokenActivities: (n: number) =>
      n === 1 ? '1 atividade com problema' : `${String(n)} atividades com problema`,
    issues: 'O que não pôde ser lido',
  },

  /** "Mover para a lixeira": the whole course folder, recoverable from Notas › Lixeira. */
  trash: {
    button: 'Mover curso para a lixeira',
    title: (title: string) => `Mover “${title}” para a lixeira?`,
    what: (lessons: number | null, images: number) => {
      const parts = [
        lessons === null ? null : count(lessons, 'aula', 'aulas'),
        images === 0 ? null : count(images, 'imagem', 'imagens'),
      ].filter((part): part is string => part !== null)
      const goes = parts.length === 0 ? 'a pasta inteira' : `${parts.join(' e ')} da pasta`
      return `O curso sai de Cursos, com ${goes}. Ele fica na Lixeira, em Notas › Lixeira, de onde “Restaurar” o devolve ao mesmo lugar.`
    },
    kept: 'Seu progresso, as revisões dos cartões e as marcas ficam guardados e voltam com ele.',
    counting: 'Contando o que vai junto…',
    confirm: 'Mover para a lixeira',
    busy: 'Um curso está sendo importado ou criado agora. Espere terminar e tente de novo; nada foi movido.',
    unsaved:
      'Uma aula deste curso tem texto que não pôde ser salvo. Resolva na aula e tente de novo; nada foi movido.',
    notFound: 'A pasta deste curso não está mais no cofre; a lista vai se atualizar.',
    failed: 'Não foi possível mover o curso para a lixeira. Nada se perdeu; tente de novo.',
  },

  lesson: {
    barLabel: 'Aula do curso',
    place: (n: number, total: number) => `Aula ${String(n)} de ${String(total)}`,
    previous: 'Aula anterior',
    next: 'Próxima aula',
    nextPending: 'Próxima aula (a gerar)',
    conclude: 'Concluir aula',
    concluded: 'Aula concluída',
    noIds: 'Esta aula ou o curso não tem id: a conclusão não pode ser registrada.',
    notInCourse: 'Esta aula não está no sumário de nenhum curso.',
    endHint: 'Terminou a leitura e as atividades?',
    read: 'Ler aula',
  },

  /** "Antes de ler": a few of the lesson's quizzes before its text. */
  pretest: {
    title: 'Antes de ler',
    why: 'Tente responder antes de ler: errar agora ajuda a fixar a aula.',
    skip: 'Pular',
    read: 'Ler a aula',
    loading: 'Separando as perguntas…',
    answered: (done: number, total: number) => `${String(done)} de ${String(total)} respondidas`,
  },

  /** The course screen: the topics beside the text, the reading column, its header and foot. */
  reader: {
    back: 'Cursos',
    topics: 'Tópicos',
    topicsLabel: 'Tópicos do curso',
    hideTopics: 'Recolher tópicos',
    showTopics: 'Mostrar tópicos',
    notesBeside: 'Notas ao lado',
    toNotes: 'Ir para as notas',
    swapSides: 'Trocar de lado',
    closeTopics: 'Fechar tópicos',
    filter: 'Filtrar aulas',
    filterPlaceholder: 'Filtrar aulas…',
    noMatch: (filter: string) => `Nenhuma aula com “${filter}”.`,
    moduleCount: (done: number, total: number) => `${String(done)}/${String(total)}`,
    moduleCountSpoken: (done: number, total: number) =>
      `${String(done)} de ${count(total, 'aula concluída', 'aulas concluídas')}`,
    doneSpoken: 'concluída',
    path: 'Onde você está',
    width: 'Largura do texto',
    comfortable: 'Confortável',
    comfortableHint: 'Linhas curtas, boas de ler',
    wide: 'Ampla',
    wideHint: 'Espaço para código, tabelas e imagens',
    editing: 'Escrevendo',
    backToReading: 'Voltar a ler',
    more: 'Mais ações do curso',
    place: (n: number, total: number) => `Aula ${String(n)} de ${String(total)}`,
    concluded: 'Concluída',
    previous: 'Anterior',
    next: 'Próxima',
    footLabel: 'Aula do curso',
    nowReading: (n: number, total: number, title: string) =>
      `Aula ${String(n)} de ${String(total)}: ${title}`,
    lessonLabel: (title: string) => `Texto da aula ${title}`,
    notInOutline: 'Esta aula não está no sumário do curso. Ela pode ter sido renomeada ou tirada.',
    toOverview: 'Ver a apresentação do curso',
    pendingTitle: 'Esta aula ainda não foi escrita',
    pendingText:
      'Ela está no sumário, mas ainda não tem texto. Gere a aula com uma IA ou escreva o arquivo dela.',
    continue: 'Continuar de onde parou',
    start: 'Começar o curso',
  },

  activity: {
    kind: { quiz: 'Pergunta', exercise: 'Exercício', card: 'Cartão' } satisfies Record<
      ActivityKind,
      string
    >,
    check: 'Verificar',
    retry: 'Tentar de novo',
    answerAgain: 'Responder de novo',
    right: 'Certo.',
    wrong: 'Ainda não.',
    pickOne: 'Escolha uma opção.',
    pickMany: 'Mais de uma opção pode estar certa.',
    queued: 'Resposta guardada neste aparelho; vai para seus dados em seguida.',
    notRecorded: 'A resposta não pôde ser registrada.',
    run: 'Executar',
    stop: 'Parar',
    reset: 'Voltar ao código inicial',
    editor: (lang: string) => `Código do exercício (${lang})`,
    loadingEditor: 'Carregando o editor…',
    langs: { js: 'JavaScript', ts: 'TypeScript', py: 'Python' } as Record<string, string>,
    passedAll: (n: number) =>
      n === 1 ? 'O caso passou.' : `Todos os ${String(n)} casos passaram.`,
    passedSome: (passed: number, total: number) =>
      `${String(passed)} de ${String(total)} ${total === 1 ? 'caso passou' : 'casos passaram'}`,
    syntaxError: 'Erro de sintaxe',
    entryNotFound: (entry: string) => `A função ${entry} não foi encontrada no código.`,
    timeout: (seconds: number) => `Tempo esgotado: passou de ${String(seconds)} s.`,
    cancelled: 'Execução interrompida.',
    crashed: 'O executor falhou; tente de novo.',
    running: 'Executando…',
    staleRun: 'Resultado do código antes da última mudança.',
    loadingPython: 'Carregando o Python pela primeira vez…',
    case: (n: number) => `Caso ${String(n)}`,
    caseStatus: { passed: 'passou', failed: 'falhou', error: 'erro', 'not-run': 'não rodou' },
    call: 'Chamada',
    expected: 'Esperado',
    returned: 'Retornado',
    output: 'Saída',
    line: (line: number) => `linha ${String(line)}`,
    showAnswer: 'Mostrar resposta',
    hideAnswer: 'Esconder resposta',
    answer: 'Resposta',
    broken: 'Esta atividade não pôde ser lida',
    source: 'O texto do bloco',
    problem: {
      size: 'O bloco é grande demais.',
      yaml: 'O texto do bloco não é YAML válido.',
      shape: 'Um campo está faltando ou não tem o formato certo.',
      id: 'O bloco não tem um id que possa ser usado.',
      'duplicate-id': 'Outro bloco desta nota já usa este id; só o primeiro vale.',
      unclosed: 'O bloco não tem a linha de fechamento.',
      nested: 'O bloco está dentro de uma lista ou citação; atividades ficam no nível do texto.',
      limit: 'A nota tem atividades demais.',
    } satisfies Record<ActivityProblem['code'], string>,
    field: (where: string) => `campo ${where}`,
  },

  flow: {
    newCourse: 'Novo curso',
    importPackage: 'Importar cursos e problemas',
    generateLesson: (title: string) => `Gerar a aula “${title}”`,
    steps: ['O curso', 'Pedido', 'Resposta', 'Pronto'] as const,
    lessonSteps: ['Pedido', 'Resposta', 'Pronto'] as const,
    step: (n: number, total: number, name: string) =>
      `Passo ${String(n)} de ${String(total)}: ${name}`,
    topic: 'Assunto',
    topicHint: 'Por exemplo: grafos em Python, SQL para análise de dados.',
    level: 'Nível',
    levels: ['iniciante', 'intermediário', 'avançado'] as const,
    language: 'Idioma das aulas',
    lessons: 'Número de aulas',
    knows: 'O que eu já sei',
    knowsHint: 'Opcional. O curso começa daí.',
    buildRequest: 'Montar o pedido',
    request: 'Pedido para a IA',
    requestHint:
      'Copie o pedido e cole numa conversa com uma IA (um assistente de texto). Quando ela responder, copie a resposta inteira e cole no próximo passo. Nada sai do app por aqui.',
    copy: 'Copiar pedido',
    copied: 'Pedido copiado.',
    copyFailed: 'Não foi possível copiar; selecione o texto e copie.',
    toReply: 'Colar a resposta',
    back: 'Voltar',
    reply: 'Resposta da IA',
    replyHint: 'Cole aqui a resposta inteira, da primeira linha “=== arquivo:” até “=== fim ===”.',
    packageText: 'Texto colado',
    packageTextHint: 'O texto com as linhas “=== arquivo: <caminho> ===” e “=== fim ===”.',
    source: 'De onde vem',
    sourceFile: 'Arquivo .zip',
    sourceText: 'Colar texto',
    chooseFile: 'Arquivo .zip',
    fileChosen: (name: string) => `Arquivo: ${name}`,
    fileUnreadable: 'Não foi possível ler o arquivo.',
    import: 'Importar',
    close: 'Fechar',
    openCourse: 'Abrir o curso',
    openLesson: 'Abrir a aula',
    draftKept: 'O texto colado fica guardado neste dispositivo até importar.',
    checking: 'Conferindo…',
    nothingYet: 'Nada colado ainda.',
    ready: 'Pronto para importar.',
    willCreate: 'O que vai ser criado',
    alreadyThere: 'Tudo isto já está guardado aqui, exatamente assim. Nada novo para importar.',
    invalid: 'Isto não pode ser importado. Nada foi gravado.',
    truncated:
      'A resposta parece cortada: falta a linha “=== fim ===” no final. Peça à IA para mandar a resposta completa e cole de novo.',
    problemAt: (path: string, line: number | undefined) =>
      path === ''
        ? line === undefined
          ? 'O conteúdo'
          : `Linha ${String(line)}`
        : line === undefined
          ? path
          : `${path} (linha ${String(line)})`,
    problemCode: {
      format: 'Não é um curso nem um problema que o app lê.',
      truncated: 'O texto parece cortado.',
      empty: 'Um arquivo veio vazio.',
      duplicate: 'O mesmo caminho aparece duas vezes.',
      size: 'Grande demais.',
      limit: 'Passa do tamanho que o app importa de uma vez.',
      path: 'Caminho fora de courses/<pasta>/ ou problems/<pasta>/.',
      type: 'Um arquivo de um tipo que cursos e problemas não trazem.',
      encoding: 'Não é texto UTF-8.',
      content: 'O arquivo não segue o formato.',
      course: 'Aulas de um curso que não está nem aqui nem no que foi importado.',
    } satisfies Record<PackageProblem['code'], string>,
    detail: (text: string) => `Detalhe: ${text}`,
    notices: 'Avisos',
    checkFailed: 'Não foi possível conferir o que já está guardado.',
    importFailed: 'A importação parou por um erro de armazenamento.',
    imported: 'Importado.',
    importedCounts: (created: number, skipped: number, beside: number) =>
      [
        count(created, 'arquivo novo', 'arquivos novos'),
        skipped === 0 ? null : count(skipped, 'igual, pulado', 'iguais, pulados'),
        beside === 0 ? null : `${String(beside)} ao lado`,
      ]
        .filter((part) => part !== null)
        .join(' · '),
    importedPartly: (path: string) =>
      `A gravação falhou em ${path}: o que vem antes foi gravado, o resto não.`,
    outcome: {
      created: 'criado',
      skipped: 'já estava guardado, igual',
      added: 'curso que já existia: só os arquivos que faltavam',
      beside: 'já havia algo diferente: foi para uma pasta numerada ao lado',
    },
    fileOutcome: {
      created: 'novo',
      skipped: 'igual, pulado',
      beside: 'ao lado',
    },
    kind: { course: 'Curso', lessons: 'Aulas', problem: 'Problema' },
    files: (n: number) => count(n, 'arquivo', 'arquivos'),
    ids: 'Ids criados ou trocados na cópia importada',
    idReason: {
      missing: 'sem id',
      repeated: 'repetido',
      taken: 'já usado em outro lugar',
      course: 'agora aponta para o curso',
    },
    lessonPending: 'Esta aula ainda não foi escrita.',
  },

  guide: {
    continue: 'Continuar',
    wayStep: 'Como você quer criar o curso?',
    wayIntro:
      'Dá para trocar depois: um curso é uma pasta de aulas que você edita como qualquer nota.',
    way: 'Jeito de criar',
    ways: {
      write: {
        name: 'Escrever eu mesmo',
        line: 'Você dá o nome, monta os módulos e as aulas; cada aula começa com um modelo para preencher.',
      },
      ai: {
        name: 'Gerar com uma IA',
        line: 'O app monta um pedido; você cola numa conversa com uma IA e traz a resposta de volta.',
      },
      import: {
        name: 'Importar um curso pronto',
        line: 'Você já tem um curso ou problemas prontos, num arquivo ou num texto para colar.',
      },
    },
    chooseWay: 'Escolha um jeito para continuar.',
    writeSteps: ['Como criar', 'O curso', 'Aulas', 'Conferir'] as const,
    aiSteps: ['Como criar', 'O curso', 'Pedido', 'Resposta', 'Pronto'] as const,
    importSteps: ['Como criar', 'Importar'] as const,

    aboutStep: 'Sobre o curso',
    aboutIntro: 'O nome e uma frase de apresentação aparecem no topo do curso.',
    title: 'Nome do curso',
    titleHint: 'Por exemplo: Grafos do zero, SQL para análise de dados.',
    titleMissing: 'Dê um nome com letras ou números.',
    level: 'Nível',
    noLevel: 'Sem nível',
    description: 'Apresentação',
    descriptionHint:
      'Uma ou duas frases: o que se aprende e para quem é. Por exemplo: “De listas a caminhos mínimos, com exercícios em Python.”',

    lessonsStep: 'Módulos e aulas',
    lessonsIntro:
      'Um módulo junta aulas de um mesmo tema. Dê um nome a cada aula; a ordem aqui é a ordem do curso. Cada aula começa com um modelo (objetivo, explicação, exemplo, atividades) para você preencher depois.',
    modules: 'Módulos',
    module: (n: number) => `Módulo ${String(n)}`,
    moduleName: (n: number) => `Nome do módulo ${String(n)}`,
    moduleMissing: 'Dê um nome ao módulo.',
    lessons: (module: string) => `Aulas de ${module}`,
    lessonName: (n: number) => `Nome da aula ${String(n)}`,
    lessonPlaceholder: 'Por exemplo: O que é um grafo',
    lessonMissing: 'Dê um nome à aula ou remova a linha.',
    lessonUntitled: 'Aula sem nome',
    addLesson: 'Adicionar aula',
    addModule: 'Adicionar módulo',
    removeModule: (name: string) => `Remover o módulo ${name}`,
    removeLesson: (name: string) => `Remover a aula ${name}`,
    noLessonsInModule: 'Nenhuma aula neste módulo ainda.',
    needLesson: 'O curso precisa de pelo menos uma aula.',
    fixLessons: 'Há nomes faltando nos módulos ou nas aulas.',

    reviewStep: 'Confira antes de criar',
    reviewIntro: 'É isto que vai ser guardado, numa pasta nova. Nada existente é substituído.',
    folder: 'Pasta',
    folderTaken: 'Já existe uma pasta com esse nome: este curso vai ficar ao lado, com um número.',
    outline: 'Sumário',
    files: 'Arquivos',
    lessonTemplate: 'Cada aula começa assim',
    create: 'Criar curso',
    created: (title: string) => `Curso “${title}” criado.`,
    failed: 'Não foi possível criar o curso. Nada foi substituído; tente de novo.',
    invalid: 'Algum nome não pode ser gravado; volte e confira.',

    requestStep: 'Copie o pedido',
    requestSteps: [
      'Copie o pedido abaixo.',
      'Cole numa conversa com a IA que você usa (um assistente de texto).',
      'Quando ela responder, copie a resposta inteira e volte aqui.',
    ],
    exampleSummary: 'Ver um exemplo de boa resposta',
    exampleIntro:
      'Uma boa resposta é só o curso: começa na primeira linha “=== arquivo: …” e termina em “=== fim ===”, sem texto antes nem depois.',
    replyStep: 'Cole a resposta',
    replyIntro:
      'Cole a resposta inteira. O app confere antes de gravar e diz o que vai criar; nada é substituído.',
    doneStep: 'Pronto',
    doneIntro: (dir: string) =>
      `O curso está em ${dir}. As aulas que ainda faltam aparecem como “a gerar” no curso, cada uma com o seu pedido.`,
    doneNoCourse: 'A importação terminou. Veja abaixo o que foi gravado.',

    importStep: 'Importe o curso',
    importIntro:
      'Traga cursos ou problemas prontos, de um arquivo ou de um texto colado. O app confere tudo antes de gravar e nunca substitui nada.',
  },
}

export function packageProblemText(problem: PackageProblem): string {
  return problem.code === 'truncated'
    ? coursesStrings.flow.truncated
    : coursesStrings.flow.problemCode[problem.code]
}
