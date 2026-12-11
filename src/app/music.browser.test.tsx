import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { DesktopShell } from '@/platform/types'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createMusicEnabledState } from './music-enabled'
import { navigate } from './router'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// The music dock is mounted once by the shell: navigating, changing the theme or collapsing the
// sidebar never replaces the player's frame (which would stop the music). The providers are never
// reached: a policy on this test page refuses every frame, so the frame exists but loads nothing.

let root: Root | undefined
let policy: HTMLMetaElement | undefined

beforeAll(() => {
  policy = document.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = "frame-src 'none'"
  document.head.append(policy)
})

afterAll(() => {
  policy?.remove()
})

beforeEach(async () => {
  await page.viewport(1280, 800)
  location.hash = '#/'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

/** The window of the app on a Mac, as far as the dock cares: YouTube's player refuses it. */
const macWindow: DesktopShell = {
  system: 'macos',
  titleBar: null,
  youtubePlays: false,
  onFullScreen: () => () => undefined,
  dragRegion: () => () => undefined,
  onMenuCommand: () => () => undefined,
  onQuit: () => () => undefined,
  location: () => Promise.resolve('installed'),
  setBackground: () => undefined,
  openInBrowser: () => undefined,
}

async function mount(desktop?: DesktopShell) {
  const platform = createMemoryPlatform(desktop === undefined ? {} : { desktop })
  // No opening or guide over the screens these tests drive (as in the end-to-end fixture).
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
  const sidebar = createSidebarState(platform.local, false)
  const music = createMusicEnabledState(platform.local, true)
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App
      platform={platform}
      session={session}
      theme={theme}
      sidebar={sidebar}
      apple={false}
      music={music}
    />,
  )
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  return { theme, sidebar, music }
}

describe('the music dock', () => {
  it('keeps the same player across navigation, theme and sidebar changes', async () => {
    const { theme, sidebar } = await mount()
    navigate({ name: 'settings', section: 'musica' })
    await userEvent.click(page.getByRole('button', { name: 'Adicionar por link…' }))
    await userEvent.fill(
      page.getByRole('textbox', { name: 'Link' }),
      'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    )
    await expect.element(page.getByText('Reconhecido: YouTube · Vídeo')).toBeVisible()
    await userEvent.fill(page.getByRole('textbox', { name: 'Nome' }), 'Estudo')
    await userEvent.click(page.getByRole('button', { name: 'Salvar', exact: true }))
    await userEvent.click(page.getByRole('button', { name: 'Tocar Estudo' }))

    const dock = page.getByRole('region', { name: 'Estudo' })
    await expect.element(dock).toBeVisible()
    const frame = document.querySelector<HTMLIFrameElement>('iframe.music-frame')
    expect(frame).not.toBeNull()
    expect(frame?.src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/M7lc1UVf-VE\?/)
    const box = frame?.getBoundingClientRect()
    expect(box?.width).toBeGreaterThanOrEqual(200)
    expect(box?.height).toBeGreaterThanOrEqual(200)

    // Any frame taken out of the document is recorded.
    const removed: Node[] = []
    const observer = new MutationObserver((records) => {
      for (const record of records) removed.push(...record.removedNodes)
    })
    observer.observe(document.body, { childList: true, subtree: true })

    navigate({ name: 'home' })
    await expect
      .element(page.getByRole('heading', { level: 1, name: /Ainda não há nada guardado/ }))
      .toBeVisible()
    navigate({ name: 'module', module: 'tasks', path: ['hoje'], query: '' })
    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    await theme.toggle()
    await expect.poll(() => document.documentElement.dataset['theme']).toBe('ardosia')
    await sidebar.setCollapsed(true)
    navigate({ name: 'settings', section: 'aparencia' })
    await expect.element(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible()

    observer.disconnect()
    expect(document.querySelector('iframe.music-frame')).toBe(frame)
    expect(frame?.isConnected).toBe(true)
    expect(removed.some((node) => node.contains(frame))).toBe(false)
  })

  it('says plainly where YouTube cannot play, and offers it in the browser instead', async () => {
    await mount(macWindow)
    navigate({ name: 'settings', section: 'musica' })
    await userEvent.click(page.getByRole('button', { name: 'Adicionar por link…' }))
    await userEvent.fill(
      page.getByRole('textbox', { name: 'Link' }),
      'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    )
    await userEvent.fill(page.getByRole('textbox', { name: 'Nome' }), 'Estudo')
    await userEvent.click(page.getByRole('button', { name: 'Salvar', exact: true }))
    await userEvent.click(page.getByRole('button', { name: 'Tocar Estudo' }))

    await expect.element(page.getByText(/O YouTube não toca dentro do app no Mac/)).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Abrir no YouTube' }))
      .toHaveAttribute('href', 'https://www.youtube.com/watch?v=M7lc1UVf-VE')
    expect(document.querySelector('iframe.music-frame')).toBeNull()
  })

  it('takes the frame down when the player is turned off on the device', async () => {
    const { music } = await mount()
    navigate({ name: 'settings', section: 'musica' })
    await userEvent.click(page.getByRole('button', { name: 'Adicionar por link…' }))
    await userEvent.fill(
      page.getByRole('textbox', { name: 'Link' }),
      'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M',
    )
    await userEvent.fill(page.getByRole('textbox', { name: 'Nome' }), 'Foco')
    await userEvent.click(page.getByRole('button', { name: 'Salvar', exact: true }))
    await userEvent.click(page.getByRole('button', { name: 'Tocar Foco' }))
    await expect
      .poll(() => document.querySelector('iframe.music-frame')?.getAttribute('src'))
      .toBe('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M')

    await userEvent.click(page.getByRole('switch', { name: /Ligar o player/ }))

    await expect.poll(() => music.getSnapshot()).toBe(false)
    expect(document.querySelector('iframe')).toBeNull()
    expect(document.querySelector('.music-module')).toBeNull()
  })
})
