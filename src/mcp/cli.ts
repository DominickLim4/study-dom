import { basename } from 'node:path'
import { openNodeFolderVault } from '@/platform/node/folder'
import {
  VaultLocationError,
  VAULT_ENV,
  locateVault,
  type SystemFacts,
} from '@/platform/node/vault-location'
import { ToolStateError } from './errors'
import type { VaultSource } from './vault'

// The command line of the server and where it finds the vault. The folder is looked up again on
// every tool call (not once at start): a client keeps the server running for a whole session, and
// the person may pick another folder in the app meanwhile, or open the Drive only later.

export const USAGE = [
  'study-dom-mcp: servidor MCP do study-dom (stdio).',
  '',
  'Uso: node study-dom-mcp.js [--vault <pasta>]',
  '',
  'A pasta do cofre vem, nesta ordem: de --vault, da variável',
  `${VAULT_ENV}, ou da pasta escolhida no app study-dom de desktop.`,
].join('\n')

export type Command =
  | { kind: 'serve'; vault?: string }
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'invalid'; message: string }

export function parseArguments(args: readonly string[]): Command {
  let vault: string | undefined
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    if (arg === '--help' || arg === '-h') return { kind: 'help' }
    if (arg === '--version') return { kind: 'version' }
    let value: string | undefined
    if (arg === '--vault') {
      value = args[++i]
      if (value === undefined)
        return { kind: 'invalid', message: 'Falta a pasta depois de --vault.' }
    } else if (arg.startsWith('--vault=')) {
      value = arg.slice('--vault='.length)
    } else {
      return { kind: 'invalid', message: `Argumento desconhecido: ${arg}` }
    }
    if (vault !== undefined)
      return { kind: 'invalid', message: '--vault foi dado mais de uma vez.' }
    if (value.trim() === '') return { kind: 'invalid', message: '--vault está vazio.' }
    vault = value
  }
  return vault === undefined ? { kind: 'serve' } : { kind: 'serve', vault }
}

export interface NodeSourceOptions extends SystemFacts {
  argument?: string | undefined
  readFile: (path: string) => Promise<string>
}

/** The vault source of the running server: found anew and opened on each call. */
export function nodeVaultSource(options: NodeSourceOptions): VaultSource {
  return async () => {
    try {
      const { argument, ...rest } = options
      const location = await locateVault(argument === undefined ? rest : { ...rest, argument })
      const fs = await openNodeFolderVault(location.path)
      return {
        fs,
        name: basename(fs.root),
        close: () => {
          fs.retire()
        },
      }
    } catch (error) {
      if (error instanceof VaultLocationError) throw new ToolStateError(error.message)
      throw error
    }
  }
}
