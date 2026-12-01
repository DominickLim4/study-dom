// Dedicated worker that keeps the vault index: its own OPFS adapter on the active vault, the
// IndexedDB cache, and the index core, served to the page by index-host.
import { createIndexCacheName, createIndexedDbIndexCache } from '@/platform/opfs/index-cache'
import { createOpfsPlatform } from '@/platform/opfs/opfs'
import { VaultFsError } from '@/platform/types'
import { createIndex, openVault } from '@/vault'
import { serveIndex } from './index-host'

serveIndex(globalThis, async ({ vaultId, namespace }) => {
  const platform = createOpfsPlatform(namespace === undefined ? {} : { namespace })
  const fs = await platform.restoreVault()
  if (fs === null) {
    throw new VaultFsError('unavailable', undefined, { detail: 'this browser keeps no vault' })
  }
  // The page asked for a vault by id; the active one may have been replaced meanwhile.
  const opened = await openVault(fs)
  if (opened.status !== 'ok' || opened.vault.info.vaultId !== vaultId) {
    throw new VaultFsError('unavailable', undefined, {
      detail: 'the active vault is not the one the index was asked for',
    })
  }
  return createIndex(fs, vaultId, createIndexedDbIndexCache(createIndexCacheName(namespace)))
})
