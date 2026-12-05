// The words of "Seus temas", loaded with the creator, not with the first page.

const ratio = (value: number) => `${value.toFixed(1).replace('.', ',')}:1`

export const creatorStrings = {
  create: 'Criar tema',
  loading: 'Carregando seus temas…',
  loadFailed: 'Não foi possível abrir o criador de temas. Recarregue a página para tentar de novo.',
  readFailed: 'Não foi possível ler seus temas.',
  unreadable:
    'O arquivo de ajustes do seu cofre não pôde ser lido. Seus temas continuam lá; corrija o arquivo para vê-los aqui.',
  empty: 'Nenhum tema criado ainda. Comece de um tema pronto e mude o que quiser.',
  listLabel: 'Temas criados',
  scheme: { light: 'Claro', dark: 'Escuro' },
  inUse: 'Em uso',
  use: 'Usar',
  useNamed: (name: string) => `Usar ${name}`,
  edit: 'Editar',
  editNamed: (name: string) => `Editar ${name}`,
  more: (name: string) => `Mais ações de ${name}`,
  duplicate: 'Duplicar',
  remove: 'Apagar',
  removeTitle: (name: string) => `Apagar o tema ${name}?`,
  removeText:
    'Ele sai deste e dos outros aparelhos. Onde estiver em uso, o app volta para o tema claro.',
  removeConfirm: 'Apagar tema',
  removed: (name: string) => `Tema ${name} apagado.`,
  copyName: (name: string) => `${name} (cópia)`.slice(0, 40),

  dialogCreate: 'Criar tema',
  dialogEdit: (name: string) => `Editar ${name}`,
  start: 'Começar de',
  startHint: 'Copia as cores e as fontes; depois mude o que quiser.',
  startClassic: 'Prontos',
  startCozy: 'Aconchegantes',
  startMine: 'Seus temas',
  name: 'Nome',
  namePlaceholder: 'Ex.: Chá da tarde…',
  nameMissing: 'Dê um nome ao tema.',
  nameTaken: 'Já existe um tema com esse nome.',
  schemeLabel: 'Claro ou escuro',
  paper: 'Cor do papel',
  paperHint: 'O fundo onde ficam as telas e as notas.',
  accent: 'Cor de destaque',
  accentHint: 'Links, botões principais e o que está selecionado.',
  swatches: (part: string) => `${part}: sugestões`,
  pick: 'Outra cor',
  pickNamed: (part: string) => `${part}: escolher outra cor`,
  hex: 'Código',
  hexNamed: (part: string) => `${part}: código da cor`,
  hexInvalid: 'Use o formato #RRGGBB, por exemplo #4a7c59.',
  paperNames: {
    light: ['Branco', 'Creme', 'Chá verde', 'Rosado', 'Lilás', 'Névoa'],
    dark: ['Grafite', 'Musgo', 'Vinho', 'Noite', 'Oceano', 'Cacau'],
  },
  accentNames: ['Verde', 'Rosa', 'Lilás', 'Azul', 'Terracota', 'Petróleo', 'Café', 'Ameixa'],

  fonts: 'Fontes',
  fontsHint: 'Cada fonte é baixada só quando é usada pela primeira vez.',
  pairings: 'Combinações',
  pairingNames: {
    app: 'Do app',
    cozy: 'Aconchegante',
    sweet: 'Doce',
    notebook: 'Caderno',
    elegant: 'Elegante',
    editorial: 'Clássico',
  },
  pairingLabel: (name: string, faces: string) => `${name}: ${faces}`,
  roles: { interface: 'Interface', titles: 'Títulos', text: 'Texto das notas' },
  roleHints: {
    interface: 'Botões, menus e listas.',
    titles: 'A saudação, o título das notas e seus subtítulos.',
    text: 'O que se lê nas notas. Uma nota que escolheu as suas continua com elas.',
  },
  defaultFace: 'Padrão (Jost)',
  defaultFaceNotes: 'Padrão (as de Fontes das notas)',
  moods: {
    neutral: 'Do app',
    cute: 'Fofas e arredondadas',
    elegant: 'Elegantes',
    hand: 'Escrita à mão',
  },

  contrast: 'Contraste',
  contrastHint:
    'Todo texto precisa de pelo menos 4,5:1 sobre o fundo (norma WCAG AA). O tema ajusta as cores até chegar lá.',
  contrastLines: {
    text: 'Texto',
    muted: 'Texto secundário',
    accent: 'Links e destaque',
    'on-accent': 'Rótulo dos botões',
    focus: 'Contorno do foco',
  },
  contrastValue: (value: number, min: number) => `${ratio(value)} (mínimo ${ratio(min)})`,
  adjustedTitle: 'Cor ajustada para ler bem',
  paperAdjusted: {
    dark: (used: string) =>
      `Esse papel é escuro demais para um tema claro: o texto não teria contraste. O tema usa ${used}, o tom mais perto que funciona.`,
    light: (used: string) =>
      `Esse papel é claro demais para um tema escuro: o texto não teria contraste. O tema usa ${used}, o tom mais perto que funciona.`,
    vivid: (used: string) =>
      `Esse papel é tão saturado que cansaria a vista atrás do texto. O tema usa ${used}, a mesma cor mais suave.`,
    contrast: (used: string) => `O tema usa ${used} no papel.`,
  },
  accentAdjusted: (before: number, used: string, after: number, darker: boolean) =>
    `Com essa cor, links e botões ficariam com ${ratio(before)}, abaixo do mínimo de 4,5:1 para ler. O tema usa ${used}, a mesma cor um pouco mais ${darker ? 'escura' : 'clara'}, com ${ratio(after)}.`,
  useAdjusted: 'Usar a cor ajustada',
  savesAdjusted: 'Ao salvar, o tema guarda a cor ajustada.',

  preview: 'Prévia',
  previewNav: ['Início', 'Tarefas', 'Notas'],
  previewGreeting: 'Boa tarde',
  previewHeading: 'Fotossíntese',
  previewText:
    'A luz vira açúcar nas folhas: a clorofila capta a energia e a planta guarda para depois.',
  previewLink: 'Ver a aula',
  previewTimer: '24:59',
  previewTimerLabel: 'Foco',
  previewPrimary: 'Revisar',
  previewSecondary: 'Depois',
  previewTags: ['biologia', 'prova', 'resumo'],

  cancel: 'Cancelar',
  discardTitle: 'Descartar as mudanças?',
  discardText: 'O que você mudou neste tema não foi salvo.',
  discard: 'Descartar',
  keepEditing: 'Continuar editando',
  save: 'Salvar',
  saveAndUse: 'Salvar e usar',
  saved: (name: string) => `Tema ${name} salvo.`,
  savedAndUsed: (name: string) => `Tema ${name} salvo e em uso.`,
  errors: {
    invalid: 'Algum valor não foi aceito. Confira o nome e as cores.',
    duplicate: 'Já existe um tema com esse nome.',
    'not-found':
      'Este tema foi apagado em outro lugar enquanto você editava. Salve com outro nome para criar um novo.',
    full: 'Você já tem 50 temas. Apague um para criar outro.',
    unreadable:
      'O arquivo de ajustes do seu cofre não pôde ser lido; nada foi gravado, para não perder o que está nele.',
    other: 'Não foi possível salvar o tema. Tente de novo.',
    removeFailed: 'Não foi possível apagar o tema. Tente de novo.',
  },
} as const
