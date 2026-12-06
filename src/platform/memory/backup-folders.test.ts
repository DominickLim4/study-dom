import { describe, expect, it } from 'vitest'
import { backupFolderContract } from '@/platform/testing/backup-folder-contract'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { createMemoryBackupFolder, createMemoryBackupFolders } from './backup-folders'

backupFolderContract('memory', () => {
  const folder = createMemoryBackupFolder('Cópias')
  return Promise.resolve({
    folder,
    seed: (entries) => {
      folder.seed(entries)
      return Promise.resolve()
    },
    listing: () => Promise.resolve(folder.listing()),
  })
})

const bytes = (value: string) => new TextEncoder().encode(value)

describe('memory backup folder', () => {
  it('answers access as told and asks only through requestAccess', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    folder.setAccess('prompt')
    folder.answerRequest('granted')

    expect(await folder.access()).toBe('prompt')
    expect(folder.requests).toBe(0)
    expect(await folder.requestAccess()).toBe('granted')
    expect(folder.requests).toBe(1)
    expect(await folder.access()).toBe('granted')
  })

  it('refuses to write or list without access, and says a removed folder is missing', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    folder.setAccess('prompt')
    await expectVaultFsError(folder.writeFile('a.zip', bytes('x')), 'unavailable')
    await expectVaultFsError(folder.fileNames(), 'unavailable')

    folder.setAccess('granted')
    folder.vanish()
    expect(await folder.access()).toBe('missing')
    await expectVaultFsError(folder.writeFile('a.zip', bytes('x')), 'not-found')
    await expectVaultFsError(folder.removeFile('a.zip'), 'not-found')
  })

  it('counts the writes that went through and gives a file back as bytes', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    await folder.writeFile('a.zip', bytes('um'))
    folder.failWrites('io')
    await expectVaultFsError(folder.writeFile('a.zip', bytes('dois')), 'io')

    expect(folder.writes).toBe(1)
    expect(folder.bytesOf('a.zip')).toEqual(bytes('um'))
    expect(() => folder.bytesOf('b.zip')).toThrow()
  })

  it('a failed write keeps the earlier file of that name and leaves nothing else', async () => {
    const folder = createMemoryBackupFolder('Cópias')
    await folder.writeFile('study-dom-2026-12-06.zip', bytes('antes'))
    folder.failWrites('quota')

    await expectVaultFsError(folder.writeFile('study-dom-2026-12-06.zip', bytes('depois')), 'quota')

    expect(folder.listing()).toEqual({ 'study-dom-2026-12-06.zip': 'antes' })
    folder.failWrites(null)
    await folder.writeFile('study-dom-2026-12-06.zip', bytes('depois'))
    expect(folder.listing()).toEqual({ 'study-dom-2026-12-06.zip': 'depois' })
  })
})

describe('memory backup folders', () => {
  it('remembers one folder per vault until it is forgotten', async () => {
    const folders = createMemoryBackupFolders()
    const folder = createMemoryBackupFolder('Cópias')

    expect(await folders.load('v1')).toBeNull()
    await folders.remember('v1', folder)
    expect(await folders.load('v1')).toBe(folder)
    expect(await folders.load('v2')).toBeNull()
    await folders.forget('v1')
    expect(await folders.load('v1')).toBeNull()
  })

  it('picks the folder it was given, or nothing when the person cancels', async () => {
    const folders = createMemoryBackupFolders()
    expect(await folders.pick()).toBeNull()

    const folder = createMemoryBackupFolder('Cópias')
    folders.nextPick(folder)
    expect(await folders.pick()).toBe(folder)
    expect(folders.picks).toBe(2)
  })

  it('runs one copy per vault at a time', async () => {
    const folders = createMemoryBackupFolders()
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })

    const first = folders.exclusive('v1', () => held)
    expect(await folders.exclusive('v1', () => Promise.resolve())).toBe(false)
    expect(await folders.exclusive('v2', () => Promise.resolve())).toBe(true)
    release()
    expect(await first).toBe(true)
    expect(await folders.exclusive('v1', () => Promise.resolve())).toBe(true)
  })

  it('lets go of the vault when the copy fails', async () => {
    const folders = createMemoryBackupFolders()
    await expect(folders.exclusive('v1', () => Promise.reject(new Error('disco')))).rejects.toThrow(
      'disco',
    )
    expect(await folders.exclusive('v1', () => Promise.resolve())).toBe(true)
  })
})
