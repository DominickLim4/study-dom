import { describe, expect, it } from 'vitest'
import { ExcerptCache } from './excerpts'

describe('ExcerptCache', () => {
  it('keeps the excerpts of two vaults apart, even for the same path and time', () => {
    const cache = new ExcerptCache(10)
    cache.set('vault-a', 'notes/Grafos.md', 1, 'Vértices e arestas.')
    expect(cache.get('vault-a', 'notes/Grafos.md', 1)).toBe('Vértices e arestas.')
    expect(cache.has('vault-b', 'notes/Grafos.md', 1)).toBe(false)
    expect(cache.get('vault-b', 'notes/Grafos.md', 1)).toBeUndefined()
  })

  it('reads a note again once it changed', () => {
    const cache = new ExcerptCache(10)
    cache.set('vault-a', 'notes/Grafos.md', 1, 'Antes.')
    expect(cache.has('vault-a', 'notes/Grafos.md', 2)).toBe(false)
  })

  it('forgets the excerpt used least recently past its limit', () => {
    const cache = new ExcerptCache(2)
    cache.set('v', 'a.md', 1, 'A')
    cache.set('v', 'b.md', 1, 'B')
    // Reading "a" makes "b" the oldest.
    expect(cache.get('v', 'a.md', 1)).toBe('A')
    cache.set('v', 'c.md', 1, 'C')
    expect(cache.size).toBe(2)
    expect(cache.has('v', 'b.md', 1)).toBe(false)
    expect(cache.get('v', 'a.md', 1)).toBe('A')
    expect(cache.get('v', 'c.md', 1)).toBe('C')
  })
})
