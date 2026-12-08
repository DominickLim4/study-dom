import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { AboutSection } from '@/features/settings/AboutSection'
import { NO_OFFLINE } from '@/features/settings/OfflineRows'
import type { AppUpdate, AppUpdates } from '@/platform/types'
import { AppUpdateNotice, AppUpdateProvider, useAppUpdateControls } from './AppUpdateContext'
import { startAppUpdates, type AppUpdateController } from './controller'

// The installed app's update, as the top bar and Configurações › Sobre show it, over a stand-in
// for the published releases.

let root: Root | undefined
let controller: AppUpdateController | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  controller?.stop()
  controller = undefined
  document.body.replaceChildren()
})

/** Published versions, one answer per look: a version, null (latest) or an error. */
function releases(...answers: (string | null | Error)[]) {
  const installs: string[] = []
  const restarts: string[] = []
  const state = { installError: null as Error | null, installReturns: false }
  const check = vi.fn((): Promise<AppUpdate | null> => {
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    if (answer === undefined || answer === null) return Promise.resolve(null)
    if (answer instanceof Error) return Promise.reject(answer)
    return Promise.resolve({
      version: answer,
      install: () => {
        installs.push(answer)
        if (state.installError !== null) return Promise.reject(state.installError)
        // Success on Windows closes the app; here it just never comes back. On a Mac it returns.
        return state.installReturns ? Promise.resolve() : new Promise<void>(() => undefined)
      },
      restart: () => {
        restarts.push(answer)
        return Promise.resolve()
      },
    })
  })
  const updates: AppUpdates = { check }
  return { updates, check, installs, restarts, state }
}

function About() {
  return <AboutSection offline={NO_OFFLINE} appUpdates={useAppUpdateControls()} />
}

function mount(
  updates: AppUpdates | null,
  flush: () => Promise<boolean> = () => Promise.resolve(true),
): AppUpdateController | null {
  controller =
    updates === null
      ? undefined
      : startAppUpdates({ updates, flush, onWake: () => () => undefined })
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  root.render(
    <AppUpdateProvider controller={controller ?? null}>
      <div data-testid="bar">
        <AppUpdateNotice />
      </div>
      <div data-testid="about">
        <About />
      </div>
    </AppUpdateProvider>,
  )
  return controller ?? null
}

const bar = () => page.getByTestId('bar')
const about = () => page.getByTestId('about')

describe('the top bar notice of a new version', () => {
  it('stays empty until a new version is found', async () => {
    const published = releases(null)
    const app = mount(published.updates)
    await app?.checkNow()
    await expect.element(about().getByText(/versão mais recente/u)).toBeVisible()
    expect(bar().element().textContent).toBe('')
  })

  it('stays empty when a look fails: no network is not an error to show there', async () => {
    const app = mount(releases(new Error('offline')).updates)
    await app?.checkNow()
    await expect.element(about().getByText(/Não foi possível procurar/u)).toBeVisible()
    expect(bar().element().textContent).toBe('')
  })

  it('offers the version found; Atualizar saves first, then installs', async () => {
    const published = releases('0.25.0')
    const order: string[] = []
    const app = mount(published.updates, () => {
      order.push('flush')
      return Promise.resolve(true)
    })
    await app?.checkNow()
    await expect.element(bar().getByText('Versão nova disponível.')).toBeVisible()

    await userEvent.click(bar().getByRole('button', { name: 'Atualizar' }))
    await expect.element(bar().getByText('Salvando e atualizando…')).toBeVisible()
    await expect.element(bar().getByRole('button', { name: 'Atualizar' })).toBeDisabled()
    expect(order).toEqual(['flush'])
    expect(published.installs).toEqual(['0.25.0'])
  })

  it('waits when text cannot be saved, and says so', async () => {
    const published = releases('0.25.0')
    const app = mount(published.updates, () => Promise.resolve(false))
    await app?.checkNow()
    await userEvent.click(bar().getByRole('button', { name: 'Atualizar' }))
    await expect.element(bar().getByText(/texto não salvo/u)).toBeVisible()
    await expect.element(bar().getByRole('button', { name: 'Atualizar' })).toBeEnabled()
    expect(published.installs).toEqual([])
  })

  it('stays open when what was typed during the download cannot be saved, and says so', async () => {
    const published = releases('0.25.0')
    published.state.installReturns = true
    const saves = [true, false, true]
    const app = mount(published.updates, () => Promise.resolve(saves.shift() ?? true))
    await app?.checkNow()
    await userEvent.click(bar().getByRole('button', { name: 'Atualizar' }))
    await expect
      .element(bar().getByText(/a versão nova abre na próxima vez que o app abrir/u))
      .toBeVisible()
    await expect
      .element(about().getByText(/versão 0\.25\.0 já está instalada, mas há texto não salvo/u))
      .toBeVisible()
    expect(published.restarts).toEqual([])

    await userEvent.click(bar().getByRole('button', { name: 'Tentar de novo' }))
    await expect.poll(() => published.restarts).toEqual(['0.25.0'])
    expect(published.installs).toEqual(['0.25.0'])
  })

  it('a failed download or signature says so quietly, with Tentar de novo', async () => {
    const published = releases('0.25.0')
    published.state.installError = new Error('signature')
    const app = mount(published.updates)
    await app?.checkNow()
    await userEvent.click(bar().getByRole('button', { name: 'Atualizar' }))
    await expect.element(bar().getByText('Não foi possível atualizar agora.')).toBeVisible()

    published.state.installError = null
    await userEvent.click(bar().getByRole('button', { name: 'Tentar de novo' }))
    await expect.element(bar().getByText('Salvando e atualizando…')).toBeVisible()
    expect(published.installs).toEqual(['0.25.0', '0.25.0'])
  })
})

