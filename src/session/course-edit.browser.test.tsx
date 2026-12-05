import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { PNG } from '@/vault/testing/deck-sample'
import { useCourseImage } from './course-edit'
import { SessionProvider } from './react'
import { createSession } from './session'

// A course image handed over as an object URL of its checked bytes, or its problem.

const DIR = 'courses/Heaps'
const roots: Root[] = []

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  document.body.replaceChildren()
})

async function mount(path: string): Promise<HTMLElement> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs, new Date(Date.UTC(2026, 11, 5, 12)))
  await fs.write(`${DIR}/course.md`, '---\ntype: course\nid: C1\ntitle: Heaps\n---\n')
  await fs.write(`${DIR}/assets/a.png`, PNG)
  await fs.write(`${DIR}/assets/falso.png`, new TextEncoder().encode('<html>'))
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  await session.open()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  function View() {
    const image = useCourseImage(path)
    if (image.status === 'ready') return <img data-testid="out" src={image.url} alt="" />
    if (image.status === 'problem') return <p data-testid="out">{image.problem.code}</p>
    return <p>{image.status}</p>
  }
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <View />
    </SessionProvider>,
  )
  return container
}

describe('useCourseImage', () => {
  it('gives an object URL for a checked image', async () => {
    const container = await mount(`${DIR}/assets/a.png`)
    await expect.poll(() => container.querySelector('img')?.src ?? '').toMatch(/^blob:/u)
  })

  it('gives the problem of a file that is not the image its name says', async () => {
    const container = await mount(`${DIR}/assets/falso.png`)
    await expect.poll(() => container.textContent).toBe('content')
  })
})
