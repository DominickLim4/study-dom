import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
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
  root = createRoot(container)
  root.render(
    <FolderBackupProvider backup={backup}>
      <FolderCopyNotice />
    </FolderBackupProvider>,
  )
}

describe('the Home line about the automatic copy', () => {
  it('asks for permission with one button when a copy is owed, and asks the browser only on click', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folder, 8)

    await expect
      .element(page.getByText(/A cópia automática para a pasta Cópias espera sua permissão/u))
      .toBeVisible()
    expect(folder.requests).toBe(0)

    await userEvent.click(page.getByRole('button', { name: 'Permitir cópia' }))

    await expect.element(page.getByRole('status')).toHaveTextContent('Cópia salva na pasta Cópias.')
    expect(folder.requests).toBe(1)
    expect(folder.writes).toBe(2)
  })

  it('says nothing while no copy is owed', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folder, 2)

    expect(document.body.textContent).toBe('')
  })

  it('says it plainly when the person does not allow it', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    folder.answerRequest('denied')
    await mount(folder, 8)

    await userEvent.click(page.getByRole('button', { name: 'Permitir cópia' }))

    await expect.element(page.getByRole('alert')).toMatchTextContent(/Configurações › Dados/u)
  })
})
