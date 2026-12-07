import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { createMemoryPlatform, createMemoryVaultFolders } from '@/platform/memory/memory'
import { SessionProvider, createSession } from '@/session'
import { TooltipProvider } from '@/ui'
import { VaultErrorScreen } from './VaultErrorScreen'

// On the computer the vault folder can go away (moved, renamed, a drive that is not there): the
// screen names the folder it looks for and lets the person pick it again.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

describe('the vault folder cannot be found', () => {
  it('names the folder it looks for, and offers to pick it or try again', async () => {
    const folders = createMemoryVaultFolders()
    const platform = createMemoryPlatform({ vaultFolders: folders })
    const session = createSession(platform, { save: () => undefined })
    await session.open()
    folders.nextPick('Drive')
    const picked = await folders.pick()
    if (picked === null) throw new Error('the memory dialog picks what it was told')
    await session.useFolder(picked)
    folders.lose('Drive')
    await session.open()
    expect(session.getSnapshot().state).toEqual({
      status: 'error',
      problem: { kind: 'folder-missing' },
    })

    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    root.render(
      <SessionProvider session={session} storage={platform.storage}>
        <TooltipProvider>
          <VaultErrorScreen problem={{ kind: 'folder-missing' }} />
        </TooltipProvider>
      </SessionProvider>,
    )

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('A pasta dos seus estudos não foi encontrada')
    await expect.element(page.getByText('C:\\Pastas\\Drive')).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Escolher a pasta…' })).toBeEnabled()
    await expect.element(page.getByRole('button', { name: 'Tentar de novo' })).toBeEnabled()
  })
})
