import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// Questões in the app: a practice by the keyboard alone (letters, numbers, Enter), certo/errado as
// two big choices, leaving in the middle and coming back to "Continuar", and "Mover para a
// lixeira" with "Desfazer" that puts the question back exactly where it was.

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
  location.hash = '#/'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

const TOPIC = [
  '# Redes',
  '',
  '```quiz',
  'id: q-1',
  'question: Qual camada roteia pacotes?',
  'options: [Enlace, Rede, Transporte]',
  'answer: 1',
  'explanation: O IP é da camada de rede.',
  '```',
  '',
  '```quiz',
  'id: q-2',
  'question: O UDP garante a entrega.',
  'options: [Certo, Errado]',
  'answer: 1',
  '```',
  '',
  '```quiz',
  'id: q-3',
  'question: Quais são protocolos de transporte?',
  'options: [TCP, IP, UDP]',
  'answer: [0, 2]',
  '```',
  '',
].join('\n')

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
  const sidebar = createSidebarState(platform.local, false)
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App platform={platform} session={session} theme={theme} sidebar={sidebar} apple={false} />,
  )
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
  await session.vaultFs()?.write('questions/Redes.md', TOPIC)
  location.hash = '#/questions'
  await expect.element(page.getByRole('heading', { level: 1, name: 'Questões' })).toBeVisible()
  await expect.element(page.getByRole('checkbox', { name: 'Escolher Redes' })).toBeVisible()
  return session
}

async function startAll(): Promise<void> {
  await userEvent.click(page.getByRole('checkbox', { name: 'Escolher Redes' }))
  await userEvent.click(page.getByRole('button', { name: 'Começar (3 questões)' }))
}

describe('Questões', () => {
  it('answers by the keyboard alone, certo/errado as two choices, several right ones', async () => {
    document.documentElement.dataset['motion'] = 'reduce'
    await mount()
    await startAll()

    // One right option: a letter chooses it, another letter moves the choice; Enter answers.
    await expect.element(page.getByText('Qual camada roteia pacotes?')).toBeVisible()
    await userEvent.keyboard('a')
    await expect.element(page.getByRole('radio', { name: 'Enlace' })).toBeChecked()
    await userEvent.keyboard('b')
    await expect.element(page.getByRole('radio', { name: 'Enlace' })).not.toBeChecked()
    await expect.element(page.getByRole('radio', { name: 'Rede' })).toBeChecked()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByText('Você acertou.')).toBeVisible()
    await expect.element(page.getByText('O IP é da camada de rede.')).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Próxima' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')

    // Certo ou errado: the two options, without letters, as the two choices of the question.
    await expect.element(page.getByText('O UDP garante a entrega.')).toBeVisible()
    const choices = page.getByRole('radiogroup', { name: 'O UDP garante a entrega.' })
    expect(choices.getByRole('radio').elements()).toHaveLength(2)
    expect(
      document.querySelector('.qz-options[data-kind="truefalse"] .qz-option-letter'),
    ).toBeNull()
    await userEvent.keyboard('1')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByText('Você errou. A afirmação está errada.')).toBeVisible()
    await userEvent.keyboard('{Enter}')

    // Several right ones: checkboxes, each key toggles its own.
    await expect.element(page.getByText('Marque todas as certas.')).toBeVisible()
    await userEvent.keyboard('1')
    await userEvent.keyboard('3')
    await expect.element(page.getByRole('checkbox', { name: 'TCP' })).toBeChecked()
    await expect.element(page.getByRole('checkbox', { name: 'UDP' })).toBeChecked()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByText('Você acertou.')).toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByRole('heading', { level: 1, name: 'Resultado' })).toBeVisible()
    await expect.element(page.getByText('Você acertou 2 de 3 questões.')).toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: 'Refazer as que errei' })).toBeVisible()
  })

  it('keeps a practice left in the middle and goes on from the same question', async () => {
    await mount()
    await startAll()
    await userEvent.keyboard('b')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('progressbar')).toHaveAccessibleName('Questão 2 de 3')
    await userEvent.click(page.getByRole('button', { name: 'Sair da prática' }))

    const resume = page.getByText('Você parou na questão 2 de 3.')
    await expect.element(resume).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Continuar' }))
    await expect.element(page.getByText('O UDP garante a entrega.')).toBeVisible()
    await expect.element(page.getByRole('progressbar')).toHaveAccessibleName('Questão 2 de 3')
  })

  it('moves a question to the trash and puts it back with Desfazer', async () => {
    const session = await mount()
    await userEvent.click(page.getByRole('link', { name: 'Redes' }))
    await expect.element(page.getByRole('heading', { level: 1, name: 'Redes' })).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Ações da questão 2' }))
    await userEvent.click(page.getByRole('menuitem', { name: 'Mover para a lixeira' }))
    await expect.element(page.getByText('O UDP garante a entrega.')).not.toBeInTheDocument()
    const fs = session.vaultFs()
    expect((await fs?.readText('questions/Redes.md'))?.text).not.toContain('id: q-2')

    await userEvent.click(page.getByRole('button', { name: 'Desfazer' }))
    await expect.element(page.getByText('O UDP garante a entrega.')).toBeVisible()
    expect((await fs?.readText('questions/Redes.md'))?.text).toBe(TOPIC)
  })
})
