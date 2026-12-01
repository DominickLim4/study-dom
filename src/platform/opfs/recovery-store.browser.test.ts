import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { recoveryStoreContract } from '@/platform/testing/recovery-contract'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { isVaultFsError } from '@/platform/types'
import { createOpfsPlatform } from './opfs'
import { createWebRecoveryPage } from './recovery-store'

const namespaces: string[] = []

function freshNamespace(): string {
  const namespace = `test-${ulid()}`
  namespaces.push(namespace)
  return namespace
}

afterEach(() => {
  for (const namespace of namespaces.splice(0)) {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`${namespace}:`)) localStorage.removeItem(key)
    }
  }
})

recoveryStoreContract('localStorage', () => {
  const namespace = freshNamespace()
  return Promise.resolve({
    openPage: () => Promise.resolve(createWebRecoveryPage({ namespace })),
  })
})

/** A Storage whose writes fail as a full or a blocked one does. */
function failingStorage(error: () => unknown): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: () => {
      throw error()
    },
    removeItem: (key) => {
      values.delete(key)
    },
    clear: () => {
      values.clear()
    },
  }
}

describe('recovery storage in the browser', () => {
  it('is reached through the platform, one store per page and vault', async () => {
    const namespace = freshNamespace()
    const tab = createOpfsPlatform({ namespace })
    const other = createOpfsPlatform({ namespace })

    tab.recovery('v').set('notes/a.md', 'rascunho')

    expect(tab.recovery('v').get('notes/a.md')).toBe('rascunho')
    expect(other.recovery('v').keys()).toEqual([])
    expect(await other.recovery('v').adoptOrphans()).toEqual([])
    expect(Object.keys(localStorage).filter((key) => key.startsWith(`${namespace}:`))).toHaveLength(
      1,
    )
  })

  it('reports a full storage as quota and keeps working for reads', async () => {
    const page = createWebRecoveryPage({
      namespace: freshNamespace(),
      storage: () => failingStorage(() => new DOMException('full', 'QuotaExceededError')),
    })
    const store = page.recovery('v')

    expect(() => {
      store.set('a.md', 'x')
    }).toThrow(expect.objectContaining({ code: 'quota' }) as Error)
    expect(store.get('a.md')).toBeNull()
    expect(store.keys()).toEqual([])
    await page.close()
  })

  it('reports blocked site data as unavailable without throwing on reads', async () => {
    const page = createWebRecoveryPage({
      namespace: freshNamespace(),
      storage: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
    const store = page.recovery('v')

    let thrown: unknown
    try {
      store.set('a.md', 'x')
    } catch (error) {
      thrown = error
    }
    expect(isVaultFsError(thrown, 'unavailable')).toBe(true)
    expect(store.get('a.md')).toBeNull()
    expect(store.keys()).toEqual([])
    store.remove('a.md')
    expect(await store.adoptOrphans()).toEqual([])
    await page.close()
  })

  it('adopts nothing, and loses nothing, where Web Locks are missing', async () => {
    const namespace = freshNamespace()
    const gone = createWebRecoveryPage({ namespace })
    gone.recovery('v').set('a.md', 'kept')
    await gone.close()
    const page = createWebRecoveryPage({
      namespace,
      locks: () => {
        throw new Error('no locks here')
      },
    })

    expect(await page.recovery('v').adoptOrphans()).toEqual([])
    const next = createWebRecoveryPage({ namespace })
    expect(await next.recovery('v').adoptOrphans()).toEqual(['a.md'])
    await next.close()
    await page.close()
  })

  it('maps an unknown failure while writing to unavailable', async () => {
    const page = createWebRecoveryPage({
      namespace: freshNamespace(),
      storage: () => failingStorage(() => new Error('disk on fire')),
    })
    await expectVaultFsError(
      new Promise<void>((resolve) => {
        page.recovery('v').set('a.md', 'x')
        resolve()
      }),
      'unavailable',
    )
    await page.close()
  })
})
