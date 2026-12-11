import { describe, expect, it } from 'vitest'
import { defineModule, type AnyModule } from './module'
import { createModuleRegistry } from './registry'
import { contribute, defineSlot, type SlotContribution } from './slots'

// What modules put in the app's slots, as the registry checks and hands it out.

const NONE = { slugs: [], areas: [] }
const words = defineSlot<string>('words')
const counts = defineSlot<number>('counts')

function contributing(id: string, slots: readonly SlotContribution[]): AnyModule {
  return defineModule({ id, label: id, slots })
}

describe('slots in the registry', () => {
  it('has an empty map for a slot nobody fills', () => {
    expect(createModuleRegistry([contributing('blog', [])], NONE).slot(words).size).toBe(0)
  })

  it('gives each slot its contributions by key, each with its module, in list order', () => {
    const blog = contributing('blog', [
      contribute(words, 'post', 'Post'),
      contribute(counts, 'post', 2),
    ])
    const quiet = defineModule({ id: 'quiet', label: 'quiet' })
    const decks = contributing('decks', [contribute(words, 'deck', 'Baralho')])

    const registry = createModuleRegistry([decks, quiet, blog], NONE)

    expect(
      [...registry.slot(words)].map(([key, { module, value }]) => [key, module.id, value]),
    ).toEqual([
      ['deck', 'decks', 'Baralho'],
      ['post', 'blog', 'Post'],
    ])
    expect(registry.slot(counts).get('post')).toEqual({ module: blog, value: 2 })
  })

  it('lets two slots use the same key', () => {
    expect(() =>
      createModuleRegistry(
        [
          contributing('blog', [contribute(words, 'post', 'Post')]),
          contributing('decks', [contribute(counts, 'post', 1)]),
        ],
        NONE,
      ),
    ).not.toThrow()
  })

  it('refuses a key outside the rule', () => {
    for (const key of ['', 'Post', '1st', 'a_b', 'a.b', '-a', `a${'b'.repeat(40)}`]) {
      expect(() =>
        createModuleRegistry([contributing('blog', [contribute(words, key, 'x')])], NONE),
      ).toThrow(
        `module "blog": the key "${key}" of the slot "words" must match ^[a-z][a-z0-9-]{0,39}$`,
      )
    }
  })

  it('refuses a key another module fills in the same slot, or the same module twice', () => {
    expect(() =>
      createModuleRegistry(
        [
          contributing('blog', [contribute(words, 'post', 'Post')]),
          contributing('decks', [contribute(words, 'post', 'Outro')]),
        ],
        NONE,
      ),
    ).toThrow('module "decks": the key "post" of the slot "words" is taken by "blog"')
    expect(() =>
      createModuleRegistry(
        [
          contributing('blog', [
            contribute(words, 'post', 'Post'),
            contribute(words, 'post', 'De novo'),
          ]),
        ],
        NONE,
      ),
    ).toThrow('module "blog": the key "post" of the slot "words" is declared twice')
  })

  it('refuses a key the app fills itself in that slot', () => {
    const reserved = { ...NONE, slotKeys: { words: ['lesson', 'post'] } }

    expect(() =>
      createModuleRegistry([contributing('blog', [contribute(words, 'post', 'Post')])], reserved),
    ).toThrow('module "blog": the key "post" of the slot "words" is the app’s own')
    // Only in that slot.
    expect(() =>
      createModuleRegistry([contributing('blog', [contribute(counts, 'post', 1)])], reserved),
    ).not.toThrow()
  })
})
