import { describe, expect, it } from 'vitest'
import { formatBytes, formatCount } from './format'
import { exportFailureMessage, importFailureMessage, settingsStrings } from './strings'

describe('formatBytes', () => {
  it('writes sizes in pt-BR, 1024-based', () => {
    expect(formatBytes(0)).toBe('0 bytes')
    expect(formatBytes(1)).toBe('1 byte')
    expect(formatBytes(1023)).toBe('1.023 bytes')
    expect(formatBytes(1024)).toBe('1,0 KB')
    expect(formatBytes(12_697)).toBe('12,4 KB')
    expect(formatBytes(1024 ** 3)).toBe('1,0 GB')
    expect(formatBytes(10.5 * 1024 ** 3)).toBe('10,5 GB')
  })
})

describe('formatCount', () => {
  it('chooses the singular only for one', () => {
    expect(formatCount(0, 'arquivo', 'arquivos')).toBe('0 arquivos')
    expect(formatCount(1, 'arquivo', 'arquivos')).toBe('1 arquivo')
    expect(formatCount(50_000, 'arquivo', 'arquivos')).toBe('50.000 arquivos')
  })
})

describe('failure messages', () => {
  it('gives every refused archive its own sentence', () => {
    const problems = ['not-a-zip', 'no-vault', 'newer-schema', 'unsafe-path', 'too-large'] as const
    const messages = problems.map((problem) => importFailureMessage({ kind: 'archive', problem }))

    expect(new Set(messages).size).toBe(problems.length)
    expect(importFailureMessage({ kind: 'archive', problem: 'too-large' })).toContain(
      '50.000 arquivos ou 1,0 GB',
    )
  })

  it('says the current vault was kept for every storage failure during an import', () => {
    for (const code of ['changed', 'quota', 'unavailable', 'io', 'exists'] as const) {
      expect(importFailureMessage({ kind: 'storage', code })).toContain('Nada foi substituído')
    }
    expect(importFailureMessage({ kind: 'busy' })).toContain('Espere ela terminar')
    expect(importFailureMessage({ kind: 'unexpected', detail: 'x' })).toContain(
      'Nada foi substituído',
    )
  })

  it('explains export failures without blaming the vault', () => {
    expect(exportFailureMessage({ kind: 'storage', code: 'unavailable' })).toContain('Recarregue')
    expect(exportFailureMessage({ kind: 'storage', code: 'io' })).toContain('não foram alterados')
    expect(exportFailureMessage({ kind: 'busy' })).toContain('Espere ela terminar')
    expect(exportFailureMessage({ kind: 'not-ready' })).toContain('ainda não foram abertos')
  })
})

describe('the theme sample', () => {
  it('greets by the time of day, as Início does', () => {
    const at = (hour: number) =>
      settingsStrings.appearance.sampleGreeting(new Date(2026, 11, 8, hour))
    expect(at(9)).toBe('Bom dia.')
    expect(at(15)).toBe('Boa tarde.')
    expect(at(21)).toBe('Boa noite.')
    expect(at(3)).toBe('Boa noite.')
  })
})
