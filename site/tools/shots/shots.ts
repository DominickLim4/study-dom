// Every capture: where the app goes, what is done there, what is photographed and how it is
// described (pt-BR, usable as alt text). A `run` that returns a locator makes a tight crop of it;
// one that returns a clip (CSS pixels of the viewport) photographs that rectangle.

import type { Locator, Page } from '@playwright/test'
import { settled, type Demo } from './lib/demo.ts'
import { editWithServer, revisionIn, type TextFiles } from './lib/mcp.ts'

export interface Shot {
  file: string
  screen: string
  theme: string
  description: string
  hash: string
  viewport?: { width: number; height: number }
  nav?: 'menubar' | 'sidebar'
  attention?: Record<string, unknown>
  device?: (demo: Demo) => Record<string, unknown>
  wait?: number
  after?: number
  mouse?: [number, number] | null
  run?: (page: Page, demo: Demo) => Promise<Locator | Clip | null | void>
  /** After the photo: puts back what `run` changed in the vault (typed text), so later captures see it as before. */
  undo?: (page: Page) => Promise<void>
}

export interface Clip {
  x: number
  y: number
  width: number
  height: number
}

/** The union of the boxes of `selectors` (first match of each), in viewport pixels. */
async function unionOf(page: Page, selectors: readonly string[]): Promise<Clip> {
  const boxes = await Promise.all(
    selectors.map(async (selector) => {
      const box = await page.locator(selector).first().boundingBox()
      if (box === null) throw new Error(`no box for ${selector}`)
      return box
    }),
  )
  const left = Math.min(...boxes.map((b) => b.x))
  const top = Math.min(...boxes.map((b) => b.y))
  const right = Math.max(...boxes.map((b) => b.x + b.width))
  const bottom = Math.max(...boxes.map((b) => b.y + b.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The union of the boxes of every match of `selector`, in viewport pixels. */
async function unionAll(page: Page, selector: string): Promise<Clip> {
  return page.locator(selector).evaluateAll((els) => {
    const rects = els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0)
    const left = Math.min(...rects.map((r) => r.left))
    const top = Math.min(...rects.map((r) => r.top))
    const right = Math.max(...rects.map((r) => r.right))
    const bottom = Math.max(...rects.map((r) => r.bottom))
    return { x: left, y: top, width: right - left, height: bottom - top }
  })
}

/** The box around what an element shows: the union of its visible descendants' boxes. */
async function contentOf(page: Page, selector: string): Promise<Clip> {
  return page.locator(selector).first().evaluate((root) => {
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || el.children.length > 0) continue
      left = Math.min(left, r.left)
      top = Math.min(top, r.top)
      right = Math.max(right, r.right)
      bottom = Math.max(bottom, r.bottom)
    }
    return { x: left, y: top, width: right - left, height: bottom - top }
  })
}

/**
 * A box grown by `pad` on each side and widened, around its centre, to at least `minWidth` (800
 * CSS pixels make 1600 at 2x), kept whole inside the viewport and on whole pixels.
 */
function framed(page: Page, box: Clip, pad: { x?: number; y?: number } = {}, minWidth = 820): Clip {
  const view = page.viewportSize() ?? { width: 1440, height: 900 }
  let width = Math.max(box.width + 2 * (pad.x ?? 0), minWidth)
  width = Math.min(width, view.width)
  let x = box.x + box.width / 2 - width / 2
  x = Math.max(0, Math.min(x, view.width - width))
  let y = box.y - (pad.y ?? 0)
  let height = box.height + 2 * (pad.y ?? 0)
  y = Math.max(0, y)
  height = Math.min(height, view.height - y)
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}


const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export const NOTE = `/notes/${enc('notes/Bancos de dados/Índices no PostgreSQL.md')}`
export const PROBLEM = '/problems/busca-binaria'
export const LESSON = '/courses/estruturas-de-dados-essenciais/03-tabelas-hash'
export const ROADMAP = `/tracks/${enc('Backend com Python.md')}`
export const DECK = `/flashcards/p/${enc('Bancos de dados/SQL do dia a dia')}`
export const POST = `/blog/post/${enc('Revisão espaçada para quem programa.md')}`
export const DRAWING = `/desenhos/${enc('drawings/Arquitetura do encurtador.excalidraw')}`

export const THEMES = ['light', 'aurora', 'geada', 'dark', 'madrugada', 'cerrado'] as const
const THEME_NAMES: Record<string, string> = {
  light: 'Papel',
  aurora: 'Aurora',
  geada: 'Geada',
  dark: 'Grafite',
  ardosia: 'Ardósia',
  madrugada: 'Madrugada',
  cerrado: 'Cerrado',
}

/** Runs the solution's tests and waits for the results. */
async function runTests(page: Page): Promise<void> {
  await page.locator('.prob-code').getByRole('button', { name: 'Executar' }).click()
  await page
    .locator('.prob-case-mark')
    .first()
    .waitFor({ state: 'visible', timeout: 60_000 })
  await page.waitForFunction(
    () => !/Executando|Carregando|Preparando/u.test(document.querySelector('main')?.textContent ?? ''),
    null,
    { timeout: 90_000 },
  )
  await page.waitForTimeout(800)
}

/** A focus session started `minutes` ago, about the note, so the top bar shows it running. */
function focusRunning(demo: Demo, minutes: number, planned = 50): Record<string, unknown> {
  const started = new Date(demo.now.getTime() - minutes * 60_000)
  return {
    [`focus-session:${demo.vaultId}`]: {
      v: 1,
      id: '01KBZZZZZZZZZZZZZZZZZZZZZZ',
      device: 'web-m4r1n4c0d3x7',
      startedAt: started.toISOString(),
      plannedMs: planned * 60_000,
      pauses: [],
      subject: { kind: 'note', path: 'notes/Bancos de dados/Índices no PostgreSQL.md' },
    },
  }
}

/** Skips the problems to redo at the head of the review queue until a card's front shows. */
async function toFirstCard(page: Page): Promise<void> {
  for (let tries = 0; tries < 10; tries += 1) {
    const kind = await page.locator('.rev-card').first().getAttribute('data-kind', { timeout: 15_000 })
    if (kind === 'card') break
    await page.getByRole('button', { name: /Deixar para depois/u }).click()
    await page.waitForTimeout(500)
  }
  await page.waitForTimeout(600)
}

const at = (selector: string) => async (page: Page) => page.locator(selector).first()

