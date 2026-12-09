export const uiStrings = {
  loading: 'Carregando',
  close: 'Fechar',
  cancel: 'Cancelar',
  guide: {
    step: (n: number, total: number) => `Passo ${String(n)} de ${String(total)}`,
    back: 'Voltar',
    optional: '(opcional)',
    confirm: {
      title: 'Fechar o guia?',
      description:
        'O que você preencheu pode ficar guardado enquanto o app estiver aberto: ao abrir o guia de novo, ele continua daqui.',
      keep: 'Guardar e fechar',
      discard: 'Descartar',
      cancel: 'Continuar editando',
    },
  },
  reorder: {
    hint: 'Arraste pela alça, ou foque a alça e use ↑ e ↓ para mudar a ordem.',
    handle: (name: string, position: number, total: number) =>
      `${name}, ${String(position)} de ${String(total)}: mover`,
    up: (name: string) => `Mover ${name} para cima`,
    down: (name: string) => `Mover ${name} para baixo`,
    remove: (name: string) => `Remover ${name}`,
    moved: (name: string, position: number, total: number) =>
      `${name} agora é ${String(position)} de ${String(total)}.`,
    removed: (name: string) => `${name} removido da lista.`,
  },
  themes: {
    light: { name: 'Papel', description: 'Claro e neutro, com verde-azulado.' },
    aurora: { name: 'Aurora', description: 'Claro e quente, papel rosado e tinta ameixa.' },
    geada: { name: 'Geada', description: 'Claro e frio, tons de gelo e azul.' },
    dark: { name: 'Grafite', description: 'Escuro e neutro, com verde-azulado.' },
    ardosia: { name: 'Ardósia', description: 'Escuro suave, pedra cinza-azulada e azul.' },
    madrugada: { name: 'Madrugada', description: 'Escuro e frio, noite azul-violeta.' },
    cerrado: { name: 'Cerrado', description: 'Escuro e quente, terra seca e ocre.' },
    matcha: { name: 'Matcha', description: 'Claro, verde de chá com leite e tinta de musgo.' },
    'matcha-noturno': {
      name: 'Matcha noturno',
      description: 'Escuro, verde quase preto e matcha claro.',
    },
    sakura: { name: 'Sakura', description: 'Claro, papel de flor de cerejeira e tinta cacau.' },
    'sakura-noturna': {
      name: 'Sakura noturna',
      description: 'Escuro, noite cor de ameixa e rosa pálido.',
    },
    lavanda: { name: 'Lavanda', description: 'Claro, papel lilás e violeta suave.' },
    'lavanda-noturna': {
      name: 'Lavanda noturna',
      description: 'Escuro, entardecer violeta e lavanda clara.',
    },
    cafe: {
      name: 'Café com leite',
      description: 'Claro, papel de leite com café e tinta de expresso.',
    },
  },
} as const
