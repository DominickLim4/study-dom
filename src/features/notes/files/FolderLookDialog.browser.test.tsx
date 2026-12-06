import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { TooltipProvider } from '@/ui'
import {
  readFolderAppearance,
  writeFolderAppearance,
  type FolderAppearance,
  type FolderAppearancePatch,
} from '@/vault'
import { FolderLookDialog } from './FolderLookDialog'

const FOLDER = 'notes/Química'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

async function mount(appearance: FolderAppearance) {
  const fs: VaultFS = createMemoryVaultFS()
  await fs.write(`${FOLDER}/Ácidos.md`, 'Ácidos.\n')
  await writeFolderAppearance(fs, FOLDER, appearance)
  const saved: FolderAppearancePatch[] = []
  let closed = 0
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <TooltipProvider>
      <FolderLookDialog
        name="Química"
        appearance={appearance}
        onSave={async (patch) => {
          saved.push(patch)
          await writeFolderAppearance(fs, FOLDER, patch)
          return { ok: true }
        }}
        onClose={() => {
          closed += 1
        }}
      />
    </TooltipProvider>,
  )
  await expect.element(page.getByRole('dialog')).toBeVisible()
  return { fs, saved, closed: () => closed }
}

describe('the folder look dialog in a browser', () => {
  it('saves only the colour the person changed, keeping an icon another device chose meanwhile', async () => {
    const { fs, closed } = await mount({ icon: 'book-open', color: 'teal' })
    // Another device changes the icon while the dialog is open.
    await writeFolderAppearance(fs, FOLDER, { icon: 'atom' })

    await userEvent.click(page.getByRole('radio', { name: 'Azul' }))
    await userEvent.click(page.getByRole('button', { name: 'Salvar' }))

    await expect.poll(closed).toBe(1)
    expect((await readFolderAppearance(fs, FOLDER)).appearance).toEqual({
      icon: 'atom',
      color: 'blue',
    })
  })

  it('clears the colour taken back to the default, and only it', async () => {
    const { fs, saved, closed } = await mount({ icon: 'book-open', color: 'teal' })
    await writeFolderAppearance(fs, FOLDER, { icon: 'atom' })

    await userEvent.click(page.getByRole('radio', { name: 'Padrão' }))
    await userEvent.click(page.getByRole('button', { name: 'Salvar' }))

    await expect.poll(closed).toBe(1)
    expect(saved).toEqual([{ color: null }])
    expect((await readFolderAppearance(fs, FOLDER)).appearance).toEqual({
      icon: 'atom',
      color: null,
    })
  })

  it('writes nothing when saved without a change', async () => {
    const { fs, saved, closed } = await mount({ icon: 'book-open', color: 'teal' })
    await writeFolderAppearance(fs, FOLDER, { color: 'purple' })

    await userEvent.click(page.getByRole('button', { name: 'Salvar' }))

    await expect.poll(closed).toBe(1)
    expect(saved).toEqual([])
    expect((await readFolderAppearance(fs, FOLDER)).appearance).toEqual({
      icon: 'book-open',
      color: 'purple',
    })
  })
})
