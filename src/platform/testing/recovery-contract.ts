import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RecoveryStore } from '@/platform/types'

/** One page (browser tab) of the app on a device. */
export interface RecoveryPage {
  recovery(vaultId: string): RecoveryStore
  /** Ends the page as closing its tab would: its entries stay on the device. */
  close(): Promise<void>
}

/** A device whose pages share one recovery storage. */
export interface RecoveryDevice {
  openPage(): Promise<RecoveryPage>
}

const VAULT = '01JF0000000000000000000001'
const OTHER_VAULT = '01JF0000000000000000000002'

/** Behavior every RecoveryStore shares, on memory and in the browser. */
export function recoveryStoreContract(name: string, make: () => Promise<RecoveryDevice>): void {
  describe(`RecoveryStore contract: ${name}`, { timeout: 30_000 }, () => {
    let device: RecoveryDevice
    const open: RecoveryPage[] = []

    async function page(): Promise<RecoveryPage> {
      const opened = await device.openPage()
      open.push(opened)
      return opened
    }

    beforeEach(async () => {
      device = await make()
    })

    afterEach(async () => {
      for (const opened of open.splice(0)) await opened.close()
    })

    it('keeps text under a key until it is removed', async () => {
      const store = (await page()).recovery(VAULT)
      expect(store.get('notes/a.md')).toBeNull()
      expect(store.keys()).toEqual([])

      store.set('notes/a.md', 'primeira')
      store.set('notes/a.md', 'segunda')
      store.set('notes/b.md', 'outra')

      expect(store.get('notes/a.md')).toBe('segunda')
      expect(store.keys().sort()).toEqual(['notes/a.md', 'notes/b.md'])

      store.remove('notes/a.md')
      store.remove('notes/never-there.md')
      expect(store.get('notes/a.md')).toBeNull()
      expect(store.keys()).toEqual(['notes/b.md'])
    })

    it('keeps any text exactly, including line breaks, JSON and every script', async () => {
      const store = (await page()).recovery(VAULT)
      const text = `{"doc":"Árvore AVL — 平衡二叉树 𝔸\\n"}\r\n\u0000\uFEFF tab\t:${'x'.repeat(10_000)}`
      store.set('notas/Árvore: AVL.md', text)
      expect(store.get('notas/Árvore: AVL.md')).toBe(text)
      expect(store.keys()).toEqual(['notas/Árvore: AVL.md'])
    })

    it('returns one store per vault, and keeps vaults apart', async () => {
      const opened = await page()
      opened.recovery(VAULT).set('a.md', 'vault 1')
      opened.recovery(OTHER_VAULT).set('a.md', 'vault 2')

      expect(opened.recovery(VAULT).get('a.md')).toBe('vault 1')
      expect(opened.recovery(OTHER_VAULT).get('a.md')).toBe('vault 2')
      expect(opened.recovery(VAULT).keys()).toEqual(['a.md'])
    })

    it('keeps each open page to its own entries', async () => {
      const first = (await page()).recovery(VAULT)
      const second = (await page()).recovery(VAULT)

      first.set('a.md', 'from the first page')

      expect(second.get('a.md')).toBeNull()
      expect(second.keys()).toEqual([])
      expect(await second.adoptOrphans()).toEqual([])
      expect(first.get('a.md')).toBe('from the first page')
    })

    it('hands the entries of a closed page to the next page that asks', async () => {
      const gone = await page()
      gone.recovery(VAULT).set('notes/a.md', 'typed before closing')
      gone.recovery(VAULT).set('notes/b.md', 'also typed')
      await gone.close()

      const next = (await page()).recovery(VAULT)
      const adopted = await next.adoptOrphans()

      expect(adopted.sort()).toEqual(['notes/a.md', 'notes/b.md'])
      expect(next.get('notes/a.md')).toBe('typed before closing')
      expect(next.keys().sort()).toEqual(['notes/a.md', 'notes/b.md'])
      expect(await next.adoptOrphans()).toEqual([])
      const third = (await page()).recovery(VAULT)
      expect(await third.adoptOrphans()).toEqual([])
    })

    it('adopts only the entries of the vault it was asked for', async () => {
      const gone = await page()
      gone.recovery(VAULT).set('a.md', 'vault 1')
      gone.recovery(OTHER_VAULT).set('a.md', 'vault 2')
      await gone.close()

      const next = await page()
      expect(await next.recovery(VAULT).adoptOrphans()).toEqual(['a.md'])
      expect(next.recovery(OTHER_VAULT).keys()).toEqual([])
      expect(await next.recovery(OTHER_VAULT).adoptOrphans()).toEqual(['a.md'])
      expect(next.recovery(OTHER_VAULT).get('a.md')).toBe('vault 2')
    })

    it('gives an adopted entry a new key when the page already uses its key', async () => {
      const gone = await page()
      gone.recovery(VAULT).set('a.md', 'from the closed page')
      await gone.close()
      const next = (await page()).recovery(VAULT)
      next.set('a.md', 'mine')

      const [adopted, ...more] = await next.adoptOrphans()

      expect(more).toEqual([])
      expect(adopted).toBeDefined()
      expect(adopted).not.toBe('a.md')
      expect(next.get(adopted ?? '')).toBe('from the closed page')
      expect(next.get('a.md')).toBe('mine')
    })

    it('lets only one of two pages adopt the same entry', async () => {
      const gone = await page()
      gone.recovery(VAULT).set('a.md', 'only once')
      await gone.close()
      const first = (await page()).recovery(VAULT)
      const second = (await page()).recovery(VAULT)

      const [byFirst, bySecond] = await Promise.all([first.adoptOrphans(), second.adoptOrphans()])

      expect([...byFirst, ...bySecond]).toEqual(['a.md'])
      const holder = byFirst.length === 1 ? first : second
      expect(holder.get('a.md')).toBe('only once')
    })
  })
}
