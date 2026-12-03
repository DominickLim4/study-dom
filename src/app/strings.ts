export const strings = {
  appName: 'study-dom',

  nav: {
    label: 'Principal',
    home: 'Início',
    tasks: 'Tarefas',
    notes: 'Notas',
    problems: 'Problemas',
    courses: 'Cursos',
    review: 'Revisão',
    tracks: 'Trilhas',
    decks: 'Flashcards',
    blog: 'Blog',
    settings: 'Configurações',
    profile: 'Perfil',
    groups: { today: 'Hoje', library: 'Biblioteca', practice: 'Prática', writing: 'Escrita' },
    counts: {
      tasks: (n: number) =>
        `, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'tarefa para hoje' : 'tarefas para hoje'}`,
      review: (n: number) =>
        `, ${n.toLocaleString('pt-BR')} ${n === 1 ? 'revisão para hoje' : 'revisões para hoje'}`,
    },
  },

  menubar: {
    label: 'Áreas',
  },

  shell: {
    collapseSidebar: 'Recolher barra lateral',
    expandSidebar: 'Mostrar barra lateral',
    openMenu: 'Abrir menu',
    search: 'Buscar comando ou nota',
    searchHint: 'Buscar comando ou nota…',
    capture: 'Anotar tarefa',
  },

  newMenu: {
    label: 'Novo',
    note: 'Nota',
    daily: 'Nota de hoje',
    task: 'Tarefa',
    drawing: 'Desenho',
    problem: 'Problema',
    course: 'Curso',
    track: 'Trilha',
    deck: 'Pacote de flashcards',
    post: 'Post do blog',
    importPackage: 'Importar pacote…',
    folder: 'Pasta',
  },

  palette: {
    title: 'Paleta de comandos',
    placeholder: 'Nota, texto ou comando (> só comandos)…',
    empty: 'Nenhum comando com esse nome.',
    emptyNotes: 'Nada encontrado nos títulos, no texto ou nos comandos.',
    open: 'Abrir a paleta de comandos',
    headings: {
      recent: 'Abertas por último',
      titles: 'Notas',
      commands: 'Comandos',
      hits: 'No texto das notas',
      create: 'Nova nota',
    },
    searching: 'Buscando no texto das notas…',
    noMatches: 'Nenhuma nota com isso no título ou no texto.',
    indexing: 'O índice ainda está lendo o vault; a busca no texto vem em seguida.',
    create: (title: string) => `Criar nota “${title}”`,
    inFolder: (folder: string) => `em ${folder}`,
    root: 'raiz do vault',
    backgroundHint: (shortcut: string) => `${shortcut} abre numa aba sem sair desta nota`,
    besideHint: (shortcut: string) => `${shortcut} abre ao lado`,
    createFailed: 'Não foi possível criar a nota.',
  },

  shortcuts: {
    open: 'Ver atalhos',
    loadFailed: 'Não foi possível carregar esta parte. Recarregue a página e tente de novo.',
  },

  attention: {
    button: 'Atenção',
    onTip: 'Modo Atenção: ligado',
    offTip: 'Modo Atenção: desligado',
  },

  commands: {
    attention: {
      turnOn: 'Ligar o modo Atenção',
      turnOff: 'Desligar o modo Atenção',
      setStep: 'Definir o próximo passo',
      showMenuBar: 'Mostrar a barra de menus',
    },
    groups: {
      navigation: 'Navegação',
      appearance: 'Aparência',
      vault: 'Vault',
      notes: 'Notas',
      tasks: 'Tarefas',
      panes: 'Painéis',
      problems: 'Problemas',
      courses: 'Cursos',
      review: 'Revisão',
      focus: 'Foco',
      tracks: 'Trilhas',
      decks: 'Flashcards',
      blog: 'Blog',
      attention: 'Atenção',
      help: 'Ajuda',
    },
    panes: {
      new: 'Novo painel',
      close: 'Fechar painel',
      maximize: 'Maximizar painel',
      restore: 'Restaurar painéis',
      focusNext: 'Focar próximo painel',
      focus: {
        left: 'Focar painel à esquerda',
        right: 'Focar painel à direita',
        up: 'Focar painel acima',
        down: 'Focar painel abaixo',
      },
      move: {
        left: 'Mover painel para a esquerda',
        right: 'Mover painel para a direita',
        up: 'Mover painel para cima',
        down: 'Mover painel para baixo',
      },
    },
    goHome: 'Ir para Início',
    goSettings: 'Ir para Configurações',
    goProfile: 'Ir para Perfil',
    showShortcuts: 'Ver atalhos de teclado',
    toggleTheme: 'Alternar tema',
    useTheme: (name: string) => `Usar o tema ${name}`,
    followSystemTheme: 'Seguir o tema do sistema',
    collapseSidebar: 'Recolher barra lateral',
    expandSidebar: 'Mostrar barra lateral',
    useMenuBar: 'Usar barra de menus',
    useSidebar: 'Usar barra lateral',
    exportVault: 'Exportar vault',
    goNotes: 'Ir para Notas',
    goTasks: 'Ir para Tarefas',
    captureTask: 'Anotar tarefa',
    newNote: 'Nova nota',
    newDrawing: 'Novo desenho',
    closeTab: 'Fechar aba',
    nextTab: 'Próxima aba',
    previousTab: 'Aba anterior',
    saveNow: 'Salvar agora',
    noteFace: (part: 'title' | 'text', name: string) =>
      part === 'title' ? `Títulos desta nota em ${name}` : `Texto desta nota em ${name}`,
    noteFaceDefault: (part: 'title' | 'text') =>
      part === 'title'
        ? 'Títulos desta nota com a fonte padrão'
        : 'Texto desta nota com a fonte padrão',
    dailyNote: 'Nota de hoje',
    newFolder: 'Nova pasta',
    renameNote: 'Renomear nota',
    moveNote: 'Mover nota',
    deleteNote: 'Mover nota para a lixeira',
    showAllFiles: 'Mostrar todos os arquivos na barra lateral',
    showMyNotes: 'Mostrar só minhas notas na barra lateral',
    toggleBacklinks: 'Mostrar/ocultar backlinks',
    openTrash: 'Abrir lixeira',
    rebuildIndex: 'Reconstruir índice',
    goProblems: 'Ir para Problemas',
    newProblem: 'Novo problema',
    runTests: 'Executar testes',
    concludeAttempt: 'Concluir tentativa',
    goCourses: 'Ir para Cursos',
    newCourse: 'Novo curso',
    importPackage: 'Importar pacote',
    concludeLesson: 'Concluir aula',
    goReview: 'Ir para Revisão',
    startReview: 'Começar revisão',
    startFocus: 'Iniciar foco',
    pauseFocus: 'Pausar foco',
    resumeFocus: 'Retomar foco',
    stopFocus: 'Encerrar foco',
    goTracks: 'Ir para Trilhas',
    newTrack: 'Nova trilha',
    markStudied: 'Marcar nota como estudada',
    goDecks: 'Ir para Flashcards',
    newDeck: 'Novo pacote de flashcards',
    newDeckCategory: 'Nova categoria de flashcards',
  },

  problems: {
    loading: 'Carregando os problemas…',
    loadFailed: 'Não foi possível carregar os problemas.',
    created: (title: string) => `Problema “${title}” criado.`,
    recovered: (name: string) => `Alterações recuperadas e salvas em ${name}.`,
    recoveryNeedsYou: (name: string) =>
      `${name} tem alterações recuperadas que precisam da sua escolha: abra o problema.`,
  },

  focus: {
    started: (minutes: number) => `Sessão de foco de ${String(minutes)} min iniciada.`,
  },

  tracks: {
    loading: 'Carregando as trilhas…',
    loadFailed: 'Não foi possível carregar as trilhas.',
    studied: (title: string) => `“${title}” marcada como estudada.`,
    studiedQueued:
      'Marcada como estudada. O registro ficou no dispositivo e vai para o vault depois.',
    noId: 'Esta nota não tem id no cabeçalho: não dá para marcá-la como estudada.',
    notNote: 'O painel em foco não mostra uma nota.',
    recordFailed: 'Não foi possível registrar. Tente de novo.',
    created: (title: string) => `Trilha “${title}” criada.`,
    itemsSaved: 'Itens da trilha salvos.',
  },

  profile: {
    loading: 'Carregando o perfil…',
    loadFailed: 'Não foi possível carregar o perfil.',
  },

  blog: {
    loading: 'Carregando o blog…',
    loadFailed: 'Não foi possível carregar o blog.',
    newPostTitle: 'Novo post',
    created: 'Post criado como rascunho.',
    createFailed: 'Não foi possível criar o post.',
    goBlog: 'Ir para Blog',
    newPost: 'Novo post do blog',
    // Not 'Configurar…': typing 'configura' in the palette keeps leading to Configurações.
    configure: 'Blog: nome, descrição, autor e sobre',
    exportSite: 'Exportar blog como site',
  },

  decks: {
    loading: 'Carregando os flashcards…',
    loadFailed: 'Não foi possível carregar os flashcards.',
    recordFailed: 'Não foi possível registrar a resposta. Tente de novo.',
    queued: 'Resposta guardada no dispositivo; vai para o vault depois.',
  },

  review: {
    loading: 'Carregando a revisão…',
    loadFailed: 'Não foi possível carregar a revisão.',
  },

  events: {
    outboxWritten: (count: number) =>
      count === 1
        ? 'Um registro de estudo guardado no dispositivo foi gravado no vault.'
        : `${String(count)} registros de estudo guardados no dispositivo foram gravados no vault.`,
  },

  courses: {
    loading: 'Carregando os cursos…',
    loadFailed: 'Não foi possível carregar os cursos.',
    lessonDone: (title: string) => `Aula “${title}” concluída.`,
    lessonDoneQueued: 'Aula concluída. O registro ficou no dispositivo e vai para o vault depois.',
    recordFailed: 'Não foi possível registrar. Tente de novo.',
    linkMissing: (target: string) => `Nenhuma nota chamada “${target}”.`,
    imported: 'Pacote importado.',
  },

  drawings: {
    loading: 'Carregando os desenhos…',
    renameLabel: 'Nome do desenho',
    loadFailed: 'Não foi possível carregar os desenhos.',
    createFailed: 'Não foi possível criar o desenho.',
    previewFailed: 'Não foi possível mostrar o desenho.',
    recovered: (name: string) => `Alterações recuperadas e salvas no desenho ${name}.`,
    recoveryNeedsYou: (name: string) =>
      `O desenho ${name} tem alterações recuperadas que precisam da sua escolha: abra-o.`,
  },

  panes: {
    region: (index: number, count: number, title: string) =>
      `Painel ${String(index)} de ${String(count)}: ${title}`,
    maximize: 'Maximizar painel',
    restore: 'Restaurar painéis',
    close: 'Fechar painel',
    resize: 'Redimensionar painéis',
    trash: 'Lixeira',
    switcher: (index: number, count: number) => `Painéis: ${String(index)} de ${String(count)}`,
    switcherItem: (index: number, title: string, focused: boolean) =>
      `${String(index)}. ${title}${focused ? ' (em foco)' : ''}`,
    movedHere: (count: number) =>
      count === 1
        ? 'Uma nota com texto não salvo veio para este painel.'
        : `${String(count)} notas com texto não salvo vieram para este painel.`,
  },

  status: {
    details: 'Ver detalhes',
    heldOne: (message: string) => `Enquanto você focava: ${message}`,
    heldMany: (n: number) => `Enquanto você focava: ${n.toLocaleString('pt-BR')} avisos.`,
    heldTitle: 'Enquanto você focava',
    rebuilding: 'Reconstruindo o índice; o progresso aparece na lista de arquivos.',
    rebuilt: 'Índice reconstruído.',
    rebuildFailed: 'Não foi possível reconstruir o índice.',
    exported: (fileName: string) => `Vault exportado: ${fileName}`,
    exportFailed: 'A exportação falhou. Abra Configurações › Dados para tentar de novo.',
    savedAll: 'Tudo salvo.',
    faceRefused:
      'A fonte não mudou: o cabeçalho desta nota está escrito de um jeito que o app só alteraria reescrevendo-o.',
    notSaved: 'Há texto que não pôde ser salvo; veja a nota marcada na aba.',
    noteCreateFailed: 'Não foi possível criar a nota.',
    recovered: (title: string) => `Edição não salva recuperada: ${title}.`,
    recoveryNeedsYou: (title: string) => `Edição recuperada em ${title} pede sua decisão.`,
  },

  tasks: {
    title: 'Tarefas',
  },

  notes: {
    title: 'Notas',
    loading: 'Abrindo o editor de notas…',
    loadFailed: 'Não foi possível carregar o editor de notas.',
    retry: 'Tentar de novo',
  },

  loading: 'Abrindo o vault…',

  areaBars: {
    course: 'Arquivo do curso',
    openCourse: 'Voltar ao curso',
    problem: 'Enunciado do problema',
    openProblem: 'Abrir a área de trabalho',
  },

  firstSteps: {
    title: 'Primeiros passos',
    lead: 'Cada parte do estudo tem o seu lugar no menu de navegação. Comece por onde quiser; o botão Novo, no alto, cria qualquer coisa.',
    dismiss: 'Dispensar',
    items: {
      notes: {
        name: 'Notas',
        text: 'O que você escreve e organiza em pastas, com links entre as notas.',
        action: 'Escrever a primeira nota',
      },
      tasks: {
        name: 'Tarefas',
        text: 'Uma linha com [ ] em qualquer nota vira tarefa, com data e prioridade.',
        action: 'Anotar a primeira tarefa',
      },
      review: {
        name: 'Revisão',
        text: 'Cartões escritos nas notas voltam no dia certo para você não esquecer.',
        action: 'Ver como funciona',
      },
      courses: {
        name: 'Cursos',
        text: 'Aulas com exemplos que rodam aqui e atividades no fim de cada uma.',
        action: 'Importar um pacote',
      },
      tracks: {
        name: 'Trilhas',
        text: 'Notas, aulas e problemas na ordem em que você quer estudar.',
        action: 'Criar uma trilha',
      },
      problems: {
        name: 'Problemas',
        text: 'Enunciado, casos de teste e soluções que rodam no navegador.',
        action: 'Criar um problema',
      },
    },
  },

  firstRun: {
    title: 'Seus estudos vão morar num vault',
    lead: 'Um vault é uma pasta de arquivos comuns (Markdown e JSON). Ele fica neste navegador, neste computador, e não é enviado para servidor nenhum.',
    createTitle: 'Começar do zero',
    createText: 'Cria um vault vazio neste navegador.',
    createAction: 'Criar vault',
    importTitle: 'Trazer um vault',
    importText: 'Importa o arquivo .zip de uma exportação anterior.',
    caution:
      'Limpar os dados deste site no navegador apaga o vault. Exporte uma cópia de vez em quando, em Configurações › Dados.',
    createFailed: (reason: string) => `Não foi possível criar o vault: ${reason}`,
  },

  errors: {
    retry: 'Tentar de novo',
    reload: 'Recarregar a página',
    technical: 'Detalhes técnicos',
    exportAsIs: 'Exportar como está',
    exportedAsIs: (fileName: string) => `Cópia baixada: ${fileName}`,
    exportAsIsFailed: 'Não foi possível exportar os arquivos deste vault.',
    whatToDo: 'O que fazer',
    unavailable: {
      title: 'Este navegador não está dando armazenamento ao study-dom',
      body: 'O vault mora num armazenamento de arquivos do próprio navegador, e ele não está disponível nesta janela. Isso acontece em janelas privadas do Safari e quando o navegador bloqueia dados de sites.',
      steps: [
        'Abra o study-dom numa janela normal, fora do modo privado.',
        'Se já está numa janela normal, confira se o navegador permite que este site guarde dados.',
      ],
    },
    pointer: {
      title: 'Não foi possível encontrar o vault ativo',
      body: 'O registro de qual vault está ativo neste navegador está ilegível, ou aponta para uma pasta que não existe mais. O study-dom não apagou nem alterou nada.',
      steps: [
        'Recarregue a página. Se o problema continuar, esta versão do study-dom ainda não sabe recuperar o vault sozinha.',
        'Não limpe os dados do site para tentar resolver: isso apaga o vault de vez.',
      ],
    },
    corrupt: {
      title: 'O arquivo de identificação do vault está danificado',
      body: 'O arquivo .studydom/vault.json não pôde ser lido. Para não piorar nada, o study-dom não gravou coisa alguma neste vault.',
      steps: [
        'Exporte o vault como está para guardar os seus arquivos antes de qualquer outra coisa.',
        'Se você tem uma exportação anterior, importe-a para substituir este vault.',
      ],
    },
    newerSchema: {
      title: 'Este vault é de uma versão mais nova do study-dom',
      body: (found: number, known: number) =>
        `O vault usa o formato ${String(found)}, e esta versão do app só conhece até o ${String(known)}. Para não estragar nada, o study-dom não gravou coisa alguma.`,
      steps: [
        'Recarregue a página para receber a versão mais recente do app.',
        'Se ainda assim aparecer esta tela, exporte o vault como está e guarde a cópia.',
      ],
    },
    unexpected: {
      title: 'Não foi possível abrir o vault',
      body: 'Algo inesperado falhou ao ler o vault. Nada foi apagado.',
      steps: ['Tente de novo. Se continuar, recarregue a página.'],
    },
  },

  crash: {
    title: 'Esta tela falhou',
    body: 'Um erro interrompeu a interface. O vault não foi alterado por isso.',
  },
} as const