const full: Shot[] = [
  {
    file: 'inicio--light.png',
    screen: 'Início',
    theme: 'light',
    hash: '/',
    description:
      'Início do study-dom: saudação com as tarefas e revisões do dia, o botão Estudar agora e a linha de retenção com semanas de estudo.',
  },
  {
    file: 'notas-editor--light.png',
    screen: 'Notas › nota aberta',
    theme: 'light',
    hash: NOTE,
    description:
      'Nota “Índices no PostgreSQL” aberta no editor, com a árvore de pastas com ícones e cores, um bloco de código SQL e o painel de menções.',
  },
  {
    file: 'notas-entrada--light.png',
    screen: 'Notas › entrada',
    theme: 'light',
    hash: '/notes',
    description: 'Entrada da área de Notas, com as pastas e as notas mexidas por último.',
  },
  {
    file: 'problema--light.png',
    screen: 'Problemas › espaço de trabalho',
    theme: 'light',
    hash: PROBLEM,
    wait: 2500,
    description:
      'Problema “Busca binária”: enunciado ao lado, solução em Python no editor de código e os sete casos de teste passando.',
    run: async (page) => {
      await runTests(page)
    },
  },
  {
    file: 'problemas-lista--light.png',
    screen: 'Problemas › lista',
    theme: 'light',
    hash: '/problems',
    description: 'Lista de problemas com dificuldade, tópicos, padrões e situação de cada um.',
  },
  {
    file: 'curso-ler--light.png',
    screen: 'Cursos › aula no modo Ler',
    theme: 'light',
    hash: LESSON,
    wait: 2500,
    description:
      'Aula “Tabelas hash” no modo Ler, com a barra de tópicos do curso, módulos e aulas concluídas.',
  },
  {
    file: 'curso-escrever--light.png',
    screen: 'Cursos › modo Escrever',
    theme: 'light',
    hash: `${LESSON}?escrever`,
    wait: 2500,
    description:
      'Aula “Tabelas hash” no modo Escrever: barra de formatação fixa e a estrutura do curso editável na lateral.',
  },
  {
    file: 'cursos-lista--light.png',
    screen: 'Cursos › lista',
    theme: 'light',
    hash: '/courses',
    description:
      'Lista de cursos: “Continuar de onde parei” com o curso mexido por último e o passo seguinte, a busca, os filtros “Todos”, “Em andamento”, “Não começados” e “Concluídos”, a ordem “Mexidos por último” e os cartões por categoria com o progresso de cada curso.',
  },
  {
    file: 'roadmaps-lista--light.png',
    screen: 'Roadmaps › lista',
    theme: 'light',
    hash: '/tracks',
    wait: 2500,
    description:
      'Lista de roadmaps: “Continuar de onde parei” com o roadmap aberto por último e os cartões por categoria, cada um com um mapa em miniatura dos blocos e o progresso.',
  },
  {
    file: 'roadmap--light.png',
    screen: 'Roadmaps › roadmap',
    theme: 'light',
    hash: ROADMAP,
    wait: 2500,
    description:
      'Roadmap “Backend com Python”: blocos principais ligados, tópicos dos dois lados e as marcas de feito e estudando.',
  },
  {
    file: 'revisao-frente--light.png',
    screen: 'Revisão › cartão (frente)',
    theme: 'light',
    hash: '/review?comecar',
    wait: 2500,
    description: 'Sessão de revisão espaçada: a pergunta de um cartão, com o progresso da fila.',
    run: toFirstCard,
  },
  {
    file: 'revisao-verso--light.png',
    screen: 'Revisão › cartão (resposta)',
    theme: 'light',
    hash: '/review?comecar',
    wait: 2500,
    description:
      'Um cartão de revisão com a resposta à mostra e os quatro botões De novo, Difícil, Bom e Fácil, cada um com o intervalo até voltar.',
    run: async (page) => {
      await toFirstCard(page)
      await page.getByRole('button', { name: /Mostrar resposta/u }).click()
      await page.waitForTimeout(700)
    },
  },
  {
    file: 'flashcards--light.png',
    screen: 'Flashcards › pacotes',
    theme: 'light',
    hash: '/flashcards',
    wait: 2500,
    description: 'Pacotes de flashcards por categoria, cada um com vencidos, novos e domínio.',
  },
  {
    file: 'flashcards-estudo--light.png',
    screen: 'Flashcards › estudo',
    theme: 'light',
    hash: DECK,
    wait: 2000,
    description: 'Estudo de um pacote de flashcards: o cartão virado mostra a resposta, com Acertei e Errei.',
    run: async (page) => {
      await page.getByRole('button', { name: 'Estudar', exact: true }).click()
      await page.waitForTimeout(1200)
      await page.getByRole('button', { name: /Virar/u }).first().click()
      await page.waitForTimeout(900)
    },
  },
  {
    file: 'tarefas--light.png',
    screen: 'Tarefas › Próximas',
    theme: 'light',
    hash: '/tasks/proximas',
    description: 'Tarefas tiradas das notas, agrupadas por data, cada uma com a nota de origem.',
  },
  {
    file: 'foco--light.png',
    screen: 'Foco',
    theme: 'light',
    hash: NOTE,
    device: (demo) => focusRunning(demo, 18),
    description: 'Sessão de foco em andamento, aberta pela barra superior, sobre a nota de estudo.',
    run: async (page) => {
      await page.locator('.focus-trigger').click()
      await page.locator('.focus-panel').waitFor()
      await page.waitForTimeout(600)
    },
  },
  {
    file: 'perfil--light.png',
    screen: 'Perfil',
    theme: 'light',
    hash: '/perfil',
    wait: 3000,
    description: 'Perfil com nível, pontos, dias seguidos e as próximas conquistas.',
  },
  {
    file: 'blog--light.png',
    screen: 'Blog › lista',
    theme: 'light',
    hash: '/blog',
    description: 'Blog pessoal com os posts publicados, etiquetas e arquivo por mês.',
  },
  {
    file: 'blog-post--light.png',
    screen: 'Blog › post',
    theme: 'light',
    hash: POST,
    description: 'Um post do blog aberto: “Revisão espaçada para quem programa”, com o arquivo e o autor ao lado.',
  },
  {
    file: 'diagrama--light.png',
    screen: 'Diagramas',
    theme: 'light',
    hash: DRAWING,
    wait: 5000,
    description: 'Diagrama de arquitetura desenhado no Excalidraw, guardado como arquivo junto com as notas.',
  },
  {
    file: 'paleta--light.png',
    screen: 'Paleta de comandos',
    theme: 'light',
    hash: '/',
    description: 'Paleta de comandos (Ctrl/⌘ K) encontrando notas, aulas, problemas e comandos ao digitar.',
    run: async (page) => {
      await page.keyboard.press('ControlOrMeta+k')
      await page.getByRole('dialog').waitFor()
      await page.keyboard.type('índice', { delay: 40 })
      await page.waitForTimeout(900)
    },
  },
  {
    file: 'menu-navegacao--light.png',
    screen: 'Barra de menus',
    theme: 'light',
    hash: '/',
    description: 'Barra de menus horizontal com o menu de Notas aberto: pastas e notas a um clique.',
    run: async (page) => {
      await page.getByRole('menubar').getByRole('menuitem', { name: /^Notas/u }).hover()
      await page.getByRole('menu').first().waitFor()
      await page.waitForTimeout(700)
    },
    mouse: null,
  },
  {
    file: 'atencao--light.png',
    screen: 'Modo Atenção',
    theme: 'light',
    hash: NOTE,
    attention: { shown: true, on: true, lean: true, time: true, step: true, resume: false },
    device: (demo) => ({
      ...focusRunning(demo, 12, 25),
      [`attention-step:${demo.vaultId}`]: {
        text: 'Comparar o plano da consulta com e sem o índice',
        source: { kind: 'typed' },
        since: new Date(demo.now.getTime() - 9 * 60_000).toISOString(),
        parts: [
          'Rodar EXPLAIN ANALYZE sem o índice',
          'Criar o índice composto',
          'Rodar de novo e anotar a diferença',
        ],
        at: 1,
      },
    }),
    description:
      'Modo Atenção ligado: barra de tempo do foco, o próximo passo quebrado em partes no topo e a tela enxuta.',
  },
  {
    file: 'configuracoes-temas--light.png',
    screen: 'Configurações › Aparência',
    theme: 'light',
    hash: '/configuracoes/aparencia',
    description: 'Configurações › Aparência: os temas claros e escuros, cada um como amostra viva.',
  },
  {
    file: 'estudar-agora--light.png',
    screen: 'Estudar agora',
    theme: 'light',
    hash: '/estudar',
    wait: 2500,
    description: 'Estudar agora: a sessão montada em etapas, revisões, um problema e a próxima aula.',
  },
  {
    file: 'saude--light.png',
    screen: 'Saúde dos dados',
    theme: 'light',
    hash: '/saude',
    description: 'Saúde dos dados: conferência de links, cartões e arquivos, sem nada para arrumar.',
  },
  {
    file: 'leituras--light.png',
    screen: 'Leituras',
    theme: 'light',
    hash: '/leituras',
    description: 'Fila de leituras com artigos e documentação, cada um como quero, lendo ou lido.',
  },
]

const themed: Shot[] = THEMES.filter((theme) => theme !== 'light').flatMap((theme) => [
  {
    file: `inicio--${theme}.png`,
    screen: 'Início',
    theme,
    hash: '/',
    description: `Início do study-dom no tema ${THEME_NAMES[theme] ?? theme}.`,
  },
  {
    file: `notas-editor--${theme}.png`,
    screen: 'Notas › nota aberta',
    theme,
    hash: NOTE,
    description: `Nota aberta no editor, com a árvore de pastas, no tema ${THEME_NAMES[theme] ?? theme}.`,
  },
])
// Ardósia, the dark theme of "Sistema" for a device that never chose: only the note editor, for
// the themes section of the site's home.
themed.push({
  file: 'notas-editor--ardosia.png',
  screen: 'Notas › nota aberta',
  theme: 'ardosia',
  hash: NOTE,
  description: 'Nota aberta no editor, com a árvore de pastas, no tema Ardósia.',
})

