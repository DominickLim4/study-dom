const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

/** The words of the roadmaps' categories: the sections of the list, the cards and the dialogs. */
export const categoryStrings = {
  none: 'Sem categoria',
  count: (n: number) => count(n, 'roadmap', 'roadmaps'),
  emptySection: 'Nenhum roadmap aqui ainda. Use “Mover para categoria…” no ⋯ de um roadmap.',
  sectionMore: (name: string) => `Mais ações da categoria ${name}`,
  cardMore: (title: string) => `Mais ações de ${title}`,
  percent: (percent: number) => `${String(percent)}%`,
  cardProgress: (percent: number, done: number, total: number) =>
    total === 0
      ? 'nenhum bloco ainda'
      : `${String(percent)}% feito, ${num.format(done)} de ${count(total, 'bloco', 'blocos')}`,

  // ---- actions ----
  newCategory: 'Nova categoria…',
  rename: 'Renomear…',
  moveUp: 'Mover para cima',
  moveDown: 'Mover para baixo',
  remove: 'Apagar categoria…',
  moveTo: 'Mover para categoria…',

  // ---- the name dialog ----
  newTitle: 'Nova categoria',
  newText: 'Agrupa roadmaps na lista, como “Linguagens” ou “Carreira”. Ela pode ficar vazia.',
  renameTitle: (name: string) => `Renomear “${name}”`,
  renameText: 'Os roadmaps desta categoria passam para o novo nome.',
  field: 'Nome da categoria',
  hint: 'Uma palavra ou poucas. Sem barra (/).',
  invalid: 'Use letras, números, espaços e sinais comuns, sem barra (/), até 60 caracteres.',
  duplicate: 'Já existe uma categoria com esse nome.',
  create: 'Criar categoria',
  save: 'Salvar',
  cancel: 'Cancelar',
  created: (name: string) => `Categoria “${name}” criada.`,
  renamed: (name: string) => `Categoria renomeada para “${name}”.`,

  // ---- removing ----
  removeTitle: (name: string) => `Apagar a categoria “${name}”?`,
  removeBody: (n: number) =>
    n === 0
      ? 'Ela não tem roadmaps. Nenhum roadmap é apagado.'
      : `${n === 1 ? 'O roadmap dela vai' : `Os ${num.format(n)} roadmaps dela vão`} para “Sem categoria”. Nenhum roadmap é apagado.`,
  removeConfirm: 'Apagar categoria',
  removed: (name: string) => `Categoria “${name}” apagada.`,

  // ---- moving a roadmap ----
  moveTitle: (title: string) => `Mover “${title}” para…`,
  moveText: 'Escolha a categoria em que este roadmap aparece na lista.',
  choices: 'Categoria',
  newChoice: 'Nova categoria',
  newName: 'Nome da nova categoria',
  move: 'Mover',
  moved: (title: string, name: string | null) =>
    name === null ? `“${title}” agora está sem categoria.` : `“${title}” foi para “${name}”.`,

  // ---- what went wrong ----
  failedSome: (n: number, titles: string) =>
    `${n === 1 ? 'Um roadmap não pôde ser mudado' : `${num.format(n)} roadmaps não puderam ser mudados`} porque mudaram em outro lugar ou não puderam ser lidos: ${titles}. Tente de novo.`,
  changed: 'Este roadmap mudou em outro lugar. Nada foi gravado; tente de novo.',
  refused:
    'O cabeçalho deste roadmap foi escrito de um jeito que o app não consegue mudar sem reescrevê-lo. Mude a categoria pelo “Editar arquivo”.',
  notFound: 'O arquivo deste roadmap não foi encontrado.',
  unreadable:
    'O arquivo de configurações compartilhadas não pôde ser lido, então as categorias não podem ser guardadas agora.',
  failed: 'Não foi possível guardar. Tente de novo.',
}
