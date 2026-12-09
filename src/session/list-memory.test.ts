import { describe, expect, it } from 'vitest'
import { rememberSearch, rememberedSearch } from './list-memory'

describe('the search a list remembers', () => {
  it('is kept per list, so Cursos and Roadmaps of one vault do not share it', () => {
    rememberSearch('courses:v1', 'grafos')
    expect(rememberedSearch('courses:v1')).toBe('grafos')
    expect(rememberedSearch('roadmaps:v1')).toBe('')
    rememberSearch('courses:v1', '')
    expect(rememberedSearch('courses:v1')).toBe('')
  })
})
