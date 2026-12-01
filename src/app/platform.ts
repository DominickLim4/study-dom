import { createOpfsPlatform } from '@/platform/opfs/opfs'
import type { Platform } from '@/platform/types'

/** The web build keeps the vault in the browser's origin private file system. */
export function createPlatform(): Platform {
  return createOpfsPlatform()
}
