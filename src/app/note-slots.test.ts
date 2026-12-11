import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'
import {
  contribute,
  createModuleRegistry,
  defineModule,
  fencedBlockSlot,
  noteAccessorySlot,
  typedNotesSlot,
  type FencedBlockProps,
  type NoteAccessoryProps,
  type TypedNote,
  type TypedNotes,
} from '@/kernel'
import type { VaultPath } from '@/platform/types'
import {
  ACTIVITY_LANGUAGES,
  APP_SLOT_KEYS,
  appNoteSlots,
  withModuleSlots,
  withModuleTypedNotes,
} from './note-slots'

// The app's own pieces in the two slots of the notes: the keys it fills today, which no module may
// take.

const Accessory: ComponentType<NoteAccessoryProps> = () => null
const Block: ComponentType<FencedBlockProps> = () => null

/** The pieces as the hosts hand them over: the courses' lesson bar and activities, and the rest. */
function appMaps() {
  return appNoteSlots({
    courses: {
      accessories: { lesson: Accessory },
      blocks: Object.fromEntries(ACTIVITY_LANGUAGES.map((language) => [language, Block])),
    },
    course: Accessory,
    problem: Accessory,
  })
}

describe('the app’s pieces in the notes’ slots', () => {
  it('fills the accessories of lessons, courses and problems (a post’s is the blog’s, a roadmap’s is Roadmaps’)', () => {
    expect(Object.keys(appMaps().accessories).sort()).toEqual(['course', 'lesson', 'problem'])
  })

  it('draws the fenced blocks of the courses’ activities', () => {
    expect(Object.keys(appMaps().blocks).sort()).toEqual(['card', 'exercise', 'quiz'])
  })

  it('keeps for itself exactly the keys it fills', () => {
    const maps = appMaps()

    expect(APP_SLOT_KEYS).toEqual({
      'note-accessory': Object.keys(maps.accessories),
      'fenced-block': Object.keys(maps.blocks),
      // A module speaks only for its own type: never for the types the app's catalogs know, which
      // include a roadmap's (its title stays in the app's catalog, which the focus timer reads).
      'typed-notes': ['lesson', 'track', 'course', 'problem'],
    })
  })
})

describe('the modules’ pieces in the notes’ slots', () => {
  it('adds what the modules put in each slot after the app’s own, which stay as they are', () => {
    const ProbeAccessory: ComponentType<NoteAccessoryProps> = () => null
    const ProbeBlock: ComponentType<FencedBlockProps> = () => null
    const registry = createModuleRegistry(
      [
        defineModule({
          id: 'sonda',
          label: 'Sonda',
          slots: [
            contribute(noteAccessorySlot, 'sonda', ProbeAccessory),
            contribute(fencedBlockSlot, 'sonda', ProbeBlock),
          ],
        }),
      ],
      { slugs: [], areas: [], slotKeys: APP_SLOT_KEYS },
    )
    const app = appMaps()

    const maps = withModuleSlots(app, registry)

    expect(maps.accessories).toEqual({ ...app.accessories, sonda: ProbeAccessory })
    expect(maps.blocks).toEqual({ ...app.blocks, sonda: ProbeBlock })
  })

  it('gives the app’s maps unchanged when no module fills a slot', () => {
    const app = appMaps()

    const maps = withModuleSlots(app, createModuleRegistry([], { slugs: [], areas: [] }))

    expect(maps.accessories).toEqual(app.accessories)
    expect(maps.blocks).toEqual(app.blocks)
  })

  it('lets a module put the bar of a type whose titles the app still knows', () => {
    const Bar: ComponentType<NoteAccessoryProps> = () => null
    const registry = createModuleRegistry(
      [
        defineModule({
          id: 'tracks',
          label: 'Roadmaps',
          slots: [contribute(noteAccessorySlot, 'track', Bar)],
        }),
      ],
      { slugs: [], areas: [], slotKeys: APP_SLOT_KEYS },
    )

    expect(withModuleSlots(appMaps(), registry).accessories['track']).toBe(Bar)
  })

  it('refuses, at install, a module that takes a key the app fills', () => {
    const Taken: ComponentType<NoteAccessoryProps> = () => null
    expect(() =>
      createModuleRegistry(
        [
          defineModule({
            id: 'sonda',
            label: 'Sonda',
            slots: [contribute(noteAccessorySlot, 'lesson', Taken)],
          }),
        ],
        { slugs: [], areas: [], slotKeys: APP_SLOT_KEYS },
      ),
    ).toThrow('module "sonda": the key "lesson" of the slot "note-accessory" is the app’s own')
  })
})

