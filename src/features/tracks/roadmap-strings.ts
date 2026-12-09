const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

/** The words of the roadmaps' screens: the list, a roadmap, its editor and the bar of its note. */
export const roadmapStrings = {
  title: 'Roadmaps',
  count: (n: number) => count(n, 'roadmap', 'roadmaps'),
  newRoadmap: 'Novo roadmap',
  listMore: 'Mais ações de Roadmaps',
  importRoadmap: 'Importar roadmap…',
  empty:
    'Nenhum roadmap ainda. Um roadmap é um mapa do que estudar: blocos principais em sequência, com tópicos ao lado. “Novo roadmap” ajuda a montar o primeiro.',
  loading: 'Lendo os roadmaps…',
  building: (done: number, total: number) =>
    total === 0
      ? 'Lendo seus dados…'
      : `Lendo seus dados: ${num.format(done)} de ${num.format(total)} notas`,
  loadError: 'Não foi possível ler os roadmaps agora.',
  retry: 'Tentar de novo',
  blocks: (n: number) => count(n, 'bloco', 'blocos'),
  progress: (done: number, total: number) =>
    total === 0
      ? 'Nenhum bloco ainda'
      : `${num.format(done)} de ${count(total, 'bloco', 'blocos')}`,
  progressLabel: (title: string) => `Avanço no roadmap ${title}`,
  next: (title: string) => `Próximo: ${title}`,
  allDone: 'Tudo feito',
  /** The list: where you stopped and the tools over the cards. */
  list: {
    resume: 'Continuar de onde parei',
    resumeAction: 'Continuar',
    nextBlock: 'Próximo bloco',
    inMain: (main: string) => `dentro de ${main}`,
    others: 'Também em andamento',
    othersLabel: 'Outros roadmaps em andamento',
    tools: 'Organizar os roadmaps',
    search: 'Buscar roadmap',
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
      if (words === '') return state === null ? 'Nenhum roadmap.' : `Nenhum roadmap em “${state}”.`
      return state === null
        ? `Nenhum roadmap com “${words}”.`
        : `Nenhum roadmap com “${words}” em “${state}”.`
    },
    /** Said politely as the search or the filter changes what is shown. */
    results: (n: number) =>
      n === 0 ? 'Nenhum roadmap encontrado' : count(n, 'roadmap', 'roadmaps'),
    sectionCount: (shown: number, total: number) =>
      shown === total
        ? count(total, 'roadmap', 'roadmaps')
        : `${num.format(shown)} de ${count(total, 'roadmap', 'roadmaps')}`,
    showAll: 'Mostrar todos',
    open: 'Abrir',
  },
  nextBadge: 'Próximo',
  noBlocks: 'Sem blocos ainda',
  issues: 'Há partes deste roadmap que o app não conseguiu ler',
  back: 'Roadmaps',
  open: 'Abrir o roadmap',
  notFound: 'Este roadmap não foi encontrado (ou o app ainda não terminou de ler seus dados).',
  openFailed: 'Não foi possível abrir este roadmap.',

  // ---- the roadmap's screen ----
  more: (title: string) => `Mais ações de ${title}`,
  edit: 'Editar',
  editFile: 'Editar arquivo',
  continue: 'Continuar de onde parei',
  fit: 'Ajustar à tela',
  zoomIn: 'Aproximar',
  zoomOut: 'Afastar',
  zoomLevel: (percent: number) => `Zoom: ${String(percent)}%`,
  canvas: (title: string) => `Mapa do roadmap ${title}`,
  canvasHint:
    'Use as setas para andar pelos blocos: para cima e para baixo na ordem, para os lados entre um bloco e seus tópicos. Enter abre o bloco. Shift+F10 mostra o que dá para fazer com ele.',
  canvasMenu: 'Ações do mapa',
  createHere: 'Novo bloco aqui',
  openBlock: 'Abrir',
  renameBlock: 'Renomear',
  menuMarkDone: 'Marcar como feito',
  menuMarkDoing: 'Marcar como estudando',
  menuMarkSkip: 'Pular este bloco',
  menuMarkClear: 'Tirar a marca',
  emptyCanvas: 'Este roadmap ainda não tem blocos.',
  emptyCanvasCreate:
    'Este roadmap ainda não tem blocos. Clique com o botão direito em qualquer lugar para criar o primeiro.',
  emptyCanvasEdit: 'Clique duas vezes em qualquer lugar para criar o primeiro bloco.',
  readOnly: 'Este roadmap só pode ser lido',
  readOnlyWhy:
    'Parte do arquivo foi escrita de um jeito que o app não conseguiria gravar de volta sem perder nada, então a edição está desligada. Dá para corrigir pelo “Editar arquivo”.',
  problemsTitle: 'O que não pôde ser lido',
  line: (line: number) => `linha ${num.format(line + 1)}`,

  // ---- the block's panel ----
  panel: (title: string) => `Bloco ${title}`,
  close: 'Fechar',
  status: {
    done: 'Feito',
    doing: 'Estudando',
    skip: 'Pulado',
    none: 'Sem marca',
  },
  marks: 'Marcar este bloco',
  markDone: 'Feito',
  markDoing: 'Estudando',
  markSkip: 'Pular',
  markClear: 'Limpar',
  markFailed: 'Não foi possível guardar a marca. Tente de novo.',
  markQueued: 'Marca guardada neste aparelho; vai para seus dados em seguida.',
  doneByItem:
    'Este roadmap está no formato antigo, em que cada bloco é um item: o bloco fica feito sozinho quando o item for concluído. Dá para marcar Estudando ou Pular.',
  noId: 'Este roadmap não tem um id no cabeçalho, por isso as marcas feitas à mão não têm onde ser guardadas. Um roadmap criado pelo app já nasce com id.',
  unsavedBlock: 'Salve o roadmap para poder marcar este bloco.',
  markStudied: 'Marcar como estudada',
  body: 'Sobre este bloco',
  noBody: 'Sem texto.',
  refs: 'Onde estudar',
  refsHint:
    'Lugares do app onde este assunto aparece. São só referências: quem marca o bloco como feito é você.',
  noRefs: 'Nada ligado ainda.',
  refSearch: 'Ligar uma nota, aula, curso ou problema',
  refSearchHint: 'Digite para buscar (atalho: /)',
  refRemove: (title: string) => `Tirar “${title}” deste bloco`,
  refAdded: (title: string) => `“${title}” ligado a este bloco.`,
  refRemoved: (title: string) => `“${title}” saiu deste bloco.`,
  refsOld: 'Este roadmap está no formato antigo. Para ligar mais coisas a um bloco, use Editar.',
  refChanged:
    'Este roadmap mudou em outro lugar. Nada foi sobrescrito: o app leu a versão nova; tente de novo.',
  refMissing: 'O arquivo deste roadmap foi apagado ou movido. Nada foi gravado.',
  /** Where the person is with a linked item, agreeing with its kind. */
  situation: (kind: string, situation: 'done' | 'doing' | 'new') => {
    const male = kind === 'course' || kind === 'module' || kind === 'problem'
    if (situation === 'doing') return 'em andamento'
    if (situation === 'done')
      return kind === 'problem' ? 'resolvido' : male ? 'concluído' : 'concluída'
    return male ? 'não começado' : 'não começada'
  },
  lessons: (done: number, total: number) =>
    `${num.format(done)} de ${count(total, 'aula', 'aulas')}`,
  resources: 'Links externos',
  resourceHint: 'Abre numa aba nova.',
  notOpened: 'endereço que o app não abre',
  kind: {
    note: 'Nota',
    lesson: 'Aula',
    course: 'Curso',
    module: 'Módulo do curso',
    problem: 'Problema',
    drawing: 'Desenho',
    file: 'Arquivo',
    unresolved: 'Não encontrado',
  } as Record<string, string>,

  // ---- editing ----
  editing: 'Editando',
  save: 'Salvar',
  saving: 'Salvando…',
  saved: 'Salvo',
  unsaved: 'Alterações não salvas',
  finish: 'Concluir',
  undo: 'Desfazer',
  redo: 'Refazer',
  arrange: 'Organizar automaticamente',
  arranged: 'Blocos organizados: as posições escolhidas à mão foram desfeitas.',
  editHint:
    'Arraste os blocos para mover. Puxe a bolinha de um bloco até outro para ligar os dois. Clique duas vezes no vazio (ou use o botão direito) para criar um bloco.',
  converts:
    'Esta trilha está no formato antigo. Ao salvar, ela passa para o formato de roadmap: os itens continuam os mesmos, agora como blocos.',
  dismiss: 'Entendi',
  newBlock: 'Novo bloco',
  newTopic: 'Novo tópico',
  addLeft: 'Tópico à esquerda',
  addRight: 'Tópico à direita',
  addBelow: 'Bloco principal abaixo',
  addChild: 'Subtópico',
  addSibling: 'Tópico abaixo',
  addFirst: 'Criar o primeiro bloco',
  addMain: 'Novo bloco principal',
  rename: 'Nome do bloco',
  renameHint: 'Enter confirma, Esc desfaz.',
  delete: 'Apagar bloco',
  deleteMany: (n: number) => `Apagar ${count(n, 'bloco', 'blocos')}`,
  deleteTitle: (title: string, below: number) =>
    below === 0 ? `Apagar “${title}”?` : `Apagar “${title}” e o que está nele?`,
  deleteManyTitle: (n: number) => `Apagar ${count(n, 'bloco', 'blocos')}?`,
  deleteBody: (below: number) =>
    below === 0
      ? 'O bloco sai do roadmap. Dá para desfazer enquanto estiver editando.'
      : `O bloco sai do roadmap junto com ${count(below, 'tópico', 'tópicos')} dentro dele. Dá para desfazer enquanto estiver editando.`,
  deleteConfirm: 'Apagar',
  blockTitle: 'Nome',
  blockBody: 'Texto',
  blockBodyHint: 'Opcional. Uma explicação curta; aceita negrito, itálico e listas.',
  place: 'Fica em',
  placeSpine: 'Na sequência principal',
  placeUnder: (title: string) => `Dentro de “${title}”`,
  side: 'Lado',
  sideLeft: 'Esquerda',
  sideRight: 'Direita',
  sideAuto: 'Automático',
  linksTitle: 'Ligações',
  noLinks: 'Nenhuma ligação extra.',
  linkTo: 'Ligar a outro bloco',
  linkPick: 'Escolha um bloco',
  linkAdd: 'Ligar',
  solid: 'Linha cheia',
  dotted: 'Linha pontilhada',
  lineWith: (title: string) => `Ligação com “${title}”`,
  removeLine: 'Apagar ligação',
  treeLine:
    'Esta ligação vem da posição do bloco na árvore; para tirá-la, mude o bloco de lugar ou apague-o.',
  lineStyle: 'Tipo de linha',
  itemsEdit: 'Onde estudar',
  noItems: 'Nenhuma nota, aula, problema ou curso ligado.',
  removeItem: (title: string) => `Tirar ${title}`,
  search: 'Buscar notas, aulas, problemas, cursos e módulos',
  searchHint: 'Por exemplo: busca binária, grafos, two sum.',
  searching: 'Lendo o que você já guardou…',
  searchFailed: 'Não foi possível ler o que você já guardou.',
  noResults: (query: string) => `Nada com “${query}” nos títulos ou no texto.`,
  noCandidates: 'Ainda não há notas, aulas, problemas nem cursos para ligar.',
  add: (title: string) => `Ligar ${title}`,
  addShort: 'Ligar',
  linked: 'Ligado',
  unlinkable: (title: string) =>
    `“${title}” tem no nome um caractere que um link não consegue apontar (# ^ [ ] |); renomeie antes de ligar.`,
  resourcesEdit: 'Links externos',
  noResources: 'Nenhum link externo.',
  resourceTitle: 'Título do link',
  resourceUrl: 'Endereço (https://…)',
  resourceAdd: 'Adicionar link',
  resourceBad: 'Escreva um endereço que comece com http:// ou https://.',
  removeResource: (title: string) => `Tirar o link ${title}`,
  selected: (n: number) => count(n, 'bloco selecionado', 'blocos selecionados'),

  // ---- saving ----
  saveFailed: 'Não foi possível salvar. Nada foi substituído; tente de novo.',
  saveInvalid: (detail: string) => `Algo neste roadmap não pode ser gravado: ${detail}.`,
  savedNote: 'Roadmap salvo.',
  conflictTitle: 'Este roadmap mudou em outro lugar enquanto você editava',
  conflictBody:
    'Nada foi sobrescrito. Você pode ficar com a versão que está nos seus dados (as suas mudanças desta edição somem) ou guardar as suas mudanças numa cópia ao lado.',
  takeTheirs: 'Ficar com a outra',
  keepBoth: 'Manter as duas',
  copyTitle: (title: string) => `${title} (minha versão)`,
  copied: (title: string) => `Suas mudanças foram guardadas em “${title}”.`,
  copyFailed: 'Não foi possível gravar a cópia. Nada mudou; tente de novo.',
  missingTitle: 'O arquivo deste roadmap foi apagado ou movido',
  missingBody: 'Suas mudanças continuam aqui. Guarde-as numa cópia ou saia sem salvar.',
  saveCopy: 'Salvar como cópia',
  leaveTitle: 'Sair sem salvar?',
  leaveBody: 'As mudanças desta edição somem.',
  leave: 'Sair sem salvar',
  discard: 'Descartar as mudanças',
}
