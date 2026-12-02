import { readFile } from 'node:fs/promises'
import type { BrowserContext, Page, Route } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { blankPath } from './app/static-server'
import { expect, test, vaultFiles, type AppFixture } from './app/fixtures'

// Linking a Spotify or YouTube account in the built app. No provider is ever reached: the login
// pages, the token endpoint and the APIs are fakes served by the test. The fake login pages send
// the browser back to the app exactly as the providers do (Spotify with `?code=…&state=…`, Google
// with `#access_token=…&state=…`). The tokens below are fake and distinctive, so the test can look
// for them in the address, the vault and an export.

const SPOTIFY_ID = '0123456789abcdef0123456789abcdef'
const GOOGLE_ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com'
const SPOTIFY_CODE = 'e2e-code-SECRET-9a8b'
const SPOTIFY_ACCESS = 'e2e-access-SECRET-7c6d'
const SPOTIFY_REFRESH = 'e2e-refresh-SECRET-5e4f'
const GOOGLE_TOKEN = 'ya29.e2e-google-SECRET-3a2b'
const SECRETS = [SPOTIFY_CODE, SPOTIFY_ACCESS, SPOTIFY_REFRESH, GOOGLE_TOKEN]
const SPOTIFY_PLAYLIST = '37i9dQZF1DXcBWIGoYBM5M'
const YOUTUBE_PLAYLIST = 'PL6NdkXsPL07Il2hEQGcLI4dg_LTg7xA2L'
const greeting = /^Bo(m dia|a tarde|a noite)\./

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-allow-methods': 'GET, POST',
}

/** A login page that sends the browser back to `redirect_uri` the way the provider does. */
function fakeLoginPage(kind: 'spotify' | 'google', code: string): string {
  const back =
    kind === 'spotify'
      ? `back.search = new URLSearchParams({ code: ${JSON.stringify(code)}, state }).toString()`
      : `back.hash = new URLSearchParams({ access_token: ${JSON.stringify(code)}, token_type: 'Bearer', expires_in: '3599', scope: 'https://www.googleapis.com/auth/youtube.readonly', state }).toString()`
  return `<!doctype html><title>fake login</title><script>
const asked = new URL(location.href).searchParams
const state = asked.get('state')
const back = new URL(asked.get('redirect_uri'))
${back}
location.replace(back.href)
</script>`
}

interface Fakes {
  /** Bodies posted to Spotify's token endpoint. */
  tokenBodies: URLSearchParams[]
  /** Authorization headers the APIs received. */
  apiAuth: string[]
  /** Every request to a provider host. */
  hits: string[]
}

