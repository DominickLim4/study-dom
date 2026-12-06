import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  createMemoryBackupFolder,
  createMemoryBackupFolders,
  createMemoryPlatform,
  type MemoryBackupFolders,
} from '@/platform/memory/memory'
import {
  FolderBackupProvider,
  SessionProvider,
  createFolderBackup,
  createSession,
  type FolderBackup,
} from '@/session'
import { TooltipProvider } from '@/ui'
import { FolderCopy } from './FolderCopy'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const today = new Date(2026, 11, 6, 9, 30)
/** What the names of the open vault's copies say of it: the end of its id, in lower case. */
let vaultTag = ''
const todayCopy = () => `study-dom-${vaultTag}-2026-12-06.zip`

/** The screen opens on an app that may have done things before (`before`), never checked since. */
async function mount(
  folders: MemoryBackupFolders | null,
  before?: (backup: FolderBackup) => Promise<unknown>,
): Promise<FolderBackup> {
  const platform = createMemoryPlatform(folders === null ? {} : { backupFolders: folders })
  const session = createSession(platform, { save: () => undefined, now: () => today })
  await session.open()
  await session.create()
  const state = session.getSnapshot().state
  vaultTag = state.status === 'ready' ? state.vault.info.vaultId.slice(-8).toLowerCase() : ''
  const backup = createFolderBackup({
    folders: platform.backupFolders,
    local: platform.local,
    session,
    now: () => today,
  })
  await before?.(backup)
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <FolderBackupProvider backup={backup}>
        <TooltipProvider>
          <FolderCopy />
        </TooltipProvider>
      </FolderBackupProvider>
    </SessionProvider>,
  )
  return backup
}

describe('Cópia automática in Configurações › Dados', () => {
  it('says plainly when the browser cannot do it, and offers nothing it cannot keep', async () => {
    await mount(null)

    await expect
      .element(page.getByRole('region', { name: 'Cópia automática' }))
      .toMatchTextContent(/funciona no Chrome e no Edge/u)
    expect(page.getByRole('button', { name: 'Escolher pasta' }).query()).toBeNull()
  })

  it('chooses a folder, copies into it at once and shows where and when', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folders)
    folders.nextPick(folder)

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent(`Cópia salva na pasta Cópias: ${todayCopy()}.`)
    expect(Object.keys(folder.listing())).toEqual([todayCopy()])
    const region = page.getByRole('region', { name: 'Cópia automática' })
    await expect.element(region).toMatchTextContent(/PastaCópias/u)
    await expect.element(region).toMatchTextContent(/Última cópia6 de dezembro de 2026, 09:30/u)
    await expect
      .element(page.getByRole('radio', { name: 'Toda semana' }))
      .toHaveAttribute('aria-checked', 'true')
  })

  it("shows the name this vault's copies have, which says whose they are", async () => {
    const folders = createMemoryBackupFolders()
    await mount(folders)
    folders.nextPick(createMemoryBackupFolder('Cópias'))

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))

    const region = page.getByRole('region', { name: 'Cópia automática' })
    await expect
      .element(region)
      .toMatchTextContent(
        new RegExp(
          [
            `Cada cópia é um arquivo como study-dom-${vaultTag}-\\d{4}-\\d{2}-\\d{2}\\.zip`,
            '; o código depois de study-dom é deste cofre\\. ',
            'Ficam as 10 cópias mais recentes dele; nada mais na pasta é apagado\\.',
          ].join(''),
          'u',
        ),
      )
  })

  it('reads the folder again when the screen opens', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folders, async (backup) => {
      folders.nextPick(folder)
      await backup.choose()
      folder.setAccess('denied')
    })

    await expect
      .element(page.getByText(/O navegador não deu permissão para gravar na pasta Cópias/u))
      .toBeVisible()
    await expect
      .element(page.getByRole('button', { name: 'Escolher a pasta de novo' }))
      .toBeVisible()
  })

  it('switches to a daily copy', async () => {
    const folders = createMemoryBackupFolders()
    const backup = await mount(folders)
    folders.nextPick(createMemoryBackupFolder('Cópias'))
    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))
    await expect.element(page.getByRole('radio', { name: 'Todo dia' })).toBeVisible()

    await userEvent.click(page.getByRole('radio', { name: 'Todo dia' }))

    await expect
      .element(page.getByRole('radio', { name: 'Todo dia' }))
      .toHaveAttribute('aria-checked', 'true')
    expect(backup.getSnapshot()).toMatchObject({ frequency: 'daily' })
  })

  it('asks for permission only when the person clicks "Permitir cópia"', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')
    const backup = await mount(folders)
    folders.nextPick(folder)
    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))
    await expect.element(page.getByRole('status')).toBeVisible()
    folder.setAccess('prompt')
    await backup.check()

    await expect
      .element(page.getByText('O navegador precisa da sua permissão para gravar na pasta Cópias.'))
      .toBeVisible()
    expect(folder.requests).toBe(0)
    await userEvent.click(page.getByRole('button', { name: 'Permitir cópia' }))

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent(`Cópia salva na pasta Cópias: ${todayCopy()}.`)
    expect(folder.requests).toBe(1)
    expect(folder.writes).toBe(2)
  })

  it('says when the folder is gone and offers to choose another', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')
    const backup = await mount(folders)
    folders.nextPick(folder)
    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))
    await expect.element(page.getByRole('status')).toBeVisible()
    folder.vanish()
    await backup.check()

    await expect.element(page.getByText(/A pasta Cópias não foi encontrada/u)).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Escolher outra pasta' })).toBeVisible()
  })

  it('explains a full disk after "Copiar agora", in words', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folders)
    folders.nextPick(folder)
    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))
    await expect.element(page.getByRole('status')).toBeVisible()
    folder.failWrites('quota')

    await userEvent.click(page.getByRole('button', { name: 'Copiar agora' }))

    await expect.element(page.getByRole('alert')).toMatchTextContent(/não coube no disco/u)
  })

  it('"Parar de copiar" forgets the folder and says the copies stay', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')
    await mount(folders)
    folders.nextPick(folder)
    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta' }))
    await expect.element(page.getByRole('status')).toBeVisible()

    await userEvent.click(page.getByRole('button', { name: 'Mais opções da cópia automática' }))
    await userEvent.click(page.getByRole('menuitem', { name: 'Parar de copiar' }))

    await expect.element(page.getByRole('status')).toMatchTextContent(/continuam lá/u)
    await expect.element(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
    expect(Object.keys(folder.listing())).toEqual([todayCopy()])
  })
})
