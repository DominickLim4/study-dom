import { describe, expect, it } from 'vitest'
import { FIXED, POSITIONS, check, typedStrings } from './testing/typed'

// What the user typed is what the user sees after the note is saved and opened again (see
// testing/typed.ts for the positions, the generator and the one exception, edge whitespace).

describe('what was typed is what is shown after save and reopen', () => {
  describe.each(Object.entries(POSITIONS))('%s', (_name, position) => {
    it('keeps the listed cases', () => {
      const failures = FIXED.map((typed) => [typed, check(position, typed)]).filter(
        ([, problem]) => problem !== null,
      )
      expect(failures).toEqual([])
    })

    it('keeps generated text full of Markdown characters', () => {
      const failures = typedStrings(300, 20261202)
        .map((typed) => [typed, check(position, typed)])
        .filter(([, problem]) => problem !== null)
      expect(failures.slice(0, 5)).toEqual([])
    })
  })
})
