import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { SAMPLE_DECKS, seedDeckSample } from '@/vault/testing/deck-sample'
import { useDeck, useDeckImage, useDeckLibrary } from './decks'
import { SessionProvider } from './react'
import { createSession } from './session'

// The flashcard hooks over a real session and an in-process index: the library and one pack as
// the index gives them, and a pack's image handed over as an object URL (or its problem).

const roots: Root[] = []

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  document.body.replaceChildren()
})

/** Renders `view` inside an open vault holding the sample packs. */
async function mount(view: () => React.ReactNode): Promise<HTMLElement> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs, new Date(Date.UTC(2026, 11, 2, 12)))
  await seedDeckSample(fs)
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  await session.open()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  const View = view
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <View />
    </SessionProvider>,
  )
  return container
}

function Library() {
  const { library } = useDeckLibrary()
  if (library.status !== 'ready') return <p>{library.status}</p>
  return (
    <p data-testid="out">
      {library.value.decks.map((deck) => `${deck.title}:${String(deck.cards)}`).join('|')}
    </p>
  )
}

function Pack({ dir }: { dir: string }) {
  const { deck } = useDeck(dir)
  if (deck.status !== 'ready') return <p>{deck.status}</p>
  return <p data-testid="out">{deck.value === null ? 'none' : deck.value.cardList.length}</p>
}

function Image({ refPath }: { refPath: string }) {
  const image = useDeckImage(SAMPLE_DECKS.python, refPath)
  if (image.status === 'ready') {
    return <img data-testid="out" src={image.url} data-type={image.type} alt="" />
  }
  return <p data-testid="out">{image.status === 'problem' ? image.problem.code : image.status}</p>
}

async function out(container: HTMLElement, done: (element: Element) => boolean) {
  await expect
    .poll(
      () => {
        const element = container.querySelector('[data-testid="out"]')
        return element !== null && done(element)
      },
      { timeout: 5000 },
    )
    .toBe(true)
  const element = container.querySelector('[data-testid="out"]')
  if (element === null) throw new Error('nothing shown')
  return element
}

describe('flashcard hooks', () => {
  it('reads every pack with its count of cards', async () => {
    const container = await mount(() => <Library />)
    const element = await out(container, (e) => e.textContent.includes(':'))
    expect(element.textContent.split('|').sort()).toEqual([
      'Flashcards de Python:4',
      'Fundamentos de JS:3',
      'Verbos irregulares:3',
    ])
  })

  it('reads one pack, and none where there is none', async () => {
    const container = await mount(() => <Pack dir={SAMPLE_DECKS.python} />)
    expect((await out(container, (e) => /^\d+$/u.test(e.textContent))).textContent).toBe('4')
    const other = await mount(() => <Pack dir="flashcards/Nada" />)
    expect((await out(other, (e) => e.textContent === 'none')).textContent).toBe('none')
  })

  it('hands an image over as an object URL with its type, and a problem in words', async () => {
    const container = await mount(() => <Image refPath="media/saida.png" />)
    const image = await out(container, (e) => e.tagName === 'IMG')
    expect(image.getAttribute('src')).toMatch(/^blob:/)
    expect(image.getAttribute('data-type')).toBe('image/png')
    const url = image.getAttribute('src') ?? ''
    roots.pop()?.unmount()
    // Gone with the screen: the URL no longer loads.
    await expect(fetch(url)).rejects.toThrow()

    const svg = await mount(() => <Image refPath="media/capa.svg" />)
    expect((await out(svg, (e) => e.tagName === 'IMG')).getAttribute('data-type')).toBe(
      'image/svg+xml',
    )
    const missing = await mount(() => <Image refPath="media/nada.png" />)
    expect((await out(missing, (e) => e.textContent === 'missing')).textContent).toBe('missing')
    const outside = await mount(() => <Image refPath="../fora.png" />)
    expect((await out(outside, (e) => e.textContent === 'path')).textContent).toBe('path')
  })
})