const dark: Shot[] = [
  {
    ...full.find((shot) => shot.file === 'problema--light.png')!,
    file: 'problema--dark.png',
    theme: 'dark',
    description: 'Problema “Busca binária” com os testes passando, no tema escuro Grafite.',
  },
  {
    ...full.find((shot) => shot.file === 'roadmap--light.png')!,
    file: 'roadmap--dark.png',
    theme: 'dark',
    description: 'Roadmap “Backend com Python” no tema escuro Grafite.',
  },
]

const crops: Shot[] = [
  {
    file: 'recorte-linha-de-retencao--light.png',
    screen: 'Início › linha de retenção',
    theme: 'light',
    hash: '/',
    description: 'Linha de retenção: dias estudados à esquerda, revisões previstas à direita, hoje no meio.',
    run: at('.home-retention'),
  },
  {
    file: 'recorte-grade-de-atividade--light.png',
    screen: 'Perfil › grade de atividade',
    theme: 'light',
    hash: '/perfil',
    wait: 3000,
    description: 'Grade de atividade do último ano, um quadrado por dia.',
    run: async (page) => {
      const grid = page.locator('.pf-grid').first()
      await grid.scrollIntoViewIfNeeded()
      return grid
    },
  },
  {
    file: 'recorte-conquistas--light.png',
    screen: 'Perfil › conquistas',
    theme: 'light',
    hash: '/perfil',
    wait: 3000,
    description: 'Conquistas desenhadas como medalhas de bronze, prata e ouro.',
    run: async (page) => {
      const badges = page.locator('.pf-badges').first()
      await badges.scrollIntoViewIfNeeded()
      return badges
    },
  },
  {
    file: 'recorte-flashcard--light.png',
    screen: 'Flashcards › cartão',
    theme: 'light',
    hash: DECK,
    wait: 2000,
    description: 'Um flashcard de SQL durante o estudo.',
    run: async (page) => {
      await page.getByRole('button', { name: 'Estudar', exact: true }).click()
      await page.waitForTimeout(1200)
      return page.locator('.dk-study-stage').first()
    },
  },
  {
    file: 'recorte-quiz--light.png',
    screen: 'Cursos › pergunta da aula',
    theme: 'light',
    hash: LESSON,
    wait: 2500,
    description: 'Pergunta de múltipla escolha dentro de uma aula, respondida certo, com a explicação.',
    run: async (page) => {
      const quiz = page.locator('.crs-act').filter({ has: page.locator('.crs-quiz-options') }).first()
      await quiz.scrollIntoViewIfNeeded()
      await quiz.locator('.crs-quiz-option').nth(0).click()
      await quiz.getByRole('button', { name: 'Verificar' }).click()
      await page.waitForTimeout(700)
      return quiz
    },
  },
  {
    file: 'recorte-codigo-e-testes--light.png',
    screen: 'Problemas › código e testes',
    theme: 'light',
    hash: PROBLEM,
    wait: 2500,
    description: 'Editor de código com a solução em Python e os casos de teste passando.',
    run: async (page) => {
      await runTests(page)
      return page.locator('.prob-ws').first()
    },
  },
  {
    file: 'recorte-roadmap--light.png',
    screen: 'Roadmaps › trecho',
    theme: 'light',
    hash: ROADMAP,
    wait: 2500,
    description: 'Trecho de um roadmap: blocos principais, tópicos e marcas de progresso.',
    run: at('.rm-canvas'),
  },
  {
    file: 'recorte-arvore-de-notas--light.png',
    screen: 'Notas › árvore',
    theme: 'light',
    hash: NOTE,
    description: 'Árvore de notas com separadores, pastas com ícones e cores e uma nota fixada.',
    run: at('.files-tree'),
  },
  {
    file: 'recorte-foco--light.png',
    screen: 'Foco › timer',
    theme: 'light',
    hash: NOTE,
    device: (demo) => focusRunning(demo, 18),
    description: 'Timer de foco em andamento, com pausar e encerrar.',
    run: async (page) => {
      await page.locator('.focus-trigger').click()
      const panel = page.locator('.focus-panel').first()
      await panel.waitFor()
      return panel
    },
  },
  {
    file: 'recorte-temas--light.png',
    screen: 'Configurações › temas',
    theme: 'light',
    hash: '/configuracoes/aparencia',
    viewport: { width: 1440, height: 2000 },
    description: 'Seletor de temas com amostras dos temas claros, escuros e aconchegantes.',
    run: async (page) => {
      // The picker's own box, down to the bottom of its last theme (it is taller than its themes).
      const picker = await unionOf(page, ['.theme-picker'])
      const content = await contentOf(page, '.theme-picker')
      return framed(page, { ...picker, height: content.y + content.height + 20 - picker.y }, {}, 0)
    },
  },
]

const DP_NOTE = `/notes/${enc('notes/Algoritmos/Programação dinâmica.md')}`
const REDIS_NOTE = `/notes/${enc('notes/Backend/Cache com Redis.md')}`
const tall = { width: 1440, height: 1200 }

/** Runs the note's Python block and waits for what it printed. */
async function runNoteCode(page: Page): Promise<Locator> {
  const block = page.locator('.note-code[data-language="python"]').first()
  await block.scrollIntoViewIfNeeded()
  await block.getByRole('button', { name: 'Executar' }).click()
  await block.locator('.note-code-output-text').waitFor({ timeout: 120_000 })
  await page.waitForTimeout(600)
  await block.locator('.note-code-output').scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  return block
}

/** Opens the "/" menu on a new line under the note's first paragraph. */
async function openBlockMenu(page: Page): Promise<Locator> {
  // The paragraph under "Cache-aside": clicking right of its last line puts the caret at its end.
  const paragraph = page.locator('.tiptap > p').nth(1)
  const box = await paragraph.boundingBox()
  if (box === null) throw new Error('no paragraph')
  await page.mouse.click(box.x + box.width - 2, box.y + box.height - 8)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/')
  const menu = page.locator('.note-suggest').first()
  await menu.waitFor()
  // The typed "/" is saved like any edit: wait for "Salvo" so the header is at rest.
  await page.waitForFunction(() => !(document.body.textContent ?? '').includes('Salvando'), null, {
    timeout: 15_000,
  })
  await page.waitForTimeout(500)
  return menu
}

/** Takes away the "/" and the line it was typed on, and lets the note save. */
async function closeBlockMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.waitForTimeout(2500)
}

/** The music dock open (its saved list; nothing plays) and the focus panel over the top bar. */
async function focusAndMusic(page: Page): Promise<void> {
  await page.locator('#music-dock-trigger').click()
  await page.locator('.music-dock').waitFor()
  await page.waitForTimeout(500)
  await page.locator('.focus-trigger').click()
  await page.locator('.focus-panel').waitFor()
  await page.waitForTimeout(600)
}

