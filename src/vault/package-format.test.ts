import { describe, expect, it } from 'vitest'
import {
  BUNDLE_END,
  bundleSeparator,
  formatBundle,
  hasImageSignature,
  parseBundle,
} from './package-format'

const lesson = '---\ntype: lesson\ntitle: A\n---\nTexto.\n'

describe('parseBundle', () => {
  it('reads files between separators, up to the end line', () => {
    const text = [
      '=== arquivo: courses/a/course.md ===',
      '',
      '---',
      'type: course',
      '---',
      '- [[01-a]]',
      '',
      '  ==== ARQUIVO:courses/a/01-a.md ====  ',
      lesson.trimEnd(),
      BUNDLE_END,
      '',
    ].join('\n')
    expect(parseBundle(text)).toEqual({
      files: [
        { path: 'courses/a/course.md', line: 1, text: '---\ntype: course\n---\n- [[01-a]]\n' },
        { path: 'courses/a/01-a.md', line: 8, text: lesson },
      ],
      problems: [],
      notices: [],
    })
  })

  it('normalizes line breaks and a byte order mark', () => {
    const text = `\uFEFF${bundleSeparator('p/a.md')}\r\nlinha 1\rlinha 2\r\n${BUNDLE_END}\r\n`
    expect(parseBundle(text).files).toEqual([
      { path: 'p/a.md', line: 1, text: 'linha 1\nlinha 2\n' },
    ])
  })

  it('ignores a preamble and text after the end, and says so', () => {
    const text = `Aqui está o pacote:\n\n\`\`\`text\n${bundleSeparator('a.md')}\nx\n${BUNDLE_END}\n\`\`\`\nBons estudos!\n`
    const read = parseBundle(text)
    expect(read.problems).toEqual([])
    expect(read.files).toEqual([{ path: 'a.md', line: 4, text: 'x\n' }])
    expect(read.notices).toEqual([
      { line: 7, message: `1 line(s) after "${BUNDLE_END}" were ignored` },
      { line: 1, message: '1 line(s) before the first file were ignored' },
    ])
  })

  it('refuses a preamble line that looks like a broken separator', () => {
    const read = parseBundle(
      `== arquivo: a.md ==\nx\n${bundleSeparator('b.md')}\ny\n${BUNDLE_END}\n`,
    )
    expect(read.problems.map((problem) => [problem.code, problem.line])).toEqual([['format', 1]])
  })

  it('keeps separators inside a code block of a Markdown file as content', () => {
    const inner = ['```text', bundleSeparator('x.md'), BUNDLE_END, '```'].join('\n')
    const text = `${bundleSeparator('a.md')}\n${inner}\n~~~\n${BUNDLE_END}\n~~~\n${bundleSeparator('b.json')}\n\`\`\`\n${bundleSeparator('c.md')}\nz\n${BUNDLE_END}\n`
    const read = parseBundle(text)
    expect(read.problems).toEqual([])
    expect(read.files.map((file) => file.path)).toEqual(['a.md', 'b.json', 'c.md'])
    expect(read.files[0]?.text).toBe(`${inner}\n~~~\n${BUNDLE_END}\n~~~\n`)
    expect(read.files[1]?.text).toBe('```\n')
  })

  it('refuses text that seems cut off', () => {
    expect(parseBundle(`${bundleSeparator('a.md')}\nmeia frase`).problems).toEqual([
      {
        path: 'a.md',
        line: 2,
        code: 'truncated',
        message: `no "${BUNDLE_END}" line after "a.md": the text seems cut off`,
      },
    ])
    const open = parseBundle(
      `${bundleSeparator('a.md')}\n\`\`\`py\nx\n${bundleSeparator('b.md')}\ny\n${BUNDLE_END}\n`,
    )
    expect(open.problems.map((problem) => problem.code)).toEqual(['truncated'])
    expect(open.problems[0]?.message).toContain('a code block opened at line 2 never closes')
  })

  it('refuses empty files, repeated paths, missing paths and text without files', () => {
    const read = parseBundle(
      `${bundleSeparator('a.md')}\n\n\n=== arquivo: A.MD ===\nx\n=== arquivo:  ===\ny\n${BUNDLE_END}\n`,
    )
    expect(read.problems.map((problem) => [problem.code, problem.line])).toEqual([
      ['empty', 1],
      ['duplicate', 4],
      ['format', 6],
    ])
    expect(parseBundle('só texto\n').problems.map((problem) => problem.code)).toEqual(['format'])
    expect(parseBundle(`só texto\n${BUNDLE_END}\n`).problems.map((p) => p.code)).toEqual(['format'])
  })
})

describe('formatBundle', () => {
  it('writes text parseBundle reads back as the same files', () => {
    const files = [
      { path: 'courses/a/course.md', text: '---\ntype: course\n---\r\n\n- [[x]]\n\n\n' },
      { path: 'problems/p/tests.json', text: '{"v":1}' },
    ]
    expect(
      parseBundle(formatBundle(files)).files.map(({ path, text }) => ({ path, text })),
    ).toEqual([
      { path: 'courses/a/course.md', text: '---\ntype: course\n---\n\n- [[x]]\n' },
      { path: 'problems/p/tests.json', text: '{"v":1}\n' },
    ])
  })
})

describe('hasImageSignature', () => {
  it('checks the first bytes against the extension', () => {
    expect(
      hasImageSignature('.png', Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)),
    ).toBe(true)
    expect(hasImageSignature('.PNG', Uint8Array.of(0x89, 0x50))).toBe(false)
    expect(hasImageSignature('.webp', new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe(true)
    expect(hasImageSignature('.gif', new TextEncoder().encode('GIF89a'))).toBe(true)
    expect(hasImageSignature('.svg', new TextEncoder().encode('<svg'))).toBe(false)
  })
})
