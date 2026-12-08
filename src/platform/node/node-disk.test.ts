import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { vaultFsContract } from '@/platform/testing/vaultfs-contract'
import { isDiskError } from '@/platform/tauri/disk'
import { createFolderVaultFS } from '@/platform/tauri/folder-vault'
import { isVaultFsError } from '@/platform/types'
import { createNodeDisk, moveFileNoReplace } from './node-disk'

// The Node disk is the folder vault's disk for programs that run under Node (the MCP server):
// the same moves that never replace, and a scope that keeps every path inside one folder after
// links are resolved, as Tauri's file system plugin does for the desktop app.

const roots: string[] = []

async function freshFolder(): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'study-dom-node-disk-')))
  roots.push(root)
  return root
}

afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true })
})

vaultFsContract('folder on a scoped Node disk', async () => {
  const root = await freshFolder()
  return createFolderVaultFS(createNodeDisk({ scope: root }), root)
})

/** A link call that fails as a volume without hard links does (FAT32, exFAT). */
const noHardLinks = () =>
  Promise.reject(Object.assign(new Error('ENOTSUP: operation not supported'), { code: 'ENOTSUP' }))

describe('moveFileNoReplace', () => {
  it('moves a file to a free name', async () => {
    const root = await freshFolder()
    await writeFile(join(root, 'a.tmp'), 'new')
    await moveFileNoReplace(join(root, 'a.tmp'), join(root, 'a.md'))
    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('new')
    await expect(readFile(join(root, 'a.tmp'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a taken name and leaves what is there', async () => {
    const root = await freshFolder()
    await writeFile(join(root, 'a.tmp'), 'new')
    await writeFile(join(root, 'a.md'), 'theirs')
    await expect(moveFileNoReplace(join(root, 'a.tmp'), join(root, 'a.md'))).rejects.toMatchObject({
      code: 'EEXIST',
    })
    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('theirs')
  })

  it('on a volume without hard links, takes the name first and never replaces', async () => {
    const root = await freshFolder()
    await writeFile(join(root, 'a.tmp'), 'new')
    await moveFileNoReplace(join(root, 'a.tmp'), join(root, 'a.md'), noHardLinks)
    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('new')

    await writeFile(join(root, 'b.tmp'), 'new')
    await writeFile(join(root, 'b.md'), 'theirs')
    await expect(
      moveFileNoReplace(join(root, 'b.tmp'), join(root, 'b.md'), noHardLinks),
    ).rejects.toMatchObject({ code: 'EEXIST' })
    expect(await readFile(join(root, 'b.md'), 'utf8')).toBe('theirs')
  })

  it('removes its own placeholder when the move fails', async () => {
    const root = await freshFolder()
    await expect(
      moveFileNoReplace(join(root, 'missing.tmp'), join(root, 'c.md'), noHardLinks),
    ).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(join(root, 'c.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('scoped Node disk', () => {
  async function withOutside() {
    const root = await freshFolder()
    const outside = await freshFolder()
    await writeFile(join(outside, 'secret.md'), 'outside the vault')
    await mkdir(join(root, 'notes'))
    await symlink(outside, join(root, 'notes', 'linked'), 'dir')
    return { root, outside }
  }

  it('refuses every path that a link leads out of the folder', async () => {
    const { root } = await withOutside()
    const disk = createNodeDisk({ scope: root })
    const through = join(root, 'notes', 'linked', 'secret.md')
    await expect(disk.readFile(through)).rejects.toSatisfy((error) => isDiskError(error, 'denied'))
    await expect(disk.lstat(through)).rejects.toSatisfy((error) => isDiskError(error, 'denied'))
    await expect(disk.readDir(join(root, 'notes', 'linked'))).rejects.toSatisfy((error) =>
      isDiskError(error, 'denied'),
    )
    await expect(
      disk.writeFile(join(root, 'notes', 'linked', 'x.md'), new Uint8Array()),
    ).rejects.toSatisfy((error) => isDiskError(error, 'denied'))
  })

  it('refuses paths outside the folder altogether', async () => {
    const { root, outside } = await withOutside()
    const disk = createNodeDisk({ scope: root })
    await expect(disk.readFile(join(outside, 'secret.md'))).rejects.toSatisfy((error) =>
      isDiskError(error, 'denied'),
    )
  })

  it('keeps the folder vault from reading through a link', async () => {
    const { root } = await withOutside()
    const fs = createFolderVaultFS(createNodeDisk({ scope: root }), root)
    await expect(fs.readText('notes/linked/secret.md')).rejects.toSatisfy(
      (error) => isVaultFsError(error, 'not-found') || isVaultFsError(error, 'io'),
    )
    const listed = await fs.list('', { recursive: true })
    expect(listed.map((entry) => entry.path)).toEqual(['notes'])
  })

  it('reports a missing folder as nothing there', async () => {
    const root = await freshFolder()
    const disk = createNodeDisk({ scope: root })
    expect(await disk.lstat(join(root, 'no', 'such.md'))).toBeNull()
    expect(await disk.lstat(root)).toMatchObject({ kind: 'dir' })
  })
})