const more: Shot[] = [
  {
    file: 'nota-codigo-executado--light.png',
    screen: 'Notas › código executado',
    theme: 'light',
    hash: DP_NOTE,
    wait: 2000,
    description:
      'Nota “Programação dinâmica” com um bloco de Python executado ali mesmo: o botão Executar e a saída logo abaixo.',
    run: async (page) => {
      await runNoteCode(page)
    },
  },
  {
    file: 'recorte-codigo-executado--light.png',
    screen: 'Notas › bloco de código e saída',
    theme: 'light',
    hash: DP_NOTE,
    wait: 2000,
    description: 'Bloco de Python dentro de uma nota, executado no navegador, com a saída impressa.',
    run: runNoteCode,
  },
  {
    file: 'nota-menu-blocos--light.png',
    screen: 'Notas › menu de blocos',
    theme: 'light',
    hash: REDIS_NOTE,
    wait: 2000,
    description: 'Editor de notas com o menu “/” aberto: títulos, listas, código, tabela, cartão e outros blocos.',
    run: async (page) => {
      await openBlockMenu(page)
    },
    undo: closeBlockMenu,
  },
  {
    file: 'recorte-menu-blocos--light.png',
    screen: 'Notas › menu de blocos (recorte)',
    theme: 'light',
    hash: REDIS_NOTE,
    wait: 2000,
    description: 'O menu “/” do editor de notas, com os blocos que dá para inserir.',
    run: openBlockMenu,
    undo: closeBlockMenu,
  },
  {
    file: 'configuracoes-dados--light.png',
    screen: 'Configurações › Dados',
    theme: 'light',
    hash: '/configuracoes/dados',
    description:
      'Configurações › Dados: onde os dados ficam, exportar e importar, a cópia automática e o uso sem internet.',
  },
  {
    file: 'revisao-problema--light.png',
    screen: 'Revisão › problema para refazer',
    theme: 'light',
    hash: '/review?comecar',
    wait: 2500,
    description: 'Na revisão, um problema que venceu para refazer, com o atalho para abrir e o de deixar para depois.',
  },
  {
    file: 'recorte-curso-escrever--light.png',
    screen: 'Cursos › editor da aula (modo Escrever)',
    theme: 'light',
    hash: `${LESSON}?escrever`,
    wait: 2500,
    description: 'Aula sendo editada no modo Escrever, com a barra de formatação fixa no alto.',
    run: async (page) => {
      await page.locator('.crs-writing .tiptap p').first().click()
      await page.waitForTimeout(600)
      const main = await unionOf(page, ['.crs-reader-main'])
      return framed(page, { ...main, height: Math.min(main.height, 600) })
    },
  },
]

const tiles: Shot[] = [
  {
    file: 'destaque-nota-texto--light.png',
    screen: 'Notas › texto da nota',
    theme: 'light',
    hash: NOTE,
    viewport: tall,
    device: () => ({ 'sidebar-collapsed': true }),
    description: 'O texto de uma nota: título, parágrafos e um bloco de SQL com cores.',
    run: async (page) => {
      const box = await unionOf(page, ['.note-head', '.note-code'])
      return framed(page, { ...box, y: box.y - 24, height: box.height + 36 })
    },
  },
  {
    file: 'destaque-problema--light.png',
    screen: 'Problemas › código e resultados',
    theme: 'light',
    hash: PROBLEM,
    viewport: { width: 1760, height: 1100 },
    wait: 2500,
    description: 'Espaço de trabalho de um problema: a solução em Python e os sete casos passando.',
    run: async (page) => {
      await runTests(page)
      return framed(page, await unionOf(page, ['.prob-ws']), {}, 0)
    },
  },
  {
    file: 'destaque-aula-quiz--light.png',
    screen: 'Cursos › texto da aula com pergunta',
    theme: 'light',
    hash: LESSON,
    viewport: tall,
    wait: 2500,
    description: 'Texto de uma aula com uma pergunta de múltipla escolha respondida certo.',
    run: async (page) => {
      const quiz = page.locator('.crs-act').filter({ has: page.locator('.crs-quiz-options') }).first()
      await quiz.evaluate((el) => {
        el.scrollIntoView({ block: 'end' })
      })
      await quiz.locator('.crs-quiz-option').nth(0).click()
      await quiz.getByRole('button', { name: 'Verificar' }).click()
      await page.waitForTimeout(700)
      await quiz.evaluate((el) => {
        el.scrollIntoView({ block: 'end' })
      })
      await page.waitForTimeout(300)
      const box = await unionOf(page, ['.crs-reading'])
      const quizBox = await quiz.boundingBox()
      const heading = await page.getByRole('heading', { name: 'Quando usar' }).boundingBox()
      if (quizBox === null || heading === null) throw new Error('no quiz or heading')
      const top = heading.y - 28
      const bottom = quizBox.y + quizBox.height + 28
      return framed(page, { x: box.x, y: top, width: box.width, height: bottom - top })
    },
  },
  {
    file: 'destaque-roadmap--light.png',
    screen: 'Roadmaps › árvore',
    theme: 'light',
    hash: ROADMAP,
    viewport: { width: 1000, height: 1150 },
    wait: 2500,
    description: 'Roadmap “Backend com Python” inteiro: blocos principais, ramos dos dois lados e as marcas de progresso.',
    run: async (page) => {
      await page.getByRole('button', { name: 'Ajustar à tela' }).click()
      await page.waitForTimeout(900)
      // The canvas, down to its zoom buttons.
      const canvas = await unionOf(page, ['.rm-canvas'])
      const zoom = await unionOf(page, ['.rm-zoom'])
      return framed(page, { ...canvas, height: zoom.y - 8 - canvas.y }, {}, 0)
    },
  },
  {
    file: 'destaque-revisao-cartao--light.png',
    screen: 'Revisão › cartão com as respostas',
    theme: 'light',
    hash: '/review?comecar',
    wait: 2500,
    description: 'Cartão de revisão com a resposta e os quatro botões, cada um com quando o cartão volta.',
    run: async (page) => {
      await toFirstCard(page)
      await page.getByRole('button', { name: /Mostrar resposta/u }).click()
      await page.waitForTimeout(700)
      const box = await unionOf(page, ['.rev-card .rev-kind', '.rev-card [aria-keyshortcuts="4"]'])
      return framed(page, box, { x: 48, y: 48 })
    },
  },
  {
    file: 'destaque-flashcards-pacotes--light.png',
    screen: 'Flashcards › estante de pacotes',
    theme: 'light',
    hash: '/flashcards',
    wait: 2500,
    description: 'Estante de pacotes de flashcards, por categoria, com vencidos, novos e domínio de cada um.',
    run: async (page) => framed(page, await unionOf(page, ['.dk-library']), {}, 0),
  },
  {
    file: 'destaque-perfil-atividade--light.png',
    screen: 'Perfil › nível, pontos e atividade',
    theme: 'light',
    hash: '/perfil',
    viewport: { width: 1440, height: 2000 },
    wait: 3000,
    description: 'Perfil com nível, pontos e dias seguidos no alto, os números do estudo e a grade de atividade do ano.',
    run: async (page) => {
      const panel = page.locator('.pf-panel').filter({ has: page.locator('.pf-grid') }).first()
      await panel.evaluate((el) => {
        el.scrollIntoView({ block: 'end' })
      })
      await page.waitForTimeout(400)
      const head = await unionOf(page, ['.pf-head'])
      const grid = await panel.boundingBox()
      if (grid === null) throw new Error('no grid')
      // The avatar rises 56 px into the banner above the head.
      const top = head.y - 64
      return framed(page, { x: head.x, y: top, width: head.width, height: grid.y + grid.height - top }, { x: 24, y: 24 })
    },
  },
  {
    file: 'destaque-foco-musica--light.png',
    screen: 'Foco › timer e música',
    theme: 'light',
    hash: NOTE,
    viewport: { width: 1000, height: 820 },
    device: (demo) => ({
      ...focusRunning(demo, 18),
      'music-player-enabled': true,
      'sidebar-collapsed': true,
    }),
    description:
      'Janela estreita com uma nota: o timer de foco em andamento no alto e o painel de música com as playlists guardadas.',
    run: async (page) => {
      await focusAndMusic(page)
    },
  },
  {
    file: 'destaque-estudar-agora--light.png',
    screen: 'Estudar agora › etapas',
    theme: 'light',
    hash: '/estudar',
    wait: 2500,
    description: 'Estudar agora: revisões, um problema e a próxima aula, em etapas, com o botão Começar.',
    run: async (page) => framed(page, await contentOf(page, '.study'), { x: 0, y: 40 }),
  },
  {
    file: 'destaque-saude--light.png',
    screen: 'Saúde dos dados › tudo em ordem',
    theme: 'light',
    hash: '/saude',
    description: 'Saúde dos dados: links, cartões e arquivos conferidos, tudo em ordem.',
    run: async (page) => framed(page, await unionOf(page, ['h1', '.hl-calm']), { x: 0, y: 48 }),
  },
]

/**
 * Files that give "Saúde dos dados" something to find: a note with a link to a note that does not
 * exist, a note with no links at all and an empty file. Written straight into the vault before
 * the capture and removed after it (`undo`), so no other capture sees them.
 */
