// The words of the guides: the balloon's controls, the "?" button, the palette command, the row in
// Configurações, and every area's tour. Everyday Portuguese: the guides are for people new to the
// app, technical or not.

export interface StepText {
  title: string
  text: string
}

const num = new Intl.NumberFormat('pt-BR')

export const guidesStrings = {
  balloon: {
    /** "2 de 5" */
    progress: (at: number, total: number) => `${num.format(at)} de ${num.format(total)}`,
    /** The balloon's name for a screen reader, with the area. */
    label: (area: string) => `Guia de ${area}`,
    back: 'Voltar',
    next: 'Próximo',
    done: 'Concluir',
    skip: 'Pular',
    skipLabel: 'Pular o guia',
    keys: 'Setas mudam de passo · Esc fecha',
  },
  help: 'Como usar esta tela',
  command: 'Mostrar o guia desta tela',
  commandKeywords: ['guia', 'tutorial', 'ajuda', 'como usar', 'tour', 'passo a passo'],
  settings: {
    switch: 'Mostrar os guias',
    on: 'Na primeira visita a cada parte do app, um guia mostra o caminho. O botão ? no alto mostra de novo.',
    off: 'Nenhum guia aparece, e o botão ? sai do alto da tela.',
    again: 'Ver os guias de novo',
    againDone: 'Pronto: cada guia aparece de novo na próxima visita à sua parte do app.',
    failed: 'Não foi possível gravar neste aparelho. Tente de novo.',
  },

  /** Início's guide on the navigation, naming only the areas shown in it. */
  homeAreas: (names: readonly string[]) =>
    names.length === 0
      ? 'Por aqui você chega às partes do app que deixou à mostra. Na primeira visita a cada uma, um guia como este mostra o caminho.'
      : `Por aqui você chega a ${names.length === 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1) ?? ''}`}. Na primeira visita a cada uma, um guia como este mostra o caminho.`,
  /** Início's guide on "Novo", naming only what the areas shown make. */
  homeNew: (things: readonly string[]) =>
    things.length === 0
      ? 'O botão Novo cria o que você precisa, de qualquer tela.'
      : `O botão Novo cria ${things.join(', ')} e mais, de qualquer tela.`,

  /** The course screen's guide, named as the place it explains. */
  courseArea: 'Curso',

  tours: {
    home: [
      {
        title: 'Seu dia num relance',
        text: 'Esta é a página inicial. A frase do alto resume o seu dia com o que está nos seus dados: tarefas para hoje, revisões e o que ficou atrasado.',
      },
      {
        title: 'Seu ritmo de estudo',
        text: 'Para trás, os dias em que você estudou; para a frente, as revisões que vão vencer. A linha vai se enchendo conforme você usa o app.',
      },
      {
        title: 'O que fazer hoje',
        text: 'Escreva uma tarefa e aperte Enter para anotar; clique no quadradinho para marcar como feita. Ao lado, as revisões de hoje e a última nota em que você mexeu, para continuar.',
      },
      {
        title: 'Todas as partes do app',
        text: 'Por aqui você chega a Tarefas, Revisão, Notas, Cursos, Roadmaps, Flashcards, Leituras, Problemas, Questões e Blog. Na primeira visita a cada uma, um guia como este mostra o caminho.',
      },
      {
        title: 'Criar qualquer coisa',
        text: 'O botão Novo cria uma nota, uma tarefa, um desenho, um curso, um pacote de flashcards e mais, de qualquer tela.',
      },
      {
        title: 'Ajuda sempre à mão',
        text: 'Quer ver este guia de novo? Clique neste botão, em qualquer tela. E para achar qualquer coisa, use a busca no alto.',
      },
    ],
    tasks: [
      {
        title: 'Tudo o que você tem para fazer',
        text: 'Aqui aparecem as tarefas de todas as suas notas, juntas. Clique no quadradinho para marcar como feita; o menu de cada tarefa muda a data e a prioridade.',
      },
      {
        title: 'Três jeitos de ver',
        text: 'Hoje mostra o que vence hoje e o que ficou atrasado. Próximas mostra o que vem depois. Por nota junta as tarefas pela nota onde foram escritas.',
      },
      {
        title: 'Anotar uma tarefa',
        text: 'Escreva a tarefa e ela vai para a nota do dia. Dica: dentro de qualquer nota, uma linha que começa com “[ ] ” também vira tarefa.',
      },
      {
        title: 'Pelo teclado',
        text: 'Com uma tarefa escolhida, as setas andam pela lista, Espaço marca como feita e Enter abre a nota onde ela está.',
      },
    ],
    review: [
      {
        title: 'O que revisar hoje',
        text: 'Vencidos são cartões que já está na hora de lembrar. Novos ainda não foram vistos. Feitos hoje conta o que você já revisou.',
      },
      {
        title: 'Começar',
        text: 'Quando houver algo na fila, clique em Começar revisão ou aperte Enter. Quando não houver, aqui aparece o dia da próxima.',
      },
      {
        title: 'Como é uma revisão',
        text: 'Leia a pergunta, tente lembrar e aperte Espaço para ver a resposta. Depois diga como foi: De novo, Difícil, Bom ou Fácil (teclas 1 a 4).',
      },
      {
        title: 'De onde vêm os cartões',
        text: 'Dos seus pacotes de flashcards, dos cartões escritos dentro das notas (digite /Cartão numa nota) e dos problemas para refazer. O que você lembra bem volta mais tarde; o que esquece volta logo.',
      },
    ],
    notes: [
      {
        title: 'Minhas notas',
        text: 'Suas notas e desenhos ficam na lista Minhas notas, com Diário e Desenhos no topo. Clique com o botão direito numa nota para renomear, mover ou mandar para a lixeira.',
      },
      {
        title: 'Nova nota',
        text: 'Cria uma nota em branco. Ela se salva sozinha enquanto você escreve; não existe botão de salvar.',
      },
      {
        title: 'Voltar rápido',
        text: 'As notas que você mexeu por último ficam aqui, para continuar de onde parou.',
      },
      {
        title: 'Escrever é simples',
        text: 'Digite / no começo de uma linha para pôr um título, uma lista, uma tarefa, uma tabela ou um código. Colar uma imagem guarda a imagem junto com a nota.',
      },
      {
        title: 'Um diário de estudo',
        text: 'No menu ⋯ fica a Nota de hoje: uma página por dia para anotar o que estudou.',
      },
    ],
    courses: [
      {
        title: 'Seus cursos',
        text: 'Um curso junta aulas em ordem, com exemplos e exercícios. Cada curso mostra quantas aulas você já fez e qual é a próxima; Continuar leva direto a ela.',
      },
      {
        title: 'Montar um curso',
        text: 'Novo curso monta um curso passo a passo: diga o assunto e o nível, e o app prepara um pedido para você colar numa IA. Cole a resposta de volta e o curso fica pronto.',
      },
      {
        title: 'Já tem um curso pronto?',
        text: 'No menu ⋯, Importar curso traz um curso que alguém preparou.',
      },
      {
        title: 'Estudar um curso',
        text: 'Ao abrir um curso, as aulas ficam à esquerda e o texto no centro. Leia, faça os exercícios e clique em Concluir aula no fim: o avanço sobe sozinho.',
      },
    ],
    course: [
      {
        title: 'As aulas do curso',
        text: 'À esquerda ficam as aulas, em módulos que abrem e fecham. A aula aberta tem uma barra ao lado; as concluídas, um visto. O filtro acha uma aula pelo nome.',
      },
      {
        title: 'Mais espaço para ler',
        text: 'Este botão recolhe as aulas para o texto ocupar a tela, e as traz de volta. Numa tela estreita, elas abrem por cima do texto.',
      },
      {
        title: 'Ler, escrever e a largura',
        text: 'No menu ⋯, Escrever abre a aula no editor, como um post de blog, e Voltar a ler mostra como fica. Ali também fica a largura: Confortável mantém as linhas curtas; Ampla abre espaço para código, tabelas e imagens.',
      },
      {
        title: 'De uma aula para a outra',
        text: 'No fim de cada aula, Concluir aula marca o avanço; Anterior e Próxima levam às aulas vizinhas.',
      },
    ],
    tracks: [
      {
        title: 'Mapas do que estudar',
        text: 'Um roadmap mostra o caminho de um assunto: blocos principais em sequência, com tópicos ao lado. Cada cartão mostra quanto você já avançou e qual é o próximo bloco.',
      },
      {
        title: 'Novo roadmap',
        text: 'Comece em branco, a partir de um modelo pronto ou com a ajuda de uma IA. Antes de gravar, você vê como vai ficar.',
      },
      {
        title: 'Organizar',
        text: 'No menu ⋯ você cria categorias para agrupar seus roadmaps e importa um roadmap colando o texto dele.',
      },
      {
        title: 'Marcar o progresso',
        text: 'Dentro de um roadmap, clique num bloco para ver os detalhes e marque Feito, Estudando ou Pular. Arraste o fundo para andar pelo mapa; Ctrl e a roda do mouse aproximam.',
      },
    ],
    decks: [
      {
        title: 'Pacotes de cartões',
        text: 'Cada pacote junta cartões de um assunto: a pergunta na frente, a resposta no verso. Os pacotes moram em categorias, como Programação › Python.',
      },
      {
        title: 'Novo pacote',
        text: 'Dê um nome, escolha uma cor e comece a escrever os cartões.',
      },
      {
        title: 'Buscar',
        text: 'Quando os pacotes forem muitos, busque pelo título aqui.',
      },
      {
        title: 'Categorias',
        text: 'No menu ⋯, Nova categoria cria um lugar para agrupar pacotes do mesmo assunto.',
      },
      {
        title: 'Estudar',
        text: 'Abra um pacote e clique em Estudar. Espaço vira o cartão; depois diga se acertou ou errou (teclas 1 e 2). Os cartões também entram na Revisão do dia.',
      },
    ],
    readings: [
      {
        title: 'O que ler e assistir',
        text: 'Artigos, vídeos, livros e cursos que você quer ver, separados em Lendo, Quero ler e Lidos. O botão ao lado de cada um passa para o próximo estado.',
      },
      {
        title: 'Nova leitura',
        text: 'Guarde um título e, se tiver, o link. O app não abre nem baixa nada do link: ele só aparece aqui para você abrir numa outra aba.',
      },
      {
        title: 'Anotar',
        text: 'Cada leitura é uma nota. Clique no título para escrever o que achou; ela entra na busca e nos links como qualquer outra nota.',
      },
    ],
    problems: [
      {
        title: 'Treino de algoritmos',
        text: 'Cada problema tem um enunciado, uma função para você escrever e casos de teste que rodam aqui mesmo. A lista mostra a dificuldade e como foram suas tentativas.',
      },
      {
        title: 'Novo problema',
        text: 'Guia você passo a passo pelo enunciado, pela função e pelos casos de teste.',
      },
      {
        title: 'Achar o próximo',
        text: 'Filtre por tópico, padrão, dificuldade ou situação para escolher o que treinar agora.',
      },
      {
        title: 'Importar',
        text: 'No menu ⋯, Importar problemas traz uma lista pronta.',
      },
      {
        title: 'Resolver',
        text: 'Abra um problema, escreva a solução e clique em Executar para rodar os testes. No fim, Concluir tentativa guarda como foi, e o problema volta na Revisão para você refazer.',
      },
    ],
    questions: [
      {
        title: 'Temas de questões',
        text: 'Cada tema é um arquivo de questões, de múltipla escolha ou de certo ou errado. As questões das aulas aparecem sozinhas em Dos cursos. Ao lado de cada tema: quantas há, quantas você respondeu e o acerto.',
      },
      {
        title: 'Praticar',
        text: 'Marque um ou mais temas e monte a prática: quantas questões, quais delas e quando ver a correção.',
      },
      {
        title: 'Escrever e importar',
        text: 'No menu ⋯ ficam Novo tema, Importar questões e Gerar com IA, que prepara um pedido para você colar numa IA de sua escolha.',
      },
      {
        title: 'Responder',
        text: 'Na prática, o número ou a letra de uma alternativa a marca e Enter responde. Se sair no meio, a prática fica guardada neste aparelho para você continuar.',
      },
    ],
    blog: [
      {
        title: 'Escreva um post',
        text: 'Novo post abre um texto em branco. Ele começa como rascunho: só você vê.',
      },
      {
        title: 'Seus posts',
        text: 'Os posts publicados aparecem aqui, por dia, como num blog. Para publicar, marque Publicado no blog na barra do post.',
      },
      {
        title: 'Rascunhos e arquivo',
        text: 'Ao lado ficam os rascunhos, o Sobre, o arquivo por mês e os marcadores, para achar posts antigos.',
      },
      {
        title: 'Configurar e exportar',
        text: 'No menu ⋯ você dá um nome ao blog, escreve o Sobre e exporta tudo como um site.',
      },
    ],
    settings: [
      {
        title: 'As partes das configurações',
        text: 'Cada aba cuida de uma coisa. O que você escolhe aqui vale neste aparelho.',
      },
      {
        title: 'Aparência',
        text: 'Escolha um tema claro ou escuro, as fontes das notas e o jeito de navegar: barra de menus ou barra lateral.',
      },
      {
        title: 'Acessibilidade',
        text: 'Texto maior, mais espaço entre as linhas, menos movimento, um modo para manter a atenção, e o interruptor destes guias.',
      },
      {
        title: 'Música',
        text: 'Ligue um player para ouvir música enquanto estuda. Ele fica desligado até você ligar.',
      },
      {
        title: 'Dados',
        text: 'Tudo o que você cria fica guardado neste navegador. Faça uma cópia de segurança de vez em quando: com ela, você leva tudo para outro aparelho.',
      },
    ],
    profile: [
      {
        title: 'Seu perfil',
        text: 'Seu nível, seus pontos e os dias seguidos de estudo. O anel enche até o próximo nível.',
      },
      {
        title: 'Seu banner',
        text: 'Coloque uma imagem no alto do perfil e escolha a parte que fica à vista. Sem imagem, aparece um desenho com as cores do tema.',
      },
      {
        title: 'Editar perfil',
        text: 'Coloque seu nome, uma foto e uma frase sobre você.',
      },
      {
        title: 'Próximas conquistas',
        text: 'As conquistas mais perto de sair. Ao lado, como ganhar pontos: estudar, revisar, concluir aulas e mais.',
      },
      {
        title: 'Seu ano de estudo',
        text: 'Cada quadradinho é um dia; quanto mais forte a cor, mais você estudou naquele dia.',
      },
    ],
  } satisfies Record<string, readonly StepText[]>,
}
