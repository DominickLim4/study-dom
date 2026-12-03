import { describe, expect, it } from 'vitest'
import {
  applyFrontmatterEdits,
  frontmatterKeyValue,
  setFrontmatterKey,
  setFrontmatterText,
  type FrontmatterRefusal,
} from './frontmatter-edit'
import { splitFrontmatter } from './notes'

const BOM = '﻿'
const KEY = 'font-title'

function edited(text: string, key: string, value: string | null): string {
  const result = setFrontmatterKey(text, key, value)
  if (!result.ok) throw new Error(`refused: ${result.reason}`)
  return result.text
}

describe('setFrontmatterKey: setting a key', () => {
  it.each<[string, string, string]>([
    [
      'appends a missing key before the closing line',
      '---\nid: 1\ncreated: 2026-12-01\n---\n# Título\n',
      '---\nid: 1\ncreated: 2026-12-01\nfont-title: fraunces\n---\n# Título\n',
    ],
    [
      'replaces only the value of a present key',
      '---\nid: 1\nfont-title: bodoni\ntags: [a, b]\n---\ncorpo\n',
      '---\nid: 1\nfont-title: fraunces\ntags: [a, b]\n---\ncorpo\n',
    ],
    [
      'keeps a CRLF frontmatter CRLF, and a CRLF body as it is',
      '---\r\nid: 1\r\n---\r\ncorpo\r\nmais\r\n',
      '---\r\nid: 1\r\nfont-title: fraunces\r\n---\r\ncorpo\r\nmais\r\n',
    ],
    [
      'replaces a CRLF line keeping its CRLF',
      '---\r\nfont-title: jost\r\nid: 1\r\n---\r\n',
      '---\r\nfont-title: fraunces\r\nid: 1\r\n---\r\n',
    ],
    [
      'keeps a byte order mark before the frontmatter',
      `${BOM}---\nid: 1\n---\ncorpo`,
      `${BOM}---\nid: 1\nfont-title: fraunces\n---\ncorpo`,
    ],
    [
      'adds a block to a note without frontmatter',
      '# Título\n\ncorpo\n',
      '---\nfont-title: fraunces\n---\n# Título\n\ncorpo\n',
    ],
    ['adds a block to an empty file', '', '---\nfont-title: fraunces\n---\n'],
    [
      'adds a CRLF block to a CRLF note without frontmatter',
      'corpo\r\nmais\r\n',
      '---\r\nfont-title: fraunces\r\n---\r\ncorpo\r\nmais\r\n',
    ],
    [
      'adds a block after a byte order mark',
      `${BOM}corpo sem quebra`,
      `${BOM}---\nfont-title: fraunces\n---\ncorpo sem quebra`,
    ],
    [
      'edits a frontmatter that ends the file without a line break',
      '---\nid: 1\n---',
      '---\nid: 1\nfont-title: fraunces\n---',
    ],
    ['edits an empty frontmatter', '---\n---\ncorpo\n', '---\nfont-title: fraunces\n---\ncorpo\n'],
    [
      'does not take a similar key for the key',
      '---\nfont-titles: bodoni\nmy-font-title: x\n---\n',
      '---\nfont-titles: bodoni\nmy-font-title: x\nfont-title: fraunces\n---\n',
    ],
    [
      'keeps comments, blank lines and a comment after the value',
      '---\n# fontes\nid: 1\n\nfont-title: bodoni # escolhida\n---\n',
      '---\n# fontes\nid: 1\n\nfont-title: fraunces # escolhida\n---\n',
    ],
    [
      'keeps how the key itself is written',
      '---\nfont-title:   bodoni\n---\n',
      '---\nfont-title:   fraunces\n---\n',
    ],
    [
      'replaces a quoted value with a plain one on the same line',
      '---\nfont-title: "bodoni"\n---\n',
      '---\nfont-title: fraunces\n---\n',
    ],
    [
      'replaces an unknown value',
      '---\nfont-title: comic-sans\n---\n',
      '---\nfont-title: fraunces\n---\n',
    ],
    [
      'replaces an empty value',
      '---\nfont-title:\nid: 1\n---\n',
      '---\nfont-title: fraunces\nid: 1\n---\n',
    ],
    [
      'leaves a nested key with the same name alone',
      '---\nmeta:\n  font-title: jost\n---\n',
      '---\nmeta:\n  font-title: jost\nfont-title: fraunces\n---\n',
    ],
    [
      'appends after a block list at the top level',
      '---\ntags:\n- a\n- b\n---\n',
      '---\ntags:\n- a\n- b\nfont-title: fraunces\n---\n',
    ],
    [
      'keeps a body that starts with a horizontal rule',
      '---\n\ntexto\n',
      '---\nfont-title: fraunces\n---\n---\n\ntexto\n',
    ],
  ])('%s', (_name, before, after) => {
    expect(edited(before, KEY, 'fraunces')).toBe(after)
    // Nothing else moved: the body and every other line are as they were.
    expect(splitFrontmatter(after).body).toBe(
      splitFrontmatter(before).frontmatterRaw === null
        ? before.replace(BOM, '')
        : splitFrontmatter(before).body,
    )
  })

  it('reports no change when the value is already there', () => {
    const text = '---\r\nfont-title: fraunces # nota\r\n---\r\ncorpo'
    expect(setFrontmatterKey(text, KEY, 'fraunces')).toEqual({ ok: true, text, changed: false })
    const quoted = "---\nfont-title: 'fraunces'\n---\n"
    expect(setFrontmatterKey(quoted, KEY, 'fraunces')).toEqual({
      ok: true,
      text: quoted,
      changed: false,
    })
  })

  it('refuses a value that would need quoting', () => {
    expect(() => setFrontmatterKey('', KEY, 'two words')).toThrow(TypeError)
    expect(() => setFrontmatterKey('', KEY, '')).toThrow(TypeError)
    expect(() => setFrontmatterKey('', 'bad key', 'x')).toThrow(TypeError)
  })
})

