import { describe, expect, it } from 'vitest'
import { DIFF_CELL_LIMIT, lineDiff } from './line-diff'

describe('line comparison of two versions', () => {
  it('marks only the lines each side does not share', () => {
    const diff = lineDiff('a\nb\nminha\nc\n', 'a\nb\noutra\nmais\nc\n')
    expect(diff.mine.filter((line) => line.changed).map((line) => line.text)).toEqual(['minha'])
    expect(diff.theirs.filter((line) => line.changed).map((line) => line.text)).toEqual([
      'outra',
      'mais',
    ])
    expect(diff.changed).toBe(3)
  })

  it('finds lines that moved apart in the middle', () => {
    const diff = lineDiff('x\n1\n2\n3\ny', 'x\n1\nnovo\n3\ny')
    expect(diff.mine.map((line) => line.changed)).toEqual([false, false, true, false, false])
    expect(diff.theirs.map((line) => line.changed)).toEqual([false, false, true, false, false])
  })

  it('keeps a shared line that the other side moved down', () => {
    const diff = lineDiff('x\nc', 'novo\nx\nc')
    expect(diff.mine.map((line) => line.changed)).toEqual([false, false])
    expect(diff.theirs.map((line) => line.changed)).toEqual([true, false, false])
  })

  it('reports equal texts as having no changed line, and an empty side as one empty line', () => {
    expect(lineDiff('igual\n', 'igual\n').changed).toBe(0)
    expect(lineDiff('', 'algo').mine).toEqual([{ text: '', changed: true }])
  })

  it('marks the whole middle of texts too long to compare line by line', () => {
    const size = Math.ceil(Math.sqrt(DIFF_CELL_LIMIT)) + 10
    const mine = ['início', ...Array.from({ length: size }, (_, i) => `m${String(i)}`), 'fim']
    const theirs = ['início', ...Array.from({ length: size }, (_, i) => `t${String(i)}`), 'fim']
    const diff = lineDiff(mine.join('\n'), theirs.join('\n'))
    expect(diff.mine[0]?.changed).toBe(false)
    expect(diff.mine.at(-1)?.changed).toBe(false)
    expect(diff.changed).toBe(2 * size)
  })
})
