export const notesStrings = {
  title: 'Notas',
  newNote: 'Nova nota',
  createFailed: 'Não foi possível criar a nota.',

  recent: {
    title: 'Notas recentes',
    lead: 'Abra uma nota para continuar, ou comece outra.',
    empty: 'Nenhuma nota ainda. Crie a primeira para começar a estudar.',
    howto: {
      title: 'Como as notas funcionam',
      items: [
        {
          key: '/',
          text: 'no começo de uma linha insere um bloco: título, lista, tarefa, tabela, código.',
        },
        {
          key: '[[',
          text: 'liga a outra nota pelo nome; um link para nota que não existe cria a nota ao clicar.',
        },
        { key: 'Colar', text: 'uma imagem a guarda em attachments/ e a mostra na nota.' },
        {
          key: '.md',
          text: 'cada nota é um arquivo Markdown no vault, salvo sozinho enquanto você escreve.',
        },
      ],
    },
    indexing: (done: number, total: number) =>
      total === 0 ? 'Lendo o vault…' : `Lendo o vault: ${String(done)} de ${String(total)} notas.`,
    failed: 'Não foi possível listar as notas agora. O índice está sendo refeito.',
    root: 'Na raiz do vault',
    changed: (when: string) => `Alterada ${when}`,
    count: (count: number) => (count === 1 ? '1 nota' : `${String(count)} notas`),
  },

  tabs: {
    label: 'Notas abertas',
    recent: 'Notas recentes',
    close: (title: string) => `Fechar ${title}`,
    moveHint: 'Alt+Shift+setas para mover a aba',
    unsavedClose: {
      title: 'Esta nota tem texto que não foi salvo',
      body: 'Ao fechar a aba sem resolver, o texto que não foi salvo se perde. A versão no disco continua como está.',
      confirm: 'Fechar e descartar',
      cancel: 'Continuar na nota',
    },
  },

  note: {
    folderRoot: 'Raiz do vault',
    notFound: 'Esta nota não existe mais. Ela pode ter sido apagada ou movida em outra aba.',
    unreadable: 'Não foi possível abrir esta nota.',
    closeTab: 'Fechar aba',
    loading: 'Abrindo a nota…',
    contentError:
      'Esta nota tem algo que o editor ainda não consegue mostrar. Ela foi aberta só para leitura, e nada será gravado nela.',
    editorLabel: (title: string) => `Texto da nota ${title}`,
  },

  status: {
    saved: 'Salvo',
    savedAt: (time: string) => `Salvo às ${time}`,
    dirty: 'Não salvo',
    saving: 'Salvando…',
    conflict: 'Conflito',
    missing: 'Arquivo sumiu',
    error: 'Não salvo: erro',
    draftFailed: 'Sem cópia de recuperação neste dispositivo',
    draftFailedDetail: (reason: 'quota' | 'unavailable') =>
      reason === 'quota'
        ? 'O armazenamento local do navegador está cheio, então este texto não tem cópia de recuperação até ser salvo.'
        : 'O navegador não deixa guardar a cópia de recuperação, então este texto só existe nesta aba até ser salvo.',
  },

  errors: {
    title: 'O texto desta nota ainda não foi salvo',
    body: (code: string) => {
      switch (code) {
        case 'quota':
          return 'O armazenamento do navegador está cheio. Libere espaço (exporte e apague o que não precisa) e tente de novo.'
        case 'unavailable':
          return 'O armazenamento do navegador não está disponível agora.'
        case 'io':
          return 'O navegador falhou ao gravar o arquivo.'
        default:
          return 'Algo inesperado impediu a gravação.'
      }
    },
    kept: 'O texto continua aqui e será salvo na próxima edição.',
    retry: 'Tentar salvar agora',
  },

  conflict: {
    title: 'Esta nota mudou em outro lugar enquanto você editava',
    body: 'Nada foi sobrescrito. Escolha o que fazer com as duas versões.',
    mine: 'Sua versão',
    theirs: 'Versão no disco',
    keepMine: 'Manter a minha',
    keepMineHint: 'Grava a sua versão por cima da outra.',
    takeTheirs: 'Ficar com a outra',
    takeTheirsHint: 'Descarta as suas edições e mostra a versão do disco.',
    keepBoth: 'Manter as duas',
    keepBothHint: 'Salva a sua versão numa cópia ao lado e abre a cópia.',
    switchLabel: 'Versão mostrada',
    changedLines: (count: number) =>
      count === 1 ? '1 linha diferente' : `${String(count)} linhas diferentes`,
    copyFailed: 'Não foi possível gravar a cópia. Nada mudou; tente de novo.',
    empty: 'Vazia',
  },

  missing: {
    title: 'O arquivo desta nota foi apagado ou movido em outro lugar',
    body: 'O seu texto continua aqui. Salve-o numa cópia, ou descarte-o.',
    saveCopy: 'Salvar como cópia',
    discard: 'Descartar o texto',
    discardTitle: 'Descartar o texto desta nota?',
    discardBody: 'O texto que não foi salvo some de vez e a aba fecha.',
    discardConfirm: 'Descartar',
    copyFailed: 'Não foi possível gravar a cópia. O texto continua aqui; tente de novo.',
  },

  notices: {
    closedGone: (title: string) => `${title} foi apagada em outro lugar; a aba fechou.`,
    followed: (title: string) => `${title} foi renomeada em outro lugar; a aba acompanhou.`,
    copyOpened: (title: string) => `Cópia salva: ${title}.`,
    imageStored: (name: string) => `Imagem guardada em attachments/${name}.`,
    imageFailed: 'Não foi possível guardar a imagem.',
    linkCreated: (title: string) => `Nota criada: ${title}.`,
    linkCreateFailed: 'Não foi possível criar a nota do link.',
  },

  editor: {
    placeholder: 'Escreva, ou digite / para inserir um bloco',
    emptyHeading: 'Título',
    slash: {
      label: 'Inserir bloco',
      empty: 'Nenhum bloco com esse nome.',
      items: {
        paragraph: 'Texto',
        heading1: 'Título 1',
        heading2: 'Título 2',
        heading3: 'Título 3',
        bulletList: 'Lista',
        orderedList: 'Lista numerada',
        taskList: 'Lista de tarefas',
        blockquote: 'Citação',
        codeBlock: 'Bloco de código',
        table: 'Tabela',
        rule: 'Divisória',
        image: 'Imagem',
        link: 'Link para nota',
      },
      hints: {
        paragraph: 'Parágrafo comum',
        heading1: 'Seção principal',
        heading2: 'Subseção',
        heading3: 'Tópico',
        bulletList: 'Itens com marcador',
        orderedList: 'Passos em ordem',
        taskList: 'Itens para marcar',
        blockquote: 'Trecho destacado',
        codeBlock: 'Código com realce',
        table: '3 colunas, com cabeçalho',
        rule: 'Linha que separa seções',
        image: 'Do computador, guardada no vault',
        link: 'Digite o nome de outra nota',
      },
    },
    linkSuggest: {
      label: 'Notas para o link',
      empty: (query: string) =>
        query === '' ? 'Nenhuma nota no vault ainda.' : `Nenhuma nota chamada “${query}”.`,
      loading: 'Lendo o vault…',
      root: 'raiz',
      create: (target: string) => `Criar link para “${target}”`,
    },
    bar: {
      label: 'Formatação',
      bold: 'Negrito',
      italic: 'Itálico',
      strike: 'Tachado',
      code: 'Código',
      link: 'Link',
      linkAddress: 'Endereço do link',
      linkApply: 'Aplicar',
      linkRemove: 'Remover link',
    },
    table: {
      label: 'Tabela',
      rowAbove: 'Linha acima',
      rowBelow: 'Linha abaixo',
      columnBefore: 'Coluna à esquerda',
      columnAfter: 'Coluna à direita',
      deleteRow: 'Excluir linha',
      deleteColumn: 'Excluir coluna',
      deleteTable: 'Excluir tabela',
    },
    code: {
      language: 'Linguagem do bloco de código',
      none: 'Sem linguagem',
    },
    task: (text: string, checked: boolean) =>
      `${checked ? 'Concluída' : 'A fazer'}: ${text === '' ? 'tarefa vazia' : text}`,
    link: {
      unresolved: (target: string) => `${target} (nota ainda não existe; clique para criar)`,
      ambiguous: (target: string) => `${target} (mais de uma nota com esse nome)`,
    },
    embed: {
      drawing: 'Desenho',
      note: 'Nota incorporada',
      file: 'Arquivo',
      image: 'Imagem',
      missing: 'Não encontrado',
      remote: 'Imagem externa, não carregada',
      loading: 'Carregando imagem…',
    },
    uploading: 'Guardando imagem…',
  },
} as const