const FLAWS: Record<string, string> = {
  'notes/Sistemas distribuídos/Replicação.md':
    '# Replicação\n\nLíder e seguidores: o seguidor pode ficar para trás. Ver [[Consistência eventual]] e [[Teorema CAP]].\n',
  'notes/Rascunhos/Ideias soltas.md': '# Ideias soltas\n\nComparar filas com e sem confirmação de entrega.\n',
  'notes/Rascunhos/Sem título.md': '',
}
let flawVault = ''

/** Writes (or, with `remove`, deletes) the FLAWS files in the vault, from a page that is not the app. */
async function flaws(page: Page, origin: string, vaultId: string, remove: boolean): Promise<void> {
  await page.goto(`${origin}/blank`)
  await page.evaluate(
    async ([id, files, drop]) => {
      const root = await navigator.storage.getDirectory()
      const vault = await (
        await (await root.getDirectoryHandle('study-dom')).getDirectoryHandle('vaults')
      ).getDirectoryHandle(id)
      for (const [path, text] of Object.entries(files)) {
        const parts = path.split('/')
        const name = parts.pop() ?? ''
        let dir = vault
        for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: !drop })
        if (drop) {
          await dir.removeEntry(name).catch(() => undefined)
          continue
        }
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
        await writable.write(text)
        await writable.close()
      }
      if (drop) await (await vault.getDirectoryHandle('notes')).removeEntry('Rascunhos').catch(() => undefined)
    },
    [vaultId, FLAWS, remove] as const,
  )
}

const healthFindings = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Saúde dos dados › achados',
  theme,
  hash: '/saude',
  viewport: { width: 1440, height: 1100 },
  description: `Saúde dos dados com três achados: um link quebrado, uma nota solta e um arquivo vazio, cada um com o lugar onde está${suffix}.`,
  run: async (page, demo) => {
    flawVault = demo.vaultId
    await flaws(page, demo.server.origin, demo.vaultId, false)
    await page.goto(`${demo.server.url}#/saude`)
    await page.locator('.hl-groups').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1200)
    await settled(page)
    return framed(page, await unionOf(page, ['.hl-title', '.hl-groups']), { x: 0, y: 40 })
  },
  undo: async (page) => {
    const origin = new URL(page.url()).origin
    await flaws(page, origin, flawVault, true)
  },
})

/** Every file of the vault's event log (path inside `.studydom/log/` → text). */
async function readLog(page: Page, vaultId: string): Promise<Record<string, string>> {
  return page.evaluate(async (id) => {
    const root = await navigator.storage.getDirectory()
    const vault = await (
      await (await root.getDirectoryHandle('study-dom')).getDirectoryHandle('vaults')
    ).getDirectoryHandle(id)
    const log = await (await vault.getDirectoryHandle('.studydom')).getDirectoryHandle('log')
    const files: Record<string, string> = {}
    async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
      for await (const [name, handle] of (
        dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
      ).entries()) {
        const path = prefix === '' ? name : `${prefix}/${name}`
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, path)
        else files[path] = await (await (handle as FileSystemFileHandle).getFile()).text()
      }
    }
    await walk(log, '')
    return files
  }, vaultId)
}

/** Puts the event log back as `files` (writes each, deletes any file not in it). Not from the app. */
async function restoreLog(page: Page, vaultId: string, files: Record<string, string>): Promise<void> {
  await page.evaluate(
    async ([id, wanted]) => {
      const root = await navigator.storage.getDirectory()
      const vault = await (
        await (await root.getDirectoryHandle('study-dom')).getDirectoryHandle('vaults')
      ).getDirectoryHandle(id)
      const log = await (await vault.getDirectoryHandle('.studydom')).getDirectoryHandle('log')
      async function prune(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
        for await (const [name, handle] of (
          dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
        ).entries()) {
          const path = prefix === '' ? name : `${prefix}/${name}`
          if (handle.kind === 'directory') await prune(handle as FileSystemDirectoryHandle, path)
          else if (!(path in wanted)) await dir.removeEntry(name)
        }
      }
      await prune(log, '')
      for (const [path, text] of Object.entries(wanted)) {
        const parts = path.split('/')
        const name = parts.pop() ?? ''
        let dir = log
        for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
        await writable.write(text)
        await writable.close()
      }
    },
    [vaultId, files] as const,
  )
}

/**
 * Selects `needle` in the lesson's text as a pointer would, across bold and other inline marks
 * (the text is read node by node and the range spans the nodes it needs).
 */
async function selectInLesson(page: Page, needle: string): Promise<void> {
  await page.evaluate((wanted) => {
    const prose = document.querySelector('.crs-reading .note-prose')
    if (prose === null) throw new Error('no lesson text')
    const nodes: Text[] = []
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) nodes.push(node as Text)
    const whole = nodes.map((node) => node.data).join('')
    const at = whole.indexOf(wanted)
    if (at < 0) throw new Error(`"${wanted}" not in the lesson`)
    const place = (offset: number): [Text, number] => {
      let seen = 0
      for (const node of nodes) {
        if (offset <= seen + node.data.length) return [node, offset - seen]
        seen += node.data.length
      }
      throw new Error('offset past the text')
    }
    const range = document.createRange()
    range.setStart(...place(at))
    range.setEnd(...place(at + wanted.length))
    document.getSelection()?.removeAllRanges()
    document.getSelection()?.addRange(range)
  }, needle)
}

/** The passages of “Tabelas hash” marked by the capture, in the order they are marked. */
const MARKS = [
  { text: 'calcula-se um número a partir dela, o hash, e esse número indica a posição', button: 'Marcar em amarelo' },
  { text: 'Nada de percorrer a estrutura inteira.', button: 'Marcar em azul' },
  { text: 'Duas chaves diferentes podem cair na mesma posição: é uma colisão', button: 'Marcar em verde' },
  { text: 'Com uma boa função de hash e espaço sobrando, as colisões são poucas', button: 'Marcar em rosa' },
] as const
const MARK_COMMENT = 'Por isso a tabela é refeita antes de encher: ver “Quanto custa”.'
let markVault = ''
let markLog: Record<string, string> = {}

/**
 * The highlighter, used as a person would: four passages marked in four colours from the toolbar
 * that a selection opens, a comment written on the pink one, and its balloon opened by pointing
 * at it. Marks live in the event log only; `undo` puts the log back as it was.
 */
