import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { SETTINGS_PATH, isSettingsUnreadableError } from '@/vault/settings'
import { GIF, JPEG, PNG, SVG, WEBP } from '@/vault/testing/deck-sample'
import { expectUntouched } from '@/vault/testing/fs-helpers'
import {
  PROFILE_LIMITS,
  affectsAvatar,
  isAvatarPath,
  isProfileInputError,
  readAvatar,
  readProfile,
  removeAvatar,
  setAvatar,
  writeProfile,
} from './identity'

const text = (value: string) => new TextEncoder().encode(value)

describe('profile name and bio', () => {
  it('reads empty when there is no file, and an invalid field as empty', async () => {
    const fs = createMemoryVaultFS()
    expect(await readProfile(fs)).toEqual({ name: '', bio: '' })
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ profile: { name: 42, bio: 'Estudo grafos.\n\n\n\nE heaps.' } }),
    )
    expect(await readProfile(fs)).toEqual({ name: '', bio: 'Estudo grafos.\n\nE heaps.' })
    await fs.write(SETTINGS_PATH, JSON.stringify({ profile: { name: 'x'.repeat(61) } }))
    expect(await readProfile(fs)).toEqual({ name: '', bio: '' })
    await fs.write(SETTINGS_PATH, '{ não é json')
    expect(await readProfile(fs)).toEqual({ name: '', bio: '' })
  })

  it('writes cleaned values and keeps every other key of the file and of the profile', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ review: { newPerDay: 5 }, profile: { pronouns: 'ela', name: 'Antigo' } }),
    )
    expect(await writeProfile(fs, { name: '  Ana\u0000  \t Souza ' })).toEqual({
      name: 'Ana Souza',
      bio: '',
    })
    expect(await writeProfile(fs, { bio: 'Linha 1\r\nLinha 2\u0007' })).toEqual({
      name: 'Ana Souza',
      bio: 'Linha 1\nLinha 2',
    })
    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({
      review: { newPerDay: 5 },
      profile: { pronouns: 'ela', name: 'Ana Souza', bio: 'Linha 1\nLinha 2' },
    })
  })

  it('refuses values over the limits before writing', async () => {
    const fs = createMemoryVaultFS()
    const refused = async (patch: { name?: string; bio?: string }, code: 'name' | 'bio') => {
      const error = await writeProfile(fs, patch).catch((caught: unknown) => caught)
      expect(isProfileInputError(error, code)).toBe(true)
    }
    await refused({ name: 'n'.repeat(PROFILE_LIMITS.name + 1) }, 'name')
    await refused({ bio: 'b'.repeat(PROFILE_LIMITS.bio + 1) }, 'bio')
    await refused({ bio: Array.from({ length: 7 }, () => 'linha').join('\n') }, 'bio')
    expect(await fs.stat(SETTINGS_PATH)).toBeNull()
    // Exactly at the limit, counted in characters (an emoji is one).
    const name = `${'n'.repeat(PROFILE_LIMITS.name - 1)}🙂`
    expect((await writeProfile(fs, { name })).name).toBe(name)
  })

  it('refuses to write over an unreadable settings file, which holds far more than the profile', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"notesTree": {"sections": [ cut short')
    const error = await expectUntouched(fs, () =>
      writeProfile(fs, { name: 'Ana' }).catch((caught: unknown) => caught),
    )
    expect(isSettingsUnreadableError(error)).toBe(true)
  })

  it('applies a change over another made meanwhile, losing neither', async () => {
    const base = createMemoryVaultFS()
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path, data, opts) {
        if (!raced) {
          raced = true
          await base.write(SETTINGS_PATH, JSON.stringify({ profile: { bio: 'De outro aparelho' } }))
        }
        return base.write(path, data, opts)
      },
    }
    expect(await writeProfile(fs, { name: 'Ana' })).toEqual({
      name: 'Ana',
      bio: 'De outro aparelho',
    })
    expect(await readProfile(base)).toEqual({ name: 'Ana', bio: 'De outro aparelho' })
  })
})

