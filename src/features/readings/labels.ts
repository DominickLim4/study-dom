// What the app shows of Leituras before its screen is loaded: its name, its commands in the palette
// and the lines of the pane while the screen arrives. Small on purpose: the first load carries it
// (through ./module), never the screen's own texts (./strings).
export const readingsLabels = {
  name: 'Leituras',
  goReadings: 'Abrir fila de leitura',
  newReading: 'Nova leitura',
  /** The item of "Novo". */
  newItem: 'Leitura',
  loading: 'Carregando as leituras…',
  loadFailed: 'Não foi possível carregar as leituras.',
}
