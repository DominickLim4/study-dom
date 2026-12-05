import { describe, expect, it } from 'vitest'
import { faceFor } from '@/ui/faces'
import { deriveTheme } from '@/ui/palette'
import { ACCENT_SWATCHES, FACE_PAIRINGS, PAPER_SWATCHES, swatchAcross } from './theme-swatches'

describe('what the creator suggests', () => {
  it('pairs every suggested paper with every suggested accent without adjusting either', () => {
    const adjusted: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      for (const paper of PAPER_SWATCHES[scheme]) {
        for (const accent of ACCENT_SWATCHES[scheme]) {
          const theme = deriveTheme({ scheme, paper, accent })
          if (theme.adjustments.length > 0) adjusted.push(`${scheme} ${paper} ${accent}`)
        }
      }
    }
    expect(adjusted).toEqual([])
  })

  it('has as many swatches in each scheme, so a colour keeps its place across them', () => {
    expect(PAPER_SWATCHES.light).toHaveLength(PAPER_SWATCHES.dark.length)
    expect(ACCENT_SWATCHES.light).toHaveLength(ACCENT_SWATCHES.dark.length)
    expect(swatchAcross(ACCENT_SWATCHES, 'light', '#b33552')).toBe('#f4a9c2')
    expect(swatchAcross(ACCENT_SWATCHES, 'dark', '#f4a9c2')).toBe('#b33552')
    expect(swatchAcross(PAPER_SWATCHES, 'light', '#123456')).toBe(PAPER_SWATCHES.dark[0])
  })

  it('pairs only faces made for the role they are given', () => {
    for (const pairing of FACE_PAIRINGS) {
      if (pairing.interface !== null) {
        expect(faceFor('interface', pairing.interface), pairing.id).toBe(pairing.interface)
      }
      if (pairing.titles !== null) {
        expect(faceFor('title', pairing.titles), pairing.id).toBe(pairing.titles)
      }
      if (pairing.text !== null)
        expect(faceFor('text', pairing.text), pairing.id).toBe(pairing.text)
    }
  })
})
