import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StudyStep } from '@/features/study'
import { startModules } from './modules'
import { parseHash, routeHref } from './router'
import { showsStep, stepRoute } from './study-host'

// Where a step of Estudar agora is done, and whether the screen shown is that step: here, a
// problem's step, by addresses.

let stop: () => void = () => undefined
beforeEach(() => {
  stop = startModules()
})
afterEach(() => {
  stop()
})

const step: StudyStep = {
  kind: 'problem',
  dir: 'problems/Two Sum',
  path: 'problems/Two Sum/problem.md',
  title: 'Soma de dois',
  reason: 'due',
}

describe('a problem’s step of Estudar agora', () => {
  it('is done in the problem’s workspace', () => {
    const route = stepRoute(step)
    expect(route === null ? null : routeHref(route)).toBe('#/problems/Two%20Sum')
  })

  it('is shown by its workspace, in any case, and by nothing else', () => {
    expect(showsStep(parseHash('#/problems/Two%20Sum'), step)).toBe(true)
    expect(showsStep(parseHash('#/problems/two%20sum'), step)).toBe(true)
    expect(showsStep(parseHash('#/problems/Outro'), step)).toBe(false)
    expect(showsStep(parseHash('#/problems'), step)).toBe(false)
    expect(showsStep(parseHash('#/notes/problems/Two%20Sum/problem.md'), step)).toBe(false)
  })
})
