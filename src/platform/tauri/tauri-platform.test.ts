import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNodeDisk } from '@/platform/testing/node-disk'
import { createVault } from '@/vault'
import { createFolderVaultFS } from './folder-vault'

// The desktop platform over a stand-in for the shell's commands, with the folder vault on a real
// temporary folder: what the page asks of the shell, and in which order.

const shell = vi.hoisted(() => {
  const state: {
    calls: string[]
    folder: { path: string; name: string } | null
    reachable: boolean
    picked: unknown
  } = { calls: [], folder: null, reachable: true, picked: null }
  return state
})

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string) => {
    shell.calls.push(command)
    if (command === 'vault_folder_current') return Promise.resolve(shell.folder)
    if (command === 'vault_folder_reopen') return Promise.resolve(shell.reachable)
    if (command === 'vault_folder_pick') return Promise.resolve(shell.picked)
    return Promise.reject(new Error(`unexpected command ${command}`))
  },
}))

vi.mock('./tauri-disk', () => ({ createTauriDisk: () => createNodeDisk() }))

const desktopShell = vi.hoisted(() => ({ system: 'windows' }))
vi.mock('./shell', () => ({
  currentSystem: () => 'windows',
  createTauriShell: () => desktopShell,
}))

const appUpdates = vi.hoisted(() => ({ check: () => Promise.resolve(null) }))
vi.mock('./app-updates', () => ({ createTauriAppUpdates: () => appUpdates }))

const { createTauriPlatform } = await import('./tauri-platform')

const roots: string[] = []

async function vaultFolder(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'study-dom-desktop-'))
  roots.push(root)
  await createVault(createFolderVaultFS(createNodeDisk(), root))
  return root
}

afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true })
})

beforeEach(() => {
  shell.calls = []
  shell.folder = null
  shell.reachable = true
})

describe('desktop platform', () => {
  it('looks for new versions of the installed app through the updater', () => {
    expect(createTauriPlatform().updates).toBe(appUpdates)
  })

  it('tells the page about its window and the system it runs on', () => {
    const platform = createTauriPlatform()
    expect(platform.desktop).toBe(desktopShell)
    expect(platform.vaultFolders?.system).toBe('windows')
  })

  it('passes on every kind of folder the dialog reports, refused ones included', async () => {
    const folders = createTauriPlatform().vaultFolders
    for (const contents of ['empty', 'vault', 'other', 'drive', 'system', 'unusable']) {
      shell.picked = { path: 'D:\\', name: 'D:\\', contents }

      expect(await folders?.pick()).toEqual({ path: 'D:\\', name: 'D:\\', contents })
    }
  })

  it('asks the shell to let it reach the folder in use again before looking at it', async () => {
    const root = await vaultFolder()
    shell.folder = { path: root, name: 'Estudos' }

    const fs = await createTauriPlatform().restoreVault()

    expect(fs).not.toBeNull()
    expect(shell.calls).toEqual(['vault_folder_current', 'vault_folder_reopen'])
  })

  it('clears temporary files that interrupted writes left in the vault folder', async () => {
    const root = await vaultFolder()
    const stale = join(root, '.0123456789ab.crswap')
    await writeFile(stale, 'left by a write')
    const hoursAgo = new Date(Date.now() - 2 * 3_600_000)
    await utimes(stale, hoursAgo, hoursAgo)
    shell.folder = { path: root, name: 'Estudos' }

    await createTauriPlatform().restoreVault()

    await expect.poll(() => readdir(root)).toEqual(['.studydom'])
  })
})
