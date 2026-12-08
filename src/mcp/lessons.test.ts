import { describe, expect, it } from 'vitest'
import { ToolInputError } from './errors'
import { TOOL_LIMITS } from './inputs'
import { describeProblems, lessonBody } from './lessons'

describe('lessonBody', () => {
  it('drops a byte order mark, uses LF and ends with a newline', () => {
    expect(lessonBody('\uFEFFUma linha\r\noutra', '"A"')).toBe('Uma linha\noutra\n')
  })

  it('refuses an empty lesson, one too large and one with its own frontmatter', () => {
    expect(() => lessonBody('  \n ', '"A"')).toThrow(ToolInputError)
    expect(() => lessonBody('x'.repeat(TOOL_LIMITS.maxLessonBytes + 1), '"A"')).toThrow(/divida-a/u)
    // Counted in bytes, not characters: two-byte letters fill the limit at half the length.
    expect(() => lessonBody('é'.repeat(TOOL_LIMITS.maxLessonBytes / 2 + 1), '"A"')).toThrow(
      ToolInputError,
    )
    expect(() => lessonBody('---\ntype: lesson\n---\nCorpo\n', '"A"')).toThrow(/frontmatter/u)
  })
})

describe('describeProblems', () => {
  it('names the lesson of each problem, or the package', () => {
    const text = describeProblems(
      [
        { path: 'courses/X/01-a.md', where: 'id', code: 'content', message: 'repetido' },
        { path: '', code: 'empty', message: 'vazio' },
      ],
      new Map([['courses/X/01-a.md', '"A"']]),
    )
    expect(text).toBe('"A" (id): repetido; pacote: vazio')
  })
})
