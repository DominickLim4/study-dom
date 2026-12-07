import { createOpfsPlatform } from '@/platform/opfs/opfs'
import type { Platform } from '@/platform/types'
import type { SessionOptions } from '@/session'
import { createIndexClient } from './workers/index-client'

/** What the app runs on: where the vault lives, how its index is made, and the offline worker. */
export interface AppEnvironment {
  platform: Platform
  createIndex: NonNullable<SessionOptions['createIndex']>
  /** Whether the service worker (offline use and updates of the web app) runs. */
  offline: boolean
}

/** The desktop build (`--mode desktop`) loads its own environment; nothing of it reaches the web. */
export async function createAppEnvironment(): Promise<AppEnvironment> {
  if (import.meta.env.MODE === 'desktop') {
    const { createDesktopEnvironment } = await import('./desktop')
    return createDesktopEnvironment()
  }
  return {
    // The web build keeps the vault in the browser's origin private file system.
    platform: createOpfsPlatform(),
    createIndex: (vault) => createIndexClient({ vaultId: vault.info.vaultId }),
    offline: import.meta.env.PROD,
  }
}
