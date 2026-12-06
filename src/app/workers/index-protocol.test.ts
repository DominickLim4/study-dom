import { describe, expect, it } from 'vitest'
import type { CatalogKind } from '@/vault'
import { resultSchemas } from './index-protocol'

// The worker's answers are checked for shape before the page uses them: an answer the schema does
// not know is refused, and the page acts as if the worker had failed.

// Every kind of the catalog, so a new one is named here (TypeScript asks for it).
const CATALOG_KINDS: Record<CatalogKind, true> = {
  problem: true,
  course: true,
  lesson: true,
  deck: true,
  roadmap: true,
  reading: true,
}

describe('the catalog answer', () => {
  it('takes every kind of the catalog', () => {
    for (const kind of Object.keys(CATALOG_KINDS)) {
      const answer = [{ kind, path: 'x/y.md', title: 'Y' }]
      expect(resultSchemas.catalog.safeParse(answer).success, kind).toBe(true)
    }
  })

  it('refuses a kind it does not know', () => {
    expect(
      resultSchemas.catalog.safeParse([{ kind: 'weather', path: 'x.md', title: 'X' }]).success,
    ).toBe(false)
  })
})
