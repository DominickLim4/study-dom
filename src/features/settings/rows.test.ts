import { describe, expect, it } from 'vitest'
import { orderedRows, type OrderedRow } from './rows'

const row = (key: string, order: number): OrderedRow => ({ key, order, node: key })
const keys = (rows: readonly OrderedRow[]) => rows.map((entry) => entry.key)

describe('orderedRows', () => {
  it('keeps the section’s own rows when no module adds any', () => {
    expect(keys(orderedRows([row('attention', 10), row('reading', 20)], []))).toEqual([
      'attention',
      'reading',
    ])
  })

  it('puts a row at 15 between the first and the second', () => {
    const own = [row('attention', 10), row('reading', 20), row('guides', 30)]

    expect(keys(orderedRows(own, [row('sonda:aviso', 15)]))).toEqual([
      'attention',
      'sonda:aviso',
      'reading',
      'guides',
    ])
  })

  it('leaves the section’s own row first on a tie', () => {
    const own = [row('attention', 10), row('reading', 20)]

    expect(keys(orderedRows(own, [row('sonda:aviso', 20), row('blog:feed', 10)]))).toEqual([
      'attention',
      'blog:feed',
      'reading',
      'sonda:aviso',
    ])
  })

  it('puts two module rows at the same order by key', () => {
    expect(
      keys(orderedRows([], [row('sonda:b', 10), row('blog:z', 10), row('sonda:a', 10)])),
    ).toEqual(['blog:z', 'sonda:a', 'sonda:b'])
  })

  it('keeps the section’s own rows in the order given when they tie among themselves', () => {
    expect(keys(orderedRows([row('second', 10), row('first', 10)], []))).toEqual([
      'second',
      'first',
    ])
  })

  it('shows the module rows of a section whose own rows are absent', () => {
    expect(keys(orderedRows([], [row('sonda:copia', 10)]))).toEqual(['sonda:copia'])
  })
})
