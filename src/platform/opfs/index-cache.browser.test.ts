import { createStore, set } from 'idb-keyval'
import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { createIndexedDbIndexCache } from './index-cache'

const databases: string[] = []

function freshDatabase(): string {
  const name = `test-${ulid()}-index`
  databases.push(name)
  return name
}

afterEach(() => {
  for (const name of databases.splice(0)) indexedDB.deleteDatabase(name)
})

const VAULT_A = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const VAULT_B = '01JE5Z1AXRQ2N4V6B8D0F2H4K7'
const data = { version: 1, entries: { 'a.md': { size: 1, mtime: 2, text: 'á' } } }

describe('IndexedDB index cache', () => {
  it('keeps one stored index per vault id, apart from the vault', async () => {
    const cache = createIndexedDbIndexCache(freshDatabase())

    expect(await cache.load(VAULT_A)).toBeNull()
    await cache.save(VAULT_A, data)
    await cache.save(VAULT_B, { version: 1, entries: {} })

    expect(await cache.load(VAULT_A)).toEqual(data)
    expect(await cache.load(VAULT_B)).toEqual({ version: 1, entries: {} })
    await cache.clear(VAULT_A)
    expect(await cache.load(VAULT_A)).toBeNull()
    expect(await cache.load(VAULT_B)).not.toBeNull()
  })

  it('survives a new handle on the same database, like a reload', async () => {
    const name = freshDatabase()
    await createIndexedDbIndexCache(name).save(VAULT_A, data)

    expect(await createIndexedDbIndexCache(name).load(VAULT_A)).toEqual(data)
  })

  it('returns null for a stored value that is not shaped like an index', async () => {
    const name = freshDatabase()
    const cache = createIndexedDbIndexCache(name)
    await cache.save(VAULT_A, data)
    const raw = createStore(name, 'indexes')
    for (const value of ['texto', null, [], { version: '1', entries: {} }, { version: 1 }]) {
      await set(VAULT_A, value, raw)
      expect(await cache.load(VAULT_A)).toBeNull()
    }
  })
})
