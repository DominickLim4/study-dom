// The words of Leitura e visão, loaded with its section, not with the first page.

export const readingStrings = {
  textSize: 'Tamanho do texto',
  textSizeText: 'Aumenta ou diminui todo o texto do app; a tela se reorganiza em vez de cortar.',
  smaller: 'Menor',
  larger: 'Maior',
  textSizeValue: (percent: number) => `${String(percent)}%`,
  spacing: 'Espaçamento',
  spacingText:
    'Mais espaço entre linhas, letras, palavras e parágrafos. Máximo usa os valores da norma WCAG.',
  spacingOptions: { normal: 'Normal', more: 'Mais espaço', max: 'Máximo' },
  measure: 'Largura de leitura das notas',
  measureText: 'Quantas palavras cabem numa linha das notas e das aulas.',
  measureOptions: { narrow: 'Estreita', normal: 'Normal', wide: 'Larga' },
  motion: 'Movimento',
  motionText:
    'Reduzido mantém o que muda na tela e tira o deslizar, o virar e o crescer. Normal ignora o sistema.',
  motionOptions: { system: 'Seguir o sistema', reduce: 'Sempre reduzido', full: 'Normal' },
  motionNow: (reduced: boolean) =>
    reduced ? 'Agora o sistema pede movimento reduzido.' : 'Agora o sistema não pede redução.',
  contrast: 'Contraste reforçado',
  contrastText:
    'Contornos de botões e campos mais escuros, anel de foco mais grosso, links sempre sublinhados e texto secundário mais forte.',
  targets: 'Alvos maiores',
  targetsText:
    'Botões, itens de menu, linhas da árvore e opções com pelo menos 44 por 44 pixels, também no computador.',
  celebrations: 'Comemorações e animações decorativas',
  celebrationsText:
    'Subir de nível, conquistas, a entrada dos pacotes e a inclinação ao passar o mouse. Desligado, os avisos que importam continuam.',
  shortcuts: 'Atalhos de teclado',
  shortcutsText: 'A lista dos atalhos do app, com a tecla deste sistema.',
  reset: 'Restaurar padrões',
  resetDone: 'Leitura e visão voltou ao padrão.',
  saveFailed: 'Não foi possível gravar neste aparelho; a escolha vale até recarregar a página.',
} as const
