import type { DrawingProblem } from '@/vault'

/** Texts of the drawings area (pt-BR). */
export const drawingsStrings = {
  canvas: (name: string) => `Desenho ${name}`,
  loading: 'Abrindo o desenho…',
  loadingEditor: 'Carregando o editor de desenho…',
  status: {
    saved: 'Salvo',
    savedAt: (time: string) => `Salvo às ${time}`,
    dirty: 'Alterações não salvas',
    saving: 'Salvando…',
    conflict: 'Conflito',
    missing: 'Arquivo ausente',
    readOnly: 'Somente leitura',
    error: 'Não foi possível salvar',
    draftTooLarge:
      'Grande demais para a cópia de reserva deste aparelho: fica salvo só com seus dados.',
    draftFailed: 'Sem cópia de segurança neste dispositivo',
    draftFailedDetail: (code: 'quota' | 'unavailable') =>
      code === 'quota'
        ? 'O navegador recusou espaço para a cópia de segurança das alterações.'
        : 'Este navegador não guarda a cópia de segurança das alterações.',
  },
  large: (size: string) =>
    `Desenho grande (${size}): cada alteração regrava o arquivo inteiro, imagens incluídas.`,
  conflict: {
    title: 'Este desenho mudou em outro lugar',
    body: 'O arquivo recebeu outra versão enquanto você desenhava (outra aba, ou alterações recuperadas). Continue desenhando; nada é gravado até você escolher.',
    keepMine: 'Ficar com a minha',
    takeTheirs: 'Ficar com a outra',
    keepBoth: 'Manter as duas',
    takeTheirsTitle: 'Descartar o seu desenho?',
    takeTheirsBody:
      'As alterações feitas aqui desde a última gravação serão descartadas e a outra versão aparece no lugar.',
    theirsUnreadable:
      'A outra versão não é um desenho que o app consiga abrir; ficar com ela deixa o desenho somente leitura.',
    keptBoth: (name: string) => `Sua versão foi gravada em “${name}”.`,
    failed: 'Não foi possível gravar. Tente de novo.',
  },
  missing: {
    title: 'O arquivo deste desenho sumiu',
    body: 'Foi apagado ou movido em outro lugar. Suas alterações continuam aqui.',
    bodyClean: 'Foi apagado ou movido em outro lugar.',
    saveCopy: 'Salvar como cópia',
    discard: 'Descartar alterações',
    failed: 'Não foi possível gravar a cópia. Tente de novo.',
  },
  error: {
    title: 'Não foi possível abrir este desenho',
    notFound: 'O arquivo não existe mais.',
    read: 'O arquivo não pôde ser lido agora.',
    retry: 'Tentar de novo',
    keepsFile: 'Nada foi alterado no arquivo.',
    problem: (problem: DrawingProblem): string => {
      switch (problem) {
        case 'too-large':
          return 'O arquivo passa de 50 MB, o limite que o app abre.'
        case 'not-json':
          return 'O arquivo não é um desenho do Excalidraw: o conteúdo não é JSON válido.'
        case 'not-drawing':
          return 'O arquivo não é um desenho do Excalidraw.'
        case 'newer-version':
          return 'O desenho foi gravado por uma versão mais nova do Excalidraw do que a que o app conhece.'
        case 'invalid':
          return 'O desenho tem elementos num formato que o app não reconhece.'
      }
    },
  },
  elsewhere: {
    body: 'Este desenho está aberto em outro painel.',
    go: 'Ir para o painel',
  },
  embed: {
    label: (name: string) => `Desenho ${name}`,
    loading: 'Desenhando a prévia…',
    empty: 'Desenho vazio',
    missing: 'Desenho não encontrado',
    unreadable: 'Desenho ilegível',
    open: 'Abrir ao lado',
  },
} as const