const lessonMarks = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Cursos › marcas na aula',
  theme,
  hash: LESSON,
  viewport: { width: 1440, height: 1100 },
  wait: 2500,
  mouse: null,
  description: `Aula “Tabelas hash” no modo Ler com trechos marcados em amarelo, azul, verde e rosa, e o balão do comentário aberto sobre a marca rosa${suffix}.`,
  run: async (page, demo) => {
    // Nothing to put back until the log is read (undo also runs when a capture fails).
    markVault = ''
    const reader = await demo.context.newPage()
    await reader.goto(`${demo.server.origin}/blank`)
    markLog = await readLog(reader, demo.vaultId)
    await reader.close()
    markVault = demo.vaultId

    const toolbar = page.getByRole('toolbar', { name: 'Marca-texto' })
    const marked = page.locator('.crs-reading mark.rm-mark')
    for (const mark of MARKS) {
      await selectInLesson(page, mark.text)
      await toolbar.getByRole('button', { name: mark.button }).click()
      // A passage that crosses bold is drawn as several pieces; its first words are in the first.
      await marked.filter({ hasText: mark.text.split(' ').slice(0, 3).join(' ') }).first().waitFor()
      await toolbar.waitFor({ state: 'hidden' })
    }
    await page.getByRole('button', { name: `Marcas (${String(MARKS.length)})` }).waitFor()

    const pink = marked.filter({ hasText: 'boa função' }).first()
    await pink.click()
    const card = page.getByRole('dialog', { name: 'Marca rosa' })
    await card.getByRole('button', { name: 'Comentar' }).click()
    await page.getByRole('textbox', { name: 'Comentário' }).fill(MARK_COMMENT)
    await card.getByRole('button', { name: 'Salvar' }).click()
    await card.getByText(MARK_COMMENT).waitFor()
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'hidden' })

    // The section in the middle of the window, so the heading, both paragraphs and the balloon fit.
    await page.evaluate(() => {
      const heading = [...document.querySelectorAll('.crs-reading .note-prose h2')].find(
        (el) => el.textContent?.trim() === 'A ideia',
      )
      heading?.scrollIntoView({ block: 'center' })
    })
    await page.waitForTimeout(300)
    // The pointer moves onto the mark where it is (a locator's hover would scroll it to an edge).
    const spot = await pink.boundingBox()
    if (spot === null) throw new Error('no pink mark')
    await page.mouse.move(spot.x + spot.width / 2, spot.y + spot.height / 2)
    await page.getByRole('tooltip').waitFor()
    await page.waitForTimeout(500)
    await settled(page)
    // Whole blocks only, cut halfway between "A ideia" and what comes before it, and halfway
    // between the last marked paragraph and what follows; the balloon always inside.
    const edges = await page.evaluate(() => {
      const heading = [...document.querySelectorAll('.crs-reading .note-prose h2')].find(
        (el) => el.textContent?.trim() === 'A ideia',
      )
      const marked = [...document.querySelectorAll('.crs-reading .note-prose p')].filter(
        (el) => el.querySelector('mark.rm-mark') !== null,
      )
      const last = marked.at(-1)
      if (heading === undefined || last === undefined) throw new Error('no heading or marked block')
      const before = heading.previousElementSibling?.getBoundingClientRect()
      const after = last.nextElementSibling?.getBoundingClientRect()
      const top = heading.getBoundingClientRect().top
      const bottom = last.getBoundingClientRect().bottom
      return {
        top: before === undefined ? top - 24 : (before.bottom + top) / 2,
        bottom: after === undefined ? bottom + 24 : (bottom + after.top) / 2,
        left: last.getBoundingClientRect().left,
        right: last.getBoundingClientRect().right,
      }
    })
    const balloon = await page.getByRole('tooltip').boundingBox()
    if (balloon === null) throw new Error('no balloon')
    const top = Math.min(edges.top, balloon.y - 16)
    const bottom = Math.max(edges.bottom, balloon.y + balloon.height + 16)
    const left = Math.min(edges.left, balloon.x) - 48
    const right = Math.max(edges.right, balloon.x + balloon.width) + 48
    return framed(page, { x: left, y: top, width: right - left, height: bottom - top })
  },
  undo: async (page) => {
    if (markVault === '') return
    const origin = new URL(page.url()).origin
    await page.goto(`${origin}/blank`)
    await restoreLog(page, markVault, markLog)
    markVault = ''
  },
})

/** The note opened beside the lesson, from the tree inside the notes' pane. */
const BESIDE_FOLDER = 'Backend'
const BESIDE_NOTE = 'Cache com Redis'

/**
 * "Notas ao lado": from the lesson, the button opens the notes beside the course (on the right by
 * default, the tree "Minhas notas" on the outer edge); a note is opened from that tree. With
 * `left`, "Trocar de lado" puts the notes on the left and the course's topics on its right edge.
 */
const notesBeside = (theme: string, side: 'right' | 'left', file: string, suffix = ''): Shot => ({
  file,
  screen: side === 'right' ? 'Cursos › notas ao lado' : 'Cursos › notas ao lado, à esquerda',
  theme,
  hash: LESSON,
  wait: 2500,
  description:
    side === 'right'
      ? `Aula “Tabelas hash” com as notas ao lado: a nota “${BESIDE_NOTE}” aberta junto da aula e a árvore “Minhas notas” na borda direita${suffix}.`
      : `Notas ao lado trocadas de lado: a árvore “Minhas notas” na borda esquerda, a nota “${BESIDE_NOTE}”, a aula “Tabelas hash” e os tópicos do curso na borda direita${suffix}.`,
  run: async (page) => {
    await page.getByRole('button', { name: 'Notas ao lado' }).click()
    const beside = page.locator('.app-beside')
    await beside.waitFor()
    const tree = beside.getByRole('complementary', { name: 'Minhas notas' })
    await tree.getByText(BESIDE_FOLDER, { exact: true }).click()
    await tree.getByText(BESIDE_NOTE, { exact: true }).click()
    await beside.getByRole('heading', { level: 1, name: BESIDE_NOTE }).waitFor()
    if (side === 'left') {
      await page.getByRole('button', { name: 'Trocar de lado' }).click()
      await page.locator(`.app-beside[data-notes-side="left"]`).waitFor()
    }
    await page.waitForTimeout(600)
    await settled(page)
  },
})

/** The text files of the vault the built server reads (no event log, no trash, no images). */
async function readVaultTexts(page: Page, vaultId: string): Promise<TextFiles> {
  return page.evaluate(async (id) => {
    const root = await navigator.storage.getDirectory()
    const vault = await (
      await (await root.getDirectoryHandle('study-dom')).getDirectoryHandle('vaults')
    ).getDirectoryHandle(id)
    const files: Record<string, string> = {}
    async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
      for await (const [name, handle] of (
        dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
      ).entries()) {
        const path = prefix === '' ? name : `${prefix}/${name}`
        if (path === '.studydom/log' || path === '.studydom/trash') continue
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, path)
        else if (/\.(md|json)$/u.test(name)) {
          files[path] = await (await (handle as FileSystemFileHandle).getFile()).text()
        }
      }
    }
    await walk(vault, '')
    return files
  }, vaultId)
}

/** Writes `files` into the vault, and removes the folders `drop` (paths inside the vault). */
async function writeVaultTexts(
  page: Page,
  vaultId: string,
  files: TextFiles,
  drop: readonly string[] = [],
): Promise<void> {
  await page.evaluate(
    async ([id, wanted, gone]) => {
      const root = await navigator.storage.getDirectory()
      const vault = await (
        await (await root.getDirectoryHandle('study-dom')).getDirectoryHandle('vaults')
      ).getDirectoryHandle(id)
      const folder = async (parts: string[]) => {
        let dir = vault
        for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
        return dir
      }
      for (const path of gone) {
        const parts = path.split('/')
        const name = parts.pop() ?? ''
        await (await folder(parts)).removeEntry(name, { recursive: true }).catch(() => undefined)
      }
      for (const [path, text] of Object.entries(wanted)) {
        const parts = path.split('/')
        const name = parts.pop() ?? ''
        const writable = await (await (await folder(parts)).getFileHandle(name, { create: true })).createWritable()
        await writable.write(text)
        await writable.close()
      }
    },
    [vaultId, files, drop] as const,
  )
}

/** What a person might ask Claude: one more example in the lesson, before its activities. */
const EDIT_COURSE = 'courses/estruturas-de-dados-essenciais'
const EDIT_LESSON = '03-tabelas-hash'
const EDIT_EXAMPLE = [
  '## Um exemplo no Python',
  '',
  'Contar palavras é o caso clássico: `contagem[palavra] = contagem.get(palavra, 0) + 1` faz uma conta de hash por palavra e nenhuma procura pela lista inteira.',
  '',
  '',
].join('\n')
let editVault = ''
let editBefore: TextFiles = {}
let editAfter: TextFiles = {}
let editClock = new Date(0)

/**
 * The safety net of the MCP server's edits: the built server rewrites the lesson "Tabelas hash" of
 * a copy of the demo vault (read with get_course, edited with update_lesson from that revision);
 * the edited lesson and the previous version it put in the trash are written to the app's vault,
 * and the app's Lixeira lists that previous version ("Versão anterior", "Restaurar ao lado"). The
 * page's clock is moved to just after the edit, so the age shown is the real one; `undo` puts the
 * lesson back, removes the trash item and the clock.
 */
