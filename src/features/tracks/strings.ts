const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

export const tracksStrings = {
  title: 'Trilhas',
  count: (n: number) => count(n, 'trilha', 'trilhas'),
  newTrack: 'Nova trilha',
  empty:
    'Nenhuma trilha ainda: “Nova trilha” ajuda a escolher notas, aulas, cursos e problemas na ordem em que você quer estudar.',
  loading: 'Lendo as trilhas…',
  building: (done: number, total: number) =>
    total === 0
      ? 'Lendo seus dados…'
      : `Lendo seus dados: ${num.format(done)} de ${num.format(total)} notas`,
  loadError: 'Não foi possível ler as trilhas agora.',
  retry: 'Tentar de novo',
  progress: (done: number, total: number) =>
    total === 0
      ? 'nada para contar ainda'
      : `${num.format(done)} de ${count(total, 'item', 'itens')}`,
  progressLabel: (title: string) => `Avanço na trilha ${title}`,
  next: (title: string) => `Próximo: ${title}`,
  allDone: 'Tudo concluído',
  noItems: 'Sem itens ainda: use “Editar itens” para escolher o que estudar, na ordem.',
  editItems: 'Editar itens',
  back: 'Trilhas',
  edit: 'Editar trilha',
  open: 'Abrir a trilha',
  notFound: 'Esta trilha não foi encontrada (ou o app ainda não terminou de ler seus dados).',
  issues: 'O que não pôde ser lido',
  kind: {
    note: 'Nota',
    lesson: 'Aula',
    course: 'Curso',
    problem: 'Problema',
    drawing: 'Desenho',
    file: 'Arquivo',
    unresolved: 'Link sem destino',
  } as Record<string, string>,
  status: { done: 'Concluído', open: 'A fazer', none: 'Sem situação' } as Record<string, string>,
  nextMark: 'Próximo',
  unresolved: (target: string) =>
    `“${target}” não leva a nenhuma nota, aula ou problema; não conta.`,
  repeated: (n: number) =>
    n === 1
      ? 'Um item repete um anterior e conta uma vez só:'
      : `${String(n)} itens repetem anteriores e contam uma vez só:`,
  line: (line: number) => `linha ${String(line + 1)}`,
  markStudied: 'Marcar como estudada',
  studied: 'Estudada',
  noId: 'Sem id no cabeçalho: não pode ser marcada',
  noIdHint: 'Uma nota sem id no cabeçalho não pode ser marcada; uma nota nova já nasce com id.',
  newDialog: {
    title: 'Nova trilha',
    name: 'Nome da trilha',
    placeholder: 'Por exemplo: Grafos do zero',
    create: 'Criar trilha',
    failed: 'Não foi possível criar a trilha.',
    nameMissing: 'Escreva um nome com letras ou números.',
  },
  guide: {
    editTitle: (title: string) => `Editar itens: ${title}`,
    steps: ['Nome', 'Itens', 'Conferir'] as const,
    editSteps: ['Itens', 'Conferir'] as const,
    continue: 'Continuar',
    nameStep: 'Dê um nome à trilha',
    nameIntro:
      'Uma trilha é uma sequência de estudo: notas, aulas, cursos e problemas, na ordem em que você quer passar por eles. O avanço é contado sozinho.',
    nameHint: 'Por exemplo: Grafos do zero, Preparação para entrevistas.',
    description: 'Descrição',
    descriptionHint: 'Uma frase sobre o objetivo. Por exemplo: do básico de grafos até Dijkstra.',
    itemsStep: 'Escolha os itens',
    itemsIntro:
      'Busque pelo título e adicione na ordem de estudo. Depois é só arrastar ou usar as setas para reordenar.',
    search: 'Buscar notas, aulas, problemas e cursos',
    searchHint: 'Por exemplo: busca binária, grafos, two sum.',
    results: 'Resultados',
    suggestions: 'Para começar',
    noResults: (query: string) => `Nada com “${query}” nos títulos ou no texto.`,
    noCandidates: 'Ainda não há notas, aulas, problemas nem cursos para pôr numa trilha.',
    loadingCandidates: 'Lendo o que você já guardou…',
    candidatesFailed: 'Não foi possível ler o que você já guardou.',
    add: (title: string) => `Adicionar ${title}`,
    addShort: 'Adicionar',
    inTrack: 'Na trilha',
    picked: (n: number) => (n === 1 ? 'Na trilha: 1 item' : `Na trilha: ${String(n)} itens`),
    pickedList: 'Itens da trilha, na ordem',
    nothingPicked:
      'Nenhum item ainda. Adicione pela busca acima, ou continue e escolha depois em “Editar itens”.',
    unlinkable: (title: string) =>
      `“${title}” tem no nome um caractere que um link não consegue apontar (# ^ [ ] |); renomeie antes de pôr na trilha.`,
    kind: {
      note: 'Nota',
      lesson: 'Aula',
      problem: 'Problema',
      course: 'Curso',
      other: 'Item',
    } as Record<string, string>,
    reviewStep: 'Confira antes de criar',
    reviewIntro: 'É isto que vai ser guardado. Nada existente é substituído.',
    reviewEditStep: 'Confira antes de salvar',
    reviewEditIntro:
      'Só as linhas dos itens mudam; o resto da nota da trilha fica como está. Itens mantidos guardam o que você escreveu na linha.',
    file: 'Arquivo',
    fileTaken: 'Já existe uma trilha com esse nome: esta vai ficar ao lado, com um número.',
    order: 'Ordem de estudo',
    fileText: 'Ver o texto do arquivo',
    repeatedOut: (n: number) =>
      n === 1
        ? '1 linha repetida (que já não contava) sai da lista.'
        : `${String(n)} linhas repetidas (que já não contavam) saem da lista.`,
    create: 'Criar trilha',
    save: 'Salvar itens',
    created: (title: string) => `Trilha “${title}” criada.`,
    saved: 'Itens da trilha salvos.',
    failed: 'Não foi possível gravar a trilha. Nada foi substituído; tente de novo.',
    changed:
      'A trilha mudou fora deste guia desde que ele abriu. Nada foi gravado; a lista foi lida de novo: confira e salve outra vez.',
    missing: 'A trilha não existe mais. Nada foi gravado.',
    notOpen: 'Não foi possível abrir a trilha para editar.',
  },
}
