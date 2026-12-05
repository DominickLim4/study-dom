import type { Page } from '@playwright/test'

/**
 * Waits until no animation or transition that ends is running or about to start, for several
 * frames in a row: a screen can still be settling (a pane opening beside it mounts a frame or two
 * after the arrangement changes), and axe measures colours through the opacity of the moment.
 * Animations that never end (spinners) are left out. Fails with what is still moving.
 */
export async function settled(page: Page): Promise<void> {
  const moving = await page.evaluate(async () => {
    const quietFrames = 5
    const limit = performance.now() + 5_000
    const running = () =>
      document.getAnimations().filter((animation) => {
        const end = animation.effect?.getComputedTiming().endTime
        const finite = typeof end === 'number' && Number.isFinite(end)
        return finite && (animation.pending || animation.playState === 'running')
      })
    let quiet = 0
    while (quiet < quietFrames) {
      if (performance.now() > limit) {
        return running().map((animation) => {
          const name =
            'animationName' in animation
              ? String(animation.animationName)
              : 'transitionProperty' in animation
                ? `transition ${String(animation.transitionProperty)}`
                : animation.id || 'animation'
          const target = (animation.effect as KeyframeEffect | null)?.target
          const where =
            target instanceof Element
              ? `${target.tagName.toLowerCase()}.${[...target.classList].join('.')}`
              : '?'
          return `${name} on ${where} (${animation.playState})`
        })
      }
      await new Promise((resolve) => requestAnimationFrame(resolve))
      quiet = running().length === 0 ? quiet + 1 : 0
    }
    return []
  })
  if (moving.length > 0)
    throw new Error(`The page was still animating after 5 s: ${moving.join('; ')}`)
}