const mcpTrash = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Notas › Lixeira depois de uma edição pelo servidor MCP',
  theme,
  hash: '/notes?lixeira',
  viewport: { width: 1440, height: 900 },
  description: `A Lixeira do app com a versão anterior da aula “Tabelas hash”, que o servidor local guardou antes de editar a aula, e o botão “Restaurar ao lado”${suffix}.`,
  run: async (page, demo) => {
    editVault = ''
    editClock = demo.now
    const before = await readVaultTexts(page, demo.vaultId)
    const changed = await editWithServer(before, async (call) => {
      const read = await call('get_course', { course: EDIT_COURSE, lesson: EDIT_LESSON })
      // The text the server showed is the lesson's body, after the head lines and a blank line.
      const body = read.split('\n').slice(4).join('\n')
      const at = body.indexOf('```quiz')
      if (at < 0) throw new Error('no activity in the lesson')
      await call('update_lesson', {
        course: EDIT_COURSE,
        lesson: EDIT_LESSON,
        revision: revisionIn(read),
        markdown: `${body.slice(0, at)}${EDIT_EXAMPLE}${body.slice(at)}`,
      })
    })
    const trashed = Object.keys(changed).filter((path) => path.startsWith('.studydom/trash/'))
    if (trashed.length === 0) throw new Error('the server kept no previous version')
    editBefore = Object.fromEntries(
      Object.keys(changed)
        .filter((path) => path in before)
        .map((path) => [path, before[path] ?? '']),
    )
    editAfter = changed
    await page.goto(`${demo.server.origin}/blank`)
    editVault = demo.vaultId
    await writeVaultTexts(page, demo.vaultId, changed)
    await page.clock.setFixedTime(new Date(Date.now() + 60_000))
    await page.goto(`${demo.server.url}#/notes?lixeira`)
    await page.locator('.trash-row').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(600)
    await settled(page)
    return framed(page, await unionOf(page, ['.notes-recent-head', '.trash-list']), { x: 32, y: 24 })
  },
  undo: async (page) => {
    if (editVault === '') return
    const origin = new URL(page.url()).origin
    await page.goto(`${origin}/blank`)
    const items = [
      ...new Set(
        Object.keys(editAfter)
          .filter((path) => path.startsWith('.studydom/trash/'))
          .map((path) => path.split('/').slice(0, 3).join('/')),
      ),
    ]
    await writeVaultTexts(page, editVault, editBefore, items)
    await page.clock.setFixedTime(editClock)
    editVault = ''
  },
})

const courseMarks: Shot[] = [
  lessonMarks('light', 'curso-marcas--light.png'),
  lessonMarks('dark', 'curso-marcas--dark.png', ', no tema escuro Grafite'),
  notesBeside('light', 'right', 'curso-notas-ao-lado--light.png'),
  notesBeside('dark', 'right', 'curso-notas-ao-lado--dark.png', ', no tema escuro Grafite'),
  notesBeside('light', 'left', 'curso-notas-ao-lado-esquerda--light.png'),
  notesBeside('dark', 'left', 'curso-notas-ao-lado-esquerda--dark.png', ', no tema escuro Grafite'),
  mcpTrash('light', 'claude-lixeira--light.png'),
  mcpTrash('dark', 'claude-lixeira--dark.png', ', no tema escuro Grafite'),
]

/** The category section and the course whose card menu is opened in the course list. */
const MENU_SECTION = 'Fundamentos'
const MENU_COURSE = 'Estruturas de dados essenciais'

/**
 * The course list with the "⋯" of a card open: what is done to one course, the trash among it
 * (since v0.29.0 the trash is no longer a button on the row). Nothing is chosen. The section's
 * other card stays whole beside it, with its lesson still "a gerar".
 */
const courseCardMenu = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Cursos › lista, menu de um curso',
  theme,
  hash: '/courses',
  wait: 2500,
  mouse: null,
  description: `A seção Fundamentos da lista de cursos, com dois cartões, e o menu “⋯” de um deles aberto: “Abrir”, “Escrever”, “Mover para categoria…” e “Mover para a lixeira”${suffix}.`,
  run: async (page) => {
    const section = page.locator('.crs-section').filter({ hasText: MENU_SECTION }).first()
    await section.evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
    })
    await page.waitForTimeout(400)
    const card = section.locator('li.crs-card').filter({ hasText: MENU_COURSE }).first()
    await card.getByRole('button', { name: `Mais ações de ${MENU_COURSE}` }).click()
    const menu = page.getByRole('menu').first()
    await menu.waitFor()
    await page.waitForTimeout(500)
    await settled(page)
    // The section's title and its cards (the grid runs wider than the two cards), and the menu.
    const box = await section.evaluate((el) => {
      const parts = [el.querySelector('.crs-section-toggle'), ...el.querySelectorAll('li.crs-card')]
      const rects = parts.flatMap((part) => (part === null ? [] : [part.getBoundingClientRect()]))
      const left = Math.min(...rects.map((r) => r.left))
      const top = Math.min(...rects.map((r) => r.top))
      return {
        x: left,
        y: top,
        width: Math.max(...rects.map((r) => r.right)) - left,
        height: Math.max(...rects.map((r) => r.bottom)) - top,
      }
    })
    const menuBox = await menu.boundingBox()
    if (menuBox === null) throw new Error('no menu')
    const bottom = Math.max(box.y + box.height, menuBox.y + menuBox.height)
    return framed(page, { ...box, height: bottom - box.y }, { x: 28, y: 24 }, 0)
  },
})

/** The vault's shared settings file: where "Áreas do app" saves the order and the hidden areas. */
const SETTINGS_FILE = '.studydom/settings.json'
let areasVault = ''
let areasSettings = ''

async function readVaultFile(page: Page, vaultId: string, path: string): Promise<string> {
  return page.evaluate(
    async ([id, wanted]) => {
      const root = await navigator.storage.getDirectory()
      let dir = await (
        await (await root.getDirectoryHandle('study-dom')).getDirectoryHandle('vaults')
      ).getDirectoryHandle(id)
      const parts = wanted.split('/')
      const name = parts.pop() ?? ''
      for (const part of parts) dir = await dir.getDirectoryHandle(part)
      return (await (await dir.getFileHandle(name)).getFile()).text()
    },
    [vaultId, path] as const,
  )
}

/**
 * "Áreas do app" in Configurações › Aparência, used as a person would: Flashcards and Leituras
 * hidden by their switches. The choice is saved in the vault's settings; `undo` writes the file
 * back as it was.
 */
const appAreas: Shot = {
  file: 'configuracoes-areas--light.png',
  screen: 'Configurações › Aparência › Áreas do app',
  theme: 'light',
  hash: '/configuracoes/aparencia',
  viewport: { width: 1440, height: 1500 },
  mouse: null,
  description:
    'Configurações › Aparência › “Áreas do app”: as áreas e os grupos em ordem, cada um com a alça de arrastar, a chave que mostra ou oculta e as setas, com Flashcards e Leituras ocultas.',
  run: async (page, demo) => {
    areasVault = ''
    areasSettings = await readVaultFile(page, demo.vaultId, SETTINGS_FILE)
    areasVault = demo.vaultId
    const areas = page.getByRole('group', { name: 'Áreas do app' })
    await areas.scrollIntoViewIfNeeded()
    for (const area of ['Flashcards', 'Leituras']) {
      await areas.getByRole('switch', { name: `Mostrar ${area}` }).click()
      await page.waitForTimeout(400)
    }
    await page.waitForTimeout(600)
    // In the middle of the tall window: well below the menu bar, which stays at the top.
    const row = page.locator('.settings-row').filter({ has: areas }).first()
    await row.evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
    })
    await page.waitForTimeout(400)
    await settled(page)
    return framed(page, await unionOf(page, ['.settings-row:has(.nav-areas)']), { x: 24, y: 16 }, 0)
  },
  undo: async (page) => {
    if (areasVault === '') return
    const origin = new URL(page.url()).origin
    await page.goto(`${origin}/blank`)
    await writeVaultTexts(page, areasVault, { [SETTINGS_FILE]: areasSettings })
    areasVault = ''
  },
}

/** What the practice captures answer, in file order: the keys pressed for each question. */
const REDES_KEYS: readonly (readonly string[])[] = [
  ['b'], // HTTP: 201 Created
  ['a', 'b', 'c'], // HTTP: GET, PUT, DELETE
  ['1'], // HTTP: no-store — "Certo", wrong on purpose
  ['b'], // HTTP: 429
  ['1'], // HTTP: Host — "Certo"
  ['b'], // TCP: three segments
  ['2'], // UDP order — "Errado"
  ['a'], // UDP by default: DNS only, QUIC left out — wrong on purpose
  ['a'], // receive window
]
let practiceVault = ''
let practiceLog: Record<string, string> = {}

