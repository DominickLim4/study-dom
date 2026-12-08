import { describe, expect, it } from 'vitest'
import {
  POINTER_FILE,
  VaultLocationError,
  locateVault,
  parsePointer,
  pointerFilePath,
} from './vault-location'

const pointer = (path: string) => JSON.stringify({ v: 1, path })

function reader(files: Record<string, string>) {
  return (path: string) =>
    path in files
      ? Promise.resolve(files[path] ?? '')
      : Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
}

describe('pointerFilePath', () => {
  it('is in the app data folder of each system', () => {
    expect(pointerFilePath({ platform: 'darwin', env: {}, home: '/Users/pessoa' })).toBe(
      `/Users/pessoa/Library/Application Support/io.github.dominicklim4.studydom/${POINTER_FILE}`,
    )
    expect(
      pointerFilePath({
        platform: 'win32',
        env: { APPDATA: 'C:\\Users\\pessoa\\AppData\\Roaming' },
        home: 'C:\\Users\\pessoa',
      }),
    ).toBe(`C:\\Users\\pessoa\\AppData\\Roaming\\io.github.dominicklim4.studydom\\${POINTER_FILE}`)
    expect(pointerFilePath({ platform: 'linux', env: {}, home: '/home/pessoa' })).toBe(
      `/home/pessoa/.local/share/io.github.dominicklim4.studydom/${POINTER_FILE}`,
    )
  })

  it('is unknown on Windows without APPDATA', () => {
    expect(pointerFilePath({ platform: 'win32', env: {}, home: 'C:\\Users\\pessoa' })).toBeNull()
  })
})

describe('parsePointer', () => {
  it('reads the folder the desktop app records', () => {
    expect(parsePointer(pointer('/Users/pessoa/Cofre'))).toBe('/Users/pessoa/Cofre')
    expect(parsePointer(pointer('C:\\Users\\pessoa\\Cofre'))).toBe('C:\\Users\\pessoa\\Cofre')
  })

  it.each([
    ['not JSON', 'nope'],
    ['another version', JSON.stringify({ v: 2, path: '/x' })],
    ['a relative path', pointer('Cofre')],
    ['no path', JSON.stringify({ v: 1 })],
    ['an empty path', pointer('')],
  ])('ignores %s', (_case, text) => {
    expect(parsePointer(text)).toBeNull()
  })
})

describe('locateVault', () => {
  const base = { platform: 'darwin' as const, home: '/Users/pessoa' }
  const appPointer = `/Users/pessoa/Library/Application Support/io.github.dominicklim4.studydom/${POINTER_FILE}`

  it('takes the argument first, then the environment, then the app', async () => {
    const readFile = reader({ [appPointer]: pointer('/Cofre/app') })
    expect(await locateVault({ ...base, argument: '/Cofre/arg', env: {}, readFile })).toEqual({
      path: '/Cofre/arg',
      source: 'argument',
    })
    expect(
      await locateVault({ ...base, env: { STUDY_DOM_VAULT: '/Cofre/env' }, readFile }),
    ).toEqual({ path: '/Cofre/env', source: 'environment' })
    expect(await locateVault({ ...base, env: {}, readFile })).toEqual({
      path: '/Cofre/app',
      source: 'app',
    })
  })

  it('ignores an empty environment variable', async () => {
    const readFile = reader({ [appPointer]: pointer('/Cofre/app') })
    expect(await locateVault({ ...base, env: { STUDY_DOM_VAULT: '  ' }, readFile })).toEqual({
      path: '/Cofre/app',
      source: 'app',
    })
  })

  it('refuses a relative folder', async () => {
    await expect(
      locateVault({ ...base, argument: 'Cofre', env: {}, readFile: reader({}) }),
    ).rejects.toBeInstanceOf(VaultLocationError)
  })

  it('says how to name the folder when nothing names one', async () => {
    const error = await locateVault({ ...base, env: {}, readFile: reader({}) }).catch(
      (failure: unknown) => failure,
    )
    expect(error).toBeInstanceOf(VaultLocationError)
    expect((error as Error).message).toMatch(/--vault/u)
    expect((error as Error).message).toMatch(/STUDY_DOM_VAULT/u)
  })

  it('does not read a pointer file that is far too large', async () => {
    const huge = `${pointer('/Cofre/app')}${' '.repeat(70_000)}`
    await expect(
      locateVault({ ...base, env: {}, readFile: reader({ [appPointer]: huge }) }),
    ).rejects.toBeInstanceOf(VaultLocationError)
  })
})
