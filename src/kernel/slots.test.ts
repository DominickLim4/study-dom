import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'
import {
  contribute,
  defineSlot,
  fencedBlockSlot,
  noteAccessorySlot,
  type FencedBlockProps,
  type NoteAccessoryProps,
} from './slots'

describe('slots', () => {
  it('names a slot by its id', () => {
    const slot = defineSlot<string>('greeting')

    expect(slot.id).toBe('greeting')
    expect(Object.isFrozen(slot)).toBe(true)
  })

  it('makes a contribution of a value under a key of a slot', () => {
    const slot = defineSlot<number>('counts')

    expect(contribute(slot, 'one', 1)).toEqual({ slot, key: 'one', value: 1 })
  })

  it('has the two slots of the notes, each with its own id', () => {
    const Accessory: ComponentType<NoteAccessoryProps> = () => null
    const Block: ComponentType<FencedBlockProps> = () => null

    expect(noteAccessorySlot.id).toBe('note-accessory')
    expect(fencedBlockSlot.id).toBe('fenced-block')
    expect(contribute(noteAccessorySlot, 'sonda', Accessory).value).toBe(Accessory)
    expect(contribute(fencedBlockSlot, 'sonda', Block).value).toBe(Block)
  })
})
