import { describe, expect, it } from 'vitest'
import {
  DEFAULT_READING,
  motionReduced,
  parseReadingPrefs,
  patchReadingPrefs,
  readingAttributes,
  sameReadingPrefs,
} from './reading'

describe('Leitura e visão preferences', () => {
  it('reads what was stored field by field, anything else as the default', () => {
    expect(parseReadingPrefs(undefined)).toEqual(DEFAULT_READING)
    expect(parseReadingPrefs('max')).toEqual(DEFAULT_READING)
    expect(
      parseReadingPrefs({
        textScale: 130,
        spacing: 'max',
        measure: 'wide',
        motion: 'reduce',
        contrast: true,
        largeTargets: true,
        celebrations: false,
      }),
    ).toEqual({
      textScale: 130,
      spacing: 'max',
      measure: 'wide',
      motion: 'reduce',
      contrast: true,
      largeTargets: true,
      celebrations: false,
    })
    // Off the scale, unknown names, wrong kinds.
    expect(
      parseReadingPrefs({
        textScale: 125,
        spacing: 'huge',
        measure: 3,
        motion: 'never',
        contrast: 'yes',
        celebrations: null,
      }),
    ).toEqual(DEFAULT_READING)
  })

  it('patches on top of what is there and compares field by field', () => {
    const patched = patchReadingPrefs(DEFAULT_READING, { textScale: 150, contrast: true })
    expect(patched).toEqual({ ...DEFAULT_READING, textScale: 150, contrast: true })
    expect(sameReadingPrefs(patched, DEFAULT_READING)).toBe(false)
    expect(sameReadingPrefs(patchReadingPrefs(patched, DEFAULT_READING), DEFAULT_READING)).toBe(
      true,
    )
  })

  it('reduces motion by the device choice, or by the system when it follows the system', () => {
    expect(motionReduced('system', true)).toBe(true)
    expect(motionReduced('system', false)).toBe(false)
    expect(motionReduced('reduce', false)).toBe(true)
    expect(motionReduced('full', true)).toBe(false)
  })

  it('writes nothing at the defaults but the motion, and every choice otherwise', () => {
    expect(readingAttributes(DEFAULT_READING, false)).toEqual({
      attributes: {
        'text-size': null,
        spacing: null,
        measure: null,
        motion: 'full',
        contrast: null,
        targets: null,
        celebrations: null,
      },
      textScale: 1,
    })
    expect(
      readingAttributes(
        {
          textScale: 140,
          spacing: 'more',
          measure: 'narrow',
          motion: 'system',
          contrast: true,
          largeTargets: true,
          celebrations: false,
        },
        true,
      ),
    ).toEqual({
      attributes: {
        'text-size': '140',
        spacing: 'more',
        measure: 'narrow',
        motion: 'reduce',
        contrast: 'more',
        targets: 'large',
        celebrations: 'off',
      },
      textScale: 1.4,
    })
  })
})