async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function fakeProviders(
  context: BrowserContext,
  options: { beforeLogin?: () => Promise<void> } = {},
): Promise<Fakes> {
  const fakes: Fakes = { tokenBodies: [], apiAuth: [], hits: [] }
  // WebKit does not route the requests of a page that a service worker controls: they would go
  // to the real hosts. These tests run the app without one (it works as in a private window).
  await context.addInitScript(() => {
    ServiceWorkerContainer.prototype.register = () =>
      Promise.reject(new Error('service workers are off in this test'))
  })
  const preflight = async (route: Route) => {
    if (route.request().method() !== 'OPTIONS') return false
    await route.fulfill({ status: 204, headers: CORS })
    return true
  }
  await context.route('https://accounts.spotify.com/**', async (route) => {
    const request = route.request()
    fakes.hits.push(request.url())
    if (await preflight(route)) return
    if (new URL(request.url()).pathname === '/api/token') {
      fakes.tokenBodies.push(new URLSearchParams(request.postData() ?? ''))
      await fulfillJson(route, {
        access_token: SPOTIFY_ACCESS,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: SPOTIFY_REFRESH,
        scope: 'playlist-read-private playlist-read-collaborative',
      })
      return
    }
    await options.beforeLogin?.()
    await route.fulfill({ contentType: 'text/html', body: fakeLoginPage('spotify', SPOTIFY_CODE) })
  })
  await context.route('https://accounts.google.com/**', async (route) => {
    fakes.hits.push(route.request().url())
    await options.beforeLogin?.()
    await route.fulfill({ contentType: 'text/html', body: fakeLoginPage('google', GOOGLE_TOKEN) })
  })
  await context.route('https://api.spotify.com/**', async (route) => {
    fakes.hits.push(route.request().url())
    if (await preflight(route)) return
    fakes.apiAuth.push((await route.request().allHeaders())['authorization'] ?? '')
    await fulfillJson(route, {
      href: route.request().url(),
      limit: 50,
      offset: 0,
      total: 2,
      next: null,
      previous: null,
      items: [
        {
          id: SPOTIFY_PLAYLIST,
          name: 'Foco profundo',
          owner: { display_name: 'Pessoa de teste', id: 'pessoa' },
          items: { href: 'x', total: 42 },
        },
        {
          id: '1aBcDeFgHiJkLmNoPqRsTu',
          name: '<img src=x onerror=alert(1)>',
          owner: { display_name: 'Outra', id: 'outra' },
          items: { href: 'x', total: 1 },
        },
      ],
    })
  })
  await context.route('https://www.googleapis.com/**', async (route) => {
    fakes.hits.push(route.request().url())
    if (await preflight(route)) return
    fakes.apiAuth.push((await route.request().allHeaders())['authorization'] ?? '')
    await fulfillJson(route, {
      kind: 'youtube#playlistListResponse',
      pageInfo: { totalResults: 1, resultsPerPage: 50 },
      items: [
        {
          id: YOUTUBE_PLAYLIST,
          snippet: { title: 'Lo-fi para estudar', channelTitle: 'Meu canal' },
          contentDetails: { itemCount: 30 },
        },
      ],
    })
  })
  // The embedded players: blank pages, enough to see which address was loaded.
  for (const host of ['https://open.spotify.com', 'https://www.youtube-nocookie.com']) {
    await context.route(`${host}/**`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>player</title>' }),
    )
  }
  return fakes
}

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Criar vault' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function openMusicSettings(app: AppFixture): Promise<void> {
  await app.page.goto(`${app.server.url}#/configuracoes/musica`)
  await expect(app.page.getByRole('heading', { level: 1, name: 'Música' })).toBeVisible()
}

async function turnPlayerOn(page: Page): Promise<void> {
  const toggle = page.getByRole('switch', { name: /Ligar o player/ })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
}

function accountBlock(page: Page, name: 'Spotify' | 'YouTube') {
  return page.locator('.music-account').filter({ has: page.getByRole('heading', { name }) })
}

async function saveClientId(page: Page, name: 'Spotify' | 'YouTube', id: string): Promise<void> {
  const block = accountBlock(page, name)
  await block.getByRole('textbox').fill(id)
  await block.getByRole('button', { name: 'Salvar Client ID' }).click()
  await expect(block.getByText('Client ID guardado neste aparelho.')).toBeVisible()
}

/** What the app keeps in the device store (IndexedDB), as text. */
async function deviceStore(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('study-dom-local')
        open.onerror = () => {
          reject(new Error('cannot open'))
        }
        open.onsuccess = () => {
          const db = open.result
          const names = [...db.objectStoreNames]
          if (names.length === 0) {
            resolve('{}')
            return
          }
          const tx = db.transaction(names, 'readonly')
          const out: Record<string, unknown> = {}
          let left = names.length
          for (const name of names) {
            const store = tx.objectStore(name)
            const keys = store.getAllKeys()
            const values = store.getAll()
            values.onsuccess = () => {
              keys.result.forEach((key, i) => {
                out[`${name}/${JSON.stringify(key)}`] = values.result[i]
              })
              left -= 1
              if (left === 0) resolve(JSON.stringify(out))
            }
          }
        }
      }),
  )
}

function expectNoSecret(text: string): void {
  for (const secret of SECRETS) expect(text).not.toContain(secret)
}