describe('Configurações › Sobre on the computer', () => {
  it('looks for a new version when asked, and says it is the latest', async () => {
    const published = releases(null)
    mount(published.updates)
    await expect.element(about().getByText(/Para atualizar, instale/u)).not.toBeInTheDocument()
    await userEvent.click(about().getByRole('button', { name: 'Procurar atualização' }))
    await expect.element(about().getByText(/versão mais recente/u)).toBeVisible()
    expect(published.check).toHaveBeenCalledTimes(1)
  })

  it('shows the look under way', async () => {
    let answer: (update: AppUpdate | null) => void = () => undefined
    const updates: AppUpdates = {
      check: () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    }
    mount(updates)
    await userEvent.click(about().getByRole('button', { name: 'Procurar atualização' }))
    await expect.element(about().getByText('Procurando versão nova…')).toBeVisible()
    await expect
      .element(about().getByRole('button', { name: 'Procurar atualização' }))
      .toBeDisabled()
    answer(null)
    await expect.element(about().getByText(/versão mais recente/u)).toBeVisible()
  })

  it('a failed look offers Tentar de novo', async () => {
    const published = releases(new Error('offline'), '0.25.0')
    mount(published.updates)
    await userEvent.click(about().getByRole('button', { name: 'Procurar atualização' }))
    await expect.element(about().getByText(/Não foi possível procurar/u)).toBeVisible()
    await userEvent.click(about().getByRole('button', { name: 'Tentar de novo' }))
    await expect.element(about().getByText('A versão 0.25.0 está pronta.')).toBeVisible()
  })

  it('names the version found and installs it from there', async () => {
    const published = releases('0.25.0')
    const app = mount(published.updates)
    await app?.checkNow()
    await expect.element(about().getByText('A versão 0.25.0 está pronta.')).toBeVisible()
    await userEvent.click(about().getByRole('button', { name: 'Atualizar' }))
    await expect.element(about().getByText('Salvando e atualizando…')).toBeVisible()
    expect(published.installs).toEqual(['0.25.0'])
  })

  it('a failed installation names the version and offers Tentar de novo', async () => {
    const published = releases('0.25.0')
    published.state.installError = new Error('signature')
    const app = mount(published.updates)
    await app?.checkNow()
    await userEvent.click(about().getByRole('button', { name: 'Atualizar' }))
    await expect.element(about().getByText(/versão 0\.25\.0 não pôde ser instalada/u)).toBeVisible()
    await expect.element(about().getByRole('button', { name: 'Tentar de novo' })).toBeEnabled()
  })

  it('without the installed app (the web) keeps the service worker status', async () => {
    mount(null)
    await expect.element(about().getByText(/Sem verificação de versão nova/u)).toBeVisible()
    await expect
      .element(about().getByRole('button', { name: 'Procurar atualização' }))
      .not.toBeInTheDocument()
  })
})