/** Chooses the subject "Redes" (both its topics) in the bank and starts a practice, one topic at a time. */
async function startRedes(page: Page): Promise<void> {
  await page.getByRole('checkbox', { name: 'Escolher tudo em Redes', exact: true }).check()
  const panel = page.getByRole('complementary', { name: 'Montar a prática' })
  await panel.waitFor()
  await page.waitForTimeout(400)
  await panel.getByRole('button', { name: /^Começar/u }).click()
  await page.getByRole('progressbar').waitFor()
  await page.waitForTimeout(600)
}

/** Answers question `at` (0-based) by its keys and waits for the verdict. */
async function answerRedes(page: Page, at: number): Promise<void> {
  for (const key of REDES_KEYS[at] ?? []) {
    await page.keyboard.press(key)
    await page.waitForTimeout(120)
  }
  await page.keyboard.press('Enter')
  await page.locator('.qz-feedback').waitFor()
  await page.waitForTimeout(300)
}

/** Keeps the event log as it is before a practice writes its answers; `undo` puts it back. */
async function keepLog(demo: Demo): Promise<void> {
  practiceVault = ''
  const reader = await demo.context.newPage()
  await reader.goto(`${demo.server.origin}/blank`)
  practiceLog = await readLog(reader, demo.vaultId)
  await reader.close()
  practiceVault = demo.vaultId
}

async function putLogBack(page: Page): Promise<void> {
  if (practiceVault === '') return
  const origin = new URL(page.url()).origin
  await page.goto(`${origin}/blank`)
  await restoreLog(page, practiceVault, practiceLog)
  practiceVault = ''
}

const questionsBank = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Questões › temas e Montar a prática',
  theme,
  hash: '/questions',
  wait: 2500,
  mouse: null,
  description: `Questões: os temas de “Meus temas” por matéria e os “Dos cursos”, cada um com questões, respondidas, % de acerto e erradas, e o painel “Montar a prática” aberto com três temas escolhidos e “Misturar temas” ligado${suffix}.`,
  run: async (page) => {
    await page.getByRole('checkbox', { name: 'Escolher tudo em Redes', exact: true }).check()
    await page.getByRole('checkbox', { name: 'Escolher Índices e transações', exact: true }).check()
    const panel = page.getByRole('complementary', { name: 'Montar a prática' })
    await panel.waitFor()
    await panel.getByRole('switch', { name: 'Misturar temas' }).click()
    await page.waitForTimeout(600)
    // Choosing scrolled the list to the boxes: back to the top, title and search in view.
    await page.evaluate(() => {
      for (const element of document.querySelectorAll('*')) {
        if (element.scrollTop > 0) element.scrollTop = 0
      }
    })
    await page.waitForTimeout(300)
    await settled(page)
  },
})

const questionsPractice = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Questões › prática',
  theme,
  hash: '/questions',
  wait: 2500,
  description: `Uma questão de múltipla escolha na prática, “Questão 2 de 9”, com mais de uma alternativa certa, já respondida: as marcas nas alternativas, “Você acertou.” e a explicação${suffix}.`,
  run: async (page, demo) => {
    await keepLog(demo)
    await startRedes(page)
    await answerRedes(page, 0)
    await page.keyboard.press('Enter')
    await page.getByRole('progressbar', { name: 'Questão 2 de 9' }).waitFor()
    await page.waitForTimeout(300)
    await answerRedes(page, 1)
    await page.waitForTimeout(400)
    await settled(page)
  },
  undo: putLogBack,
})

const questionsResult = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Questões › resultado',
  theme,
  hash: '/questions',
  wait: 2500,
  description: `O resultado de uma prática de Redes: 7 de 9 certas, os acertos por tema e “As que você errou”, cada uma com a resposta certa e a explicação, e “Refazer as que errei”${suffix}.`,
  run: async (page, demo) => {
    await keepLog(demo)
    await startRedes(page)
    for (let at = 0; at < REDES_KEYS.length; at++) {
      await answerRedes(page, at)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(250)
    }
    await page.getByRole('heading', { level: 1, name: 'Resultado' }).waitFor()
    await page.waitForTimeout(800)
    await settled(page)
  },
  undo: putLogBack,
})

const lists: Shot[] = [
  courseCardMenu('light', 'cursos-lista-menu--light.png'),
  courseCardMenu('dark', 'cursos-lista-menu--dark.png', ', no tema escuro Grafite'),
  appAreas,
  questionsBank('light', 'questoes--light.png'),
  questionsBank('dark', 'questoes--dark.png', ', no tema escuro Grafite'),
  questionsPractice('light', 'questoes-pratica--light.png'),
  questionsPractice('dark', 'questoes-pratica--dark.png', ', no tema escuro Grafite'),
  questionsResult('light', 'questoes-resultado--light.png'),
  questionsResult('dark', 'questoes-resultado--dark.png', ', no tema escuro Grafite'),
]

const darkMore: Shot[] = [
  ...[
    'curso-ler--light.png',
    'estudar-agora--light.png',
    'revisao-verso--light.png',
    'cursos-lista--light.png',
    'roadmaps-lista--light.png',
    'tarefas--light.png',
    'paleta--light.png',
    'diagrama--light.png',
    'curso-escrever--light.png',
  ].map((file) => {
    const shot = full.find((item) => item.file === file)!
    return {
      ...shot,
      file: file.replace('--light', '--dark'),
      theme: 'dark',
      description: `${shot.description.replace(/\.$/u, '')}, no tema escuro Grafite.`,
    }
  }),
  ...[...crops, ...tiles, more.find((item) => item.file === 'recorte-curso-escrever--light.png')!].map((shot) => ({
    ...shot,
    file: shot.file.replace('--light', '--dark'),
    theme: 'dark',
    description: `${shot.description.replace(/\.$/u, '')}, no tema escuro Grafite.`,
  })),
  healthFindings('light', 'saude-achados--light.png'),
  healthFindings('dark', 'saude-achados--dark.png', ', no tema escuro Grafite'),
]

/**
 * Last: each writes an attempt to the log, which every later capture would count (the dark one
 * sees the light one's attempt, which this screen does not show).
 */
const lessonAfterMistake = (theme: string, file: string, suffix = ''): Shot => ({
  file,
  screen: 'Problemas › lição depois de errar',
  theme,
  hash: '/problems/contar-degraus',
  wait: 2500,
  description: `Depois de uma tentativa que falhou, “O que você errou?”: a lição vira um cartão de revisão no próprio problema${suffix}.`,
  run: async (page) => {
    await runTests(page)
    await page.getByRole('button', { name: /Concluir tentativa|^Concluir$/u }).first().click()
    await page.getByRole('button', { name: 'Registrar tentativa' }).click()
    const lesson = page.getByRole('dialog').filter({ hasText: 'O que você errou?' })
    await lesson.waitFor()
    await lesson
      .getByLabel('A lição')
      .fill(
        'Conferir o menor caso antes de tudo: com n = 0 existe uma maneira (não subir nada), e a recursão devolvia 0.',
      )
    await page.waitForTimeout(700)
  },
})
const writing: Shot[] = [
  lessonAfterMistake('light', 'problema-licao--light.png'),
  lessonAfterMistake('dark', 'problema-licao--dark.png', ', no tema escuro Grafite'),
]

const narrow = { width: 390, height: 844 }
const phone: Shot[] = [
  {
    file: 'celular-inicio--light.png',
    screen: 'Início (tela estreita)',
    theme: 'light',
    hash: '/',
    viewport: narrow,
    description: 'Início numa tela estreita de 390 px, com o layout de telefone do app web.',
  },
  {
    file: 'celular-nota--light.png',
    screen: 'Notas (tela estreita)',
    theme: 'light',
    hash: NOTE,
    viewport: narrow,
    description: 'Nota aberta numa tela estreita de 390 px.',
  },
  {
    file: 'celular-revisao--light.png',
    screen: 'Revisão (tela estreita)',
    theme: 'light',
    hash: '/review?comecar',
    viewport: narrow,
    wait: 2500,
    description: 'Revisão de um cartão numa tela estreita de 390 px.',
    run: toFirstCard,
  },
]

export const SHOTS: Shot[] = [
  ...full,
  ...themed,
  ...dark,
  ...crops,
  ...phone,
  ...more,
  ...tiles,
  ...courseMarks,
  ...lists,
  ...darkMore,
  ...writing,
]
export { THEME_NAMES, runTests, focusRunning }
