import type { VaultPath } from '@/platform/types'

/** What a tool answers: short text for the model and the person, and the path it is about. */
export interface ToolOutput {
  text: string
  /** The vault-relative path created or read, when there is one. */
  path?: VaultPath
}
