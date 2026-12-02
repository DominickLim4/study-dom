import type { Page } from '@playwright/test'
import { writeVaultFile, type AppFixture } from './app/fixtures'
import { expect, test, type NetworkGuard } from './app/network-guard'

// The music player in the built app. The providers are never reached: their embed pages are
// replaced by small local fakes that speak the same messages. With the player off (the default,
// and after importing a vault that has a music list) no request leaves the app's address. Turned
// on in Settings, a link is recognized, saved in the vault and played in the dock; the list and
// the device switch survive a reload. Every test fails if a request to any other host is even
// attempted (see network-guard).

const YOUTUBE = 'https://www.youtube-nocookie.com'
const SPOTIFY = 'https://open.spotify.com'
const greeting = /^Bo(m dia|a tarde|a noite)\./

function outsideRequests(app: AppFixture): string[] {
  const outside: string[] = []
  app.context.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') return
    if (new URL(url).origin !== app.server.origin) outside.push(url)
  })
  return outside
}

/** A stand-in for YouTube's embed: answers the greeting and the play and pause commands. */
const FAKE_YOUTUBE = `<!doctype html><title>fake youtube</title><p>fake youtube player</p><script>
window.received = []
addEventListener('message', (event) => {
  let data
  try { data = JSON.parse(event.data) } catch { return }
  window.received.push(data.func || data.event)
  const reply = (value) => parent.postMessage(JSON.stringify(value), '*')
  if (data.event === 'listening') reply({ event: 'onReady', id: 1, channel: 'widget' })
  if (data.func === 'playVideo') reply({ event: 'infoDelivery', info: { playerState: 1 } })
  if (data.func === 'pauseVideo') reply({ event: 'infoDelivery', info: { playerState: 2 } })
})
</script>`

/** A stand-in for Spotify's embed: says it is ready, and answers resume and pause. */
const FAKE_SPOTIFY = `<!doctype html><title>fake spotify</title><p>fake spotify player</p><script>
window.received = []
parent.postMessage({ type: 'ready' }, '*')
addEventListener('message', (event) => {
  window.received.push(event.data.command)
  const isPaused = event.data.command === 'pause'
  parent.postMessage({ type: 'playback_update', payload: { isPaused, isBuffering: false } }, '*')
})
</script>`

async function fakeProviders(net: NetworkGuard): Promise<string[]> {
  const served: string[] = []
  await net.fake(YOUTUBE, (route) => {
    served.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: FAKE_YOUTUBE })
  })
  await net.fake(SPOTIFY, (route) => {
    served.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: FAKE_SPOTIFY })
  })
  return served
}

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Criar vault' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

/** Every main screen through the sidebar, and each section of Settings. */
async function walkThroughScreens(page: Page): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Tarefas', 'Revisão', 'Notas', 'Cursos', 'Trilhas', 'Problemas', 'Início']) {
    await nav.getByRole('link', { name: new RegExp(`^${name}`) }).click()
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  }
  await nav.getByRole('link', { name: /^Configurações/ }).click()
  const tabs = page.getByRole('navigation', { name: 'Seções das configurações' })
  for (const name of ['Revisão', 'Música', 'Dados', 'Sobre', 'Aparência']) {
    await tabs.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }
}

async function addByLink(page: Page, link: string, name: string, recognized: string) {
  await page.getByRole('button', { name: 'Adicionar por link…' }).click()
  await page.getByRole('textbox', { name: 'Link' }).fill(link)
  await expect(page.getByText(`Reconhecido: ${recognized}`)).toBeVisible()
  await page.getByRole('textbox', { name: 'Nome' }).fill(name)
  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page.getByRole('button', { name: `Tocar ${name}` })).toBeVisible()
}

