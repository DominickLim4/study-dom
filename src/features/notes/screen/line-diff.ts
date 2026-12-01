/** Above this many line pairs left to compare, the middle is shown as changed without detail. */
export const DIFF_CELL_LIMIT = 4_000_000

export interface DiffLine {
  text: string
  /** The line is not in the other version (at this place). */
  changed: boolean
}

export interface LineDiff {
  mine: DiffLine[]
  theirs: DiffLine[]
  /** Lines marked as changed, on both sides. */
  changed: number
}

/**
 * Marks, in each of two texts, the lines the other one does not have. Equal lines at the start
 * and the end are set aside first (a conflict usually touches a few lines); the rest is compared
 * by longest common subsequence.
 */
export function lineDiff(mine: string, theirs: string): LineDiff {
  const a = mine.replace(/\n$/, '').split('\n')
  const b = theirs.replace(/\n$/, '').split('\n')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++
  }
  const midA = a.slice(head, a.length - tail)
  const midB = b.slice(head, b.length - tail)
  const keepA = new Array<boolean>(midA.length).fill(false)
  const keepB = new Array<boolean>(midB.length).fill(false)
  if ((midA.length + 1) * (midB.length + 1) <= DIFF_CELL_LIMIT) {
    const width = midB.length + 1
    const table = new Uint32Array((midA.length + 1) * width)
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        table[i * width + j] =
          midA[i] === midB[j]
            ? (table[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0)
      }
    }
    let i = 0
    let j = 0
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        keepA[i] = true
        keepB[j] = true
        i++
        j++
      } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
        i++
      } else {
        j++
      }
    }
  }
  const side = (lines: string[], middle: boolean[]): DiffLine[] =>
    lines.map((text, index) => ({
      text,
      changed: index >= head && index < lines.length - tail && !middle[index - head],
    }))
  const mineLines = side(a, keepA)
  const theirLines = side(b, keepB)
  return {
    mine: mineLines,
    theirs: theirLines,
    changed: [...mineLines, ...theirLines].filter((line) => line.changed).length,
  }
}
