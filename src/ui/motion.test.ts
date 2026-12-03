import { afterEach, describe, expect, it, vi } from 'vitest'
import { decorativeMotion, reducedMotion } from './motion'

function page(dataset: Record<string, string>, systemReduced: boolean): void {
  vi.stubGlobal('document', { documentElement: { dataset } })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: systemReduced && query === '(prefers-reduced-motion: reduce)',
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('motion', () => {
  it('follows what the app wrote on <html>, whatever the system says', () => {
    page({ motion: 'reduce' }, false)
    expect(reducedMotion()).toBe(true)
    page({ motion: 'full' }, true)
    expect(reducedMotion()).toBe(false)
  })

  it('asks the system where the app wrote nothing', () => {
    page({}, true)
    expect(reducedMotion()).toBe(true)
    page({}, false)
    expect(reducedMotion()).toBe(false)
  })

  it('plays decorations only with full motion and celebrations on', () => {
    page({ motion: 'full' }, false)
    expect(decorativeMotion()).toBe(true)
    page({ motion: 'full', celebrations: 'off' }, false)
    expect(decorativeMotion()).toBe(false)
    page({ motion: 'reduce' }, false)
    expect(decorativeMotion()).toBe(false)
  })
})
