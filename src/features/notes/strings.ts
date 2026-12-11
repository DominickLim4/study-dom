const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count.toLocaleString('pt-BR')} ${many}`

export const notesStrings = {
  title: 'Notas',
  newNote: 'Nova nota',
  dailyNote: 'Nota de hoje',
  createFailed: 'Não foi possível criar a nota.',

  files: {
    heading: { notes: 'Minhas notas', all: 'Todos os arquivos' },
    treeLabel: { notes: 'Minhas notas', all: 'Todos os arquivos' },
    options: (heading: string) => `Opções de ${heading}`,
    view: {
      label: 'Mostrar',
      notes: 'Minhas notas',
      notesHint: 'Notas, diário e desenhos',
      all: 'Todos os arquivos',
      allHint: 'Tudo o que está guardado, com cursos, problemas, roadmaps e anexos',
    },
    fixed: { daily: 'Diário', drawings: 'Desenhos', readings: 'Leituras' },
    collapseAll: 'Recolher pastas',
    newFolder: 'Nova pasta',
    openTrash: 'Abrir lixeira',
    root: 'Pasta principal',
    emptyNotes: 'Suas notas e desenhos aparecem aqui.',
    emptyVault: 'Ainda não há nada guardado.',
    emptyVaultAction: 'Criar a primeira nota',
    emptyFolder: 'Pasta vazia',
    /** Beside the tree's heading while the vault is read; `scanning` is what is said. */
    reading: 'Lendo…',
    scanning: (done: number, total: number) =>
      total === 0
        ? 'Lendo seus dados…'
        : `Lendo seus dados: ${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} notas`,
    indexFailed: 'Não foi possível ler seus dados.',
    indexFailedDetail: (detail: string) => `Detalhe: ${detail}`,
    rebuild: 'Reconstruir',
    issue: {
      unreadable: 'Não foi possível ler esta nota; ela fica fora da busca e das menções.',
      'too-large':
        'Nota grande demais para a busca: aparece pelo título, mas o texto não entra na busca.',
      frontmatter:
        'O cabeçalho desta nota está escrito de um jeito que o app não entende; o texto entrou na busca mesmo assim.',
    },
    kind: {
      dir: 'pasta',
      note: 'nota',
      file: 'arquivo',
    },
    newNoteName: 'Nome da nova nota',
    newFolderName: 'Nome da nova pasta',
    renameLabel: (name: string) => `Novo nome para ${name}`,
    savesAs: (fileName: string) => `Vai ficar ${fileName}`,
    nameEmpty: 'Escreva um nome.',
    nameUnusable:
      'Esse nome não tem nenhum caractere que um arquivo possa ter. Use letras ou números.',
    menu: {
      label: (name: string) => `Ações de ${name}`,
      open: 'Abrir',
      openBackground: 'Abrir em nova aba',
      openBeside: 'Abrir ao lado',
      newNote: 'Nova nota aqui',
      newDrawing: 'Novo desenho aqui',
      newFolder: 'Nova pasta aqui',
      rename: 'Renomear',
      move: 'Mover para…',
      delete: 'Mover para a lixeira',
    },
    move: {
      title: (name: string) => `Mover ${name}`,
      description: 'Escolha a pasta de destino. Os links para o que for movido continuam valendo.',
      filter: 'Buscar pasta…',
      empty: 'Nenhuma pasta com esse nome.',
      here: 'pasta atual',
    },
    drag: {
      hint: 'Solte numa pasta para mover',
    },
    status: {
      renamed: (from: string, to: string) => `${from} agora se chama ${to}.`,
      moved: (name: string, folder: string) => `${name} foi para ${folder}.`,
      links: (links: number, notes: number) =>
        links === 0
          ? 'Nenhum link precisou mudar.'
          : `${plural(links, 'link atualizado', 'links atualizados')} em ${plural(notes, 'nota', 'notas')}.`,
      skipped: (count: number) =>
        count === 1
          ? '1 nota não foi atualizada; veja os detalhes.'
          : `${count.toLocaleString('pt-BR')} notas não foram atualizadas; veja os detalhes.`,
      skippedTitle: 'Notas com links não atualizados',
      skippedReason: {
        changed: 'mudou durante a renomeação; os links nela ainda apontam para o nome antigo',
        unreadable: 'não pôde ser lida',
        unlinkable: 'tem um link que não pôde ser reescrito sem ficar ambíguo',
        failed: 'o armazenamento recusou a gravação',
      },
      sameName: 'O nome continua o mesmo.',
      sameFolder: (name: string) => `${name} já está nessa pasta.`,
      trashed: (name: string) => `${name} foi para a lixeira.`,
      restored: (name: string) => `${name} voltou da lixeira.`,
      restoredAs: (name: string, path: string) =>
        `${name} voltou da lixeira como ${path}, porque o lugar original estava ocupado.`,
      previousBeside: (name: string, path: string) =>
        `A versão anterior de ${name} voltou como ${path}, ao lado da atual.`,
      previousBack: (name: string, path: string) =>
        `A versão anterior de ${name} voltou para ${path}.`,
      created: (name: string) => `${name} criada.`,
      folderCreated: (name: string) => `Pasta ${name} criada.`,
      emptied: 'Lixeira esvaziada.',
      rebuilt: 'Índice reconstruído.',
      rebuildFailed: 'Não foi possível reconstruir o índice.',
      undo: 'Desfazer',
      unsaved: (name: string) =>
        `${name} tem texto que não pôde ser salvo. Resolva na nota antes de renomear, mover ou excluir.`,
      exists: (name: string) => `Já existe ${name} nesse lugar. Escolha outro nome.`,
      notFound: (name: string) => `${name} não existe mais; a lista vai se atualizar.`,
      intoItself: 'Uma pasta não pode ir para dentro dela mesma.',
      invalid: 'Esse nome não pode ser usado num arquivo.',
      failed: (what: string) => `Não foi possível ${what}. Nada foi alterado.`,
      what: {
        rename: 'renomear',
        move: 'mover',
        trash: 'mover para a lixeira',
        restore: 'restaurar da lixeira',
        create: 'criar',
        empty: 'esvaziar a lixeira',
        dress: 'mudar a aparência da pasta',
      },
      marked: (name: string, marker: string) => `${name}: ${marker}.`,
      markRefused: (name: string) =>
        `Não foi possível marcar ${name}: o cabeçalho dela está escrito de um jeito que o app não muda sozinho. Nada foi alterado.`,
      markUnsaved: (name: string) =>
        `${name} tem texto que não pôde ser salvo. Resolva na nota antes de marcá-la.`,
      markChanged: (name: string) => `${name} mudou enquanto era marcada. Tente de novo.`,
      dressed: (name: string) => `A pasta ${name} mudou de ícone e cor.`,
      dressUnreadable: (name: string) =>
        `A aparência da pasta ${name} está num arquivo que o app não entende. Nada foi alterado.`,
    },
    /** A note's importance marker, in words: how a sign is named and how a change is told. */
    marker: {
      menu: 'Importância',
      level: { alta: 'Importância alta', media: 'Importância média', baixa: 'Importância baixa' },
      choice: { alta: 'Alta', media: 'Média', baixa: 'Baixa', none: 'Sem importância' },
      pinned: 'Fixada',
      pin: 'Fixar no topo',
      unpin: 'Desafixar',
      none: 'sem importância',
      describe: (importance: 'alta' | 'media' | 'baixa' | null, pinned: boolean) => {
        const level =
          importance === null
            ? null
            : { alta: 'importância alta', media: 'importância média', baixa: 'importância baixa' }[
                importance
              ]
        if (pinned) return level === null ? 'fixada' : `fixada, ${level}`
        return level ?? 'sem importância'
      },
    },
    look: {
      menu: 'Ícone e cor…',
      title: (name: string) => `Ícone e cor de ${name}`,
      description:
        'A escolha fica guardada dentro da pasta e vai junto quando ela muda de nome ou de lugar.',
      search: 'Buscar ícone',
      searchHint: 'Ex.: livro, química, código…',
      icons: 'Ícones',
      none: (query: string) => `Nenhum ícone para “${query}”. Tente outra palavra.`,
      loading: 'Carregando ícones…',
      color: 'Cor',
      defaultColor: 'Padrão',
      hues: {
        red: 'Vermelho',
        orange: 'Laranja',
        yellow: 'Amarelo',
        green: 'Verde',
        teal: 'Verde-azulado',
        blue: 'Azul',
        purple: 'Roxo',
      },
      defaultIcon: 'Pasta',
      preview: 'Prévia',
      save: 'Salvar',
      cancel: 'Cancelar',
      reset: 'Voltar ao padrão',
      found: (count: number) =>
        count === 1 ? '1 ícone' : `${count.toLocaleString('pt-BR')} ícones`,
    },
    sections: {
      pinned: 'Fixadas',
      newSection: 'Novo separador',
      newSectionName: 'Nome do novo separador',
      renameSection: 'Renomear separador',
      renameLabel: (name: string) => `Novo nome para o separador ${name}`,
      remove: 'Remover separador',
      removed: (name: string) =>
        `Separador “${name}” removido; as pastas dele ficaram sem separador.`,
      moveUp: 'Mover para cima',
      moveDown: 'Mover para baixo',
      placeIn: 'Separador',
      noSection: 'Sem separador',
      emptyHint: 'Arraste pastas para cá',
      errors: {
        invalid: 'Escreva um nome de até 60 letras, numa linha só.',
        duplicate: 'Já existe um separador com esse nome.',
        'not-found': 'Esse separador não existe mais.',
        full: 'Não cabem mais separadores ou pastas nesta lista.',
        unreadable:
          'As configurações guardadas estão num arquivo que o app não entende; a ordem não foi salva.',
        failed: 'Não foi possível salvar a ordem agora.',
      },
      /** Said after a separator's name, so it is not taken for a folder. */
      sectionKind: 'separador',
      reorderHint: 'Alt+setas para mudar a ordem',
    },
    filter: {
      important: 'Só importantes',
      showing: 'Mostrando só as notas importantes.',
      showAll: 'Mostrar tudo',
      nothing: 'Nenhuma nota marcada como importante ou fixada ainda.',
    },
    count: (count: number) => (count === 1 ? '1 nota' : `${count.toLocaleString('pt-BR')} notas`),
  },

  trash: {
    title: 'Lixeira',
    /**
     * `previous`: how many of the items are previous versions of a file still there (kept before
     * it was written over), which come back beside it instead of to their place.
     */
    lead: (count: number, previous = 0) => {
      if (count === 0)
        return 'Nada foi excluído. O que você excluir fica aqui até a lixeira ser esvaziada.'
      const items = plural(count, 'item', 'itens')
      if (previous === 0) return `${items}. Restaurar devolve cada um ao lugar de onde saiu.`
      if (previous === count)
        return count === 1
          ? `${items}. É uma versão anterior: Restaurar a põe ao lado da versão atual, sem substituí-la.`
          : `${items}. São versões anteriores: Restaurar põe cada uma ao lado da versão atual, sem substituí-la.`
      return `${items}. Restaurar devolve o que foi excluído ao lugar de onde saiu e põe uma versão anterior ao lado da atual, sem substituí-la.`
    },
    empty: 'A lixeira está vazia.',
    emptyAction: 'Esvaziar lixeira',
    restore: 'Restaurar',
    restoreLabel: (name: string) => `Restaurar ${name}`,
    from: (folder: string) => `Estava em ${folder}`,
    deletedAt: (when: string) => `Excluído ${when}`,
    /** A previous version of a file still there, kept before it was written over. */
    replacedAt: (when: string) => `Versão anterior, substituída ${when}`,
    restoreBeside: 'Restaurar ao lado',
    restoreBesideLabel: (name: string) => `Restaurar ao lado: versão anterior de ${name}`,
    restoreBesideHint: 'Volta ao lado da versão atual, com um número no nome, sem substituí-la.',
    confirmTitle: 'Esvaziar a lixeira?',
    confirmBody: (count: number) =>
      count === 1
        ? '1 item vai ser apagado de vez. Isso não pode ser desfeito.'
        : `${count.toLocaleString('pt-BR')} itens vão ser apagados de vez. Isso não pode ser desfeito.`,
    confirm: 'Apagar de vez',
    loadFailed: 'Não foi possível ler a lixeira.',
    loading: 'Lendo a lixeira…',
    howto: {
      title: 'Como a lixeira funciona',
      items: [
        {
          key: 'Excluir',
          text: 'manda a nota ou a pasta para esta lixeira; nada é apagado de vez.',
        },
        {
          key: 'Links',
          text: 'para o que foi excluído não são alterados: aparecem como links sem destino até a restauração.',
        },
        {
          key: 'Restaurar',
          text: 'devolve ao caminho de origem; se o lugar foi ocupado, ganha um número no nome. Uma versão anterior volta ao lado da atual, sem substituí-la.',
        },
        {
          key: 'Esvaziar',
          text: 'apaga de vez tudo o que está aqui; isso não pode ser desfeito.',
        },
      ],
    },
  },

  file: {
    noPreview: 'Sem visualização para este tipo de arquivo.',
    size: (text: string) => `Tamanho: ${text}`,
    loadFailed: 'Não foi possível abrir este arquivo.',
    loading: 'Abrindo o arquivo…',
    image: (name: string) => `Imagem ${name}`,
    notFound: 'Este arquivo não existe mais.',
  },

  backlinks: {
    title: 'Menções',
    show: 'Mostrar menções',
    hide: 'Ocultar menções',
    toggle: (count: number | null) =>
      count === null ? 'Menções' : `Menções: ${count.toLocaleString('pt-BR')}`,
    label: 'Notas que apontam para esta',
    count: (count: number) => plural(count, 'menção', 'menções'),
    empty: 'Nenhuma nota aponta para esta ainda.',
    emptyHint:
      'Para ligar as notas, escolha “Link” no menu do / em outra nota e digite o nome desta.',
    loading: 'Lendo os links…',
    failed: 'Não foi possível ler as menções agora.',
    unresolvedTitle: 'Links sem destino',
    unresolvedHint: 'Links desta nota para notas que ainda não existem.',
    create: 'Criar',
    createLabel: (target: string) => `Criar a nota ${target}`,
    resize: 'Largura do painel de menções',
    sheetTitle: 'Menções',
  },

  rename: {
    label: 'Nome da nota',
    edit: 'Renomear nota',
  },

  recent: {
    title: 'Notas recentes',
    lead: 'Abra uma nota para continuar, ou comece outra.',
    more: 'Mais ações de Notas',
    empty:
      'Nenhuma nota ainda. Notas são onde você escreve o que estuda; crie a primeira para começar.',
    howto: {
      title: 'Como as notas funcionam',
      items: [
        {
          key: '/',
          text: 'no começo de uma linha insere um bloco: título, lista, tarefa, tabela, código.',
        },
        {
          key: 'Link',
          text: 'no menu do / liga a outra nota pelo nome; um link para uma nota que não existe cria a nota ao clicar.',
        },
        { key: 'Colar', text: 'uma imagem a guarda junto com a nota e a mostra no lugar.' },
        {
          key: 'Salvar',
          text: 'não precisa: cada nota se salva sozinha enquanto você escreve.',
        },
      ],
    },
    indexing: (done: number, total: number) =>
      total === 0
        ? 'Lendo seus dados…'
        : `Lendo seus dados: ${String(done)} de ${String(total)} notas.`,
    failed:
      'Não foi possível listar as notas agora. O app tenta de novo sozinho; se continuar, peça para ler tudo de novo.',
    rebuild: 'Ler tudo de novo',
    root: 'Fora de pastas',
    changed: (when: string) => `Alterada ${when}`,
    count: (count: number) => (count === 1 ? '1 nota' : `${String(count)} notas`),
  },

  entry: {
    search: 'Buscar nas notas',
    searchHint: 'Buscar nas notas…',
    searching: 'Buscando…',
    results: (count: number, query: string) =>
      count === 0
        ? `Nada encontrado para “${query}”.`
        : count === 1
          ? `1 nota com “${query}”.`
          : `${String(count)} notas com “${query}”.`,
    clear: 'Limpar a busca',
    folders: 'Pastas',
    marked: 'Fixadas e importantes',
    recent: 'Notas recentes',
    noFolders: 'Nenhuma pasta ainda. Crie uma pela árvore, no botão de nova pasta.',
    /** What a folder holds, at any depth: '1 nota, 2 desenhos e 1 arquivo'. */
    contents: (count: { notes: number; drawings: number; files: number; folders: number }) => {
      const parts = [
        count.notes === 0 ? null : plural(count.notes, 'nota', 'notas'),
        count.drawings === 0 ? null : plural(count.drawings, 'desenho', 'desenhos'),
        count.files === 0 ? null : plural(count.files, 'arquivo', 'arquivos'),
      ].filter((part) => part !== null)
      const last = parts.pop()
      if (last === undefined) {
        return count.folders === 0 ? 'Pasta vazia' : plural(count.folders, 'pasta', 'pastas')
      }
      return parts.length === 0 ? last : `${parts.join(', ')} e ${last}`
    },
    lastChange: (when: string) => `Alterada ${when}`,
    open: (name: string) => `Abrir a pasta ${name}`,
    back: 'Voltar para Notas',
    trail: 'Caminho da pasta',
    inFolder: 'Notas desta pasta',
    subfolders: 'Pastas dentro desta',
    noNotes: 'Nenhuma nota nesta pasta.',
    moreNotes: (count: number) =>
      count === 1 ? 'E mais 1 nota: use a busca.' : `E mais ${String(count)} notas: use a busca.`,
    dropHint: 'Arraste uma nota para um cartão para movê-la para a pasta.',
  },

  tabs: {
    label: 'Notas abertas',
    recent: 'Notas recentes',
    close: (title: string) => `Fechar ${title}`,
    moveHint: 'Alt+Shift+setas para mover a aba',
    openBeside: 'Abrir ao lado',
    closeTab: 'Fechar aba',
    unsavedClose: {
      title: 'Esta nota tem texto que não foi salvo',
      body: 'Ao fechar a aba sem resolver, o texto que não foi salvo se perde. A versão no disco continua como está.',
      confirm: 'Fechar e descartar',
      cancel: 'Continuar na nota',
    },
  },

  faces: {
    part: { title: 'Títulos desta nota', text: 'Texto desta nota' },
    scope: {
      title: 'Vale para todos os títulos da nota.',
      text: 'Vale para todo o texto da nota.',
    },
    useDefault: 'Usar o padrão',
    defaultHint: 'o padrão deste aparelho',
    trigger: {
      title: (name: string) => `Fonte dos títulos desta nota: ${name}`,
      text: (name: string) => `Fonte do texto desta nota: ${name}`,
    },
    menu: { title: 'Fonte dos títulos', text: 'Fonte do texto' },
    refused:
      'A fonte não mudou: o cabeçalho desta nota está escrito de um jeito que o app só alteraria reescrevendo-o.',
  },

  noteMenu: {
    label: (title: string) => `Mais ações: ${title}`,
    rename: 'Renomear',
    move: 'Mover para…',
    trash: 'Mover para a lixeira',
    explain: 'Explicar de memória',
  },

  /** "Explicar de memória": the note hidden, what the person remembers written beside it. */
  explain: {
    heading: 'Explicar de memória',
    lede: 'A nota está escondida. Escreva o que você lembra dela, com as suas palavras; depois compare.',
    field: (title: string) => `O que você lembra de “${title}”`,
    placeholder: 'Comece pelo que vier primeiro…',
    yours: 'O que você escreveu',
    theNote: 'A nota',
    noteLabel: (title: string) => `Texto da nota ${title}, só leitura`,
    compare: 'Comparar',
    keep: 'Guardar na nota de hoje',
    keepHint: 'Escreva alguma coisa para guardar.',
    back: 'Voltar à nota',
    discard: 'Descartar',
    discardTitle: 'Descartar a explicação?',
    discardBody: 'O que você escreveu aqui será apagado deste aparelho. A nota não muda.',
    discardConfirm: 'Descartar explicação',
    discarded: 'Explicação descartada.',
    kept: {
      saved: (title: string) =>
        `Explicação guardada na nota de hoje. “${title}” marcada como estudada.`,
      queued:
        'Explicação guardada na nota de hoje. O registro de estudo ficou neste aparelho e vai para seus dados em seguida.',
      failed:
        'Explicação guardada na nota de hoje, mas não foi possível marcar a nota como estudada.',
      'no-id':
        'Explicação guardada na nota de hoje. Esta nota não tem id no cabeçalho, então não foi marcada como estudada.',
    },
    failed: {
      unsaved:
        'A nota de hoje tem alterações que não puderam ser salvas. Resolva por lá e tente de novo; sua explicação continua aqui.',
      blocked:
        'A nota de hoje termina num bloco de código aberto, que engoliria a explicação. Feche o bloco e tente de novo.',
      blockedText:
        'Sua explicação deixa um bloco de código ou comentário aberto (falta fechar um ```, ~~~, %% ou -->), que engoliria o que viesse depois na nota de hoje. Feche-o aqui e guarde de novo; nada foi gravado.',
      error: 'Não foi possível guardar a explicação. Ela continua aqui; tente de novo.',
    },
  },

  note: {
    writtenElsewhere:
      'Este texto está aberto para escrever em outro painel (na tela do curso). Escreva por lá, ou feche aquele painel.',
    folderRoot: 'Pasta principal',
    /** The vault's own folders, by the names the sidebar gives them. */
    areas: {
      notes: 'Notas',
      daily: 'Diário',
      drawings: 'Desenhos',
      reading: 'Leituras',
      courses: 'Cursos',
      problems: 'Problemas',
      tracks: 'Roadmaps',
      attachments: 'Anexos',
    } as Readonly<Record<string, string>>,
    notFound: 'Esta nota não existe mais. Ela pode ter sido apagada ou movida em outra aba.',
    unreadable: 'Não foi possível abrir esta nota.',
    closeTab: 'Fechar aba',
    loading: 'Abrindo a nota…',
    contentError:
      'Esta nota tem algo que o editor ainda não consegue mostrar. Ela foi aberta só para leitura, e nada será gravado nela.',
    editorLabel: (title: string) => `Texto da nota ${title}`,
  },

  /** A note shown to be read, not edited (a lesson on its course's screen). */
  reader: {
    loading: 'Abrindo o texto…',
    notFound: 'O arquivo deste texto não existe mais. Ele pode ter sido apagado ou movido.',
    unreadable: 'Não foi possível abrir este texto.',
    contentError:
      'Este texto tem algo que o leitor ainda não consegue mostrar; abaixo, o texto como está no arquivo.',
    missingLink: (target: string) => `“${target}” não existe ainda.`,
    noAttachments: 'Para pôr um arquivo aqui, edite o texto.',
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
    body: 'Nada foi sobrescrito e o salvamento automático está pausado. Pode continuar escrevendo; a escolha vale para o texto como estiver na hora.',
    mine: 'Sua versão',
    theirs: 'Versão no disco',
    keepMine: 'Manter a minha',
    keepMineHint: 'Grava a sua versão por cima da outra.',
    takeTheirs: 'Ficar com a outra',
    takeTheirsHint: 'Descarta as suas edições e mostra a versão do disco.',
    keepBoth: 'Manter as duas',
    keepBothHint: 'Salva a sua versão numa cópia ao lado e abre a cópia.',
    compare: 'Comparar versões',
    compareLabel: 'Comparação das duas versões',
    takeTheirsTitle: 'Ficar com a versão do disco?',
    takeTheirsBody: 'O que você escreveu nesta nota e não foi salvo some de vez.',
    switchLabel: 'Versão mostrada',
    changedLines: (count: number) =>
      count === 1 ? '1 linha diferente' : `${String(count)} linhas diferentes`,
    copyFailed: 'Não foi possível gravar a cópia. Nada mudou; tente de novo.',
    empty: 'Vazia',
  },

  missing: {
    title: 'O arquivo desta nota foi apagado ou movido em outro lugar',
    body: 'O seu texto continua aqui e pode continuar escrevendo. Salve-o numa cópia, ou descarte-o.',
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
    imageStored: (name: string) => `Imagem guardada: ${name}.`,
    imageFailed: 'Não foi possível guardar a imagem.',
    drawingFailed: 'Não foi possível criar o desenho.',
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
        drawing: 'Desenho',
        card: 'Cartão',
        quiz: 'Pergunta de múltipla escolha',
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
        image: 'Do computador, guardada com a nota',
        drawing: 'Novo desenho, aberto ao lado',
        link: 'Digite o nome de outra nota',
        card: 'Frente e verso, para a revisão',
        quiz: 'Opções e a resposta certa',
      },
      placeholders: {
        front: 'Pergunta',
        back: 'Resposta',
        question: 'Pergunta',
        right: 'Opção certa',
        other: 'Outra opção',
        explanation: 'Por que é a certa',
      },
    },
    linkSuggest: {
      label: 'Notas para o link',
      empty: (query: string) =>
        query === '' ? 'Nenhuma nota ainda.' : `Nenhuma nota chamada “${query}”.`,
      loading: 'Lendo as notas…',
      root: 'raiz',
      create: (target: string) => `Criar link para “${target}”`,
    },
    bar: {
      label: 'Formatação',
      size: (name: string) => `Tamanho: ${name}`,
      sizeMixed: 'Vários',
      sizes: {
        paragraph: 'Texto',
        h1: 'Título 1',
        h2: 'Título 2',
        h3: 'Título 3',
      },
      bold: 'Negrito',
      italic: 'Itálico',
      strike: 'Tachado',
      code: 'Código',
      link: 'Link',
      linkAddress: 'Endereço do link',
      linkApply: 'Aplicar',
      linkRemove: 'Remover link',
      card: 'Virar cartão',
      cardMade: 'Cartão criado logo abaixo do parágrafo.',
      /** Why the selection cannot become a card (see CardRefusal). */
      cardRefused: {
        empty: 'Selecione as palavras que vão para o verso do cartão.',
        blocks: 'Selecione palavras de um parágrafo só.',
        kind: 'Só funciona em parágrafos e itens de lista.',
        whole: 'Deixe parte do parágrafo fora da seleção: ela vira a pergunta.',
        long: 'Este parágrafo é longo demais para a frente de um cartão.',
      },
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
      showSource: 'Ver código',
      hideSource: 'Ocultar código',
      rendering: 'Carregando…',
      renderFailed: 'Este bloco não pôde ser mostrado. O texto dele:',
    },
    run: {
      run: 'Executar',
      stop: 'Parar',
      clear: 'Limpar',
      running: 'Executando…',
      loadingPython: 'Carregando o Python pela primeira vez…',
      loadingPythonBytes: (loaded: string, total: string | null) =>
        total === null
          ? `Carregando o Python: ${loaded} baixados…`
          : `Carregando o Python: ${loaded} de ${total}…`,
      completed: (ms: string) => `Terminou em ${ms} ms`,
      error: 'Parou com um erro',
      syntaxError: 'Erro de sintaxe',
      timeout: (seconds: number) => `Tempo esgotado: passou de ${String(seconds)} s.`,
      cancelled: 'Execução interrompida.',
      crashed: 'O executor falhou; tente de novo.',
      noOutput: 'Nada foi impresso.',
      stderr: 'Saída de erro',
      truncated: '(saída cortada)',
      line: (line: number) => `linha ${String(line)}`,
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
