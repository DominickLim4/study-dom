import type { DeckColor } from '@/vault'

const num = new Intl.NumberFormat('pt-BR')

/** '1 cartão', '12 cartões'. */
export function count(n: number, one: string, many: string): string {
  return `${num.format(n)} ${n === 1 ? one : many}`
}

/** Time spent, plainly: '45 s', '6 min', '1 h 5 min'. */
export function durationText(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${num.format(seconds)} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${num.format(minutes)} min`
  return `${num.format(Math.floor(minutes / 60))} h ${num.format(minutes % 60)} min`
}

export function percent(ratio: number): string {
  return `${num.format(Math.round(ratio * 100))}%`
}

export const COLOR_NAMES: Readonly<Record<DeckColor, string>> = {
  red: 'Vermelho',
  orange: 'Laranja',
  yellow: 'Amarelo',
  green: 'Verde',
  teal: 'Verde-azulado',
  blue: 'Azul',
  purple: 'Roxo',
}

export const decksStrings = {
  title: 'Flashcards',
  breadcrumbs: 'Categorias',
  loading: 'Lendo os pacotes…',
  building: (indexed: number, total: number) =>
    `Lendo seus dados: ${num.format(indexed)} de ${num.format(total)} arquivos…`,
  loadError: 'Não foi possível ler os pacotes agora.',
  retry: 'Tentar de novo',
  search: 'Buscar pacote',
  searchPlaceholder: 'Buscar pelo título…',
  noMatch: (query: string) => `Nenhum pacote com “${query}” no título.`,
  newDeck: 'Novo pacote',
  newCategory: 'Nova categoria',
  more: 'Mais ações de Flashcards',
  categories: 'Categorias',
  packs: 'Pacotes',
  results: 'Resultados',
  emptyVault:
    'Nenhum pacote ainda. Um pacote junta cartões de um assunto e mora numa categoria, como Programação › Python.',
  firstDeck: 'Criar o primeiro pacote',
  emptyCategory: 'Esta categoria ainda não tem pacotes.',
  categoryTotals: (decks: number, cards: number) =>
    `${count(decks, 'pacote', 'pacotes')}, ${count(cards, 'cartão', 'cartões')}`,
  dueToday: (n: number) => `${num.format(n)} para hoje`,
  fresh: (n: number) => `${num.format(n)} ${n === 1 ? 'novo' : 'novos'}`,
  cards: (n: number) => count(n, 'cartão', 'cartões'),
  mastery: 'Domínio',
  masteryOf: (title: string) => `Domínio de “${title}”`,
  masteryText: (mastered: number, cards: number) =>
    `${num.format(mastered)} de ${count(cards, 'cartão aprendido', 'cartões aprendidos')}`,
  openPack: (title: string) => `Abrir o pacote “${title}”`,
  coverAlt: (title: string) => `Capa do pacote “${title}”`,
  uncategorized: 'Sem categoria',
  issues: 'Este pacote tem campos que não puderam ser lidos; abra o arquivo para ver.',

  pack: {
    study: 'Estudar',
    review: (n: number) => `Revisar (${num.format(n)})`,
    reviewNone: 'Nenhum cartão deste pacote vence hoje.',
    studyNone: 'O pacote ainda não tem cartões.',
    addCard: 'Adicionar cartão',
    more: 'Mais ações do pacote',
    editInfo: 'Editar informações',
    move: 'Mover para outra categoria…',
    editFile: 'Editar o arquivo do pacote',
    trash: 'Mover para a lixeira',
    trashTitle: 'Mover o pacote para a lixeira?',
    trashText:
      'O pacote, os cartões e as imagens vão para a lixeira, de onde podem voltar. O histórico de revisão continua guardado.',
    trashed: 'O pacote foi para a lixeira.',
    missing: 'Nenhum pacote neste lugar. Ele pode ter sido movido ou apagado.',
    backToLibrary: 'Voltar aos flashcards',
    cardsHeading: 'Cartões',
    emptyCards: 'Nenhum cartão ainda. Um cartão tem frente e verso, com texto, imagem ou os dois.',
    firstCard: 'Adicionar o primeiro cartão',
    editCard: (front: string) => `Editar cartão: ${front}`,
    imageOnly: 'Só imagem',
    due: 'Vence hoje',
    mastered: 'Aprendido',
    fresh: 'Novo',
    broken: (n: number) =>
      `${count(n, 'bloco de cartão não pôde ser lido', 'blocos de cartão não puderam ser lidos')}; abra o arquivo do pacote para corrigir.`,
    sessionOptions: 'Como estudar',
    order: 'Ordem',
    orderFile: 'Do pacote',
    orderShuffle: 'Embaralhada',
    timer: 'Timer por cartão',
    timerOff: 'Sem timer',
    seconds: (n: number) => `${num.format(n)} s`,
    lastStudied: (date: string) => `Estudado por último em ${date}`,
    neverStudied: 'Ainda não estudado',
    stats: 'Situação do pacote',
    statCards: 'Cartões',
    statDue: 'Para hoje',
    statFresh: 'Novos',
  },

  editor: {
    newTitle: 'Novo cartão',
    editTitle: 'Editar cartão',
    front: 'Frente',
    back: 'Verso',
    text: { front: 'Texto da frente', back: 'Texto do verso' },
    textHint: 'Aceita **negrito**, *itálico* e `código`.',
    image: 'Imagem',
    chooseImage: 'Escolher imagem',
    replaceImage: 'Trocar imagem',
    removeImage: 'Tirar imagem',
    dropHint: 'Solte, cole ou escolha uma imagem (PNG, JPEG, WebP, GIF ou SVG, até 8 MB).',
    storing: 'Guardando a imagem…',
    preview: 'Prévia',
    showFront: 'Ver frente',
    showBack: 'Ver verso',
    sideEmpty: 'Cada lado precisa de texto ou de uma imagem.',
    save: 'Salvar cartão',
    add: 'Adicionar cartão',
    addAnother: 'Salvar e adicionar outro',
    cancel: 'Cancelar',
    remove: 'Remover cartão',
    removeTitle: 'Remover este cartão?',
    removeText:
      'O cartão sai do pacote. As imagens continuam na pasta do pacote e o histórico de revisão continua guardado.',
    saved: 'Cartão salvo.',
    added: 'Cartão adicionado.',
    removed: 'Cartão removido.',
    changed:
      'Este cartão mudou em outro lugar desde que foi aberto. Nada foi gravado. Veja o que está no arquivo agora antes de salvar.',
    useCurrent: 'Carregar o que está no arquivo',
    missingCard: 'Este cartão não está mais no pacote. Nada foi gravado.',
    missingFile: 'O arquivo do pacote não foi encontrado. Nada foi gravado.',
    unsaved:
      'O arquivo do pacote está aberto no editor com alterações que não puderam ser salvas. Salve a nota e tente de novo.',
    block:
      'Este cartão não pode ser alterado aqui com segurança (o bloco foi escrito à mão de um jeito diferente). Edite-o no arquivo do pacote.',
    failed: 'Não foi possível gravar o cartão. Tente de novo.',
    imageErrors: {
      type: 'Só imagens PNG, JPEG, WebP, GIF ou SVG.',
      'too-large': 'A imagem passa de 8 MB.',
      content: 'O arquivo não é a imagem que o nome diz.',
      'pack-full': 'O pacote já tem 64 MB de imagens; não cabe mais nenhuma.',
      place: 'O pacote não foi encontrado.',
      failed: 'Não foi possível guardar a imagem.',
    },
  },

  image: {
    loading: 'Carregando imagem…',
    failed: 'Não foi possível ler a imagem.',
    problem: {
      path: 'Imagem fora da pasta media/ do pacote.',
      type: 'Tipo de imagem não aceito.',
      missing: 'Imagem não encontrada.',
      'too-large': 'Imagem maior que 8 MB.',
      content: 'O arquivo não é uma imagem válida.',
    },
    generic: { front: 'Imagem da frente do cartão', back: 'Imagem do verso do cartão' },
  },

  dialogs: {
    title: 'Título',
    titlePlaceholder: 'Flashcards de Python',
    titleMissing: 'Dê um título ao pacote.',
    category: 'Categoria',
    categoryHint: 'Separe os níveis com “/”, como Programação / Python. Vazio: sem categoria.',
    categoryPlaceholder: 'Programação / Python',
    description: 'Descrição',
    descriptionHint: 'Opcional. Uma frase sobre o que o pacote cobre.',
    color: 'Cor do pacote',
    colorAuto: 'Automática',
    cover: 'Capa',
    coverHint: 'Opcional. Sem capa, o pacote usa um padrão na cor escolhida.',
    removeCover: 'Tirar capa',
    create: 'Criar pacote',
    newDeckTitle: 'Novo pacote de flashcards',
    newCategoryTitle: 'Nova categoria',
    categoryName: 'Nome da categoria',
    categoryNamePlaceholder: 'Python',
    categoryInside: (path: string) => `Dentro de ${path}.`,
    categoryAtTop: 'No primeiro nível dos flashcards.',
    createCategory: 'Criar categoria',
    nameMissing: 'Dê um nome à categoria.',
    infoTitle: 'Informações do pacote',
    saveInfo: 'Salvar informações',
    moveTitle: 'Mover pacote',
    moveTo: 'Para a categoria',
    moveHint: 'O progresso dos cartões vai junto: ele é guardado pelo id de cada cartão.',
    moveAction: 'Mover pacote',
    moved: (path: string) => `Pacote movido para ${path}.`,
    exists: 'Já existe um pacote ou pasta com esse nome nesse lugar.',
    insidePack: 'Um pacote não pode ficar dentro de outro pacote.',
    invalidName: 'O nome precisa de pelo menos uma letra ou número que uma pasta aceite.',
    failed: 'Não foi possível gravar. Tente de novo.',
    refused:
      'O cabeçalho do arquivo foi escrito de um jeito que não dá para mudar aqui. Edite o arquivo.',
    tooLong: 'Texto longo demais.',
  },

  study: {
    region: 'Sessão de estudo',
    reviewRegion: 'Sessão de revisão do pacote',
    leave: 'Sair',
    leaveKey: 'Esc',
    leaveTitle: 'Sair da sessão?',
    leaveText: 'As respostas dadas já estão gravadas. Os cartões que faltam ficam para depois.',
    leaveConfirm: 'Sair da sessão',
    keepGoing: 'Continuar',
    progress: (at: number, total: number) => `Cartão ${num.format(at)} de ${num.format(total)}`,
    again: 'De novo',
    progressLabel: 'Progresso da sessão',
    flip: 'Virar',
    flipKey: 'Espaço',
    wrong: 'Errei',
    right: 'Acertei',
    rightCount: (n: number) => `${num.format(n)} ${n === 1 ? 'acerto' : 'acertos'}`,
    wrongCount: (n: number) => `${num.format(n)} ${n === 1 ? 'erro' : 'erros'}`,
    front: 'Frente',
    back: 'Verso',
    timeUp: 'Tempo esgotado. Você lembrou?',
    timerLabel: 'Tempo do cartão',
    timerValue: (seconds: number) => `${num.format(seconds)} segundos restantes`,
    pause: 'Pausar timer',
    resume: 'Retomar timer',
    pauseKey: 'P',
    paused: 'Timer pausado',
    announce: {
      card: (at: number, total: number, front: string) =>
        `Cartão ${num.format(at)} de ${num.format(total)}. ${front}`,
      back: (back: string) => `Verso: ${back}`,
      timerOn: (seconds: number) => `Timer de ${num.format(seconds)} segundos por cartão.`,
      fiveLeft: 'Faltam 5 segundos.',
      timeUp: 'Tempo esgotado. O verso está à mostra; responda Errei ou Acertei.',
      paused: 'Timer pausado.',
      resumed: 'Timer retomado.',
      imageOnly: 'Só imagem.',
    },
    keys: 'Espaço vira · 1 Errei · 2 Acertei · P pausa o timer · Esc sai',
    keysNoTimer: 'Espaço vira · 1 Errei · 2 Acertei · Esc sai',
    summaryTitle: 'Sessão concluída',
    summaryEnded: 'Sessão encerrada',
    summaryRight: 'Acertei de primeira',
    summaryWrong: 'Errei',
    summaryTime: 'Tempo',
    summaryCards: 'Cartões vistos',
    studyAgain: 'Estudar de novo',
    reviewMissed: (n: number) => `Revisar os que errei (${num.format(n)})`,
    backToPack: 'Voltar ao pacote',
    empty: 'Nenhum cartão para esta sessão.',
    recordFailed: 'Não foi possível registrar a resposta. Tente de novo.',
  },
}