/** A source of typed notes a test changes by hand; `start` is the version it begins at. */
function source(entries: Readonly<Record<VaultPath, TypedNote>> = {}, start = 0) {
  let notes = entries
  let version = start
  const listeners = new Set<() => void>()
  const typed: TypedNotes & { set(next: Readonly<Record<VaultPath, TypedNote>>): void } = {
    get: (path) => notes[path] ?? null,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set(next) {
      notes = next
      version++
      for (const listener of [...listeners]) listener()
    },
  }
  return Object.assign(typed, { listeners })
}

/** A registry of modules, each filling the typed-notes slot under its own id. */
function registryOf(sources: Readonly<Record<string, TypedNotes>>) {
  return createModuleRegistry(
    Object.entries(sources).map(([id, typed]) =>
      defineModule({ id, label: id, slots: [contribute(typedNotesSlot, id, typed)] }),
    ),
    { slugs: [], areas: [], slotKeys: APP_SLOT_KEYS },
  )
}

const NOTE: VaultPath = 'notas/Sonda.md'

describe('the typed notes the modules know', () => {
  it('drops what a module says of a note in a type other than its own', () => {
    const typed = withModuleTypedNotes(
      [source()],
      registryOf({
        sonda: source({
          [NOTE]: { type: 'lesson', title: 'Uma aula' },
          'notas/Outra.md': { type: 'pinho', title: 'Do pinho' },
          'notas/Minha.md': { type: 'sonda', title: 'Da sonda' },
        }),
        pinho: source(),
      }),
    )

    expect(typed.get(NOTE)).toBeNull()
    expect(typed.get('notas/Outra.md')).toBeNull()
    expect(typed.get('notas/Minha.md')).toEqual({ type: 'sonda', title: 'Da sonda' })
  })

  it('asks the app’s catalogs first, in their order, then the modules in the order of the list', () => {
    const lesson = { type: 'lesson', title: 'Aula' }
    const post = { type: 'post', title: 'Post' }
    const typed = withModuleTypedNotes(
      [source({ [NOTE]: lesson }), source({ [NOTE]: post, 'b.md': post })],
      registryOf({
        sonda: source({
          [NOTE]: { type: 'sonda', title: 'Sonda' },
          'c.md': { type: 'sonda', title: 'C' },
        }),
        pinho: source({
          'b.md': { type: 'pinho', title: 'B' },
          'c.md': { type: 'pinho', title: 'C' },
        }),
      }),
    )

    expect(typed.get(NOTE)).toBe(lesson)
    expect(typed.get('b.md')).toBe(post)
    expect(typed.get('c.md')).toEqual({ type: 'sonda', title: 'C' })
  })

  it('gives a new version whenever any one source changes, and the same one in between', () => {
    // Sources far along: a version folded from all of theirs would run out of digits.
    const app = [source({}, 7_000_000), source({}, 7_000_000)]
    const modules = {
      sonda: source({}, 7_000_000),
      pinho: source({}, 7_000_000),
      cedro: source({}, 7_000_000),
    }
    const typed = withModuleTypedNotes(app, registryOf(modules))
    const all = [...app, ...Object.values(modules)]

    let last = typed.version()
    expect(typed.version()).toBe(last)
    for (const changed of all) {
      changed.set({})
      const now = typed.version()
      expect(now).not.toBe(last)
      expect(typed.version()).toBe(now)
      last = now
    }
  })

  it('reaches every source when subscribed, and lets go of all of them when unsubscribed', () => {
    const app = [source(), source()]
    const modules = { sonda: source(), pinho: source() }
    const all = [...app, ...Object.values(modules)]
    const typed = withModuleTypedNotes(app, registryOf(modules))
    let heard = 0

    const stop = typed.subscribe(() => {
      heard++
    })
    for (const changed of all) changed.set({})

    expect(heard).toBe(all.length)
    stop()
    expect(all.map((each) => each.listeners.size)).toEqual([0, 0, 0, 0])
  })

  it('refuses, at install, a module that speaks for a type the app knows', () => {
    expect(() => registryOf({ problem: source() })).toThrow(
      'module "problem": the key "problem" of the slot "typed-notes" is the app’s own',
    )
    // A roadmap's bar may be a module's; its title is still the app's to say.
    expect(() => registryOf({ track: source() })).toThrow(
      'module "track": the key "track" of the slot "typed-notes" is the app’s own',
    )
  })
})
