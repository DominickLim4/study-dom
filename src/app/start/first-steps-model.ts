// When Início shows the first steps: while the device says they are pending (set when the vault
// was created here), until they are dismissed or every step has happened.

export type FirstStep = 'note' | 'deck' | 'review'
export type FirstStepsDone = Record<FirstStep, boolean>

/**
 * Whether the first steps are shown, from what the device store holds for them and what the index
 * says is done (null until it has answered: they stay while it reads).
 */
export function firstStepsShown(stored: unknown, done: FirstStepsDone | null): boolean {
  if (stored !== 'pending') return false
  if (done === null) return true
  return !(done.note && done.deck && done.review)
}
