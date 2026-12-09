// When Início shows the first steps: while the device says they are pending (set when the vault
// was created here), until they are dismissed or every step has happened. A step of an area
// hidden from the navigation is left out, and the others do not wait for it.

export type FirstStep = 'note' | 'deck' | 'review'
export type FirstStepsDone = Record<FirstStep, boolean>

/** The steps in the order a person new to the app takes them, each with the area it is in. */
const STEP_AREAS: readonly (readonly [FirstStep, string])[] = [
  ['note', 'notes'],
  ['deck', 'decks'],
  ['review', 'review'],
]

/** The steps whose area is shown (`hidden`: the ids of the areas hidden from the navigation). */
export function visibleSteps(hidden: ReadonlySet<string>): FirstStep[] {
  return STEP_AREAS.filter(([, area]) => !hidden.has(area)).map(([step]) => step)
}

/**
 * Whether the first steps are shown, from what the device store holds for them and what the index
 * says is done (null until it has answered: they stay while it reads).
 */
export function firstStepsShown(
  stored: unknown,
  done: FirstStepsDone | null,
  hidden: ReadonlySet<string> = new Set(),
): boolean {
  if (stored !== 'pending') return false
  const steps = visibleSteps(hidden)
  if (steps.length === 0) return false
  if (done === null) return true
  return !steps.every((step) => done[step])
}
