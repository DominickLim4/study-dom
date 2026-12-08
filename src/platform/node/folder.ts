import { realpath, stat } from 'node:fs/promises'
import { createFolderVaultFS, type FolderVaultFS } from '@/platform/tauri/folder-vault'
import { createNodeDisk } from './node-disk'
import { VaultLocationError } from './vault-location'

/**
 * The vault folder at `path` as a VaultFS, through the desktop app's own folder vault over Node's
 * file system. The folder is taken under its real path (links above it resolved) and is the
 * disk's scope: nothing outside it can be read or written, a link inside it included. Throws
 * VaultLocationError when there is no folder there. Says nothing about whether it holds a vault.
 */
export async function openNodeFolderVault(path: string): Promise<FolderVaultFS> {
  let root: string
  try {
    root = await realpath(path)
  } catch {
    throw new VaultLocationError(
      `A pasta do cofre não foi encontrada (${path}). Se ela fica no Google Drive, confira se o Drive está aberto; senão, escolha a pasta de novo no app study-dom.`,
    )
  }
  if (!(await stat(root)).isDirectory()) {
    throw new VaultLocationError(`O caminho do cofre não é uma pasta (${path}).`)
  }
  return createFolderVaultFS(createNodeDisk({ scope: root }), root)
}
