// What the app shows of the blog before its screen is loaded: its name, its commands in the
// palette and in "Novo", its balloon in the opening, its menu in the menu bar, its guide, the lines
// of the pane while the screen arrives, and what is said when a post is made. Small on purpose:
// the first load carries it (through ./module), never the screen's own texts (./strings).
export const blogLabels = {
  name: 'Blog',
  goBlog: 'Ir para Blog',
  newPost: 'Novo post do blog',
  // Not 'Configurar…': typing 'configura' in the palette keeps leading to Configurações.
  configure: 'Blog: nome, descrição, autor e sobre',
  exportSite: 'Exportar blog como site',
  /** The item of "Novo". */
  newItem: 'Post do blog',
  /** Its balloon in the opening. */
  opening: 'Conte em posts o que você aprendeu.',
  /** The title a new post starts with. */
  newPostTitle: 'Novo post',
  created: 'Post criado como rascunho.',
  createFailed: 'Não foi possível criar o post.',
  loading: 'Carregando o blog…',
  loadFailed: 'Não foi possível carregar o blog.',
  retry: 'Tentar de novo',
  /** Its menu in the menu bar. */
  menu: {
    reading: 'Lendo…',
    labels: 'Marcadores',
    noLabels: 'Nenhum marcador ainda',
    recent: 'Recentes',
    noPosts: 'Nenhum post publicado ainda',
    /** "estudo, 2": a label and its count, as said. */
    countSpoken: (label: string, n: number) => `${label}, ${n.toLocaleString('pt-BR')}`,
  },
  /** Its guide, step by step. */
  tour: {
    write: {
      title: 'Escreva um post',
      text: 'Novo post abre um texto em branco. Ele começa como rascunho: só você vê.',
    },
    posts: {
      title: 'Seus posts',
      text: 'Os posts publicados aparecem aqui, por dia, como num blog. Para publicar, marque Publicado no blog na barra do post.',
    },
    sidebar: {
      title: 'Rascunhos e arquivo',
      text: 'Ao lado ficam os rascunhos, o Sobre, o arquivo por mês e os marcadores, para achar posts antigos.',
    },
    more: {
      title: 'Configurar e exportar',
      text: 'No menu ⋯ você dá um nome ao blog, escreve o Sobre e exporta tudo como um site.',
    },
  },
}
