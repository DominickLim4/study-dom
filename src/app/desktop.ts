// The desktop app's environment, loaded only by the desktop build: the vault in a folder of the
// computer, and its index kept on the page (the web runs it in a worker over its own storage).
import { createIndexCacheName, createIndexedDbIndexCache } from '@/platform/opfs/index-cache'
import { createTauriPlatform } from '@/platform/tauri/tauri-platform'
import { createIndex } from '@/vault'
import type { AppEnvironment } from './platform'
import { keepStrayDropsInPage } from './stray-drops'

export function createDesktopEnvironment(): AppEnvironment {
  const cache = createIndexedDbIndexCache(createIndexCacheName())
  const platform = createTauriPlatform()
  // The window must never leave the app's page for something dropped on it (see stray-drops).
  keepStrayDropsInPage(window)
  // A build checked by scripts/macos-probe.sh (VITE_STUDY_DOM_PROBE=1) hands its script what it
  // checks; in every other build this is false at build time and nothing of it is left.
  if (import.meta.env.VITE_STUDY_DOM_PROBE === '1') {
    Object.assign(window, {
      __studyDomProbe: {
        platform,
        runner: () => import('@/runner'),
        seed: () => import('./samples/seed'),
      },
    })
  }
  return {
    platform,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, cache),
    offline: false,
  }
}