describe('avatar', () => {
  it('stores each allowed type and reads it back checked', async () => {
    const fs = createMemoryVaultFS()
    expect(await readAvatar(fs)).toBeNull()
    for (const [name, bytes, type] of [
      ['foto.PNG', PNG, 'image/png'],
      ['foto.jpeg', JPEG, 'image/jpeg'],
      ['foto.webp', WEBP, 'image/webp'],
      ['foto.gif', GIF, 'image/gif'],
      ['foto.svg', SVG, 'image/svg+xml'],
    ] as const) {
      const path = await setAvatar(fs, bytes, name)
      const read = await readAvatar(fs)
      expect(read).toEqual({ file: { path, bytes, type } })
      // Replacing with another type leaves one avatar file.
      const files = (await fs.list('.studydom')).filter((entry) => isAvatarPath(entry.path))
      expect(files.map((entry) => entry.path)).toEqual([path])
    }
    expect(await setAvatar(fs, PNG, 'pasta/../../segredo.png')).toBe('.studydom/avatar.png')
  })

  it('refuses hostile and broken files without writing anything', async () => {
    const fs = createMemoryVaultFS()
    const cases: [Uint8Array, string, string][] = [
      [text('<html><script>alert(1)</script></html>'), 'avatar.html', 'type'],
      [text('<html><script>alert(1)</script></html>'), 'avatar.svg', 'content'],
      [text('<script>alert(1)</script><svg/>'), 'avatar.svg', 'content'],
      [PNG, 'avatar.svg', 'content'],
      [SVG, 'avatar.png', 'content'],
      [new Uint8Array(), 'avatar.png', 'content'],
      [PNG, 'avatar', 'type'],
      [PNG, 'avatar.png.exe', 'type'],
      [new Uint8Array(PROFILE_LIMITS.avatarBytes + 1), 'avatar.png', 'too-large'],
    ]
    for (const [bytes, name, code] of cases) {
      const error = await setAvatar(fs, bytes, name).catch((caught: unknown) => caught)
      expect(isProfileInputError(error), name).toBe(true)
      expect((error as { code: string }).code, name).toBe(code)
    }
    expect(await fs.stat('.studydom')).toBeNull()
  })

  it('reports a stored file that is not what its name says, or too large, as a problem', async () => {
    const fs = createMemoryVaultFS()
    // An SVG with a script is still an SVG: it is only ever shown with <img>, where it cannot run.
    const scripted = text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    await fs.write('.studydom/avatar.svg', scripted)
    expect(await readAvatar(fs)).toMatchObject({ file: { type: 'image/svg+xml' } })
    await fs.write('.studydom/avatar.svg', text('<html><body>oi</body></html>'))
    expect(await readAvatar(fs)).toEqual({
      problem: { code: 'content', path: '.studydom/avatar.svg' },
    })
    await removeAvatar(fs)
    await fs.write('.studydom/avatar.png', new Uint8Array(PROFILE_LIMITS.avatarBytes + 1))
    expect(await readAvatar(fs)).toEqual({
      problem: { code: 'too-large', path: '.studydom/avatar.png' },
    })
    await removeAvatar(fs)
    expect(await readAvatar(fs)).toBeNull()
    await removeAvatar(fs)
  })

  it('takes the newest when a sync left two avatars, and ignores other files', async () => {
    let clock = 1000
    const fs = createMemoryVaultFS({ now: () => clock })
    await fs.write('.studydom/avatar.gif', GIF)
    clock = 2000
    await fs.write('.studydom/avatar.png', PNG)
    await fs.write('.studydom/avatar-velho.png', PNG)
    await fs.write('.studydom/settings.json', '{}')
    expect(await readAvatar(fs)).toMatchObject({ file: { path: '.studydom/avatar.png' } })
  })

  it('knows which changes may change the avatar', () => {
    expect(affectsAvatar(['.studydom/avatar.webp'])).toBe(true)
    expect(affectsAvatar([''])).toBe(true)
    expect(affectsAvatar(['.studydom/log/mac/2026-12.jsonl', 'notas/a.md'])).toBe(false)
    expect(isAvatarPath('.studydom/sub/avatar.png')).toBe(false)
    expect(isAvatarPath('notas/avatar.png')).toBe(false)
    expect(isAvatarPath('.studydom/Avatar.JPG')).toBe(true)
  })
})
