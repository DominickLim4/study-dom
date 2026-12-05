import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VaultPath } from '@/platform/types'
import { createSharedImageUrls, imageUrl, lessonImageUrls, revokeImageUrl } from './image-urls'

const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
)
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

afterEach(() => {
  vi.restoreAllMocks()
})

describe('imageUrl', () => {
  it('gives an SVG as a data: URL, which never opens as a page of the app’s origin', () => {
    const url = imageUrl(SVG, 'image/svg+xml')
    expect(url.startsWith('data:image/svg+xml;base64,')).toBe(true)
    const decoded = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (char) =>
      char.charCodeAt(0),
    )
    expect(decoded).toEqual(SVG)
  })

  it('recognizes the SVG type whatever its case or parameters', () => {
    expect(imageUrl(SVG, 'Image/SVG+XML; charset=utf-8').startsWith('data:image/svg+xml')).toBe(
      true,
    )
  })

  it('gives other images as object URLs', () => {
    const url = imageUrl(PNG, 'image/png')
    expect(url.startsWith('blob:')).toBe(true)
    revokeImageUrl(url)
  })

  it('revokes object URLs only', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    revokeImageUrl(imageUrl(SVG, 'image/svg+xml'))
    expect(revoke).not.toHaveBeenCalled()
    const url = imageUrl(PNG, 'image/png')
    revokeImageUrl(url)
    expect(revoke).toHaveBeenCalledWith(url)
  })
})

describe('createSharedImageUrls', () => {
  const PATH: VaultPath = 'notes/a.png'

  it('shares one URL between views and revokes it once none shows it', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const read = vi.fn(() => Promise.resolve({ bytes: PNG, type: 'image/png' }))
    const urls = createSharedImageUrls(read)
    const first = await urls.acquire(PATH)
    expect(await urls.acquire(PATH)).toBe(first)
    expect(read).toHaveBeenCalledTimes(1)
    urls.release(PATH)
    await Promise.resolve()
    expect(revoke).not.toHaveBeenCalled()
    urls.release(PATH)
    await vi.waitFor(() => {
      expect(revoke).toHaveBeenCalledWith(first)
    })
  })

  it('reads again after a failed read, and a late release of the failed one keeps the new URL', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const read = vi
      .fn<() => Promise<{ bytes: Uint8Array; type: string }>>()
      .mockRejectedValueOnce(new Error('unreadable'))
      .mockResolvedValue({ bytes: PNG, type: 'image/png' })
    const urls = createSharedImageUrls(read)
    // A view asks, the read fails; another view asks after it and gets a fresh read.
    await expect(urls.acquire(PATH)).rejects.toThrow('unreadable')
    const url = await urls.acquire(PATH)
    expect(read).toHaveBeenCalledTimes(2)
    // The first view goes away and releases what it asked for: the second view's URL stays.
    urls.release(PATH)
    await Promise.resolve()
    await Promise.resolve()
    expect(revoke).not.toHaveBeenCalled()
    expect(await urls.acquire(PATH)).toBe(url)
    expect(read).toHaveBeenCalledTimes(2)
    urls.release(PATH)
    urls.release(PATH)
    await vi.waitFor(() => {
      expect(revoke).toHaveBeenCalledWith(url)
    })
  })

  it('revokes every URL on dispose', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const urls = createSharedImageUrls(() => Promise.resolve({ bytes: PNG, type: 'image/png' }))
    const url = await urls.acquire(PATH)
    urls.dispose()
    await vi.waitFor(() => {
      expect(revoke).toHaveBeenCalledWith(url)
    })
  })
})

describe('lessonImageUrls', () => {
  const loader = (url: string) => ({
    acquire: vi.fn(() => Promise.resolve(url)),
    release: vi.fn(),
  })

  it('reads an image of a course’s assets/ folder with the course’s loader, any other with the general one', async () => {
    const course = loader('blob:course')
    const general = loader('blob:general')
    const images = lessonImageUrls(course, general)

    expect(await images.acquire('courses/Heaps/assets/grafo.png')).toBe('blob:course')
    images.release('courses/Heaps/assets/grafo.png')
    expect(course.release).toHaveBeenCalledWith('courses/Heaps/assets/grafo.png')

    expect(await images.acquire('attachments/foto.png')).toBe('blob:general')
    expect(await images.acquire('courses/Heaps/foto.png')).toBe('blob:general')
    images.release('attachments/foto.png')
    expect(general.release).toHaveBeenCalledWith('attachments/foto.png')
    expect(course.acquire).toHaveBeenCalledTimes(1)
    expect(general.acquire).toHaveBeenCalledTimes(2)
  })
})
