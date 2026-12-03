import { afterEach, describe, expect, it, vi } from 'vitest'
import { decorativeMotion, playEntrance, reducedMotion } from './motion'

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

  it('plays an entrance that ends on the element itself, and none under reduced motion', () => {
    const animate = vi.fn()
    const element = { animate } as unknown as HTMLElement
    page({ motion: 'full' }, false)
    playEntrance(element, 'screen')
    expect(animate).toHaveBeenCalledTimes(1)
    const [frames, options] = animate.mock.calls[0] as [Keyframe[], KeyframeAnimationOptions]
    expect(frames.at(-1)).toEqual({ opacity: 1, transform: 'none' })
    expect(options.fill).toBeUndefined()
    // It starts faint, not invisible: navigating never shows an empty sheet.
    expect(Number(frames[0]?.['opacity'])).toBeGreaterThan(0)

    animate.mockClear()
    page({ motion: 'reduce' }, false)
    playEntrance(element, 'card')
    playEntrance(null, 'screen')
    expect(animate).not.toHaveBeenCalled()
  })
})
