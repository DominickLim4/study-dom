// What the app shows of Roadmaps before its screens are loaded: its name, its commands in the
// palette and in "Novo", its balloon in the opening, its menu in the menu bar, its guide, the lines
// of the pane while the screens arrive, and what is said when a note is marked as studied or a
// roadmap is made. Small on purpose: the first load carries it (through ./module), never the
// screens' own texts (./roadmap-strings).
export const tracksLabels = {
  name: 'Roadmaps',
  goTracks: 'Ir para Roadmaps',
  newTrack: 'Novo roadmap',
  importTrack: 'Importar roadmap',
  newCategory: 'Nova categoria de roadmaps',
  markStudied: 'Marcar nota como estudada',
  /** The item of "Novo". */
  newItem: 'Roadmap',
  /** Its balloon in the opening. */
  opening: 'Desenhe o caminho do que quer aprender.',
  loading: 'Carregando os roadmaps…',
  loadFailed: 'Não foi possível carregar os roadmaps.',
  studied: (title: string) => `“${title}” marcada como estudada.`,
  studiedQueued:
    'Marcada como estudada. O registro ficou neste aparelho e vai para seus dados em seguida.',
  noId: 'Esta nota não tem id no cabeçalho: não dá para marcá-la como estudada.',
  notNote: 'O painel em foco não mostra uma nota.',
  recordFailed: 'Não foi possível registrar. Tente de novo.',
  created: (title: string) => `Roadmap “${title}” criado.`,
  /** Its menu in the menu bar. */
  menu: {
    reading: 'Lendo…',
    none: 'Nenhum roadmap ainda',
    /** "1/4": the blocks done of a roadmap. */
    progress: (done: number, total: number) =>
      `${done.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')}`,
    progressSpoken: (title: string, done: number, total: number) =>
      `${title}, ${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`,
  },
  /** Its guide, step by step. */
  tour: {
    list: {
      title: 'Mapas do que estudar',
      text: 'Um roadmap mostra o caminho de um assunto: blocos principais em sequência, com tópicos ao lado. Cada cartão mostra quanto você já avançou e qual é o próximo bloco.',
    },
    create: {
      title: 'Novo roadmap',
      text: 'Comece em branco, a partir de um modelo pronto ou com a ajuda de uma IA. Antes de gravar, você vê como vai ficar.',
    },
    organize: {
      title: 'Organizar',
      text: 'No menu ⋯ você cria categorias para agrupar seus roadmaps e importa um roadmap colando o texto dele.',
    },
    mark: {
      title: 'Marcar o progresso',
      text: 'Dentro de um roadmap, clique num bloco para ver os detalhes e marque Feito, Estudando ou Pular. Arraste o fundo para andar pelo mapa; Ctrl e a roda do mouse aproximam.',
    },
  },
}
