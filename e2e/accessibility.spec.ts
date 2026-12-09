import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { axeSource } from './app/axe'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'
import { settled } from './app/settled'

// The rules a tool can decide (names, roles, contrast, labels, landmarks), checked by axe on the
// screens added since the first release: in the light and dark themes the system picks, and in
// one more light and one more dark theme chosen in Configurações, four of the cozy ones and a
// created theme (A11Y_THEMES=all runs every built-in theme). Every token pair of every built-in
// theme is also checked by src/ui/themes.test.ts, and of any created one by src/ui/palette.test.ts.
// Keyboard walks and what only a person can judge are not here.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const files: Record<string, string> = {
  'questions/Redes.md': [
    '# Redes',
    '',
    '```quiz',
    'id: q-a11y-1',
    'question: Qual camada do modelo OSI roteia pacotes?',
    'options: [Enlace, Rede, Transporte]',
    'answer: 1',
    'explanation: O roteamento é da camada de **rede**.',
    '```',
    '',
    '```quiz',
    'id: q-a11y-2',
    'question: O TCP garante a entrega dos segmentos.',
    'options: [Certo, Errado]',
    'answer: 0',
    '```',
    '',
  ].join('\n'),
  'notes/Grafos.md':
    '---\nid: n-grafos\n---\nVértices e arestas.\n\n```card\nid: c-1\nfront: O que é um **grafo**?\nback: Vértices ligados por arestas.\n```\n',
  'problems/Ilhas/problem.md':
    '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar ilhas.\n',
  'problems/Ilhas/tests.json': JSON.stringify({
    v: 1,
    entry: 'ilhas',
    cases: [{ id: 'c1', args: [[1]], expected: 1 }],
  }),
  'courses/grafos/course.md':
    '---\ntype: course\nid: c-grafos\ntitle: "Grafos"\nlevel: "iniciante"\nlanguage: pt\norigin: { by: generated, at: "2026-12-01" }\n---\nUm curso curto.\n\n## Fundamentos\n\n- [[01-introducao|Introdução]]\n',
  'courses/grafos/01-introducao.md': [
    '---',
    'type: lesson',
    'id: l-intro',
    'course: c-grafos',
    'title: "Introdução"',
    '---',
    'Um grafo tem vértices e arestas.',
    '',
    '```quiz',
    'id: q-1',
    'question: Do que um grafo é feito? Veja [[Grafos]].',
    'options: ["Só de vértices", "Vértices e *arestas*"]',
    'answer: 1',
    '```',
    '',
    '```exercise',
    'id: e-1',
    'prompt: Devolva o número de arestas.',
    'lang: js',
    'entry: arestas',
    'starter: "function arestas(adj) {\\n  return 0\\n}\\n"',
    'cases: [{ args: [[[1], [0]]], expected: 1 }]',
    '```',
    '',
    '```card',
    'id: c-2',
    'front: O que é uma aresta?',
    'back: Uma ligação entre dois vértices.',
    '```',
    '',
  ].join('\n'),
  'reading/Grafos para iniciantes.md':
    '---\ntype: reading\nid: 01JQ00000000000000000000R1\ntitle: "Grafos para iniciantes"\nurl: "https://example.org/grafos"\nkind: artigo\nstatus: lendo\nadded: 2026-12-01\n---\n',
  'reading/Palestra.md':
    '---\ntype: reading\ntitle: "Palestra"\nurl: "javascript:alert(1)"\nkind: video\nstatus: quero\n---\nVeja [[Nota que falta]].\n',
  'tracks/Grafos do zero.md':
    '---\ntype: track\nid: t-grafos\ntitle: Grafos do zero\ncategory: Estruturas\n---\n- [[Grafos]]\n- [[Ilhas]]\n',
  // Enough courses and roadmaps for the lists' tools (search, filter, order) and "Continuar".
  'courses/redes/course.md':
    '---\ntype: course\nid: c-redes\ntitle: "Redes"\ncategory: "Computação"\n---\n## Base\n\n- [[01-camadas|Camadas]]\n- [[02-tcp|TCP]]\n',
  'courses/redes/01-camadas.md':
    '---\ntype: lesson\nid: l-camadas\ncourse: c-redes\ntitle: "Camadas"\n---\nAs camadas de uma rede.\n',
  'courses/redes/02-tcp.md':
    '---\ntype: lesson\nid: l-tcp\ncourse: c-redes\ntitle: "TCP"\n---\nO TCP entrega em ordem.\n',
  'courses/sql/course.md':
    '---\ntype: course\nid: c-sql\ntitle: "SQL"\ncategory: "Computação"\n---\n- [[01-select|SELECT]]\n',
  'courses/sql/01-select.md':
    '---\ntype: lesson\nid: l-select\ncourse: c-sql\ntitle: "SELECT"\n---\nConsultas.\n',
  'courses/teoria/course.md':
    '---\ntype: course\nid: c-teoria\ntitle: "Teoria"\n---\nAinda sem aulas.\n',
  'tracks/Backend.md':
    '---\ntype: track\nid: t-backend\ntitle: Backend\n---\nDo endpoint ao deploy.\n\n## Web\n\n- HTTP\n- Rotas\n\n## Dados\n\n- SQL\n\n```roadmap\nversion 1\n```\n',
  'tracks/Linux.md':
    '---\ntype: track\nid: t-linux\ntitle: Linux\n---\n## Terminal\n\n- Arquivos\n\n```roadmap\nversion 1\n```\n',
  'tracks/Redes.md':
    '---\ntype: track\nid: t-redes\ntitle: Redes\ncategory: Estruturas\n---\n## Camadas\n\n- TCP\n\n```roadmap\nversion 1\n```\n',
  '.studydom/log/web-aaaaaaaaaaaa/2026-12-02T10-00.jsonl': [
    JSON.stringify({
      v: 1,
      id: '01JC00000000000000000000A1',
      at: '2026-12-02T10:00:00.000Z',
      device: 'web-aaaaaaaaaaaa',
      type: 'lesson-done',
      lesson: 'l-camadas',
      course: 'c-redes',
    }),
    JSON.stringify({
      v: 1,
      id: '01JC00000000000000000000A2',
      at: '2026-12-02T10:05:00.000Z',
      device: 'web-aaaaaaaaaaaa',
      type: 'roadmap-node',
      track: 't-backend',
      node: 'http',
      status: 'done',
    }),
    '',
  ].join('\n'),
  '.studydom/log/web-aaaaaaaaaaaa/2026-12-01T10-00.jsonl': `${JSON.stringify({
    v: 1,
    id: '01JC00000000000000000000F1',
    at: '2026-12-01T10:30:00.000Z',
    device: 'web-aaaaaaaaaaaa',
    type: 'focus',
    startedAt: '2026-12-01T10:00:00.000Z',
    durationMs: 30 * 60_000,
  })}\n`,
  // The profile's banner, an SVG (shown only through an <img>).
  '.studydom/banner.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400" viewBox="0 0 1600 400"><rect width="1600" height="400" fill="#e9a77f"/><circle cx="1100" cy="180" r="80" fill="#fff3dc"/></svg>',
  'flashcards/Programação/Python/Básico/deck.md':
    '---\ntype: deck\nid: d-basico\ntitle: "Python básico"\ncolor: blue\n---\n```card\nid: c-py-1\nfront: Como criar uma **lista** vazia?\nback: "`[]`"\n```\n',
}

