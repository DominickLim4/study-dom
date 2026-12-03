// The words of the "Novo roadmap" guide. Everyday Portuguese: "pedido" and "resposta" for what goes
// to the chat and comes back; nothing about file formats.

const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

export const createStrings = {
  title: 'Novo roadmap',
  importTitle: 'Importar roadmap',
  continue: 'Continuar',
  steps: {
    start: ['Como começar', 'Nome', 'Conferir'] as const,
    blank: ['Como começar', 'Nome', 'Conferir'] as const,
    template: ['Como começar', 'Modelo', 'Conferir'] as const,
    ai: ['Como começar', 'Tema', 'Copiar o pedido', 'Colar a resposta', 'Conferir'] as const,
    import: ['Colar a resposta', 'Conferir'] as const,
  },

  wayStep: 'Como você quer começar?',
  wayIntro:
    'Um roadmap é um mapa de estudo: blocos principais na ordem em que se estuda, cada um com seus tópicos. Dá para mudar tudo depois.',
  ways: {
    blank: {
      name: 'Em branco',
      line: 'Um roadmap vazio, com um primeiro bloco, para você montar do seu jeito.',
    },
    template: {
      name: 'A partir de um modelo',
      line: 'Comece de um roadmap pronto (Python, Git, SQL…) e ajuste o que quiser.',
    },
    ai: {
      name: 'Gerar com IA',
      line: 'O app monta um pedido; você cola no Claude ou no ChatGPT e traz a resposta de volta.',
    },
  },
  way: 'Como começar',
  chooseWay: 'Escolha um jeito de começar.',

  // Em branco
  nameStep: 'Dê um nome ao roadmap',
  nameIntro: 'O nome aparece na lista de roadmaps. A descrição ajuda a lembrar o objetivo.',
  name: 'Nome do roadmap',
  nameHint: 'Por exemplo: Grafos do zero, Preparação para entrevistas.',
  nameMissing: 'Escreva um nome com letras ou números.',
  description: 'Descrição',
  descriptionHint: 'Uma frase sobre o objetivo. Por exemplo: do básico de grafos até Dijkstra.',
  firstBlock: 'Começo',

  // Modelo
  templateStep: 'Escolha um modelo',
  templateIntro:
    'Cada modelo já vem com os blocos principais, os tópicos e alguns links para estudar. Depois é só ajustar.',
  templates: 'Modelos',
  chooseTemplate: 'Escolha um dos modelos.',
  blocks: (n: number) => count(n, 'bloco', 'blocos'),
  topics: (n: number) => count(n, 'tópico', 'tópicos'),
  links: (n: number) => count(n, 'link', 'links'),
  andMore: (n: number) => `e mais ${num.format(n)}`,

  // IA
  aboutStep: 'Sobre o que é o roadmap?',
  aboutIntro: 'Com isto o app monta um pedido para você levar ao Claude ou ao ChatGPT.',
  topic: 'Tema',
  topicHint: 'Por exemplo: Python para análise de dados, Docker, Kotlin para Android.',
  topicMissing: 'Escreva o tema do roadmap.',
  level: 'Nível',
  levels: ['iniciante', 'intermediário', 'avançado'] as const,
  language: 'Idioma do conteúdo',
  languages: { pt: 'Português', en: 'Inglês' } as Record<string, string>,
  size: 'Blocos principais',
  sizeHint: (min: number, max: number) => `De ${String(min)} a ${String(max)}.`,
  depth: 'Detalhe',
  depths: { 1: 'Blocos e tópicos', 2: 'Com subtópicos' } as Record<number, string>,
  knows: 'O que você já sabe',
  knowsHint: 'Opcional. Por exemplo: já programo em JavaScript, nunca usei Python.',
  buildRequest: 'Montar o pedido',

  requestStep: 'Copiar o pedido',
  requestSteps: [
    'Copie o pedido abaixo.',
    'Cole no Claude ou no ChatGPT e envie.',
    'Copie a resposta inteira e volte aqui.',
  ] as const,
  request: 'Pedido',
  requestHint: 'Nada sai do app sozinho: você leva o pedido e traz a resposta.',
  copy: 'Copiar o pedido',
  copied: 'Pedido copiado. Cole no Claude ou no ChatGPT.',
  copyFailed: 'Não foi possível copiar sozinho. O pedido está selecionado: copie com Ctrl+C.',
  toReply: 'Já tenho a resposta',

  replyStep: 'Colar a resposta',
  replyIntro:
    'Cole aqui a resposta inteira, do jeito que veio. O app separa o roadmap do resto do texto.',
  reply: 'Resposta',
  replyHint: 'Pode colar tudo, com as frases de antes e de depois.',
  draftKept: 'O que você digitar fica guardado neste aparelho até o roadmap ser criado.',
  replyEmpty: 'Cole a resposta para ver o que o app entendeu.',
  replyReady: (blocks: number, topics: number) =>
    `Entendi ${count(blocks, 'bloco principal', 'blocos principais')} e ${count(topics, 'tópico', 'tópicos')}.`,
  replyNothing:
    'Não encontrei um roadmap nesta resposta. Confira se colou a resposta inteira, ou peça de novo.',
  replyNotes: 'O que ficou de fora',
  lineAt: (line: number) => `Linha ${num.format(line)}`,
  problem: {
    'ignored-line': 'não faz parte do roadmap e ficou de fora.',
    'bad-address': 'tem um link que não começa com http ou https; o link ficou de fora.',
    'too-many': 'A resposta tem mais blocos do que um roadmap guarda; o resto ficou de fora.',
    'root-as-title': 'virou o nome do roadmap, e os itens abaixo dele, os blocos principais.',
    'no-outline': 'Não encontrei um roadmap nesta resposta.',
  } as Record<string, string>,
  moreNotes: (n: number) => `E mais ${count(n, 'linha', 'linhas')} de fora.`,
  oneBlock:
    'A resposta tem só um bloco principal. Dá para seguir assim, ou pedir de novo com mais blocos.',
  toReview: 'Conferir',

  // Importar (an outline the person already has: no form, no request)
  importIntro: 'Cole um roadmap que você gerou no Claude ou no ChatGPT, ou que alguém te mandou.',
  importField: 'Roadmap',
  importEmpty: 'Cole o roadmap para ver o que o app entendeu.',
  importNothing:
    'Não encontrei um roadmap neste texto. Confira se colou o texto inteiro, com os blocos em lista.',
  importOneBlock:
    'O roadmap tem só um bloco principal. Dá para seguir assim e acrescentar blocos depois.',

  // Conferir
  reviewStep: 'Confira antes de criar',
  reviewIntro: 'É isto que vai ser guardado. Nada existente é substituído.',
  file: 'Arquivo',
  fileTaken: 'Já existe um roadmap com esse nome: este vai ficar ao lado, com um número.',
  summary: 'Tamanho',
  spine: 'Blocos principais, na ordem',
  fileText: 'Ver o texto que vai ser gravado',
  create: 'Criar roadmap',
  failed: 'Não foi possível criar o roadmap. Nada foi substituído; tente de novo.',
  cannotWrite: 'Este roadmap não pode ser gravado assim. Volte e ajuste a resposta.',
  created: (title: string) => `Roadmap “${title}” criado.`,
}
