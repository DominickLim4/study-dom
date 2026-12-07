// The desktop app's environment, loaded only by the desktop build: the vault in a folder of the
// computer, and its index kept on the page (the web runs it in a worker over its own storage).
import { createIndexCacheName, createIndexedDbIndexCache } from '@/platform/opfs/index-cache'
import { createTauriPlatform } from '@/platform/tauri/tauri-platform'
import { createIndex } from '@/vault'
import type { AppEnvironment } from './platform'

export function createDesktopEnvironment(): AppEnvironment {
  const cache = createIndexedDbIndexCache(createIndexCacheName())
  return {
    platform: createTauriPlatform(),
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, cache),
    offline: false,
  }
}
