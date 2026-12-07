import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  createMemoryPlatform,
  createMemoryVaultFS,
  createMemoryVaultFolders,
  type MemoryVaultFolders,
} from '@/platform/memory/memory'
import { SessionProvider, createSession, type Session } from '@/session'
import { TooltipProvider } from '@/ui'
import { createVault, exportVault } from '@/vault'
import { ImportVault } from './ImportVault'
import { ChooseVaultFolder, VaultFolderRow } from './VaultFolderChooser'

// On the computer the vault is a folder the person picks in the system's dialog. The memory
// stand-in for that dialog answers with the folder it was told to.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const now = new Date('2026-12-06T10:00:00Z')

async function mount(
  ui: 'choose' | 'row' | 'import',
  { open = false } = {},
): Promise<{ session: Session; folders: MemoryVaultFolders }> {
  const folders = createMemoryVaultFolders()
  const platform = createMemoryPlatform({ vaultFolders: folders })
  const session = createSession(platform, { save: () => undefined, now: () => now })
  await session.open()
  if (open) {
    folders.nextPick('Atual')
    const picked = await folders.pick()
    if (picked === null) throw new Error('the memory dialog picks what it was told')
    await session.useFolder(picked)
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <TooltipProvider>
        {ui === 'choose' ? <ChooseVaultFolder /> : null}
        {ui === 'row' ? <VaultFolderRow /> : null}
        {ui === 'import' ? <ImportVault /> : null}
      </TooltipProvider>
    </SessionProvider>,
  )
  return { session, folders }
}

describe('choosing the vault folder', () => {
  it('makes an empty folder the vault and opens it', async () => {
    const { session, folders } = await mount('choose')
    folders.nextPick('Estudos')

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta do cofre' }))

    await expect.poll(() => session.getSnapshot().state.status).toBe('ready')
    expect(await folders.current()).toMatchObject({ name: 'Estudos' })
  })

  it('does nothing when the dialog is cancelled', async () => {
    const { session, folders } = await mount('choose')
    folders.nextPick(null)

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta do cofre' }))

    await expect
      .element(page.getByRole('button', { name: 'Escolher pasta do cofre' }))
      .toBeEnabled()
    expect(page.getByRole('alert').query()).toBeNull()
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
  })

  it('refuses a folder with other files, naming it, and changes nothing', async () => {
    const { session, folders } = await mount('choose')
    await folders.folder('Documentos').write('carta.docx', 'x')
    folders.nextPick('Documentos')

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta do cofre' }))

    await expect.element(page.getByRole('alert')).toMatchTextContent(/“Documentos” já tem outros/)
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
    expect(await folders.current()).toBeNull()
  })

  it('refuses a whole drive with a message of its own', async () => {
    const { session, folders } = await mount('choose')
    folders.nextPick('E:\\', 'drive')

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta do cofre' }))

    await expect.element(page.getByRole('alert')).toMatchTextContent(/unidade inteira/)
    expect(page.getByRole('alert').element().textContent).not.toMatch(/outros arquivos/)
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
  })

  it('says why a link or a folder it cannot open is refused, not that the dialog failed', async () => {
    const { session, folders } = await mount('choose')
    folders.nextPick('Atalho', 'unusable')

    await userEvent.click(page.getByRole('button', { name: 'Escolher pasta do cofre' }))

    await expect.element(page.getByRole('alert')).toMatchTextContent(/“Atalho”/)
    expect(page.getByRole('alert').element().textContent).not.toMatch(/janela/)
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
  })
})

describe('the vault folder in Configurações › Dados', () => {
  it('shows the folder in use', async () => {
    await mount('row', { open: true })

    await expect.element(page.getByText('C:\\Pastas\\Atual')).toBeVisible()
  })

  it('asks before starting from nothing in an empty folder, and keeps the old one', async () => {
    const { session, folders } = await mount('row', { open: true })
    const before = session.getSnapshot().state
    folders.nextPick('Nova')

    await userEvent.click(page.getByRole('button', { name: 'Trocar pasta…' }))
    const confirm = page.getByRole('alertdialog', { name: 'Começar do zero nesta pasta?' })
    await expect.element(confirm).toMatchTextContent(/“Nova” está vazia/)
    await userEvent.click(confirm.getByRole('button', { name: 'Cancelar' }))

    expect(await folders.current()).toMatchObject({ name: 'Atual' })
    expect(session.getSnapshot().state).toBe(before)
  })

  it('switches to a folder that already holds a vault without asking', async () => {
    const { session, folders } = await mount('row', { open: true })
    const other = await createVault(folders.folder('Drive'), now)
    folders.nextPick('Drive')

    await userEvent.click(page.getByRole('button', { name: 'Trocar pasta…' }))

    await expect.poll(async () => (await folders.current())?.name).toBe('Drive')
    const state = session.getSnapshot().state
    expect(state.status === 'ready' && state.vault.info.vaultId).toBe(other.info.vaultId)
  })
})

describe('restoring a copy on the computer', () => {
  async function archive(): Promise<Uint8Array> {
    const fs = createMemoryVaultFS()
    await createVault(fs, now)
    await fs.write('notes/grafos.md', '# Grafos\n')
    return exportVault(fs)
  }

  async function upload(bytes: Uint8Array): Promise<void> {
    await userEvent.upload(
      page.getByLabelText('Arquivo da cópia de segurança'),
      new File([bytes as Uint8Array<ArrayBuffer>], 'study-dom-export.zip', {
        type: 'application/zip',
      }),
    )
  }

  it('brings the copy into an empty folder it asks for', async () => {
    const { session, folders } = await mount('import')
    await upload(await archive())
    folders.nextPick('Restaurada')

    const confirm = page.getByRole('alertdialog', { name: 'Restaurar numa pasta vazia?' })
    await userEvent.click(confirm.getByRole('button', { name: 'Escolher pasta vazia…' }))

    await expect.poll(() => session.getSnapshot().state.status).toBe('ready')
    expect((await folders.folder('Restaurada').readText('notes/grafos.md')).text).toBe('# Grafos\n')
  })

  it('keeps asking when the folder picked is not empty', async () => {
    const { folders } = await mount('import')
    await createVault(folders.folder('Drive'), now)
    await upload(await archive())
    folders.nextPick('Drive')

    const confirm = page.getByRole('alertdialog', { name: 'Restaurar numa pasta vazia?' })
    await userEvent.click(confirm.getByRole('button', { name: 'Escolher pasta vazia…' }))

    await expect.element(confirm.getByRole('alert')).toMatchTextContent(/“Drive” não está vazia/)
    expect(await folders.current()).toBeNull()
  })

  it('refuses a whole drive for the copy with the same message as for the vault', async () => {
    const { folders } = await mount('import')
    await upload(await archive())
    folders.nextPick('E:\\', 'drive')

    const confirm = page.getByRole('alertdialog', { name: 'Restaurar numa pasta vazia?' })
    await userEvent.click(confirm.getByRole('button', { name: 'Escolher pasta vazia…' }))

    await expect.element(confirm.getByRole('alert')).toMatchTextContent(/unidade inteira/)
    expect(await folders.current()).toBeNull()
  })
})
