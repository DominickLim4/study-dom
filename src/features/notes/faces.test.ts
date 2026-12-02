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

  it('knows the five faces, by the ids the files use', () => {
    expect(FACE_IDS).toEqual(['bodoni', 'fraunces', 'newsreader', 'jost', 'bricolage'])
  })
})
