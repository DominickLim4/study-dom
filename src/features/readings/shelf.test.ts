import { describe, expect, it } from 'vitest'
import type { IndexedReading } from '@/vault'
import { nextStatus, readingShelves } from './shelf'

function reading(path: string, fields: Partial<IndexedReading> = {}): IndexedReading {
  return { path, title: path, status: 'quero', issues: [], size: 1, mtime: 1, ...fields }
}

describe('readingShelves', () => {
  it('puts what is being read first, then what is wanted, then what was read', () => {
    const shelves = readingShelves([
      reading('a', { status: 'lido' }),
      reading('b', { status: 'quero' }),
      reading('c', { status: 'lendo' }),
    ])
    expect(shelves.map((shelf) => [shelf.status, shelf.items.map((item) => item.path)])).toEqual([
      ['lendo', ['c']],
      ['quero', ['b']],
      ['lido', ['a']],
    ])
  })

  it('keeps every shelf, empty ones too, so the screen can say they are empty', () => {
    expect(readingShelves([]).map((shelf) => [shelf.status, shelf.items.length])).toEqual([
      ['lendo', 0],
      ['quero', 0],
      ['lido', 0],
    ])
  })

  it('lists the newest added first, then by title as a person reads it', () => {
    const [, wanted] = readingShelves([
      reading('x', { title: 'b', added: '2026-12-01' }),
      reading('y', { title: 'Á', added: '2026-12-01' }),
      reading('z', { title: 'c', added: '2026-12-05' }),
      reading('w', { title: 'd' }),
    ])
    expect(wanted?.items.map((item) => item.title)).toEqual(['c', 'Á', 'b', 'd'])
  })
})

describe('nextStatus', () => {
  it('moves a wanted reading to being read, and that to read', () => {
    expect(nextStatus('quero')).toBe('lendo')
    expect(nextStatus('lendo')).toBe('lido')
    expect(nextStatus('lido')).toBeNull()
  })
})
