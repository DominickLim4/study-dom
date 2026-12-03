import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { SessionProvider, createSession, type Session } from '@/session'
import { TooltipProvider } from '@/ui'
import { createVault, exportVault } from '@/vault'
import { ImportVault } from './ImportVault'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

async function mount(): Promise<Session> {
  const platform = createMemoryPlatform()
  const session = createSession(platform, { save: () => undefined })
  await session.open()
  await session.create()
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <TooltipProvider>
        <ImportVault />
      </TooltipProvider>
    </SessionProvider>,
  )
  return session
}

async function archive(): Promise<{ bytes: Uint8Array; vaultId: string }> {
  const fs = createMemoryVaultFS()
  const vault = await createVault(fs, new Date('2026-11-20T10:00:00Z'))
  await fs.write('notes/grafos.md', '# Grafos\n')
  return { bytes: await exportVault(fs), vaultId: vault.info.vaultId }
}

function file(bytes: Uint8Array, name: string): File {
  return new File([bytes as Uint8Array<ArrayBuffer>], name, { type: 'application/zip' })
}

describe('importing a vault', () => {
  it('refuses a file that is not a zip, before asking anything', async () => {
    const session = await mount()
    const before = session.getSnapshot().state

    await userEvent.upload(
      page.getByLabelText('Arquivo da cópia de segurança'),
      file(new TextEncoder().encode('texto qualquer'), 'notas.zip'),
    )

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/não é uma cópia de segurança do study-dom/)
    expect(page.getByRole('alertdialog').query()).toBeNull()
    expect(session.getSnapshot().state).toBe(before)
  })

  it('shows what the archive holds, then replaces the vault once confirmed', async () => {
    const session = await mount()
    const { bytes, vaultId } = await archive()

    await userEvent.upload(
      page.getByLabelText('Arquivo da cópia de segurança'),
      file(bytes, 'study-dom-export-2026-11-20.zip'),
    )

    const confirm = page.getByRole('alertdialog', { name: 'Substituir seus dados?' })
    await expect.element(confirm).toBeVisible()
    await expect.element(confirm).toMatchTextContent(/study-dom-export-2026-11-20\.zip/)
    await expect.element(confirm).toMatchTextContent(/2 arquivos/)
    await expect.element(confirm.getByRole('button', { name: 'Cancelar' })).toHaveFocus()

    await userEvent.click(confirm.getByRole('button', { name: 'Substituir meus dados' }))

    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(/Cópia restaurada: 2 arquivos\./)
    const { state } = session.getSnapshot()
    expect(state.status === 'ready' && state.vault.info.vaultId).toBe(vaultId)
  })

  it('keeps the vault when the confirmation is cancelled', async () => {
    const session = await mount()
    const before = session.getSnapshot().state
    const { bytes } = await archive()

    await userEvent.upload(
      page.getByLabelText('Arquivo da cópia de segurança'),
      file(bytes, 'a.zip'),
    )
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(session.getSnapshot().state).toBe(before)
  })
})
