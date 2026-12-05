import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { SETTINGS_PATH, isSettingsUnreadableError } from '@/vault/settings'
import { GIF, JPEG, PNG, SVG, WEBP } from '@/vault/testing/deck-sample'
import { expectUntouched } from '@/vault/testing/fs-helpers'
import {
  BANNER_CENTER,
  affectsBanner,
  bannerFocusOf,
  isBannerPath,
  readBanner,
  readBannerFocus,
  removeBanner,
  setBanner,
  writeBannerFocus,
} from './banner'
import { PROFILE_LIMITS, isProfileInputError, readAvatar, setAvatar } from './identity'

const text = (value: string) => new TextEncoder().encode(value)

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  const error = await promise.catch((caught: unknown) => caught)
  return isProfileInputError(error) ? error.code : null
}

describe('profile banner: the image', () => {
  it('stores each allowed type as .studydom/banner.<ext> and reads it back checked', async () => {
    const fs = createMemoryVaultFS()
    expect(await readBanner(fs)).toBeNull()
    for (const [name, bytes, type] of [
      ['capa.PNG', PNG, 'image/png'],
      ['capa.jpg', JPEG, 'image/jpeg'],
      ['capa.webp', WEBP, 'image/webp'],
      ['capa.gif', GIF, 'image/gif'],
      ['capa.svg', SVG, 'image/svg+xml'],
    ] as const) {
      const path = await setBanner(fs, bytes, name)
      expect(path.startsWith('.studydom/banner.')).toBe(true)
      expect(await readBanner(fs)).toEqual({ file: { path, bytes, type } })
      const files = (await fs.list('.studydom')).filter((entry) => isBannerPath(entry.path))
      expect(files.map((entry) => entry.path)).toEqual([path])
    }
    // The name only tells the type: it never chooses where the file goes.
    expect(await setBanner(fs, PNG, 'pasta/../../segredo.png')).toBe('.studydom/banner.png')
  })

  it('refuses hostile, broken and oversized files with a reason, writing nothing (Z5)', async () => {
    const fs = createMemoryVaultFS()
    const cases: [Uint8Array, string, string][] = [
      [text('<html><script>alert(1)</script></html>'), 'capa.html', 'type'],
      [text('<html><script>alert(1)</script></html>'), 'capa.svg', 'content'],
      [PNG, 'capa.svg', 'content'],
      [SVG, 'capa.png', 'content'],
      [new Uint8Array(), 'capa.png', 'content'],
      [PNG, 'capa', 'type'],
      [PNG, 'capa.png.exe', 'type'],
      [new Uint8Array(PROFILE_LIMITS.bannerBytes + 1), 'capa.png', 'too-large'],
    ]
    for (const [bytes, name, code] of cases) {
      const error = await setBanner(fs, bytes, name).catch((caught: unknown) => caught)
      expect(isProfileInputError(error), name).toBe(true)
      expect((error as { code: string }).code, name).toBe(code)
      expect((error as Error).message, name).not.toBe('')
    }
    expect(await fs.stat('.studydom')).toBeNull()
  })

  it('reports a stored file that is broken or too large as a problem, never an exception', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('.studydom/banner.png', text('<html>não é png</html>'))
    expect(await readBanner(fs)).toEqual({
      problem: { code: 'content', path: '.studydom/banner.png' },
    })
    await removeBanner(fs)
    await fs.write('.studydom/banner.webp', new Uint8Array(PROFILE_LIMITS.bannerBytes + 1))
    expect(await readBanner(fs)).toEqual({
      problem: { code: 'too-large', path: '.studydom/banner.webp' },
    })
    await removeBanner(fs)
    expect(await readBanner(fs)).toBeNull()
  })

  it('takes the newest of two copies left by a sync', async () => {
    let clock = 1000
    const fs = createMemoryVaultFS({ now: () => clock })
    await fs.write('.studydom/banner.gif', GIF)
    clock = 2000
    await fs.write('.studydom/banner.png', PNG)
    expect(await readBanner(fs)).toMatchObject({ file: { path: '.studydom/banner.png' } })
  })

  it('is apart from the avatar: neither touches the other', async () => {
    const fs = createMemoryVaultFS()
    await setAvatar(fs, PNG, 'eu.png')
    await setBanner(fs, GIF, 'capa.gif')
    await removeBanner(fs)
    expect(await readAvatar(fs)).toMatchObject({ file: { path: '.studydom/avatar.png' } })
    expect(isBannerPath('.studydom/avatar.png')).toBe(false)
  })

  it('knows which changes may change the banner', () => {
    expect(affectsBanner(['.studydom/banner.webp'])).toBe(true)
    expect(affectsBanner([''])).toBe(true)
    // The focal point is in the settings: reading it again never reads the image again.
    expect(affectsBanner([SETTINGS_PATH])).toBe(false)
    expect(affectsBanner(['.studydom/avatar.png', 'notes/a.md'])).toBe(false)
    expect(isBannerPath('.studydom/Banner.JPG')).toBe(true)
    expect(isBannerPath('notes/banner.png')).toBe(false)
  })
})