describe('setFrontmatterKey: removing a key', () => {
  it.each<[string, string, string]>([
    [
      'removes only the key line',
      '---\nid: 1\nfont-title: bodoni\ntags: [a]\n---\ncorpo\n',
      '---\nid: 1\ntags: [a]\n---\ncorpo\n',
    ],
    [
      'removes a CRLF key line',
      '---\r\nid: 1\r\nfont-title: bodoni\r\n---\r\ncorpo\r\n',
      '---\r\nid: 1\r\n---\r\ncorpo\r\n',
    ],
    ['removes a block left empty', '---\nfont-title: bodoni\n---\n# Título\n', '# Título\n'],
    ['removes a CRLF block left empty', '---\r\nfont-title: x\r\n---\r\ncorpo\r\n', 'corpo\r\n'],
    [
      'removes a block left empty after a byte order mark',
      `${BOM}---\nfont-title: x\n---\ncorpo`,
      `${BOM}corpo`,
    ],
    ['removes a block that was the whole file', '---\nfont-title: x\n---', ''],
    [
      'keeps a block that still holds a comment',
      '---\n# só fontes\nfont-title: x\n---\ncorpo\n',
      '---\n# só fontes\n---\ncorpo\n',
    ],
    [
      'keeps an empty block when the body would be read as frontmatter without it',
      '---\nfont-title: x\n---\n---\na: 1\n---\n',
      '---\n---\n---\na: 1\n---\n',
    ],
    [
      'removes a key whose value is unknown',
      '---\nid: 1\nfont-title: comic-sans # outra versão\n---\n',
      '---\nid: 1\n---\n',
    ],
  ])('%s', (_name, before, after) => {
    expect(edited(before, KEY, null)).toBe(after)
  })

  it.each([
    ['no frontmatter', 'corpo\n'],
    ['key absent', '---\nid: 1\n---\ncorpo\n'],
    ['only a similar key', '---\nfont-titles: x\n---\n'],
  ])('changes nothing when the key is absent: %s', (_name, text) => {
    expect(setFrontmatterKey(text, KEY, null)).toEqual({ ok: true, text, changed: false })
  })

  it('round-trips a block it added', () => {
    for (const text of ['', 'corpo\n', 'a\r\nb\r\n', `${BOM}x`, '---\n\ntexto\n']) {
      expect(edited(edited(text, KEY, 'jost'), KEY, null)).toBe(text)
    }
  })
})

