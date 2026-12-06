import type { Difficulty, ProblemIssue, ProblemStatus, SolutionLang } from '@/vault'
import type { SaveErrorCode } from './buffer/file-buffer'

/** Zero is written as zero ("0 problemas"): "nenhum" would not agree with every noun. */
const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`

export const problemsStrings = {
  importPackage: 'Importar problemas…',
  more: 'Mais ações de Problemas',
  title: 'Problemas',
  newProblem: 'Novo problema',
  count: (shown: number, total: number) =>
    shown === total
      ? plural(total, 'problema', 'problemas')
      : `${String(shown)} de ${plural(total, 'problema', 'problemas')}`,

  empty:
    'Nenhum problema ainda: “Novo problema” guia passo a passo pelo enunciado, a função e os casos de teste, que rodam aqui no navegador.',
  filteredEmpty: 'Nenhum problema com esses filtros.',
  clearFilters: 'Limpar filtros',
  loading: 'Lendo os problemas…',
  building: (indexed: number, total: number) =>
    `Lendo seus dados: ${String(indexed)} de ${String(total)} arquivos. Os problemas aparecem em seguida.`,
  loadError: 'Não foi possível ler os problemas.',
  retry: 'Tentar de novo',

  filters: {
    label: 'Filtros',
    topic: 'Tópico',
    pattern: 'Padrão',
    difficulty: 'Dificuldade',
    status: 'Situação',
    anyTopic: 'Todos os tópicos',
    anyPattern: 'Todos os padrões',
    anyDifficulty: 'Toda dificuldade',
    anyStatus: 'Toda situação',
    noDifficulty: 'Sem dificuldade',
  },

  difficulty: {
    easy: 'Fácil',
    medium: 'Médio',
    hard: 'Difícil',
  } satisfies Record<Difficulty, string>,

  status: {
    untried: 'Não tentado',
    attempted: 'Tentado',
    solved: 'Resolvido',
  } satisfies Record<ProblemStatus, string>,

  attempts: (count: number) => plural(count, 'tentativa', 'tentativas'),
  lastAttempt: (when: string) => `última em ${when}`,
  best: (passed: number, total: number) => `melhor ${String(passed)}/${String(total)}`,
  issueMark: 'Com problema no arquivo',
  issue: (issue: ProblemIssue) => {
    switch (issue.field) {
      case 'file':
        return 'problem.md não é texto UTF-8'
      case 'frontmatter':
        return 'o cabeçalho do arquivo não pode ser lido'
      case 'type':
        return 'falta "type: problem" no cabeçalho do arquivo'
      case 'id':
        return 'sem id no cabeçalho do arquivo: tentativas não podem ser registradas'
      case 'title':
        return 'o título não é texto'
      case 'difficulty':
        return 'a dificuldade não é easy, medium ou hard'
      case 'topics':
        return 'há tópicos que não são texto curto'
      case 'patterns':
        return 'há padrões que não são texto curto'
      case 'source':
        return 'a fonte não é um link http(s)'
    }
  },

  create: {
    title: 'Novo problema',
    description:
      'O enunciado fica numa nota, escrito por você. De plataformas como o LeetCode, guarde o seu resumo e o link, não uma cópia.',
    name: 'Título',
    namePlaceholder: 'Two Sum',
    nameMissing: 'Dê um título com letras ou números.',
    difficulty: 'Dificuldade',
    noDifficulty: 'Sem dificuldade',
    topics: 'Tópicos',
    patterns: 'Padrões',
    labelsHint: 'Separados por vírgula',
    topicsPlaceholder: 'arrays, hash',
    patternsPlaceholder: 'dois ponteiros',
    source: 'Fonte',
    sourcePlaceholder: 'https://…',
    sourceInvalid: 'Use um link que comece com http:// ou https://.',
    entry: 'Função dos casos',
    entryHint: (entry: string) => `Os casos chamam ${entry}(…)`,
    entryInvalid: 'Use letras sem acento, números e _, começando por letra; nada reservado.',
    submit: 'Criar problema',
    cancel: 'Cancelar',
    failed: 'Não foi possível criar o problema.',
    created: (title: string) => `Problema “${title}” criado.`,
  },

  guide: {
    steps: ['O problema', 'Enunciado', 'Função', 'Casos', 'Conferir'] as const,
    continue: 'Continuar',
    aboutStep: 'Sobre o problema',
    aboutIntro:
      'Um problema é um exercício de algoritmo com casos de teste que rodam aqui no navegador. Comece pelo nome.',
    nameHint: 'Por exemplo: Two Sum, Soma dos pares, Inverter lista.',
    difficultyNone: 'Sem',
    topicsHint: 'Separados por vírgula. Por exemplo: arrays, hash.',
    patternsHint: 'Separados por vírgula. Por exemplo: dois ponteiros.',
    sourceHint:
      'Onde o problema está, se veio de algum lugar. Por exemplo: https://leetcode.com/problems/two-sum/',
    statementStep: 'O enunciado',
    statementIntro:
      'Escreva com as suas palavras o que a função recebe e o que devolve. De plataformas como o LeetCode, guarde o seu resumo, não uma cópia.',
    statement: 'Enunciado',
    statementHint:
      'Aceita Markdown: **negrito**, `código`, listas começando com - . Por exemplo: “Dada uma lista de números e um alvo, devolva os índices dos dois que somam o alvo.”',
    preview: 'Como vai ficar',
    previewEmpty: 'O enunciado aparece aqui enquanto você escreve.',
    functionStep: 'A função',
    functionIntro:
      'Cada caso de teste chama uma função com alguns argumentos. Escolha a linguagem da sua primeira solução e o nome da função.',
    language: 'Linguagem',
    entry: 'Nome da função',
    entryHint: (entry: string) =>
      `Os casos vão chamar ${entry}(…). Letras sem acento, números e _.`,
    starter: 'A solução começa assim',
    casesStep: 'Casos de teste',
    casesIntro:
      'Cada linha chama a função e diz o que ela deve devolver. Os valores são escritos como em JSON: números 42, textos entre aspas duplas "abc", listas [1, 2], true, false e null.',
    casesTable: 'Casos de teste',
    caseName: 'Nome',
    caseArgs: 'Argumentos',
    caseExpected: 'Resultado esperado',
    caseNameOf: (n: number) => `Nome do caso ${String(n)}`,
    caseArgsOf: (n: number) => `Argumentos do caso ${String(n)}`,
    caseExpectedOf: (n: number) => `Resultado esperado do caso ${String(n)}`,
    caseRemove: (n: number) => `Remover o caso ${String(n)}`,
    removeColumn: 'Remover',
    caseNumber: (n: number) => `Caso ${String(n)}`,
    argsPlaceholder: '[2, 7, 11, 15], 9',
    expectedPlaceholder: '[0, 1]',
    namePlaceholder: 'opcional',
    argsShape:
      'Argumentos separados por vírgula, como numa chamada: [2, 7, 11, 15], 9. Sem argumentos: deixe vazio.',
    addCase: 'Adicionar caso',
    noCases:
      'Sem casos, “Executar” não tem o que conferir. Dá para adicionar depois, na aba Casos do problema.',
    fixCases: (n: number) =>
      n === 1 ? 'Um caso tem um valor a corrigir.' : `${String(n)} casos têm valores a corrigir.`,
    reviewStep: 'Confira antes de criar',
    reviewIntro: 'É isto que vai ser guardado, numa pasta nova. Nada existente é substituído.',
    folder: 'Pasta',
    folderTaken: 'Já existe uma pasta com esse nome: esta vai ficar ao lado, com um número.',
    files: 'Arquivos',
    calls: 'Casos',
    noCalls: 'Nenhum caso ainda.',
    fileText: (name: string) => `Ver ${name}`,
    create: 'Criar problema',
    failed: 'Não foi possível criar o problema. Nada foi substituído; tente de novo.',
  },

  firstRun: {
    title: 'Primeiros passos',
    text: (run: string) =>
      `Escreva a solução no editor de código e use “Executar” (${run}) para rodar os casos de teste. Os casos ficam em “Casos”; o enunciado abre em “Enunciado”, no alto.`,
    dismiss: 'Entendi',
  },

  lang: {
    js: 'JavaScript',
    ts: 'TypeScript',
    py: 'Python',
  } satisfies Record<SolutionLang, string>,

  workspace: {
    list: 'Problemas',
    loading: 'Abrindo o problema…',
    loadingEditor: 'Carregando o editor…',
    notFound: 'Este problema não existe mais.',
    readFailed: 'Não foi possível ler o problema.',
    retry: 'Tentar de novo',
    elsewhere: 'Este problema está aberto em outro painel.',
    showElsewhere: 'Ir para lá',
    statement: 'Enunciado',
    statementBeside: 'Abrir o enunciado ao lado',
    statementHere: 'Abrir o enunciado',
    source: 'Fonte',
    areas: 'Áreas do problema',
    resize: 'Redimensionar áreas',
    tabs: { code: 'Código', cases: 'Casos', output: 'Resultado' },
    noId: 'Sem id no problem.md: esta tentativa não pode ser registrada.',
  },

  solution: {
    choose: 'Arquivo de solução',
    new: 'Nova solução',
    newIn: (lang: string) => `Nova solução em ${lang}`,
    none: 'Ainda não há solução. Escolha a linguagem para começar:',
    createFailed: 'Não foi possível criar a solução.',
    created: (name: string) => `Solução ${name} criada.`,
    editor: (name: string) => `Código de ${name}`,
  },

  save: {
    saved: 'Salvo',
    savedAt: (time: string) => `Salvo às ${time}`,
    dirty: 'Alterações a salvar',
    saving: 'Salvando…',
    conflict: 'Mudou fora daqui',
    missing: 'Arquivo sumiu',
    error: 'Não foi possível salvar',
    errorDetail: (code: SaveErrorCode) =>
      code === 'quota'
        ? 'Sem espaço no armazenamento do navegador. O texto continua aqui.'
        : 'O armazenamento recusou a gravação. O texto continua aqui; a próxima edição tenta de novo.',
    draftFailed: 'Sem cópia no dispositivo: feche esta aba só depois de salvar.',
    draftTooLarge: 'Grande demais para a cópia no dispositivo: depende da gravação ao sair.',
  },

  conflict: {
    solutionTitle: (name: string) => `${name} mudou fora daqui`,
    testsTitle: 'Os casos (tests.json) mudaram fora daqui',
    body: 'O arquivo foi alterado em outro lugar enquanto você editava. Nada foi sobrescrito; escolha o que fica.',
    keepMine: 'Ficar com a minha',
    takeTheirs: 'Ficar com a outra',
    keepBoth: 'Manter as duas',
    takeTheirsTitle: 'Descartar as suas alterações?',
    takeTheirsBody:
      'O texto deste painel volta a ser o do arquivo. As alterações não salvas se perdem.',
    keptBoth: (name: string) => `Sua versão foi guardada em ${name}.`,
    failed: 'Não foi possível concluir. Nada mudou; tente de novo.',
    missingSolution: (name: string) => `${name} não existe mais`,
    missingTests: 'O tests.json não existe mais',
    missingBody: 'O arquivo foi apagado ou movido. O seu texto continua aqui.',
    missingClean: 'O arquivo foi apagado ou movido.',
    saveCopy: 'Salvar uma cópia',
    discard: 'Descartar',
  },

  cases: {
    title: 'Casos',
    count: (count: number) => plural(count, 'caso', 'casos'),
    calls: 'chamam',
    entry: (entry: string) => `${entry}(…)`,
    add: 'Adicionar caso',
    none: 'Nenhum caso ainda. Cada caso chama a função com os argumentos e compara o retorno com o esperado.',
    name: 'Nome',
    namePlaceholder: 'opcional',
    args: 'Argumentos (lista JSON)',
    argsPlaceholder: '[[2, 7, 11, 15], 9]',
    expected: 'Esperado (JSON)',
    expectedPlaceholder: '[0, 1]',
    save: 'Salvar caso',
    cancel: 'Cancelar',
    edit: (name: string) => `Editar ${name}`,
    remove: (name: string) => `Remover ${name}`,
    removeShort: 'Remover',
    removed: (name: string) => `${name} removido.`,
    undo: 'Desfazer',
    unnamed: (index: number) => `Caso ${String(index)}`,
    arrow: '→',
    invalidTitle: 'O tests.json não pode ser usado',
    invalidBody:
      'Os casos ficam só para leitura até o arquivo ser corrigido. Nada aqui grava por cima dele.',
    missing: 'Este problema não tem tests.json.',
    createTests: 'Criar o arquivo de casos',
    createFailed: 'Não foi possível criar o tests.json.',
    status: (state: string) => `Casos: ${state}`,
  },

  run: {
    run: 'Executar',
    runLabel: 'Executar testes',
    stop: 'Parar',
    needCases: 'Adicione um caso para executar.',
    needTests: 'Corrija o tests.json para executar.',
    idle: 'Execute para ver o resultado de cada caso aqui.',
    running: 'Executando…',
    loadingPython: 'Carregando o Python pela primeira vez…',
    loadingPythonBytes: (loaded: string, total: string | null) =>
      total === null
        ? `Carregando o Python: ${loaded} baixados…`
        : `Carregando o Python: ${loaded} de ${total}…`,
    startingPython: 'Iniciando o Python…',
    summary: (passed: number, total: number) =>
      `${String(passed)} de ${String(total)} ${total === 1 ? 'caso passou' : 'casos passaram'}`,
    allPassed: (total: number) =>
      total === 1 ? 'O caso passou.' : `Todos os ${String(total)} casos passaram.`,
    syntaxError: 'Erro de sintaxe',
    entryNotFound: (entry: string) => `A função ${entry} não foi encontrada no arquivo.`,
    timeout: (seconds: number) =>
      `Tempo esgotado: a execução passou de ${String(seconds)} s e foi interrompida.`,
    cancelled: 'Execução interrompida.',
    crashed: 'O executor falhou. O app continua utilizável; tente de novo.',
    stale: 'Resultado de uma versão anterior do código.',
    caseStatus: {
      passed: 'passou',
      failed: 'falhou',
      error: 'erro',
      'not-run': 'não rodou',
    },
    expected: 'Esperado',
    returned: 'Retornado',
    line: (line: number) => `linha ${String(line)}`,
    output: 'Saída do console',
    truncated: '(saída cortada)',
    duration: (ms: string) => `${ms} ms`,
    underOneMs: '< 1 ms',
    durationTotal: (ms: string) => `em ${ms} ms`,
  },

  attempt: {
    stopwatch: 'Tempo da tentativa',
    pause: 'Pausar o cronômetro',
    resume: 'Retomar o cronômetro',
    conclude: 'Concluir tentativa',
    concludeShort: 'Concluir',
    needRun: 'Execute os testes antes de concluir.',
    dialogTitle: 'Concluir tentativa',
    summary: (passed: number, total: number, time: string) =>
      `${String(passed)} de ${String(total)} casos passaram · ${time}`,
    rating: 'Como foi?',
    ratings: { none: 'Sem nota', easy: 'Fácil', ok: 'Ok', hard: 'Difícil' },
    confirm: 'Registrar tentativa',
    cancel: 'Cancelar',
    written: 'Tentativa registrada.',
    queued: 'Tentativa guardada neste aparelho; vai para seus dados assim que der.',
    failed: 'Não foi possível guardar a tentativa. Ela continua aqui; tente de novo.',
    /** For a solved attempt: the quiet way to the same lesson form. */
    addLesson: 'Anotar uma lição em seguida',
  },

  lesson: {
    title: 'O que você errou?',
    intro: 'A lição vira um cartão de revisão no enunciado deste problema.',
    front: (title: string) => `O que não posso esquecer em “${title}”?`,
    frontLabel: 'Pergunta do cartão',
    backLabel: 'A lição',
    backHint: 'O que faltou, em uma ou duas frases: é a resposta que a revisão vai pedir.',
    save: 'Guardar lição',
    skip: 'Agora não',
    saved: 'Lição guardada: já está na revisão.',
    unsaved:
      'O enunciado está aberto com alterações que não puderam ser salvas. Resolva no editor e tente de novo.',
    missing: 'O enunciado deste problema não foi encontrado.',
    empty: 'Escreva a pergunta e a lição (até 4.000 caracteres cada).',
    blocked:
      'O fim do enunciado está dentro de um bloco de código sem fechamento; feche o bloco e tente de novo.',
    error: 'Não foi possível guardar a lição. O texto continua aqui; tente de novo.',
  },

  weak: {
    title: 'Pontos fracos',
    intro: 'Do padrão mais fraco ao mais forte, pelas suas tentativas.',
    loading: 'Lendo as tentativas…',
    loadError: 'Não foi possível ler as tentativas.',
    noPatterns:
      'Dê um padrão aos problemas (como “dois ponteiros”) para ver aqui onde você mais erra.',
    notReady: (tried: number, needed: number) =>
      `Ainda é pouco para comparar: tente ${plural(needed, 'problema', 'problemas')} com padrão. Até agora, ${String(tried)}.`,
    list: 'Padrões, do mais fraco ao mais forte',
    filterBy: (label: string) => `Mostrar só os problemas de ${label}`,
    solved: (solved: number, problems: number) =>
      `${String(solved)} de ${String(problems)} ${problems === 1 ? 'resolvido' : 'resolvidos'}`,
    solvedMeter: (label: string) => `Resolvidos em ${label}`,
    noneTried: 'nenhum tentado',
    firstTry: (solved: number, tried: number) =>
      `${String(solved)} de ${String(tried)} de primeira`,
    median: (time: string) => `mediana ${time}`,
    days: (days: number | null) =>
      days === null
        ? 'nunca praticado'
        : days === 0
          ? 'praticado hoje'
          : days === 1
            ? 'praticado ontem'
            : `praticado há ${String(days)} dias`,
    minutes: (ms: number) => {
      const minutes = Math.round(ms / 60_000)
      if (minutes < 1) return 'menos de 1 min'
      if (minutes < 60) return `${String(minutes)} min`
      const hours = Math.floor(minutes / 60)
      const rest = minutes % 60
      return rest === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(rest)} min`
    },
    more: (count: number) => `Ver todos os ${String(count)} padrões`,
    less: 'Ver menos',
    practice: 'Praticar',
    practiceTitle: (title: string) => `Abrir “${title}” para praticar`,
    suggestion: 'Para praticar:',
    reason: {
      unsolved: 'tentado e ainda não resolvido',
      untried: 'ainda não tentado',
      review: 'resolvido, para não esquecer',
    },
    of: (label: string) => `de ${label}`,
  },
}
