import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { LOG_DIR, createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { PROFILE_LIMITS } from '@/vault/profile/identity'
import { PNG, SVG } from '@/vault/testing/deck-sample'
import { useProfile, useProfileBanner, useProfileHistory, useProfileStats } from './profile'
import { SessionProvider } from './react'
import { createSession } from './session'

// The profile hooks over a real session and an in-process index: the numbers and the history as
// the index computes them, and the name, bio and avatar read and written in the vault.

const roots: Root[] = []

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  document.body.replaceChildren()
})

function reviewLine(index: number): string {
  const at = new Date(Date.UTC(2026, 10, 1, 12) + index * 3_600_000).toISOString()
  return `${JSON.stringify({
    v: 1,
    id: ulid(Date.parse(at)),
    at,
    device: 'mac-a1',
    type: 'review',
    item: `c-${String(index)}`,
    kind: 'card',
    rating: 3,
  })}\n`
}

async function mount(
  view: () => React.ReactNode,
): Promise<{ container: HTMLElement; fs: VaultFS }> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs, new Date(Date.UTC(2026, 11, 2, 12)))
  await fs.write(
    `${LOG_DIR}/mac-a1/2026-11.jsonl`,
    Array.from({ length: 7 }, (_, index) => reviewLine(index)).join(''),
  )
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
  return { container, fs }
}

async function shows(container: HTMLElement, text: string) {
  await expect
    .poll(() => container.querySelector('[data-testid="out"]')?.textContent, { timeout: 5000 })
    .toBe(text)
}

function Stats() {
  const stats = useProfileStats()
  if (stats.status !== 'ready') return <p data-testid="out">{stats.status}</p>
  const { totals, level, grid } = stats.value
  return (
    <p data-testid="out">
      {`${String(totals.reviews)} revisões, ${String(totals.points)} pontos, nível ${String(level.level)}, ${String(grid.activeDays)} dias`}
    </p>
  )
}

function History() {
  const history = useProfileHistory(0, 3)
  const entries = history.days.flatMap((day) => day.entries)
  return (
    <>
      <p data-testid="out">{`${String(entries.length)} de ${String(history.total)}`}</p>
      <button type="button" disabled={!history.more} onClick={history.loadMore}>
        mais
      </button>
    </>
  )
}

function Identity() {
  const { identity, avatar, save, setAvatar, removeAvatar } = useProfile()
  const [problem, setProblem] = useState('')
  return (
    <>
      <p data-testid="out">
        {identity.status === 'ready'
          ? `${identity.value.name}|${identity.value.bio}|${avatar.status}${problem}`
          : identity.status}
      </p>
      {avatar.status === 'ready' ? <img data-testid="avatar" src={avatar.url} alt="" /> : null}
      <button type="button" onClick={() => void save({ name: ' Ana ', bio: 'Estudo grafos.' })}>
        salvar
      </button>
      <button type="button" onClick={() => void setAvatar(PNG, 'foto.png')}>
        imagem
      </button>
      <button
        type="button"
        onClick={() => {
          setAvatar(new TextEncoder().encode('<html></html>'), 'foto.svg').catch(
            (error: unknown) => {
              setProblem(`!${(error as { code: string }).code}`)
            },
          )
        }}
      >
        ruim
      </button>
      <button type="button" onClick={() => void removeAvatar()}>
        tirar
      </button>
    </>
  )
}

function Banner() {
  const { image, focus, setBanner, setFocus, removeBanner } = useProfileBanner()
  const [problem, setProblem] = useState('')
  const at = focus.status === 'ready' ? `${String(focus.value.x)},${String(focus.value.y)}` : '-'
  return (
    <>
      <p data-testid="out">{`${image.status}|${at}${problem}`}</p>
      {image.status === 'ready' ? <img data-testid="banner" src={image.url} alt="" /> : null}
      <button type="button" onClick={() => void setBanner(PNG, 'capa.png', { x: 0.2, y: 0.8 })}>
        capa
      </button>
      <button type="button" onClick={() => void setFocus({ x: 1, y: 0 })}>
        foco
      </button>
      <button
        type="button"
        onClick={() => {
          setBanner(new Uint8Array(PROFILE_LIMITS.bannerBytes + 1), 'capa.png').catch(
            (error: unknown) => {
              setProblem(`!${(error as { code: string }).code}`)
            },
          )
        }}
      >
        grande
      </button>
      <button type="button" onClick={() => void removeBanner()}>
        tirar
      </button>
    </>
  )
}

const click = (container: HTMLElement, label: string) => {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label)
  if (button === undefined) throw new Error(`no button ${label}`)
  button.click()
}

describe('profile hooks', () => {
  it('reads the numbers the index computes', async () => {
    const { container } = await mount(Stats)
    await shows(container, '7 revisões, 14 pontos, nível 1, 1 dias')
  })

  it('reads the history a page at a time', async () => {
    const { container } = await mount(History)
    await shows(container, '3 de 7')
    click(container, 'mais')
    await shows(container, '6 de 7')
    click(container, 'mais')
    await shows(container, '7 de 7')
    expect(container.querySelector('button')?.disabled).toBe(true)
  })

  it('writes the name and bio, and sets, refuses and removes the avatar', async () => {
    const { container, fs } = await mount(Identity)
    await shows(container, '||none')
    click(container, 'salvar')
    await shows(container, 'Ana|Estudo grafos.|none')
    click(container, 'imagem')
    await shows(container, 'Ana|Estudo grafos.|ready')
    const image = container.querySelector<HTMLImageElement>('[data-testid="avatar"]')
    expect(image?.src.startsWith('blob:')).toBe(true)
    click(container, 'ruim')
    await shows(container, 'Ana|Estudo grafos.|ready!content')
    click(container, 'tirar')
    await shows(container, 'Ana|Estudo grafos.|none!content')
    // A change made outside (another device, through the sync) is read again.
    await fs.write('.studydom/avatar.png', PNG)
    await shows(container, 'Ana|Estudo grafos.|ready!content')
  })

  it('sets, moves, refuses and removes the banner, and reads a broken one as a problem', async () => {
    const { container, fs } = await mount(Banner)
    await shows(container, 'none|0.5,0.5')
    click(container, 'capa')
    await shows(container, 'ready|0.2,0.8')
    const image = container.querySelector<HTMLImageElement>('[data-testid="banner"]')
    expect(image?.src.startsWith('blob:')).toBe(true)
    click(container, 'foco')
    await shows(container, 'ready|1,0')
    click(container, 'grande')
    await shows(container, 'ready|1,0!too-large')
    click(container, 'tirar')
    await shows(container, 'none|0.5,0.5!too-large')
    // A broken file synced from elsewhere never breaks the profile (Z5).
    await fs.write('.studydom/banner.png', new TextEncoder().encode('<html></html>'))
    await shows(container, 'problem|0.5,0.5!too-large')
  })

  it('hands an SVG banner over as a data: URL, never an object URL of the app', async () => {
    const { container, fs } = await mount(Banner)
    await shows(container, 'none|0.5,0.5')
    // Opened in a tab of its own, an object URL is a page of the app's origin: an SVG there runs
    // its scripts as the app.
    await fs.write('.studydom/banner.svg', SVG)
    await shows(container, 'ready|0.5,0.5')
    const image = container.querySelector<HTMLImageElement>('[data-testid="banner"]')
    expect(image?.src.startsWith('data:image/svg+xml;base64,')).toBe(true)
  })
})
