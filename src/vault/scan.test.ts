import { describe, expect, it } from 'vitest'
import { MAX_NESTING, inlineSpans, scanBody } from './scan'
import { compose, seededRandom } from './testing/random'

const taskLines = (body: string) => scanBody(body).tasks.map((task) => task.line)

describe('scanBody: HTML blocks hide tasks as CommonMark reads them', () => {
  it.each([
    ['a raw text block until its closing tag', '<pre>\n- [ ] x\n</PRE> fim\n- [ ] y', [3]],
    ['a raw text block closed on its own line', '<script>a</script>\n- [ ] y', [1]],
    ['a processing instruction', '<?php\n- [ ] x\n?>\n- [ ] y', [3]],
    ['a declaration', '<!DOCTYPE\n- [ ] x\n>\n- [ ] y', [3]],
    ['a CDATA section', '<![CDATA[\n- [ ] x\n]]>\n- [ ] y', [3]],
    ['a block tag until a blank line', '<details>\n- [ ] x\n\n- [ ] y', [3]],
    ['a bare tag on its own line', '<span class="a" data-x=1>\n- [ ] x\n\n- [ ] y', [3]],
    ['a closing tag on its own line', '</span>\n- [ ] x\n\n- [ ] y', [3]],
    ['a block tag cut by a comment block', '<div>\n- [ ] x\n%%\nc\n%%\n- [ ] y', [5]],
  ])('%s', (_name, body, lines) => {
    expect(taskLines(body)).toEqual(lines)
  })

  it('does not let a bare tag interrupt a paragraph', () => {
    expect(taskLines('texto\n<span>\n- [ ] x')).toEqual([2])
  })

  it('does not read a tag-like line that is not a whole tag as an HTML block', () => {
    expect(taskLines('<span\n- [ ] x')).toEqual([1])
    expect(taskLines('<a> texto\n- [ ] x')).toEqual([1])
  })
})

describe('scanBody: nesting', () => {
  it(`reads containers nested deeper than ${String(MAX_NESTING)} as text`, () => {
    const deep = (levels: number) => `${'> '.repeat(levels)}- [ ] x`
    expect(taskLines(deep(MAX_NESTING - 1))).toEqual([0])
    expect(taskLines(deep(MAX_NESTING + 5))).toEqual([])
  })

  it('splits a tab between a container and the content after it', () => {
    expect(taskLines('>\t- [ ] x')).toEqual([0])
    expect(taskLines('-\t\t[ ] x')).toEqual([])
    expect(taskLines('- a\n\t- [ ] b')).toEqual([1])
  })

  it('keeps blank lines in an item with content, not in one that has only its marker', () => {
    const depths = (body: string) => scanBody(body).tasks.map((task) => task.depth)
    expect(depths('- [ ] a\n\n  - [ ] b')).toEqual([0, 1])
    expect(depths('- [ ] a\n  - [ ] b\n\n\n    - [ ] c')).toEqual([0, 1, 2])
    // An empty item ends at a blank line: what follows is a list of its own.
    expect(taskLines('-\n\n  - [ ] x')).toEqual([2])
    expect(scanBody('-\n\n  ```\n  [[A]]').links).toHaveLength(0)
    expect(scanBody('-\n\n\n      [[A]]').links).toHaveLength(1)
  })
})

describe('scanBody: invariants for generated bodies', () => {
  const fragments = [
    '- [ ] t',
    '  - [x] u',
    '> ',
    '1. ',
    '    ',
    '\t',
    '\n',
    '\r\n',
    '\r',
    '\n\n',
    '```\n',
    '~~~\n',
    '%%',
    '%%\n',
    '<!--',
    '-->',
    '<div>\n',
    '<pre>',
    '`',
    '``',
    '[[A]]',
    '![[B|c]]',
    '\\',
    'texto ',
    '# ',
    '---\n',
    '|',
  ]
  it('gives ordered, non-overlapping spans, links inside the body and tasks on their lines', () => {
    const random = seededRandom(3)
    for (let run = 0; run < 4000; run++) {
      const body = compose(random, fragments, 24)
      const scan = scanBody(body)
      let previous = 0
      for (const span of scan.spans) {
        expect(span.start, JSON.stringify(body)).toBeGreaterThanOrEqual(previous)
        expect(span.end).toBeGreaterThan(span.start)
        expect(span.end).toBeLessThanOrEqual(body.length)
        previous = span.end
      }
      for (const { link } of scan.links) expect(body.slice(link.start, link.end)).toBe(link.raw)
      let line = -1
      for (const task of scan.tasks) {
        expect(task.line).toBeGreaterThan(line)
        line = task.line
        expect(body.slice(task.lineStart, task.lineEnd)).not.toMatch(/[\r\n]/u)
        expect(body[task.box]).toBe('[')
        expect(task.box).toBeLessThan(task.lineEnd)
      }
      for (const fence of scan.fences) expect(fence.end).toBeLessThanOrEqual(body.length)
    }
  })
})

describe('inlineSpans', () => {
  it('reads one paragraph of a string alone', () => {
    expect(inlineSpans('a `b` %%c%% <!-- d --> [[E]]')).toEqual([
      { kind: 'code', start: 2, end: 5 },
      { kind: 'comment', start: 6, end: 11 },
      { kind: 'html-comment', start: 12, end: 22 },
      { kind: 'wikilink', start: 23, end: 28 },
    ])
    expect(inlineSpans('a `b` c', 4)).toEqual([])
  })
})

describe('fences', () => {
  it('records depth, indentation, info string and content of each fenced block', () => {
    const body =
      '  ```quiz  extra \nid: 1\n  ```\n\n- item\n\n  ~~~\n  x\n> ```py\n> y\n\n````md\nz'
    const fences = scanBody(body).fences
    const read = fences.map((fence) => ({
      block: body.slice(fence.start, fence.end),
      content: body.slice(fence.contentStart, fence.contentEnd),
      depth: fence.depth,
      indent: fence.indent,
      info: fence.info,
      closed: fence.closed,
    }))
    expect(read).toEqual([
      {
        block: '  ```quiz  extra \nid: 1\n  ```\n',
        content: 'id: 1\n',
        depth: 0,
        indent: 2,
        info: 'quiz  extra',
        closed: true,
      },
      { block: '  ~~~\n  x\n', content: '  x\n', depth: 1, indent: 0, info: '', closed: false },
      { block: '> ```py\n> y\n', content: '> y\n', depth: 1, indent: 0, info: 'py', closed: false },
      { block: '````md\nz', content: 'z', depth: 0, indent: 0, info: 'md', closed: false },
    ])
    // A fence at the margin after a list (past a blank line, which keeps the item open) closes the
    // list: it is at the top level, not inside the item.
    expect(scanBody('- a\n- b\n\n```card\nx\n```\n').fences.map((fence) => fence.depth)).toEqual([
      0,
    ])
    expect(scanBody('- a\n\n> ```\n> x\n').fences.map((fence) => fence.depth)).toEqual([1])
    expect(scanBody('```').fences).toEqual([
      {
        start: 0,
        end: 3,
        depth: 0,
        indent: 0,
        info: '',
        contentStart: 3,
        contentEnd: 3,
        closed: false,
      },
    ])
  })
})
