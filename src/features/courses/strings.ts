import type { PackageProblem } from '@/vault/lazy'
import type { ActivityKind, ActivityProblem } from '@/vault'

const count = (n: number, one: string, many: string) =>
  n === 1 ? `1 ${one}` : `${n.toLocaleString('pt-BR')} ${many}`

export const coursesStrings = {
  title: 'Cursos',
  count: (n: number) => count(n, 'curso', 'cursos'),
  newCourse: 'Novo curso',
  importPackage: 'Importar pacote',
  empty:
    'Nenhum curso ainda. Um curso é uma pasta de aulas em Markdown com atividades: peça um a uma IA ou importe um pacote.',
  loading: 'Lendo os cursos…',
  building: (done: number, total: number) =>
    total === 0
      ? 'Lendo o vault…'
      : `Lendo o vault: ${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} notas`,
  loadError: 'Não foi possível ler os cursos do índice.',
  retry: 'Tentar de novo',
  progress: (done: number, total: number) =>
    `${done.toLocaleString('pt-BR')} de ${count(total, 'aula', 'aulas')}`,
  progressLabel: (title: string) => `Avanço em ${title}`,
  pending: (n: number) => (n === 1 ? '1 aula a gerar' : `${String(n)} aulas a gerar`),
  next: (title: string) => `Próxima: ${title}`,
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

  course: {
    back: 'Cursos',
    notFound: 'Este curso não está no vault (ou o índice ainda não chegou a ele).',
    openFile: 'Editar course.md',
    outline: 'Sumário',
    module: (n: number) => `Módulo ${String(n)}`,
    noModule: 'Aulas',
    lessonNumber: (n: number) => String(n).padStart(2, '0'),
    done: 'Concluída',
    pending: 'a gerar',
    generate: 'Gerar esta aula',
    activities: (n: number) => count(n, 'atividade', 'atividades'),
    brokenActivities: (n: number) =>
      n === 1 ? '1 atividade com problema' : `${String(n)} atividades com problema`,
    issues: 'O que não pôde ser lido',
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
  },

  activity: {
    kind: { quiz: 'Pergunta', exercise: 'Exercício', card: 'Cartão' } satisfies Record<
      ActivityKind,
      string
    >,
    check: 'Verificar',
    retry: 'Tentar de novo',
    right: 'Certo.',
    wrong: 'Ainda não.',
    pickOne: 'Escolha uma opção.',
    pickMany: 'Mais de uma opção pode estar certa.',
    queued: 'Resposta guardada no dispositivo; vai para o vault depois.',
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
    importPackage: 'Importar pacote',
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
    packageText: 'Texto do pacote',
    packageTextHint: 'O texto com as linhas “=== arquivo: <caminho> ===” e “=== fim ===”.',
    source: 'Origem do pacote',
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
    checking: 'Conferindo o pacote…',
    nothingYet: 'Nada colado ainda.',
    ready: 'Pronto para importar.',
    willCreate: 'O que vai ser criado',
    alreadyThere: 'Tudo isto já está no vault, exatamente assim. Nada novo para importar.',
    invalid: 'Este pacote não pode ser importado. Nada foi gravado.',
    truncated:
      'A resposta parece cortada: falta a linha “=== fim ===” no final. Peça à IA para mandar a resposta completa e cole de novo.',
    problemAt: (path: string, line: number | undefined) =>
      path === ''
        ? line === undefined
          ? 'O pacote'
          : `Linha ${String(line)}`
        : line === undefined
          ? path
          : `${path} (linha ${String(line)})`,
    problemCode: {
      format: 'Não é um pacote que o app lê.',
      truncated: 'O texto parece cortado.',
      empty: 'Um arquivo veio vazio.',
      duplicate: 'O mesmo caminho aparece duas vezes.',
      size: 'Grande demais.',
      limit: 'Passa dos limites de um pacote.',
      path: 'Caminho fora de courses/<pasta>/ ou problems/<pasta>/.',
      type: 'Um arquivo de um tipo que pacotes não trazem.',
      encoding: 'Não é texto UTF-8.',
      content: 'O arquivo não segue o formato.',
      course: 'Aulas de um curso que não está nem no pacote nem no vault.',
    } satisfies Record<PackageProblem['code'], string>,
    detail: (text: string) => `Detalhe: ${text}`,
    notices: 'Avisos',
    checkFailed: 'Não foi possível conferir o pacote no vault.',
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
      skipped: 'já estava no vault, igual',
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
      taken: 'já usado no vault',
      course: 'agora aponta para o curso',
    },
    lessonPending: 'Esta aula ainda não foi escrita.',
  },
}

export function packageProblemText(problem: PackageProblem): string {
  return problem.code === 'truncated'
    ? coursesStrings.flow.truncated
    : coursesStrings.flow.problemCode[problem.code]
}