/**
 * Makes the profile's next reading a silent baseline. The files below are written behind the app's
 * back after the profile watcher has recorded the empty vault, so on reload it rightly announces
 * the badge they earn ("Conquista: Primeiros passos") in the status line, some time after the
 * screen appears: axe then measured the message mid fade-in (2.5 to 3.6 to 1 against 4.5), a
 * different value each attempt. Waits (bounded) for the watcher's record of the empty vault, then
 * forgets it in the device store (idb-keyval: database 'study-dom-local', store 'values').
 */
async function forgetProfileBaseline(page: Page): Promise<void> {
  const forgotten = await page.evaluate(async () => {
    const request = (open: IDBOpenDBRequest) =>
      new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => {
          resolve(open.result)
        }
        open.onerror = () => {
          reject(open.error ?? new Error('cannot open the device store'))
        }
      })
    const keys = async (): Promise<string[]> => {
      const db = await request(indexedDB.open('study-dom-local'))
      try {
        if (!db.objectStoreNames.contains('values')) return []
        const all = db.transaction('values').objectStore('values').getAllKeys()
        return await new Promise<string[]>((resolve) => {
          all.onsuccess = () => {
            resolve(all.result.map(String).filter((key) => key.startsWith('profile-seen:')))
          }
          all.onerror = () => {
            resolve([])
          }
        })
      } finally {
        db.close()
      }
    }
    const limit = performance.now() + 10_000
    let found = await keys()
    while (found.length === 0 && performance.now() < limit) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      found = await keys()
    }
    if (found.length === 0) return false
    const db = await request(indexedDB.open('study-dom-local'))
    try {
      const transaction = db.transaction('values', 'readwrite')
      for (const key of found) transaction.objectStore('values').delete(key)
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => {
          resolve()
        }
        transaction.onerror = () => {
          reject(transaction.error ?? new Error('cannot forget the profile baseline'))
        }
      })
    } finally {
      db.close()
    }
    return true
  })
  if (!forgotten) throw new Error('The profile never recorded what it saw in the new vault (10 s)')
}