describe('setFrontmatterKey: what it refuses to edit', () => {
  it.each<[string, string, FrontmatterRefusal]>([
    ['a flow mapping', '---\n{id: 1, font-title: x}\n---\n', 'flow-style'],
    ['a flow mapping after a comment', '---\n# c\n{id: 1}\n---\n', 'flow-style'],
    ['a flow sequence', '---\n[a, b]\n---\n', 'flow-style'],
    ['a sequence at the top', '---\n- a\n- b\n---\n', 'not-a-mapping'],
    ['a plain scalar', '---\nsó texto\n---\n', 'not-a-mapping'],
    ['an explicit key', '---\n? font-title\n: x\n---\n', 'not-a-mapping'],
    ['a document marker', '---\nid: 1\n...\n---\n', 'not-a-mapping'],
    ['the key twice', '---\nfont-title: a\nid: 1\nfont-title: b\n---\n', 'duplicate-key'],
    ['the key twice, once quoted', '---\nfont-title: a\n"font-title": b\n---\n', 'duplicate-key'],
    ['a literal block value', '---\nfont-title: |\n  bodoni\n---\n', 'multi-line'],
    ['a folded block value', '---\nfont-title: >-\n  bodoni\n---\n', 'multi-line'],
    ['a value continued on the next line', '---\nfont-title: bodoni\n  moda\n---\n', 'multi-line'],
    ['a nested mapping value', '---\nfont-title:\n  name: x\n---\n', 'multi-line'],
    ['a list value', '---\nfont-title:\n- a\n---\n', 'multi-line'],
    ['an open quoted value', '---\nfont-title: "bodoni\n  moda"\n---\n', 'multi-line'],
    ['an open flow value', '---\nfont-title: [a,\n  b]\n---\n', 'multi-line'],
  ])('%s', (_name, text, reason) => {
    for (const value of ['fraunces', null]) {
      expect(setFrontmatterKey(text, KEY, value)).toEqual({ ok: false, reason })
    }
  })
})

describe('frontmatterKeyValue', () => {
  it.each<[string, string | null]>([
    ['---\nfont-title: fraunces\n---\n', 'fraunces'],
    ['---\r\nfont-title: fraunces # c\r\n---\r\n', 'fraunces'],
    ['---\nfont-title: "jost"\n---\n', 'jost'],
    ["---\nfont-title: 'jost'\n---\n", 'jost'],
    [`${BOM}---\nfont-title: jost\n---\n`, 'jost'],
    ['---\nfont-title:\n---\n', null],
    ['---\nfont-titles: jost\n---\n', null],
    ['---\nfont-title: a\nfont-title: b\n---\n', null],
    ['---\n{font-title: a}\n---\n', null],
    ['---\nfont-title: |\n  a\n---\n', null],
    ['font-title: jost\n', null],
    ['', null],
  ])('%j', (text, value) => {
    expect(frontmatterKeyValue(text, KEY)).toBe(value)
  })
})

describe('applyFrontmatterEdits', () => {
  it('applies each edit in turn and lists the ones it could not apply', () => {
    const edits = new Map<string, string | null>([
      ['font-title', 'fraunces'],
      ['font-text', null],
    ])
    expect(applyFrontmatterEdits('---\nfont-text: jost\nid: 1\n---\nx', edits)).toEqual({
      text: '---\nid: 1\nfont-title: fraunces\n---\nx',
      refused: [],
    })
    expect(applyFrontmatterEdits('---\n{id: 1}\n---\nx', edits)).toEqual({
      text: '---\n{id: 1}\n---\nx',
      refused: ['font-title', 'font-text'],
    })
  })
})

describe('setFrontmatterText', () => {
  it('writes any text as one JSON string line that reads back exactly', () => {
    const text = '---\ntype: deck\ntitle: Velho # nota\n---\nCorpo.\n'
    const value = 'Python: o "básico"\nsegunda linha'
    const result = setFrontmatterText(text, 'title', value)
    expect(result).toEqual({
      ok: true,
      changed: true,
      text: `---\ntype: deck\ntitle: ${JSON.stringify(value)} # nota\n---\nCorpo.\n`,
    })
    expect(setFrontmatterText(text, 'color', 'blue')).toMatchObject({
      text: '---\ntype: deck\ntitle: Velho # nota\ncolor: "blue"\n---\nCorpo.\n',
    })
    expect(setFrontmatterText(text, 'title', 'Velho')).toEqual({ ok: true, text, changed: false })
    expect(setFrontmatterText(text, 'title', null)).toMatchObject({
      text: '---\ntype: deck\n---\nCorpo.\n',
    })
    expect(setFrontmatterText('---\n{a: 1}\n---\n', 'title', 'x')).toEqual({
      ok: false,
      reason: 'flow-style',
    })
    expect(() => setFrontmatterText('', 'bad key', 'x')).toThrow(TypeError)
  })
})
