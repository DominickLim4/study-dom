import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { TooltipProvider } from '@/ui'
import { moveToTrash, type TrashItem } from '@/vault'
import { keepPreviousVersion } from '@/vault/trash'
import type { FileActions } from '@/features/notes/files/actions'
import { TrashView } from './TrashView'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

async function mount(seed: (fs: VaultFS) => Promise<void>) {
  const fs: VaultFS = createMemoryVaultFS()
  await seed(fs)
  const restored: TrashItem[] = []
  const actions = {
    restore: (item: TrashItem) => {
      restored.push(item)
      return Promise.resolve({ ok: true as const, restored: item.originalPath })
    },
    emptyTrash: () => Promise.resolve({ ok: true as const }),
  } as unknown as FileActions
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <TooltipProvider>
      <TrashView fs={fs} actions={actions} headingRef={null} />
    </TooltipProvider>,
  )
  return { restored }
}

const lead = () => page.getByText(/^\d+ ite(m|ns)\./)

describe('TrashView', () => {
  it('reads a deletion as before', async () => {
    await mount(async (fs) => {
      await fs.write('notes/Solta.md', 'solta\n')
      await moveToTrash(fs, 'notes/Solta.md')
    })

    await expect.element(page.getByText(/^Estava em notes · Excluído /)).toBeVisible()
    await expect
      .element(lead())
      .toHaveTextContent('1 item. Restaurar devolve cada um ao lugar de onde saiu.')
    await expect
      .element(page.getByRole('button', { name: 'Restaurar Solta', exact: true }))
      .toHaveTextContent('Restaurar')
    await expect.element(page.getByText(/Versão anterior/)).not.toBeInTheDocument()
  })

  it('reads a previous version as one, restored beside the current file', async () => {
    const { restored } = await mount(async (fs) => {
      await fs.write('notes/Aula.md', 'atual\n')
      await keepPreviousVersion(fs, 'notes/Aula.md', 'antes\n')
    })

    await expect
      .element(page.getByText(/^Estava em notes · Versão anterior, substituída /))
      .toBeVisible()
    await expect.element(page.getByText(/Excluído/)).not.toBeInTheDocument()
    await expect
      .element(lead())
      .toHaveTextContent(
        '1 item. É uma versão anterior: Restaurar a põe ao lado da versão atual, sem substituí-la.',
      )
    const restore = page.getByRole('button', {
      name: 'Restaurar ao lado: versão anterior de Aula',
    })
    await expect.element(restore).toHaveTextContent('Restaurar ao lado')
    await restore.hover()
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('Volta ao lado da versão atual, com um número no nome, sem substituí-la.')
    await restore.click()
    expect(restored.map((item) => item.replaced)).toEqual([true])
  })

  it('says both when deletions and previous versions are listed together', async () => {
    await mount(async (fs) => {
      await fs.write('notes/Aula.md', 'atual\n')
      await fs.write('notes/Solta.md', 'solta\n')
      await keepPreviousVersion(fs, 'notes/Aula.md', 'antes\n')
      await moveToTrash(fs, 'notes/Solta.md')
    })

    await expect
      .element(lead())
      .toHaveTextContent(
        '2 itens. Restaurar devolve o que foi excluído ao lugar de onde saiu e põe uma versão anterior ao lado da atual, sem substituí-la.',
      )
    await expect.element(page.getByRole('button', { name: 'Restaurar Solta' })).toBeVisible()
    await expect
      .element(page.getByRole('button', { name: 'Restaurar ao lado: versão anterior de Aula' }))
      .toBeVisible()
  })
})
