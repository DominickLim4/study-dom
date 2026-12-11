// What the app shows of Leituras before its screen is loaded: its name, its commands in the palette
// and the lines of the pane while the screen arrives. Small on purpose: the first load carries it
// (through ./module), never the screen's own texts (./strings).
export const readingsLabels = {
  name: 'Leituras',
  goReadings: 'Abrir fila de leitura',
  newReading: 'Nova leitura',
  /** The item of "Novo". */
  newItem: 'Leitura',
  /** The item of its menu in the menu bar. */
  queue: 'Fila de leitura',
  /** Its guide, step by step. */
  tour: {
    shelves: {
      title: 'O que ler e assistir',
      text: 'Artigos, vídeos, livros e cursos que você quer ver, separados em Lendo, Quero ler e Lidos. O botão ao lado de cada um passa para o próximo estado.',
    },
    newReading: {
      title: 'Nova leitura',
      text: 'Guarde um título e, se tiver, o link. O app não abre nem baixa nada do link: ele só aparece aqui para você abrir numa outra aba.',
    },
    annotate: {
      title: 'Anotar',
      text: 'Cada leitura é uma nota. Clique no título para escrever o que achou; ela entra na busca e nos links como qualquer outra nota.',
    },
  },
  loading: 'Carregando as leituras…',
  loadFailed: 'Não foi possível carregar as leituras.',
}