async function setUp(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await writeVaultFile(
    page,
    '.studydom/settings.json',
    JSON.stringify({ themes: { items: [CREATED] } }),
  )
  await forgetProfileBaseline(page)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

/** The axe violations of the page as it is, as short lines: rule, then each offending element. */
async function violations(page: Page): Promise<string[]> {
  // Colours are measured once screens, panes and dialogs have finished fading in.
  await settled(page)
  const results = await new AxeBuilder({ page, axeSource })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // Excalidraw and CodeMirror draw their own widgets; what they do is theirs to fix.
    .exclude('.excalidraw')
    .analyze()
  return results.violations.flatMap((violation) =>
    violation.nodes.map((node) =>
      `${violation.id}: ${node.target.join(' ')} ${node.any[0]?.message ?? ''}`.trim(),
    ),
  )
}

const lessonText = (page: Page) => page.getByRole('document', { name: 'Texto da aula Introdução' })

/** Selects `needle` in the lesson's text, as a pointer leaves a selection. */
async function selectInLesson(page: Page, needle: string): Promise<void> {
  await page.evaluate((wanted) => {
    const prose = document.querySelector('.crs-read-body .note-prose')
    if (prose === null) throw new Error('no lesson text')
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(wanted) ?? -1
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + wanted.length)
      document.getSelection()?.removeAllRanges()
      document.getSelection()?.addRange(range)
      return
    }
    throw new Error(`"${wanted}" not in the text`)
  }, needle)
}

