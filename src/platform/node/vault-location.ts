import { posix, win32 } from 'node:path'

// Where the vault folder of this computer is, for a program that runs beside the desktop app (the
// MCP server). In this order: a folder given on the command line, the STUDY_DOM_VAULT variable,
// and the folder the desktop app records as the one in use (src-tauri/src/vault_folder.rs writes
// `{"v":1,"path":"…"}` to vault-folder.json in its data folder). Reads nothing else.

/** The desktop app's identifier (src-tauri/tauri.conf.json): the name of its data folder. */
export const APP_IDENTIFIER = 'io.github.dominicklim4.studydom'
export const POINTER_FILE = 'vault-folder.json'
export const VAULT_ENV = 'STUDY_DOM_VAULT'
/** The pointer holds one short path; a file far larger is not one. */
const MAX_POINTER_BYTES = 64 * 1024

export interface VaultLocation {
  path: string
  source: 'argument' | 'environment' | 'app'
}

/** No folder could be found, or the one named cannot be used; the message says what to do. */
export class VaultLocationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VaultLocationError'
  }
}

export interface SystemFacts {
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
  home: string
}

function pathsOf(platform: NodeJS.Platform) {
  return platform === 'win32' ? win32 : posix
}

/** The desktop app's pointer file on this system (Tauri's app data folder), or null if unknown. */
export function pointerFilePath({ platform, env, home }: SystemFacts): string | null {
  const path = pathsOf(platform)
  switch (platform) {
    case 'darwin':
      return path.join(home, 'Library', 'Application Support', APP_IDENTIFIER, POINTER_FILE)
    case 'win32': {
      const appData = env['APPDATA']
      return appData === undefined || appData === ''
        ? null
        : path.join(appData, APP_IDENTIFIER, POINTER_FILE)
    }
    default: {
      const data = env['XDG_DATA_HOME']
      const dir =
        data !== undefined && path.isAbsolute(data) ? data : path.join(home, '.local', 'share')
      return path.join(dir, APP_IDENTIFIER, POINTER_FILE)
    }
  }
}

function isAbsoluteAnywhere(path: string): boolean {
  return posix.isAbsolute(path) || win32.isAbsolute(path)
}

/** The folder a pointer file names, or null when the text is not a pointer of version 1. */
export function parsePointer(text: string): string | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const { v, path } = data as { v?: unknown; path?: unknown }
  if (v !== 1 || typeof path !== 'string' || path === '' || !isAbsoluteAnywhere(path)) return null
  return path
}

const HOW_TO =
  'Abra o app study-dom no computador e escolha a pasta do cofre, ou informe a pasta na configuração do servidor MCP com o argumento --vault <pasta> ou a variável STUDY_DOM_VAULT.'

function named(path: string, source: VaultLocation['source'], platform: NodeJS.Platform) {
  if (!pathsOf(platform).isAbsolute(path)) {
    throw new VaultLocationError(
      `A pasta do cofre precisa ser um caminho completo (recebi "${path}"). ${HOW_TO}`,
    )
  }
  return { path, source }
}

/** Finds the vault folder (see the module notes); throws VaultLocationError when there is none. */
export async function locateVault(
  input: SystemFacts & { argument?: string; readFile: (path: string) => Promise<string> },
): Promise<VaultLocation> {
  if (input.argument !== undefined) return named(input.argument, 'argument', input.platform)
  const fromEnv = input.env[VAULT_ENV]?.trim()
  if (fromEnv !== undefined && fromEnv !== '') return named(fromEnv, 'environment', input.platform)
  const pointer = pointerFilePath(input)
  if (pointer !== null) {
    const text = await input.readFile(pointer).catch(() => null)
    const path =
      text === null || new TextEncoder().encode(text).length > MAX_POINTER_BYTES
        ? null
        : parsePointer(text)
    if (path !== null) return { path, source: 'app' }
  }
  throw new VaultLocationError(`Não encontrei a pasta do cofre. ${HOW_TO}`)
}
