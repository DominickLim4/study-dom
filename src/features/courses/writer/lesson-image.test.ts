import { describe, expect, it, vi } from 'vitest'
import { COURSE_MEDIA_LIMITS } from '@/vault'
import { storeLessonImage } from './lesson-image'
import { writerStrings } from './strings'

const FROM = 'courses/Heaps/01-intro.md'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('storeLessonImage', () => {
  it('refuses a file above the image limit before reading its bytes', async () => {
    const storeImage = vi.fn()
    const file = new File([new Uint8Array(1)], 'grande.png', { type: 'image/png' })
    Object.defineProperty(file, 'size', { value: COURSE_MEDIA_LIMITS.maxImageBytes + 1 })
    const read = vi.spyOn(file, 'arrayBuffer')

    expect(await storeLessonImage({ storeImage }, file, FROM)).toEqual({
      kind: 'refused',
      message: writerStrings.imageRefused['too-large'],
    })
    expect(read).not.toHaveBeenCalled()
    expect(storeImage).not.toHaveBeenCalled()
  })

  it('hands the bytes of a file within the limit to the course', async () => {
    const storeImage = vi.fn(() =>
      Promise.resolve({
        kind: 'saved' as const,
        path: 'courses/Heaps/assets/grafo.png',
        ref: './assets/grafo.png',
        embed: '![[./assets/grafo.png]]',
      }),
    )
    const file = new File([PNG], 'grafo.png', { type: 'image/png' })

    expect(await storeLessonImage({ storeImage }, file, FROM)).toEqual({
      kind: 'saved',
      path: 'courses/Heaps/assets/grafo.png',
      ref: './assets/grafo.png',
    })
    expect(storeImage).toHaveBeenCalledWith(PNG, 'grafo.png', FROM)
  })

  it('says why the course refused an image', async () => {
    const storeImage = vi.fn(() =>
      Promise.resolve({ kind: 'refused' as const, reason: 'type' as const }),
    )
    const file = new File([PNG], 'grafo.bmp')

    expect(await storeLessonImage({ storeImage }, file, FROM)).toEqual({
      kind: 'refused',
      message: writerStrings.imageRefused.type,
    })
  })
})
