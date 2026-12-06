import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { CatalogEntry, SearchHit } from '@/vault'
import { CommandPalette, type PaletteVault } from './CommandPalette'

// While the index reads the vault for the first time, its catalog (and its search) answers only
// once every note is read: a palette opened and typed into before that must show what it finds as
// soon as the answer comes, without being typed into again.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

const problem: CatalogEntry = {
  kind: 'problem',
  path: 'problems/two-sum/problem.md',
  dir: 'problems/two-sum',
  title: 'Soma de dois',
}

describe('the palette while the index is still reading', () => {
  it('lists a catalog entry that arrives after the text was typed, chosen', async () => {
    const catalog = deferred<CatalogEntry[]>()
    const search = deferred<SearchHit[]>()
    const vault: PaletteVault = {
      list: () => Promise.resolve([{ path: 'notes/Grafos.md', title: 'Grafos' }]),
      catalog: () => catalog.promise,
      search: () => search.promise,
      recent: [],
      forgetRecent: () => undefined,
      open: () => undefined,
      openFound: () => undefined,
      create: () => undefined,
    }
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    root.render(<CommandPalette open onOpenChange={() => undefined} apple={false} vault={vault} />)
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    await expect.element(palette).toBeVisible()
    await userEvent.keyboard('soma')
    await expect.element(palette.getByRole('combobox')).toHaveValue('soma')

    catalog.resolve([problem])
    await expect
      .element(palette.getByRole('option', { name: /^Soma de dois, Problema$/ }))
      .toHaveAttribute('aria-selected', 'true')

    // The text search that answers later leaves the chosen row where it is.
    search.resolve([])
    await expect
      .element(palette.getByRole('option', { name: /^Soma de dois, Problema$/ }))
      .toHaveAttribute('aria-selected', 'true')
  })
})
