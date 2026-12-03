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
    madrugada: { name: 'Madrugada', description: 'Escuro e frio, noite azul-violeta.' },
    cerrado: { name: 'Cerrado', description: 'Escuro e quente, terra seca e ocre.' },
  },
} as const
