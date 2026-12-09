/**
 * The feature pages: one entry per page under /funcionalidades/<slug>/, in the order the site
 * lists them. Plain JavaScript so tools/check-pending.mjs can read it without a build.
 *
 * status
 *   'complete' — the page has its body and ships.
 *   'pending'  — the route, title and navigation exist, the body does not. A production build
 *                fails while any page is pending (see src/layouts/FeatureLayout.astro), unless
 *                ALLOW_PENDING=1 is set for a preview. `npm run check:pending` lists them.
 *
 * tint
 *   The page's colour, one of the app's themes (src/data/tints.ts): its tile on the home, the
 *   plates under its pictures and its row on the index all take it. Neighbours in the home grid
 *   never share one.
 *
 * Every claim on a page must be supported by docs/site/fatos.md (the fact sheet).
 *
 * @typedef {{
 *   slug: string,
 *   name: string,
 *   title: string,
 *   summary: string,
 *   tint: 'papel' | 'rosa' | 'gelo' | 'cha' | 'lilas' | 'grafite' | 'marca',
 *   status: 'complete' | 'pending',
 *   outline: string[],
 * }} Feature
 */

/** @type {Feature[]} */
export const features = [
  {
    slug: 'notas',
    tint: 'rosa',
    name: 'Notas',
    title: 'Notas em Markdown, com código que roda',
    summary:
      'Um editor de blocos que grava arquivos Markdown, com links entre notas, desenhos e blocos de código que rodam.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'problemas',
    tint: 'gelo',
    name: 'Problemas',
    title: 'Problemas de algoritmos com testes',
    summary:
      'Editor de código, casos de teste e JavaScript, TypeScript e Python rodando no próprio navegador.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'questoes',
    tint: 'papel',
    name: 'Questões',
    title: 'Questões para treinar, por tema',
    summary:
      'Múltipla escolha e certo ou errado, em temas e matérias, com a prática montada por você e o resultado de cada tema.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'cursos',
    tint: 'cha',
    name: 'Cursos',
    title: 'Cursos para ler e para escrever',
    summary:
      'Aulas com perguntas e exercícios de código, num leitor onde você marca e comenta, ou num editor de estilo blog.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'revisao',
    tint: 'lilas',
    name: 'Revisão e flashcards',
    title: 'Revisão espaçada e flashcards',
    summary:
      'Os cartões das suas notas voltam na hora certa, pelo algoritmo FSRS, numa sessão feita só com o teclado.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'roadmaps',
    tint: 'grafite',
    name: 'Roadmaps',
    title: 'Roadmaps do que estudar',
    summary:
      'O caminho de estudo numa tela infinita, com cada bloco ligado às suas notas, aulas e problemas.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'estudar-agora',
    tint: 'marca',
    name: 'Estudar agora',
    title: 'Estudar agora, o Início e as tarefas',
    summary:
      'O Início diz o que vence hoje; “Estudar agora” monta a sessão: revisões, um problema, a próxima aula.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'foco',
    tint: 'rosa',
    name: 'Foco e música',
    title: 'Foco, música e modo Atenção',
    summary:
      'Um timer que sobrevive a recarregar, o player do Spotify ou do YouTube e um modo de apoio à atenção.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'perfil',
    tint: 'gelo',
    name: 'Perfil e conquistas',
    title: 'Perfil, pontos e conquistas',
    summary:
      'Níveis, 17 conquistas e a grade do seu ano de estudo, calculados do seu próprio histórico.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'personalizacao',
    tint: 'cha',
    name: 'Temas e fontes',
    title: 'Temas, fontes e leitura do seu jeito',
    summary:
      '14 temas prontos, um criador de temas que garante contraste e ajustes de leitura e visão.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'seus-dados',
    tint: 'papel',
    name: 'Seus dados',
    title: 'Seus dados ficam com você',
    summary:
      'Sem conta, sem servidor e sem telemetria: arquivos legíveis no seu aparelho, com cópias e uso offline.',
    status: 'complete',
    outline: [],
  },
  {
    slug: 'claude',
    tint: 'lilas',
    name: 'Claude',
    title: 'Peça ao Claude um roadmap ou um curso',
    summary:
      'Um servidor MCP local deixa o Claude ler o seu cofre, criar roadmaps e cursos nele e editar os que já existem, a seu pedido.',
    status: 'complete',
    outline: [],
  },
]

/** @param {string} slug */
export function featureBySlug(slug) {
  const feature = features.find((f) => f.slug === slug)
  if (!feature) throw new Error(`Funcionalidade desconhecida: ${slug}`)
  return feature
}

/** Pages still waiting for their body. */
export function pendingFeatures() {
  return features.filter((f) => f.status === 'pending')
}
