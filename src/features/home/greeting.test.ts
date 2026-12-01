import { describe, expect, it } from 'vitest'
import { daysBetween, greetingFact, salutation } from './greeting'

const at = (iso: string) => new Date(iso)

describe('salutation', () => {
  it('follows the time of day', () => {
    expect(salutation(at('2026-12-01T04:59:00'))).toBe('Boa noite.')
    expect(salutation(at('2026-12-01T05:00:00'))).toBe('Bom dia.')
    expect(salutation(at('2026-12-01T11:59:00'))).toBe('Bom dia.')
    expect(salutation(at('2026-12-01T12:00:00'))).toBe('Boa tarde.')
    expect(salutation(at('2026-12-01T18:00:00'))).toBe('Boa noite.')
  })
})

describe('daysBetween', () => {
  it('counts calendar days, not 24-hour periods', () => {
    expect(daysBetween(at('2026-12-01T23:50:00'), at('2026-12-02T00:10:00'))).toBe(1)
    expect(daysBetween(at('2026-12-01T00:10:00'), at('2026-12-01T23:50:00'))).toBe(0)
    expect(daysBetween(at('2026-11-28T10:00:00'), at('2026-12-01T09:00:00'))).toBe(3)
  })
})

describe('greetingFact', () => {
  const now = at('2026-12-01T21:00:00')

  it('states an empty vault that was never exported', () => {
    expect(greetingFact({ contentFiles: 0, lastExportAt: null }, now)).toBe(
      'O vault está vazio e nunca foi exportado.',
    )
  })

  it('counts the files and dates the last export', () => {
    expect(greetingFact({ contentFiles: 1, lastExportAt: at('2026-12-01T08:00:00') }, now)).toBe(
      'O vault tem 1 arquivo e foi exportado hoje.',
    )
    expect(greetingFact({ contentFiles: 1204, lastExportAt: at('2026-11-30T08:00:00') }, now)).toBe(
      'O vault tem 1.204 arquivos e foi exportado ontem.',
    )
    expect(greetingFact({ contentFiles: 3, lastExportAt: at('2026-11-20T08:00:00') }, now)).toBe(
      'O vault tem 3 arquivos e foi exportado há 11 dias.',
    )
  })
})
