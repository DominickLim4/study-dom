import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadFile } from './download'

// A file handed to the browser to download: a hidden link to its bytes, clicked once and gone.

afterEach(() => {
  vi.restoreAllMocks()
})

describe('downloadFile', () => {
  it('clicks a link to the bytes under the file’s name, then takes the link away', async () => {
    const clicked: { name: string; type: string; text: string; inPage: boolean }[] = []
    const reads: Promise<void>[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      const { href, download } = this
      const inPage = document.body.contains(this)
      reads.push(
        fetch(href)
          .then((response) => response.blob())
          .then(async (blob) => {
            clicked.push({
              name: download,
              type: blob.type,
              text: await blob.text(),
              inPage,
            })
          }),
      )
    })

    downloadFile(new TextEncoder().encode('olá'), 'blog.zip')
    await Promise.all(reads)

    expect(clicked).toEqual([
      { name: 'blog.zip', type: 'application/zip', text: 'olá', inPage: true },
    ])
    expect(document.querySelector('a[download]')).toBeNull()
  })
})