test.describe('music player', () => {
  test('off by default: no request leaves the app across the main screens', async ({ app }) => {
    const outside = outsideRequests(app)
    await createVault(app)

    await walkThroughScreens(app.page)

    await expect(app.page.locator('.music-module')).toHaveCount(0)
    await expect(app.page.locator('iframe')).toHaveCount(0)
    expect(outside).toEqual([])
  })

  test('a vault that brings a music list does not turn the player on', async ({ app }) => {
    const outside = outsideRequests(app)
    await createVault(app)
    // As an import or another device would leave it.
    await writeVaultFile(
      app.page,
      '.studydom/settings.json',
      JSON.stringify({
        music: {
          items: [
            { name: 'Trazida', provider: 'youtube', kind: 'video', id: 'M7lc1UVf-VE' },
            { name: 'Quebrada', provider: 'youtube', kind: 'video', id: 'x"/><script>' },
          ],
        },
      }),
    )
    await app.open()
    await walkThroughScreens(app.page)
    await app.page.getByRole('link', { name: 'Música' }).click()

    await expect(app.page.getByRole('switch', { name: /Ligar o player/ })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await expect(app.page.getByText('Trazida')).toBeVisible()
    await expect(
      app.page.getByText(/1 item do arquivo de configurações não pôde ser lido/),
    ).toBeVisible()
    await expect(app.page.getByRole('button', { name: 'Tocar Trazida' })).toHaveCount(0)
    await expect(app.page.locator('.music-module')).toHaveCount(0)
    await expect(app.page.locator('iframe')).toHaveCount(0)
    expect(outside).toEqual([])
  })

  test('turned on, a link is saved and played, and both survive a reload', async ({ app, net }) => {
    const outside = outsideRequests(app)
    const served = await fakeProviders(net)
    const { page } = app
    await createVault(app)
    await page.goto(`${app.server.url}#/configuracoes/musica`)
    await expect(page.getByRole('heading', { level: 1, name: 'Música' })).toBeVisible()
    expect(outside).toEqual([])

    await page.getByRole('switch', { name: /Ligar o player/ }).click()
    await expect(page.getByRole('switch', { name: /Ligar o player/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    // Turning it on loads nothing by itself.
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(outside).toEqual([])

    await addByLink(
      page,
      'https://music.youtube.com/watch?v=M7lc1UVf-VE&feature=share',
      'Estudo',
      'YouTube · Vídeo',
    )
    await addByLink(
      page,
      'https://open.spotify.com/intl-pt/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc',
      'Foco',
      'Spotify · Playlist',
    )

    // Played from the dock's own list.
    const module = page.getByRole('button', { name: /Abrir o player de música/ })
    await module.click()
    const dock = page.locator('#music-dock')
    await dock.getByRole('button', { name: 'Tocar Estudo' }).click()
    const frame = page.locator('iframe.music-frame')
    await expect(frame).toHaveAttribute(
      'src',
      `${YOUTUBE}/embed/M7lc1UVf-VE?enablejsapi=1&origin=${encodeURIComponent(app.server.origin)}&playsinline=1`,
    )
    await expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    const box = await frame.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(200)
    expect(box?.height).toBeGreaterThanOrEqual(200)

    // The fake player answered: play went to it, and the top bar can pause.
    const pause = page.getByRole('button', { name: 'Pausar', exact: true })
    await expect(pause).toBeVisible()
    await pause.click()
    await expect(page.getByRole('button', { name: 'Tocar', exact: true })).toBeVisible()
    const youtube = page.frameLocator('iframe.music-frame')
    await expect(youtube.locator('p')).toHaveText('fake youtube player')

    // Minimizing a YouTube player pauses it (it may not play out of sight).
    await page.getByRole('button', { name: 'Tocar', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Minimizar o player' }).click()
    await expect(page.getByRole('button', { name: 'Tocar', exact: true })).toBeVisible()
    await expect(page.getByText('YouTube pausado: ele só toca com o player à vista.')).toBeVisible()
    await expect(page.locator('#music-dock')).toBeHidden()
    // Playing again from the top bar brings the player back into sight first.
    await page.getByRole('button', { name: 'Tocar', exact: true }).click()
    await expect(page.locator('#music-dock')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible()

    // Spotify, from the palette.
    await page.keyboard.press(`${await modifier(page)}+k`)
    await page.keyboard.type('Tocar Foco')
    await page.keyboard.press('Enter')
    await expect(frame).toHaveAttribute('src', `${SPOTIFY}/embed/playlist/37i9dQZF1DXcBWIGoYBM5M`)
    await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible()

    expect(served.map((url) => new URL(url).origin).sort()).toEqual([SPOTIFY, YOUTUBE])
    expect(
      outside.every((url) => url.startsWith(`${YOUTUBE}/`) || url.startsWith(`${SPOTIFY}/`)),
    ).toBe(true)

    await app.open()
    await expect(page.getByRole('button', { name: /Abrir o player de música/ })).toBeVisible()
    await expect(page.locator('iframe')).toHaveCount(0)
    await page.getByRole('button', { name: /Abrir o player de música/ }).click()
    await expect(page.getByRole('button', { name: 'Tocar Estudo' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tocar Foco' })).toBeVisible()
  })
})

/** The modifier the app announces for its palette shortcut. */
async function modifier(page: Page): Promise<string> {
  const keys = await page
    .getByRole('button', { name: /Buscar comando/ })
    .getAttribute('aria-keyshortcuts')
  return keys?.startsWith('Meta') === true ? 'Meta' : 'Control'
}