/** Closes a guide with something filled in: it asks, and the draft is thrown away. */
async function discardGuide(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await page
    .getByRole('alertdialog', { name: 'Fechar o guia?' })
    .getByRole('button', { name: 'Descartar' })
    .click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

const screens: {
  name: string
  open: (page: Page) => Promise<void>
  /** How to leave it; Escape when absent. */
  close?: (page: Page) => Promise<void>
}[] = [
  {
    name: 'Início com a linha de retenção',
    open: async (page) => {
      await go(page, '#/')
      await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    },
  },
  {
    name: 'Organizar Início',
    open: async (page) => {
      await go(page, '#/')
      await page.getByRole('button', { name: 'Organizar Início' }).click()
      const panel = page.getByRole('region', { name: 'Organizar Início' })
      await expect(panel.getByRole('switch', { name: 'Para hoje' })).toBeVisible()
    },
  },
  {
    name: 'Fechar o dia',
    open: async (page) => {
      await go(page, '#/')
      await page
        .getByRole('region', { name: 'Fechar o dia' })
        .getByRole('button', { name: 'Fechar o dia' })
        .click()
      const dialog = page.getByRole('dialog', { name: 'Fechar o dia' })
      await expect(dialog.getByRole('textbox', { name: 'Como foi?' })).toBeFocused()
      await expect(dialog.getByRole('button', { name: 'Fechar o dia', exact: true })).toBeEnabled()
    },
  },
  {
    name: 'Leituras aberta numa leitura',
    open: async (page) => {
      await go(page, '#/leituras/reading/Palestra.md')
      await expect(page.getByRole('link', { name: 'Palestra', exact: true })).toBeFocused()
    },
  },
  {
    name: 'Leituras e o formulário de uma nova',
    open: async (page) => {
      await go(page, '#/leituras')
      await expect(page.getByRole('heading', { level: 1, name: 'Leituras' })).toBeVisible()
      await expect(page.getByText('Link ignorado: não é http nem https')).toBeVisible()
      await page.getByRole('button', { name: 'Nova leitura' }).click()
      const dialog = page.getByRole('dialog', { name: 'Nova leitura' })
      await dialog.getByRole('button', { name: 'Criar leitura' }).click()
      await expect(dialog.getByText('Escreva um título.')).toBeVisible()
    },
  },
  {
    name: 'Saúde dos dados',
    open: async (page) => {
      await go(page, '#/saude')
      await expect(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' })).toBeVisible()
      await expect(page.getByRole('button', { name: /^Criar a nota/ })).toBeVisible()
    },
  },
  {
    name: 'Problemas',
    open: async (page) => {
      await go(page, '#/problems')
      await expect(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()
      await expect(page.getByText('Ilhas').first()).toBeVisible()
    },
  },
  {
    name: 'Questões com o painel da prática',
    open: async (page) => {
      await go(page, '#/questions')
      await expect(page.getByRole('heading', { level: 1, name: 'Questões' })).toBeVisible()
      await page.getByRole('checkbox', { name: 'Escolher Redes', exact: true }).check()
      await expect(page.getByRole('complementary', { name: 'Montar a prática' })).toBeVisible()
    },
  },
  {
    name: 'Questões numa prática, com a resposta',
    open: async (page) => {
      await go(page, '#/questions')
      await page.getByRole('checkbox', { name: 'Escolher Redes', exact: true }).check()
      await page.getByRole('button', { name: 'Começar (2 questões)' }).click()
      await expect(page.getByText('Qual camada do modelo OSI roteia pacotes?')).toBeVisible()
      await page.keyboard.press('a')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('button', { name: 'Próxima' })).toBeFocused()
    },
  },
  {
    name: 'Questões, o resultado de uma prática',
    open: async (page) => {
      await page.getByRole('button', { name: 'Próxima' }).click()
      await page.keyboard.press('1')
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: 'Ver resultado' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Resultado' })).toBeVisible()
    },
    close: async (page) => {
      await page.getByRole('button', { name: 'Voltar às questões' }).click()
    },
  },
  {
    name: 'um tema de questões e a nova questão',
    open: async (page) => {
      await go(page, '#/questions/tema/questions/Redes.md')
      await expect(page.getByRole('heading', { level: 1, name: 'Redes' })).toBeVisible()
      await page.getByRole('button', { name: 'Mais ações de Redes' }).click()
      await page.getByRole('menuitem', { name: 'Nova questão' }).click()
      const dialog = page.getByRole('dialog', { name: 'Nova questão' })
      await dialog.getByRole('button', { name: 'Gravar questão' }).click()
      await expect(dialog.getByText('Escreva o enunciado (até 4.000 caracteres).')).toBeVisible()
    },
  },
  {
    name: 'área de trabalho de um problema',
    open: async (page) => {
      await go(page, '#/problems/Ilhas')
      await expect(page.locator('.prob-ws').first()).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Ilhas' }).first()).toBeVisible()
      // The statement opens by itself in a pane beside the workspace, a moment later.
      await expect(page.getByRole('region', { name: /^Painel \d de 2:/ })).toHaveCount(2)
    },
  },
  {
    name: 'Cursos',
    open: async (page) => {
      await go(page, '#/courses')
      await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeVisible()
      await expect(page.getByText('Grafos').first()).toBeVisible()
      // "Continuar de onde parei" and the tools over the cards are measured too.
      await expect(page.getByRole('region', { name: 'Continuar de onde parei' })).toContainText(
        'Redes',
      )
      await expect(page.getByRole('group', { name: 'Organizar os cursos' })).toBeVisible()
    },
  },
  {
    name: 'a apresentação de um curso, com os tópicos ao lado',
    open: async (page) => {
      await go(page, '#/courses/grafos')
      await expect(page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()
      // Beside the text, or (in a pane beside another) a drawer behind its button.
      await expect(
        page
          .getByRole('navigation', { name: 'Tópicos do curso' })
          .or(page.getByRole('button', { name: 'Tópicos', exact: true })),
      ).toBeVisible()
    },
  },
  {
    name: 'uma aula com atividades, na tela do curso',
    open: async (page) => {
      // The lesson's old note address leads to its course's screen.
      await go(page, '#/notes/courses/grafos/01-introducao.md')
      await expect(page).toHaveURL(/#\/courses\/grafos\/01-introducao$/)
      await expect(
        page
          .getByRole('navigation', { name: 'Tópicos do curso' })
          .or(page.getByRole('button', { name: 'Tópicos', exact: true })),
      ).toBeVisible()
      // The rendered quiz, not the block's source: the editor keeps the source in the page
      // (clipped from sight), and it matches the same words before the quiz has loaded.
      await expect(
        page.locator('.crs-act[data-kind="quiz"]').getByText('Do que um grafo é feito?'),
      ).toBeVisible({ timeout: 15_000 })
      await expect(page.locator('[data-kind="exercise"]')).toBeVisible()
    },
  },
  {
    name: 'uma aula com um trecho selecionado e o marca-texto aberto',
    open: async (page) => {
      await go(page, '#/courses/grafos/01-introducao')
      await expect(lessonText(page)).toContainText('vértices e arestas')
      await selectInLesson(page, 'vértices e arestas')
      await expect(page.getByRole('toolbar', { name: 'Marca-texto' })).toBeVisible()
    },
    close: async (page) => {
      await page.evaluate(() => {
        document.getSelection()?.removeAllRanges()
      })
      await expect(page.getByRole('toolbar', { name: 'Marca-texto' })).toHaveCount(0)
    },
  },
  {
    name: 'uma aula com uma marca comentada e o balão do comentário aberto',
    open: async (page) => {
      await go(page, '#/courses/grafos/01-introducao')
      await expect(lessonText(page)).toContainText('vértices e arestas')
      const mark = lessonText(page).locator('mark.rm-mark')
      if ((await mark.count()) === 0) {
        await selectInLesson(page, 'vértices e arestas')
        await page.getByRole('button', { name: 'Comentar' }).click()
        await page.getByRole('textbox', { name: 'Comentário' }).fill('Rever antes da prova.')
        await page.getByRole('button', { name: 'Salvar' }).click()
        await expect(mark.first()).toBeVisible()
      }
      await mark.first().hover()
      await expect(page.getByRole('tooltip')).toHaveText('Rever antes da prova.')
    },
  },
  {
    name: 'o curso com as notas ao lado, a árvore na borda de fora',
    open: async (page) => {
      await go(page, '#/courses/grafos/01-introducao')
      await page.mouse.move(0, 0)
      // The problem's statement, left open in a pane beside, already makes this course and a
      // note a pair: the button is pressed then.
      const button = page.getByRole('button', { name: 'Notas ao lado' })
      if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.app-beside')).toBeVisible()
    },
    // Left as it is: the screens after this one were measured with that pane beside.
    close: () => Promise.resolve(),
  },
  {
    name: 'uma aula no modo Escrever, com o painel da aula e a barra de formatação',
    open: async (page) => {
      await go(page, '#/courses/grafos/01-introducao?escrever')
      await expect(page.getByRole('textbox', { name: 'Título da aula' })).toHaveValue('Introdução')
      await expect(page.getByRole('toolbar', { name: 'Formatação do texto' })).toBeVisible()
      await expect(
        page
          .getByRole('navigation', { name: 'Estrutura do curso' })
          .or(page.getByRole('button', { name: 'Tópicos', exact: true })),
      ).toBeVisible()
      await expect(
        page.locator('.crs-act[data-kind="quiz"]').getByText('Do que um grafo é feito?'),
      ).toBeVisible({ timeout: 15_000 })
    },
  },
  {
    name: 'Revisão e a sessão',
    open: async (page) => {
      await go(page, '#/review')
      await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
      await page.getByRole('button', { name: 'Começar revisão' }).click()
      await expect(page.getByRole('region', { name: 'Sessão de revisão' })).toBeVisible()
      await page.keyboard.press(' ')
      await expect(page.getByRole('button', { name: /Bom volta em/ })).toBeVisible()
    },
  },
  {
    name: 'o timer de foco',
    open: async (page) => {
      await go(page, '#/')
      await page.getByRole('button', { name: 'Foco: iniciar uma sessão' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  {
    name: 'Roadmaps, com o que continuar e as ferramentas da lista',
    open: async (page) => {
      await go(page, '#/tracks')
      await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
      await expect(page.getByRole('region', { name: 'Continuar de onde parei' })).toContainText(
        'Backend',
      )
      await expect(page.getByRole('group', { name: 'Organizar os roadmaps' })).toBeVisible()
    },
  },
  {
    name: 'Roadmaps e um roadmap com o painel de um bloco',
    open: async (page) => {
      await go(page, '#/tracks')
      await expect(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
      await page
        .locator('.rml-card')
        .filter({ hasText: 'Grafos do zero' })
        .getByRole('link')
        .click()
      const map = page.getByRole('tree', { name: 'Mapa do roadmap Grafos do zero' })
      await expect(map.getByRole('treeitem')).toHaveCount(2)
      await map.getByRole('treeitem', { name: /^Bloco: Ilhas/ }).click()
      await expect(page.getByRole('complementary', { name: 'Ilhas' })).toBeVisible()
    },
  },
  {
    name: 'um roadmap no modo de edição, com um bloco escolhido',
    open: async (page) => {
      await go(page, '#/tracks')
      await page
        .locator('.rml-card')
        .filter({ hasText: 'Grafos do zero' })
        .getByRole('link')
        .click()
      await page.getByRole('button', { name: 'Editar', exact: true }).click()
      const map = page.getByRole('tree', { name: 'Mapa do roadmap Grafos do zero' })
      await map.getByRole('treeitem', { name: /^Bloco: Grafos/ }).click()
      await expect(page.getByRole('complementary', { name: 'Grafos' })).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Nome', exact: true })).toBeVisible()
    },
    close: async (page) => {
      await page.getByRole('button', { name: 'Concluir' }).click()
      await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible()
    },
  },
  {
    name: 'o guia de novo curso, nos módulos e aulas',
    open: async (page) => {
      await go(page, '#/courses')
      await page.getByRole('button', { name: 'Novo curso' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Novo curso' })
      await dialog.getByRole('radio', { name: /Escrever eu mesmo/ }).check()
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('textbox', { name: 'Nome do curso' }).fill('Grafos')
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('button', { name: 'Adicionar aula' }).click()
      // Going on with a lesson without a name: the error beside it and announced.
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await expect(dialog.getByRole('alert')).not.toBeEmpty()
    },
    close: discardGuide,
  },
  {
    name: 'o guia de novo problema, nos casos de teste',
    open: async (page) => {
      await go(page, '#/problems')
      await page.getByRole('button', { name: 'Novo problema' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Novo problema' })
      await dialog.getByRole('textbox', { name: 'Título' }).fill('Dobro')
      for (let step = 0; step < 3; step++) {
        await dialog.getByRole('button', { name: 'Continuar' }).click()
      }
      await dialog.getByRole('textbox', { name: 'Argumentos do caso 1' }).fill('21')
      await dialog.getByRole('textbox', { name: 'Resultado esperado do caso 1' }).fill("'x'")
      await expect(dialog.getByText(/aspas duplas/).first()).toBeVisible()
    },
    close: discardGuide,
  },
  {
    name: 'o guia de novo roadmap, nos modelos',
    open: async (page) => {
      await go(page, '#/tracks')
      await page.getByRole('button', { name: 'Novo', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Roadmap', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Novo roadmap' })
      await dialog.getByRole('radio', { name: /A partir de um modelo/ }).check()
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('radio', { name: /Python do zero/ }).check()
      await expect(dialog.getByRole('radiogroup', { name: 'Modelos' })).toBeVisible()
    },
    close: discardGuide,
  },
  {
    name: 'o guia de novo roadmap, colando a resposta',
    open: async (page) => {
      await go(page, '#/tracks')
      await page.getByRole('button', { name: 'Novo', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Roadmap', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Novo roadmap' })
      await dialog.getByRole('radio', { name: /Gerar com IA/ }).check()
      await dialog.getByRole('button', { name: 'Continuar' }).click()
      await dialog.getByRole('textbox', { name: 'Tema' }).fill('Docker')
      await dialog.getByRole('button', { name: 'Montar o pedido' }).click()
      await dialog.getByRole('button', { name: 'Já tenho a resposta' }).click()
      await dialog
        .getByRole('textbox', { name: 'Resposta' })
        .fill(
          [
            'Aqui está:',
            '- Base',
            '  - Imagens [x](ftp://a)',
            '- Compose',
            '  - Serviços',
            'Fim.',
          ].join('\n'),
        )
      await dialog.getByText(/O que ficou de fora/).click()
      await expect(dialog.getByText(/Entendi 2 blocos principais/)).toBeVisible()
    },
    close: discardGuide,
  },
  {
    name: 'Flashcards, um pacote e a sessão com timer',
    open: async (page) => {
      await go(page, '#/flashcards')
      await expect(page.getByRole('heading', { level: 1, name: 'Flashcards' })).toBeVisible()
      await page.getByRole('link', { name: /^Python básico/ }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Python básico' })).toBeVisible()
      await page.getByRole('radio', { name: '10 s' }).click()
      await page.getByRole('button', { name: 'Estudar' }).click()
      await expect(page.getByRole('region', { name: 'Sessão de estudo' })).toBeVisible()
      await expect(page.getByRole('timer')).toBeVisible()
      await page.keyboard.press(' ')
      await expect(page.getByRole('button', { name: /Acertei/ })).toBeVisible()
    },
  },
  {
    name: 'Perfil, com a dica de um dia da grade e como ganhar pontos',
    open: async (page) => {
      await go(page, '#/perfil')
      await expect(page.getByRole('heading', { level: 1, name: 'Perfil' })).toBeVisible()
      await page.locator('.pf-cell[data-today]').focus()
      await expect(page.locator('.pf-grid-tip')).toBeVisible()
      await expect(page.getByRole('region', { name: 'Como ganhar pontos' })).toContainText(
        'Revisar um cartão ou problema',
      )
    },
  },
  {
    name: 'Editar perfil',
    open: async (page) => {
      await go(page, '#/perfil')
      await page.getByRole('button', { name: 'Editar perfil' }).click()
      await expect(page.getByRole('dialog', { name: 'Editar perfil' })).toBeVisible()
    },
  },
  {
    name: 'Banner do perfil, com o ajuste do ponto de foco',
    open: async (page) => {
      await go(page, '#/perfil')
      await page.getByRole('button', { name: 'Ajustar banner' }).click()
      const dialog = page.getByRole('dialog', { name: 'Banner do perfil' })
      await expect(dialog.getByRole('slider', { name: 'Ponto de foco do banner' })).toBeVisible()
      await expect(dialog.locator('.pf-banner-preview img').first()).toBeVisible()
    },
  },
  {
    // A problem's statement opens in the pane beside its workspace.
    name: 'painéis lado a lado',
    open: async (page) => {
      await go(page, '#/problems/Ilhas')
      await expect(page.getByRole('region', { name: /^Painel \d de 2:/ })).toHaveCount(2)
      // The statement is named by its title, also when it opened before the titles were known.
      await expect(page.getByRole('region', { name: 'Painel 2 de 2: Ilhas' })).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Texto da nota Ilhas' })).toBeVisible()
    },
  },
  {
    name: 'Configurações › Acessibilidade',
    open: async (page) => {
      await go(page, '#/configuracoes/acessibilidade')
      await expect(page.getByRole('heading', { level: 1, name: 'Acessibilidade' })).toBeVisible()
      await expect(
        page.getByRole('switch', { name: 'Mostrar o botão Atenção na barra superior' }),
      ).toBeVisible()
    },
  },
  {
    // Last: the mode changes the layout, and turning it off puts the layout back.
    name: 'o modo Atenção ligado, numa nota, com o passo e o seletor de passos',
    open: async (page) => {
      await go(page, '#/configuracoes/acessibilidade')
      const shown = page.getByRole('switch', { name: 'Mostrar o botão Atenção na barra superior' })
      if ((await shown.getAttribute('aria-checked')) !== 'true') await shown.click()
      await go(page, '#/notes/notes/Grafos.md')
      const button = page.getByRole('button', { name: 'Atenção', exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      const row = page.getByRole('region', { name: 'Próximo passo' })
      await row.getByRole('button', { name: 'Escolher o passo' }).click()
      await page.keyboard.type('Rever a definição de grafo')
      await page.keyboard.press('Enter')
      await expect(row).toContainText('Rever a definição de grafo')
      await row.getByRole('button', { name: 'Quebrar em passos' }).click()
      await expect(page.getByRole('dialog', { name: 'Quebrar em passos' })).toBeVisible()
    },
    close: async (page) => {
      await page.keyboard.press('Escape')
      const button = page.getByRole('button', { name: 'Atenção', exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'false')
    },
  },
]

/** A created theme, as another device would have written it in the vault's settings. */
const CREATED = {
  id: '01JFA11Y00000000000000000T',
  name: 'Chá da tarde',
  scheme: 'light',
  paper: '#fff6f7',
  accent: '#b33552',
  fonts: { interface: 'nunito', titles: 'caveat', text: 'newsreader' },
}

const chosen: { id: string; name: string }[] = [
  { id: 'aurora', name: 'Aurora' },
  { id: 'ardosia', name: 'Ardósia' },
  { id: 'madrugada', name: 'Madrugada' },
  // The cozy themes, and one created theme (its colours derived by the app).
  { id: 'matcha', name: 'Matcha' },
  { id: 'sakura', name: 'Sakura' },
  { id: 'lavanda-noturna', name: 'Lavanda noturna' },
  { id: 'cafe', name: 'Café com leite' },
  { id: `custom-${CREATED.id}`, name: CREATED.name },
  ...(process.env['A11Y_THEMES'] === 'all'
    ? [
        { id: 'geada', name: 'Geada' },
        { id: 'cerrado', name: 'Cerrado' },
        { id: 'matcha-noturno', name: 'Matcha noturno' },
        { id: 'sakura-noturna', name: 'Sakura noturna' },
        { id: 'lavanda', name: 'Lavanda' },
      ]
    : []),
]

async function checkScreens(page: Page): Promise<string[]> {
  const found: string[] = []
  for (const screen of screens) {
    await screen.open(page)
    found.push(...(await violations(page)).map((line) => `${screen.name} — ${line}`))
    if (screen.close === undefined) await page.keyboard.press('Escape')
    else await screen.close(page)
  }
  return found
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility checks, ${scheme} theme`, () => {
    test('the screens added since the first release have no violations a tool can find', async ({
      app,
    }) => {
      test.setTimeout(120_000)
      await app.page.emulateMedia({ colorScheme: scheme })
      const page = await setUp(app)
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
      expect(await checkScreens(page)).toEqual([])
    })
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility checks, menu bar, ${scheme} theme`, () => {
    test('the menu bar with a menu and a submenu open has no violations a tool can find', async ({
      app,
    }) => {
      await app.page.emulateMedia({ colorScheme: scheme })
      const page = await setUp(app)
      await go(page, '#/configuracoes/aparencia')
      await page
        .getByRole('radiogroup', { name: 'Navegação' })
        .getByRole('radio', { name: /^Barra de menus/ })
        .click()
      const found = (await violations(page)).map((line) => `Aparência — ${line}`)
      await go(page, '#/courses')
      await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeVisible()
      const bar = page.getByRole('menubar', { name: 'Áreas' })
      await bar.getByRole('menuitem', { name: 'Cursos' }).focus()
      await page.keyboard.press('ArrowDown')
      // While the courses are still being read the menu says so, and Right there goes on to the
      // next menu; a person presses Right on the course they see.
      await expect(page.getByRole('menu').getByRole('menuitem', { name: /^Grafos/ })).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(page.getByRole('menu')).toHaveCount(2)
      await expect(page.getByRole('menuitem', { name: 'Introdução' }).first()).toBeVisible()
      found.push(...(await violations(page)).map((line) => `barra de menus — ${line}`))
      expect(found).toEqual([])
    })
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility checks, Leitura e visão, ${scheme} theme`, () => {
    test('the part at 150% with contrast mode, and the list of shortcuts, have no violations a tool can find', async ({
      app,
    }) => {
      await app.page.emulateMedia({ colorScheme: scheme })
      const page = await setUp(app)
      await go(page, '#/configuracoes/acessibilidade')
      const size = page.locator('.reading-size-value')
      await expect(size).toHaveText('100%')
      for (const percent of [110, 120, 130, 140, 150]) {
        await page.getByRole('button', { name: 'Maior' }).click()
        await expect(size).toHaveText(`${String(percent)}%`)
      }
      await page.getByRole('switch', { name: 'Contraste reforçado' }).click()
      await expect(page.locator('html')).toHaveAttribute('data-contrast', 'more')
      const found = (await violations(page)).map((line) => `Leitura e visão — ${line}`)
      await page.getByRole('button', { name: 'Ver atalhos' }).click()
      await expect(page.getByRole('dialog', { name: 'Atalhos de teclado' })).toBeVisible()
      found.push(...(await violations(page)).map((line) => `Atalhos de teclado — ${line}`))
      expect(found).toEqual([])
    })
  })
}

for (const theme of chosen) {
  test.describe(`accessibility checks, theme ${theme.name}`, () => {
    test('the theme picker and the screens have no violations a tool can find', async ({ app }) => {
      test.setTimeout(150_000)
      const page = await setUp(app)
      await go(page, '#/configuracoes/aparencia')
      const option = page
        .getByRole('radiogroup', { name: 'Tema', exact: true })
        .getByRole('radio', { name: theme.name, exact: true })
      await option.click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.id)
      await expect(option).toBeChecked()
      const found = (await violations(page)).map((line) => `Aparência — ${line}`)
      found.push(...(await checkScreens(page)))
      expect(found).toEqual([])
    })
  })
}
