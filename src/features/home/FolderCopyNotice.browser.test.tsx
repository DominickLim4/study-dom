import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  createMemoryBackupFolder,
  createMemoryBackupFolders,
  createMemoryPlatform,
  type MemoryBackupFolder,
} from '@/platform/memory/memory'
import { FolderBackupProvider, createFolderBackup, createSession } from '@/session'
import { FolderCopyNotice } from './FolderCopyNotice'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

let clock = new Date(2026, 11, 6, 9, 0)

/** A folder chosen a while ago; `access` is what the browser says when the app opens again. */
async function mount(folder: MemoryBackupFolder, daysLater: number) {
  clock = new Date(2026, 11, 6, 9, 0)
  const folders = createMemoryBackupFolders()
  const platform = createMemoryPlatform({ backupFolders: folders })
  const session = createSession(platform, { save: () => undefined, now: () => clock })
  await session.open()
  await session.create()
  const backup = createFolderBackup({
    folders,
    local: platform.local,
    session,
    now: () => clock,
  })
  folders.nextPick(folder)
  await backup.choose()
  clock = new Date(2026, 11, 6 + daysLater, 9, 0)
  folder.setAccess('prompt')
  await backup.check()
  const container = document.createElement('div')
  document.body.append(container)
  const announce = vi.fn<(message: string, tone: 'positive' | 'negative') => void>()
  root = createRoot(container)
  root.render(
    <FolderBackupProvider backup={backup}>
      <h1 tabIndex={-1}>Bom dia.</h1>
      <FolderCopyNotice
        announce={announce}
        onLeave={() => {
          page.getByRole('heading', { name: 'Bom dia.' }).element().focus()
        }}
        fallback={<p>Lembrete de exportar.</p>}
      />
    </FolderBackupProvider>,
  )
  return { announce }
}

/** Presses "Permitir cópia" from the keyboard, as a person tabbing to it would. */
async function allowByKeyboard() {
  const button = page.getByRole('button', { name: 'Permitir cópia' })
  await expect.element(button).toBeVisible()
  ;(button.element() as HTMLElement).focus()
  await userEvent.keyboard('{Enter}')
}

describe('the Home line about the automatic copy', () => {
  it('asks for permission with one button when a copy is owed, and asks the browser only on click', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    const { announce } = await mount(folder, 8)

    await expect
      .element(page.getByText(/A cópia automática para a pasta Cópias espera sua permissão/u))
      .toBeVisible()
    expect(folder.requests).toBe(0)

    await userEvent.click(page.getByRole('button', { name: 'Permitir cópia' }))

    await expect
      .poll(() => announce.mock.calls)
      .toEqual([['Cópia salva na pasta Cópias.', 'positive']])
    expect(folder.requests).toBe(1)
    expect(folder.writes).toBe(2)
  })

  it('is the only sentence about copies while it asks: the reminder to export waits', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folder, 8)

    await expect.element(page.getByRole('button', { name: 'Permitir cópia' })).toBeVisible()
    expect(page.getByText('Lembrete de exportar.').query()).toBeNull()
  })

  it('leaves the line to the reminder to export while no copy is owed', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folder, 2)

    await expect.element(page.getByText('Lembrete de exportar.')).toBeVisible()
    expect(page.getByRole('button', { name: 'Permitir cópia' }).query()).toBeNull()
  })

  it('once the copy is made, the keyboard goes to a place that stays, never to the page', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    const { announce } = await mount(folder, 8)

    await allowByKeyboard()

    await expect.poll(() => announce.mock.calls.length).toBe(1)
    await expect
      .element(page.getByRole('button', { name: 'Permitir cópia' }))
      .not.toBeInTheDocument()
    await expect
      .poll(() => document.activeElement)
      .toBe(page.getByRole('heading', { name: 'Bom dia.' }).element())
  })

  it('says it plainly when the person does not allow it, and keeps the keyboard on the page', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    folder.answerRequest('denied')
    const { announce } = await mount(folder, 8)

    await allowByKeyboard()

    await expect
      .poll(() => announce.mock.calls)
      .toEqual([['A cópia não foi feita. Veja o que houve em Configurações › Dados.', 'negative']])
    await expect
      .poll(() => document.activeElement)
      .toBe(page.getByRole('heading', { name: 'Bom dia.' }).element())
  })

  it('keeps the keyboard on the button when the browser still waits for an answer', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    folder.answerRequest('prompt')
    const { announce } = await mount(folder, 8)

    await allowByKeyboard()

    await expect.poll(() => announce.mock.calls.length).toBe(1)
    const button = page.getByRole('button', { name: 'Permitir cópia' })
    await expect.element(button).toBeVisible()
    await expect.poll(() => document.activeElement).toBe(button.element())
  })
})
