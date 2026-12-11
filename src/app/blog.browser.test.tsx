import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { getCommands } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// The blog as the rest of the app knows it, wherever its code lives: its commands in the palette
// (the same ids, titles, groups and words, one after the other), and a post's title in the notes'
// header and tab, with the post's bar above its text.

const POST = 'blog/2026-12-02.md'

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function mount(): Promise<Session> {
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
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
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  return session
}

describe('the blog in the rest of the app', () => {
  it('keeps its commands’ ids, titles, groups and words, one after the other', async () => {
    await mount()
    const all = getCommands()
    const first = all.findIndex((command) => command.id === 'nav.blog')
    const mine = all.slice(first, first + 4).map((command) => ({
      id: command.id,
      title: command.title,
      group: command.group,
      keywords: command.keywords,
    }))
    expect(mine).toEqual([
      {
        id: 'nav.blog',
        title: 'Ir para Blog',
        group: 'Navegação',
        keywords: ['blog', 'posts', 'escrita', 'diario'],
      },
      {
        id: 'blog.newPost',
        title: 'Novo post do blog',
        group: 'Blog',
        keywords: ['post', 'blog', 'novo', 'escrever', 'postagem'],
      },
      {
        id: 'blog.configure',
        title: 'Blog: nome, descrição, autor e sobre',
        group: 'Blog',
        keywords: ['blog', 'nome', 'autor', 'descricao', 'sobre', 'configurar'],
      },
      {
        id: 'blog.export',
        title: 'Exportar blog como site',
        group: 'Blog',
        keywords: ['blog', 'site', 'html', 'zip', 'exportar', 'publicar'],
      },
    ])
  })

  it('shows a post by its title in the header and the tab, with its bar', async () => {
    const session = await mount()
    const fs = session.vaultFs()
    if (fs === null) throw new Error('no vault')
    await fs.write(
      POST,
      [
        '---',
        'type: post',
        'title: "Rebase sem medo"',
        'date: 2026-12-02',
        'draft: yes',
        '---',
        'O corpo do post.',
        '',
      ].join('\n'),
    )
    location.hash = '#/notes/blog/2026-12-02.md'
    await expect.element(page.getByText('O corpo do post.')).toBeVisible()
    await expect
      .element(page.getByRole('heading', { level: 1, name: 'Rebase sem medo' }))
      .toBeVisible()
    await expect.element(page.getByRole('tab', { name: 'Rebase sem medo' })).toBeVisible()
    await expect
      .element(page.getByRole('textbox', { name: 'Título do post' }))
      .toHaveValue('Rebase sem medo')
  })
})
