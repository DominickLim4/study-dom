import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { getCommands } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// The commands of Questões in the palette, as they have always been: the same ids, titles, groups
// and words, one after the other, wherever the area's code lives.

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
  location.hash = '#/'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

async function mount(): Promise<void> {
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  const theme = createThemeController(
    {
      local: platform.local,
      systemQuery: {
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
      apply: applyThemeToDocument,
    },
    DEFAULT_THEME_SETTING,
  )
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App
      platform={platform}
      session={session}
      theme={theme}
      sidebar={createSidebarState(platform.local, false)}
      apple={false}
    />,
  )
  await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
}

describe('the commands of Questões', () => {
  it('keep their ids, titles, groups and words, one after the other', async () => {
    await mount()
    const all = getCommands()
    const first = all.findIndex((command) => command.id === 'nav.questions')
    const mine = all.slice(first, first + 5).map((command) => ({
      id: command.id,
      title: command.title,
      group: command.group,
      keywords: command.keywords,
    }))
    expect(mine).toEqual([
      {
        id: 'nav.questions',
        title: 'Ir para Questões',
        group: 'Navegação',
        keywords: ['questoes', 'questões', 'banco', 'quiz', 'simulado', 'concurso', 'praticar'],
      },
      {
        id: 'questions.new',
        title: 'Nova questão',
        group: 'Questões',
        keywords: ['questão', 'questao', 'pergunta', 'quiz', 'certo', 'errado', 'nova'],
      },
      {
        id: 'questions.newTopic',
        title: 'Novo tema de questões',
        group: 'Questões',
        keywords: ['tema', 'questões', 'questoes', 'novo', 'matéria', 'arquivo'],
      },
      {
        id: 'questions.import',
        title: 'Importar questões…',
        group: 'Questões',
        keywords: ['importar', 'colar', 'questões', 'quiz', 'blocos'],
      },
      {
        id: 'questions.generate',
        title: 'Gerar questões com IA',
        group: 'Questões',
        keywords: ['ia', 'gerar', 'pedido', 'prompt', 'questões'],
      },
    ])
  })
})