test.describe('linked music accounts', () => {
  test('Spotify: link, list, play, keep across a reload, and disconnect', async ({ app }) => {
    const fakes = await fakeProviders(app.context)
    const { page } = app
    await createVault(app)
    await openMusicSettings(app)
    await turnPlayerOn(page)
    // The how-to shows the exact address to register.
    const spotify = accountBlock(page, 'Spotify')
    await spotify.getByText('Como criar o seu app no Spotify').click()
    await expect(spotify.locator('code')).toHaveText(app.server.url)
    expect(fakes.hits).toEqual([])

    await saveClientId(page, 'Spotify', SPOTIFY_ID)
    await spotify.getByRole('button', { name: 'Conectar ao Spotify' }).click()

    // Back from the fake login: the code is gone from the address and was exchanged once.
    await expect(page.getByText(/Spotify conectado/)).toBeVisible()
    expect(page.url()).toBe(`${app.server.url}#/configuracoes/musica`)
    expect(fakes.tokenBodies).toHaveLength(1)
    const exchange = fakes.tokenBodies[0]
    expect(exchange?.get('grant_type')).toBe('authorization_code')
    expect(exchange?.get('code')).toBe(SPOTIFY_CODE)
    expect(exchange?.get('client_id')).toBe(SPOTIFY_ID)
    expect(exchange?.get('redirect_uri')).toBe(app.server.url)
    expect(exchange?.get('code_verifier')).toHaveLength(64)
    await expect(
      accountBlock(page, 'Spotify').getByText('Conectado', { exact: true }),
    ).toBeVisible()

    // The playlists, on demand; a name with markup is shown as text.
    await page.getByRole('button', { name: 'Mostrar minhas playlists' }).click()
    const list = page.getByRole('list', { name: 'Da sua conta · Spotify' })
    await expect(list.getByRole('button', { name: 'Tocar Foco profundo' })).toBeVisible()
    await expect(list.getByText('Pessoa de teste · 42 itens')).toBeVisible()
    await expect(list.getByText('<img src=x onerror=alert(1)>')).toBeVisible()
    await expect(page.locator('img[src="x"]')).toHaveCount(0)
    expect(fakes.apiAuth).toEqual([`Bearer ${SPOTIFY_ACCESS}`])

    await list.getByRole('button', { name: 'Tocar Foco profundo' }).click()
    await expect(page.locator('iframe.music-frame')).toHaveAttribute(
      'src',
      `https://open.spotify.com/embed/playlist/${SPOTIFY_PLAYLIST}`,
    )
    await list.getByRole('button', { name: 'Guardar Foco profundo em Minhas músicas' }).click()
    await expect(list.getByText('Em Minhas músicas')).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'Minhas músicas' }).getByText('Foco profundo').first(),
    ).toBeVisible()

    // A reload keeps the link (and asks nothing of the provider by itself).
    const before = fakes.hits.length
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Música' })).toBeVisible()
    await expect(
      accountBlock(page, 'Spotify').getByText('Conectado', { exact: true }),
    ).toBeVisible()
    expect(fakes.hits).toHaveLength(before)

    // The tokens are on the device, under the account's key only, and nowhere in the vault.
    const store = await deviceStore(page)
    expect(store).toContain(SPOTIFY_ACCESS)
    expectNoSecret(JSON.stringify(await vaultFiles(page)))

    await accountBlock(page, 'Spotify').getByRole('button', { name: 'Desconectar' }).click()
    await expect(page.getByText(/Desconectado neste aparelho/)).toBeVisible()
    await expect(
      accountBlock(page, 'Spotify').getByText('Não conectado', { exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('list', { name: 'Da sua conta · Spotify' })).toHaveCount(0)
    expectNoSecret(await deviceStore(page))
  })

  test('a forged return is rejected and nothing is stored', async ({ app }) => {
    const fakes = await fakeProviders(app.context)
    const { page } = app
    await createVault(app)
    await openMusicSettings(app)
    await turnPlayerOn(page)
    await saveClientId(page, 'Spotify', SPOTIFY_ID)

    await page.goto(`${app.server.url}?code=${SPOTIFY_CODE}&state=${'f'.repeat(43)}`)
    await expect(page.getByText(/não corresponde a um pedido feito nesta aba/)).toBeVisible()
    expect(page.url()).toBe(`${app.server.url}#/configuracoes/musica`)
    // A token aimed at the hash router is taken out the same way, on a page load…
    await page.goto(`${app.server.origin}${blankPath}`)
    await page.goto(`${app.server.url}#access_token=${GOOGLE_TOKEN}&state=/configuracoes`)
    await expect(page.getByText(/não corresponde a um pedido feito nesta aba/)).toBeVisible()
    expect(page.url()).toBe(`${app.server.url}#/configuracoes/musica`)

    // …and in a page already open.
    await page.evaluate((token) => {
      location.hash = `access_token=${token}&state=x`
    }, GOOGLE_TOKEN)
    await expect.poll(() => page.url()).toBe(`${app.server.url}#/configuracoes/musica`)

    expect(fakes.hits).toEqual([])
    await expect(
      accountBlock(page, 'Spotify').getByText('Não conectado', { exact: true }),
    ).toBeVisible()
    expectNoSecret(await deviceStore(page))
  })

  test('a note edited right before "Conectar" is on disk before the page leaves', async ({
    app,
  }) => {
    const { page } = app
    const disk: { files: Record<string, string> | null } = { files: null }
    const watcher = await app.context.newPage()
    await watcher.goto(`${app.server.origin}${blankPath}`)
    await fakeProviders(app.context, {
      beforeLogin: async () => {
        // The app's page is leaving: read the vault straight from storage, from another tab.
        disk.files ??= await vaultFiles(watcher)
      },
    })
    await createVault(app)
    await openMusicSettings(app)
    await turnPlayerOn(page)
    await saveClientId(page, 'Spotify', SPOTIFY_ID)

    await page.getByRole('link', { name: 'Notas' }).click()
    await page.getByRole('button', { name: 'Nova nota' }).click()
    await expect(page.getByRole('textbox', { name: /^Texto da nota/ })).toBeFocused()
    await page.keyboard.type('Escrito logo antes de conectar.')
    // Straight to the palette, before the note's own save runs.
    await page.keyboard.press(`${await modifier(page)}+k`)
    await page.keyboard.type('Conectar ao Spotify')
    await page.keyboard.press('Enter')

    await expect(page.getByText(/Spotify conectado/)).toBeVisible()
    const saved = Object.entries(disk.files ?? {}).find(([path]) => path.startsWith('notes/'))
    expect(saved?.[1]).toContain('Escrito logo antes de conectar.')
  })

  test('YouTube: link by redirect, list, play, and an export carries no token', async ({
    app,
  }, testInfo) => {
    const fakes = await fakeProviders(app.context)
    const { page } = app
    await createVault(app)
    await openMusicSettings(app)
    await turnPlayerOn(page)
    const youtube = accountBlock(page, 'YouTube')
    await youtube.getByText('Como criar o seu cliente no Google Cloud').click()
    await expect(youtube.locator('code').first()).toHaveText(app.server.origin)
    await saveClientId(page, 'YouTube', GOOGLE_ID)
    await youtube.getByRole('button', { name: 'Conectar ao YouTube' }).click()

    await expect(page.getByText(/YouTube conectado/)).toBeVisible()
    expect(page.url()).toBe(`${app.server.url}#/configuracoes/musica`)
    await expect(accountBlock(page, 'YouTube').getByText(/dura cerca de uma hora/)).toBeVisible()

    await page.getByRole('button', { name: 'Mostrar minhas playlists' }).click()
    const list = page.getByRole('list', { name: 'Da sua conta · YouTube' })
    await expect(list.getByText('Meu canal · 30 itens')).toBeVisible()
    await list.getByRole('button', { name: 'Tocar Lo-fi para estudar' }).click()
    await expect(page.locator('iframe.music-frame')).toHaveAttribute(
      'src',
      `https://www.youtube-nocookie.com/embed?listType=playlist&list=${YOUTUBE_PLAYLIST}&enablejsapi=1&origin=${encodeURIComponent(app.server.origin)}&playsinline=1`,
    )
    expect(fakes.apiAuth).toEqual([`Bearer ${GOOGLE_TOKEN}`])

    // The export holds the vault only.
    await page.getByRole('link', { name: 'Dados' }).click()
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Exportar vault' }).click()
    const zipPath = testInfo.outputPath('export.zip')
    await (await downloading).saveAs(zipPath)
    const bytes = await readFile(zipPath)
    expectNoSecret(bytes.toString('latin1'))
    for (const [path, content] of Object.entries(unzipSync(new Uint8Array(bytes)))) {
      expectNoSecret(`${path} ${strFromU8(content)}`)
    }
  })
})

/** The modifier the app announces for its palette shortcut. */
async function modifier(page: Page): Promise<string> {
  const keys = await page
    .getByRole('button', { name: /Buscar comando/ })
    .getAttribute('aria-keyshortcuts')
  return keys?.startsWith('Meta') === true ? 'Meta' : 'Control'
}
