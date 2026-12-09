export const strings = {
  appName: 'study-dom',

  nav: {
    label: 'Principal',
    home: 'Início',
    tasks: 'Tarefas',
    notes: 'Notas',
    problems: 'Problemas',
    questions: 'Questões',
    courses: 'Cursos',
    review: 'Revisão',
    tracks: 'Roadmaps',
    decks: 'Flashcards',
    readings: 'Leituras',
    blog: 'Blog',
    settings: 'Configurações',
    profile: 'Perfil',
    groups: { today: 'Hoje', library: 'Biblioteca', practice: 'Prática', writing: 'Escrita' },
    hide: (area: string) => `Ocultar ${area}`,
    organize: 'Organizar áreas…',
    areaMenu: (area: string) => `Opções de ${area}`,
    hiddenHere: (area: string) => `A área ${area} está oculta na navegação.`,
    showAgain: 'Mostrar',
    undo: 'Desfazer',
    shownAgain: (area: string) => `${area} voltou para a navegação.`,
    hidden: (area: string) => `${area} saiu da navegação. Os dados continuam guardados.`,
    unreadable:
      'As configurações dos seus dados não puderam ser lidas, então a ordem das áreas não foi salva.',
    failed: 'Não foi possível salvar a ordem das áreas.',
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

  navAreas: {
    label: 'Áreas do app',
    list: 'Ordem das áreas e dos grupos',
    pinned: 'Sempre primeiro',
    hint: 'Arraste pela alça, ou foque a alça e use ↑ e ↓. Os nomes dos grupos também se movem.',
    show: (area: string) => `Mostrar ${area}`,
    group: (name: string) => `Grupo ${name}`,
    emptyGroup: 'Nenhuma área à mostra: o grupo some da barra.',
    restore: 'Restaurar a ordem padrão',
    restored: 'A ordem padrão das áreas voltou.',
    movedArea: (area: string, group: string, position: number, total: number) =>
      `${area} agora está em ${group}, ${String(position)} de ${String(total)}.`,
    movedGroup: (group: string, position: number, total: number) =>
      `O grupo ${group} agora é o ${String(position)} de ${String(total)}.`,
    unreadable:
      'As configurações dos seus dados não puderam ser lidas, então a ordem das áreas não pode ser mudada agora.',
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
    question: 'Questão',
    questionTopic: 'Tema de questões',
    course: 'Curso',
    track: 'Roadmap',
    deck: 'Pacote de flashcards',
    post: 'Post do blog',
    reading: 'Leitura',
    importPackage: 'Importar curso ou problema…',
    folder: 'Pasta',
  },

  palette: {
    title: 'Paleta de comandos',
    placeholder: 'Nota, curso, problema ou comando (> só comandos)…',
    empty: 'Nenhum comando com esse nome.',
    emptyNotes: 'Nada encontrado nos nomes, no texto ou nos comandos.',
    open: 'Abrir a paleta de comandos',
    headings: {
      recent: 'Abertos por último',
      titles: 'Pelo nome',
      commands: 'Comandos',
      hits: 'No texto das notas',
      create: 'Nova nota',
    },
    searching: 'Buscando no texto das notas…',
    noMatches: 'Nenhuma nota com isso no título ou no texto.',
    indexing: 'Ainda lendo seus dados; a busca no texto vem em seguida.',
    create: (title: string) => `Criar nota “${title}”`,
    /** The short label of each kind of thing found, beside its name. */
    kinds: {
      note: 'Nota',
      problem: 'Problema',
      course: 'Curso',
      lesson: 'Aula',
      deck: 'Flashcards',
      roadmap: 'Roadmap',
      reading: 'Leitura',
    },
    inFolder: (folder: string) => `em ${folder}`,
    root: 'pasta principal',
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
      vault: 'Seus dados',
      notes: 'Notas',
      tasks: 'Tarefas',
      panes: 'Painéis',
      problems: 'Problemas',
      questions: 'Questões',
      courses: 'Cursos',
      review: 'Revisão',
      study: 'Estudar agora',
      home: 'Início',
      focus: 'Foco',
      tracks: 'Roadmaps',
      decks: 'Flashcards',
      readings: 'Leituras',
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
      notesBeside: 'Abrir notas ao lado do curso',
      closeNotesBeside: 'Fechar notas ao lado do curso',
      swapNotesBeside: 'Trocar curso e notas de lado',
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
    exportVault: 'Fazer cópia de segurança',
    goNotes: 'Ir para Notas',
    goTasks: 'Ir para Tarefas',
    captureTask: 'Anotar tarefa',
    newNote: 'Nova nota',
    newDrawing: 'Novo desenho',
    closeTab: 'Fechar aba',
    nextTab: 'Próxima aba',
    previousTab: 'Aba anterior',
    saveNow: 'Salvar agora',
    explainNote: 'Explicar de memória',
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
    toggleBacklinks: 'Mostrar/ocultar menções',
    openTrash: 'Abrir lixeira',
    rebuildIndex: 'Ler todos os dados de novo',
    goProblems: 'Ir para Problemas',
    newProblem: 'Novo problema',
    runTests: 'Executar testes',
    concludeAttempt: 'Concluir tentativa',
    goQuestions: 'Ir para Questões',
    newQuestion: 'Nova questão',
    newQuestionTopic: 'Novo tema de questões',
    importQuestions: 'Importar questões…',
    generateQuestions: 'Gerar questões com IA',
    practiceQuestions: 'Praticar questões',
    goCourses: 'Ir para Cursos',
    newCourse: 'Novo curso',
    importPackage: 'Importar curso ou problema',
    concludeLesson: 'Concluir aula',
    markSelection: 'Marcar trecho selecionado',
    commentSelection: 'Comentar trecho selecionado',
    showMarks: 'Ver marcas da aula',
    trashCourse: 'Mover curso para a lixeira…',
    showTopics: 'Mostrar tópicos do curso',
    hideTopics: 'Recolher tópicos do curso',
    writeCourse: 'Escrever no curso',
    readCourse: 'Ler o curso',
    goReview: 'Ir para Revisão',
    startReview: 'Começar revisão',
    study: 'Estudar agora',
    studyNext: 'Próxima etapa do estudo',
    studySkip: 'Pular etapa do estudo',
    studyBack: 'Voltar à etapa do estudo',
    studyEnd: 'Encerrar sessão de estudo',
    startFocus: 'Iniciar foco',
    pauseFocus: 'Pausar foco',
    resumeFocus: 'Retomar foco',
    stopFocus: 'Encerrar foco',
    goTracks: 'Ir para Roadmaps',
    newTrack: 'Novo roadmap',
    importTrack: 'Importar roadmap',
    newTrackCategory: 'Nova categoria de roadmaps',
    markStudied: 'Marcar nota como estudada',
    goDecks: 'Ir para Flashcards',
    newDeck: 'Novo pacote de flashcards',
    newDeckCategory: 'Nova categoria de flashcards',
    goReadings: 'Abrir fila de leitura',
    newReading: 'Nova leitura',
    health: 'Saúde dos dados',
    closeDay: 'Fechar o dia',
    arrangeHome: 'Organizar Início',
  },

  readings: {
    loading: 'Carregando as leituras…',
    loadFailed: 'Não foi possível carregar as leituras.',
    created: (title: string) => `Leitura “${title}” criada.`,
    openCreated: 'Abrir a anotação',
    moved: (title: string, shelf: string) => `“${title}” agora está em ${shelf}.`,
    studiedQueued:
      'Leitura marcada como lida. O registro do estudo será gravado assim que possível.',
    recordFailed: 'Leitura marcada como lida, mas o registro do estudo não pôde ser gravado.',
    unsaved: 'A anotação tem alterações que ainda não foram salvas. Tente de novo em instantes.',
    missing: 'Essa leitura não existe mais: ela foi movida ou apagada.',
    refused:
      'O cabeçalho dessa nota não pode ser mudado por aqui. Abra a anotação e mude o estado nela.',
    changed: 'A nota mudou enquanto o estado era gravado. Nada foi mudado; tente de novo.',
    failed: 'Não foi possível mudar o estado da leitura.',
  },

  dayClose: {
    closed: 'Dia fechado. O resumo está na nota de hoje.',
    openDaily: 'Abrir a nota de hoje',
    loadFailed: 'Não foi possível abrir o fechamento do dia.',
  },

  homeLayout: {
    unreadable:
      'As configurações dos seus dados não puderam ser lidas, então a ordem do Início não foi salva.',
    failed: 'Não foi possível salvar a ordem do Início.',
  },

  health: {
    loading: 'Carregando a saúde dos dados…',
    loadFailed: 'Não foi possível abrir a saúde dos dados.',
    created: (title: string) => `Nota criada: ${title}.`,
    createFailed: 'Não foi possível criar a nota do link.',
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
    loading: 'Carregando os roadmaps…',
    loadFailed: 'Não foi possível carregar os roadmaps.',
    studied: (title: string) => `“${title}” marcada como estudada.`,
    studiedQueued:
      'Marcada como estudada. O registro ficou neste aparelho e vai para seus dados em seguida.',
    noId: 'Esta nota não tem id no cabeçalho: não dá para marcá-la como estudada.',
    notNote: 'O painel em foco não mostra uma nota.',
    recordFailed: 'Não foi possível registrar. Tente de novo.',
    created: (title: string) => `Roadmap “${title}” criado.`,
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

  questions: {
    openTopic: 'Abrir o tema',
    loading: 'Carregando as questões…',
    loadFailed: 'Não foi possível carregar as questões.',
    recordFailed: 'Não foi possível registrar a resposta. Tente de novo.',
    queued: 'Resposta guardada neste aparelho; vai para seus dados em seguida.',
  },

  decks: {
    loading: 'Carregando os flashcards…',
    loadFailed: 'Não foi possível carregar os flashcards.',
    recordFailed: 'Não foi possível registrar a resposta. Tente de novo.',
    queued: 'Resposta guardada neste aparelho; vai para seus dados em seguida.',
  },

  review: {
    loading: 'Carregando a revisão…',
    loadFailed: 'Não foi possível carregar a revisão.',
  },
  study: {
    loading: 'Carregando a sessão de estudo…',
    loadFailed: 'Não foi possível carregar a sessão de estudo.',
  },

  events: {
    outboxWritten: (count: number) =>
      count === 1
        ? 'Um registro de estudo que estava neste aparelho foi guardado com seus dados.'
        : `${String(count)} registros de estudo que estavam neste aparelho foram guardados com seus dados.`,
  },

  courses: {
    loading: 'Carregando os cursos…',
    loadFailed: 'Não foi possível carregar os cursos.',
    lessonLoading: 'Abrindo a aula…',
    lessonLoadFailed: 'Não foi possível abrir a aula agora.',
    lessonDone: (title: string) => `Aula “${title}” concluída.`,
    lessonDoneQueued:
      'Aula concluída. O registro ficou neste aparelho e vai para seus dados em seguida.',
    recordFailed: 'Não foi possível registrar. Tente de novo.',
    linkMissing: (target: string) => `Nenhuma nota chamada “${target}”.`,
    imported: 'Importado.',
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

  beside: {
    tree: 'Minhas notas',
    showTree: 'Mostrar a árvore de notas',
    hideTree: 'Recolher a árvore de notas',
    closeTree: 'Fechar a árvore de notas',
    backToCourse: 'Voltar à aula',
    resize: 'Redimensionar curso e notas',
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
    rebuilding: 'Lendo todos os dados de novo; o progresso aparece na lista de arquivos.',
    rebuilt: 'Dados lidos de novo.',
    rebuildFailed: 'Não foi possível ler os dados de novo.',
    exported: (fileName: string) => `Cópia de segurança salva: ${fileName}`,
    exportFailed: 'A cópia de segurança falhou. Abra Configurações › Dados para tentar de novo.',
    savedAll: 'Tudo salvo.',
    faceRefused:
      'A fonte não mudou: o cabeçalho desta nota está escrito de um jeito que o app só alteraria reescrevendo-o.',
    notSaved: 'Há texto que não pôde ser salvo; veja a nota marcada na aba.',
    noteCreateFailed: 'Não foi possível criar a nota.',
    recovered: (title: string) => `Edição não salva recuperada: ${title}.`,
    recoveryNeedsYou: (title: string) => `Edição recuperada em ${title} pede sua decisão.`,
    keptOpen: (title: string) =>
      `${title} tem texto que não pôde ser salvo; ficou aberto numa aba de Notas para você decidir.`,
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

  loading: 'Abrindo seus dados…',

  areaBars: {
    course: 'Arquivo do curso',
    openCourse: 'Voltar ao curso',
    problem: 'Enunciado do problema',
    openProblem: 'Abrir a área de trabalho',
  },

  firstSteps: {
    title: 'Primeiros passos',
    dismiss: 'Dispensar',
    done: '(feito)',
    items: {
      note: 'Escreva sua primeira nota',
      deck: 'Crie um pacote de flashcards',
      review: 'Faça uma revisão',
    },
  },

  opening: {
    question: 'Por onde quer começar?',
    hint: 'Escolha uma área. As outras continuam no menu, quando quiser.',
    skip: 'Pular',
    explore: 'Explorar sozinho',
    areas: {
      notes: 'Escreva e organize o que você aprende.',
      courses: 'Siga aulas no seu ritmo, uma de cada vez.',
      tracks: 'Desenhe o caminho do que quer aprender.',
      decks: 'Memorize com cartões de pergunta e resposta.',
      problems: 'Pratique resolvendo exercícios de código.',
      tasks: 'Anote o que precisa fazer e marque o que fez.',
      blog: 'Conte em posts o que você aprendeu.',
    },
  },

  firstRun: {
    title: 'Seus estudos ficam guardados aqui',
    lead: 'Tudo o que você escrever fica neste navegador, neste computador, e não é enviado para servidor nenhum.',
    createTitle: 'Começar do zero',
    createText: 'Comece com tudo vazio neste navegador.',
    createAction: 'Começar',
    importTitle: 'Trazer de outro lugar',
    importText: 'Restaure uma cópia de segurança feita antes, aqui ou em outro computador.',
    caution:
      'Limpar os dados deste site no navegador apaga tudo o que você guardou. Faça uma cópia de segurança de vez em quando, em Configurações › Dados.',
    createFailed: (reason: string) => `Não foi possível começar: ${reason}`,
  },

  /** The first run on the computer, where the vault is a folder the person picks. */
  firstRunFolder: {
    title: 'Seus estudos ficam numa pasta deste computador',
    lead: 'Cada nota vira um arquivo de texto comum dentro dela, que você pode abrir, copiar e guardar onde quiser. Nada é enviado para servidor nenhum.',
    chooseTitle: 'Escolher a pasta',
    chooseText:
      'Uma pasta vazia começa do zero. A pasta onde seus estudos já estão abre do jeito que está.',
    importTitle: 'Trazer do navegador',
    importText:
      'Tem uma cópia de segurança feita no study-dom do navegador? Restaure-a numa pasta vazia.',
    caution:
      'O app nunca apaga uma pasta. Se você mover ou renomear a pasta, ele pergunta onde ela está da próxima vez que abrir.',
  },

  errors: {
    retry: 'Tentar de novo',
    reload: 'Recarregar a página',
    technical: 'Detalhes técnicos',
    exportAsIs: 'Baixar uma cópia como está',
    exportedAsIs: (fileName: string) => `Cópia baixada: ${fileName}`,
    exportAsIsFailed: 'Não foi possível baixar uma cópia dos seus arquivos.',
    whatToDo: 'O que fazer',
    unavailable: {
      title: 'Este navegador não está dando armazenamento ao study-dom',
      body: 'Seus dados ficam guardados dentro do próprio navegador, e esse espaço não está disponível nesta janela. Isso acontece em janelas privadas do Safari e quando o navegador bloqueia dados de sites.',
      steps: [
        'Abra o study-dom numa janela normal, fora do modo privado.',
        'Se já está numa janela normal, confira se o navegador permite que este site guarde dados.',
      ],
    },
    pointer: {
      title: 'Não foi possível encontrar seus dados',
      body: 'O registro de onde seus dados estão neste navegador está ilegível, ou aponta para uma pasta que não existe mais. O study-dom não apagou nem alterou nada.',
      steps: [
        'Recarregue a página. Se o problema continuar, esta versão do study-dom ainda não sabe recuperar seus dados sozinha.',
        'Não limpe os dados do site para tentar resolver: isso apaga tudo de vez.',
      ],
    },
    corrupt: {
      title: 'Um arquivo de controle dos seus dados está danificado',
      body: 'O arquivo .studydom/vault.json não pôde ser lido. Para não piorar nada, o study-dom não gravou coisa alguma.',
      steps: [
        'Baixe uma cópia como está para guardar os seus arquivos antes de qualquer outra coisa.',
        'Se você tem uma cópia de segurança anterior, restaure-a para substituir o que está aqui.',
      ],
    },
    newerSchema: {
      title: 'Seus dados são de uma versão mais nova do study-dom',
      body: (found: number, known: number) =>
        `Seus dados usam o formato ${String(found)}, e esta versão do app só conhece até o ${String(known)}. Para não estragar nada, o study-dom não gravou coisa alguma.`,
      steps: [
        'Recarregue a página para receber a versão mais recente do app.',
        'Se ainda assim aparecer esta tela, baixe uma cópia como está e guarde-a.',
      ],
    },
    folderMissing: {
      title: 'A pasta dos seus estudos não foi encontrada',
      body: 'Ela pode ter sido movida ou renomeada, ou estar num disco ou numa pasta sincronizada que não está disponível agora. Nada foi apagado.',
      where: 'Pasta procurada',
      steps: [
        'Se a pasta está num disco externo ou numa pasta sincronizada (como a do Google Drive), deixe-a disponível e tente de novo.',
        'Se você moveu ou renomeou a pasta, escolha-a no lugar novo.',
      ],
      choose: 'Escolher a pasta…',
    },
    unexpected: {
      title: 'Não foi possível abrir seus dados',
      body: 'Algo inesperado falhou ao ler seus dados. Nada foi apagado.',
      steps: ['Tente de novo. Se continuar, recarregue a página.'],
    },
  },

  crash: {
    title: 'Esta tela falhou',
    body: 'Um erro interrompeu a interface. Seus dados não foram alterados por isso.',
  },
} as const
