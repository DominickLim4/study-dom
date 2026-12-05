import { describe, expect, it } from 'vitest'
import { FACE_IDS } from '@/ui/faces'
import { noteFacesOf } from './faces'

describe('noteFacesOf', () => {
  it('reads the faces a note picked', () => {
    expect(noteFacesOf('---\nid: 1\nfont-title: fraunces\nfont-text: newsreader\n---\n')).toEqual({
      title: 'fraunces',
      text: 'newsreader',
    })
    expect(noteFacesOf('---\r\nfont-text: "bricolage" # escolhida\r\n---\r\n')).toEqual({
      title: null,
      text: 'bricolage',
    })
  })

  it('ignores what it cannot show: no frontmatter, an unknown face, an unreadable block (N3)', () => {
    expect(noteFacesOf(null)).toEqual({ title: null, text: null })
    expect(noteFacesOf('---\nfont-title: comic-sans\nfont-text: Jost\n---\n')).toEqual({
      title: null,
      text: null,
    })
    expect(noteFacesOf('---\nfont-title: jost\nfont-title: bodoni\n---\n')).toEqual({
      title: null,
      text: null,
    })
    expect(noteFacesOf('---\n{font-title: jost}\n---\n')).toEqual({ title: null, text: null })
  })

  it('knows the faces, by the ids the files use (the first five as they always were)', () => {
    expect(FACE_IDS.slice(0, 5)).toEqual(['bodoni', 'fraunces', 'newsreader', 'jost', 'bricolage'])
  })

  it('reads a title-only face for titles, and not for text', () => {
    expect(noteFacesOf('---\nfont-title: caveat\nfont-text: caveat\n---\n')).toEqual({
      title: 'caveat',
      text: null,
    })
    expect(noteFacesOf('---\nfont-text: eb-garamond\n---\n')).toEqual({
      title: null,
      text: 'eb-garamond',
    })
  })
})