describe('profile banner: the focal point', () => {
  it('is the centre by default, and for any value that is not a point inside the image', () => {
    expect(BANNER_CENTER).toEqual({ x: 0.5, y: 0.5 })
    expect(bannerFocusOf({})).toEqual(BANNER_CENTER)
    expect(bannerFocusOf({ profile: { bannerFocus: { x: 0.2, y: 1 } } })).toEqual({ x: 0.2, y: 1 })
    for (const focus of [
      { x: -0.1, y: 0.5 },
      { x: 0.5, y: 2 },
      { x: '0.5', y: 0.5 },
      [0.5, 0.5],
      'centro',
      null,
    ]) {
      expect(bannerFocusOf({ profile: { bannerFocus: focus } })).toEqual(BANNER_CENTER)
    }
  })

  it('is written next to the profile, keeping its other keys', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, JSON.stringify({ profile: { name: 'Ana' }, review: {} }))
    expect(await writeBannerFocus(fs, { x: 0.25, y: 0.75 })).toEqual({ x: 0.25, y: 0.75 })
    expect(await readBannerFocus(fs)).toEqual({ x: 0.25, y: 0.75 })
    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({
      profile: { name: 'Ana', bannerFocus: { x: 0.25, y: 0.75 } },
      review: {},
    })
  })

  it('refuses a point outside the image, writing nothing', async () => {
    const fs = createMemoryVaultFS()
    await expectUntouched(fs, async () => {
      expect(await codeOf(writeBannerFocus(fs, { x: 1.5, y: 0 }))).toBe('focus')
      expect(await codeOf(writeBannerFocus(fs, { x: Number.NaN, y: 0 }))).toBe('focus')
    })
  })

  it('starts at the given point, or the centre, with each new image, and goes with it', async () => {
    const fs = createMemoryVaultFS()
    await setBanner(fs, PNG, 'capa.png', { x: 0.1, y: 0.9 })
    expect(await readBannerFocus(fs)).toEqual({ x: 0.1, y: 0.9 })
    await setBanner(fs, GIF, 'outra.gif')
    expect(await readBannerFocus(fs)).toEqual(BANNER_CENTER)
    await writeBannerFocus(fs, { x: 0, y: 0 })
    await removeBanner(fs)
    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({ profile: {} })
  })
})

describe('profile banner: an unreadable settings file', () => {
  const BROKEN = '{"themes": {"items": [ cut short by a sync'

  it('is never written over: a new banner or point is refused before anything is written', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, BROKEN)
    await expectUntouched(fs, async () => {
      for (const attempt of [
        () => setBanner(fs, PNG, 'capa.png'),
        () => setBanner(fs, PNG, 'capa.png', { x: 0.2, y: 0.2 }),
        () => writeBannerFocus(fs, { x: 0.2, y: 0.2 }),
      ]) {
        const error = await attempt().catch((caught: unknown) => caught)
        expect(isSettingsUnreadableError(error)).toBe(true)
      }
    })
  })

  it('still lets the image be removed, leaving the file as it is', async () => {
    const fs = createMemoryVaultFS()
    await setBanner(fs, PNG, 'capa.png')
    await fs.write(SETTINGS_PATH, BROKEN)
    await removeBanner(fs)
    expect(await readBanner(fs)).toBeNull()
    expect((await fs.readText(SETTINGS_PATH)).text).toBe(BROKEN)
  })
})
