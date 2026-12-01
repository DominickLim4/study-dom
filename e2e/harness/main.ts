// Test-only page: drives the real browser adapter and vault modules for the end-to-end specs.
// Built from its own Vite config into dist-e2e/; nothing here reaches the production build.
import { strToU8, zipSync } from 'fflate'
import { createIndexClient } from '@/app/workers/index-client'
import { createOpfsPlatform } from '@/platform/opfs/opfs'
import { run, type RunRequest } from '@/runner'
import { isVaultFsError, type StagedVault, type VaultFS, type VaultPath } from '@/platform/types'
import {
  ArchiveError,
  createVault,
  exportVault,
  importVault,
  openVault,
  replaceVault,
  type VaultIndexHandle,
} from '@/vault'
import type { HarnessApi, HarnessFailure, HarnessResult, SampleArchive } from './harness-api'

// Each test works in a storage namespace of its own; the app always uses the default one.
const namespace = new URL(location.href).searchParams.get('namespace')
const platform = createOpfsPlatform(namespace === null ? {} : { namespace })
let fs: VaultFS | null = null
let staged: StagedVault | null = null
const changes: VaultPath[][] = []
let index: VaultIndexHandle | null = null
const indexChanges: VaultPath[] = []

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const cause = error.cause === undefined ? '' : ` <- ${describe(error.cause)}`
  return `${error.name}: ${error.message}${cause}`
}

function failure(error: unknown): HarnessFailure {
  const message = describe(error)
  if (isVaultFsError(error)) return { ok: false, code: error.code, message }
  if (error instanceof ArchiveError) return { ok: false, problem: error.problem, message }
  return { ok: false, message }
}

async function attempt<T extends object>(task: () => Promise<T>): Promise<HarnessResult<T>> {
  try {
    return { ok: true, ...(await task()) }
  } catch (error) {
    return failure(error)
  }
}

async function vault(): Promise<VaultFS> {
  fs ??= await platform.restoreVault()
  if (fs === null) throw new Error('the browser platform always has a vault')
  return fs
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

const vaultJson = (schemaVersion: number) =>
  strToU8(
    JSON.stringify({
      schemaVersion,
      vaultId: '01JE5Z1AXRQ2N4V6B8D0F2H4K6',
      createdAt: '2026-12-01T22:10:03.120Z',
    }),
  )

function sampleArchive(kind: SampleArchive): Uint8Array {
  switch (kind) {
    case 'not-a-zip':
      return strToU8('# Isto não é um arquivo zip\n')
    case 'zip-slip':
      return zipSync({ '.studydom/vault.json': vaultJson(1), '../fora-do-vault.md': strToU8('x') })
    case 'no-vault':
      return zipSync({ 'notes/a.md': strToU8('a') })
    case 'newer-schema':
      return zipSync({ '.studydom/vault.json': vaultJson(99) })
    case 'large': {
      const noise = new Uint8Array(4 * 1024 * 1024).map((_, i) => Math.imul(i, 2654435761) >>> 24)
      return zipSync({
        '.studydom/vault.json': vaultJson(1),
        'attachments/big.bin': [noise, { level: 0 }],
      })
    }
  }
}

const api: HarnessApi = {
  open: () =>
    attempt(async () => {
      fs = null
      const result = await openVault(await vault())
      return result.status === 'ok'
        ? { status: result.status, vaultId: result.vault.info.vaultId }
        : { status: result.status }
    }),
  create: () => attempt(async () => ({ vaultId: (await createVault(await vault())).info.vaultId })),
  read: (path) => attempt(async () => (await vault()).readText(path)),
  write: (path, text, ifUnchanged) =>
    attempt(async () => ({
      stat: await (
        await vault()
      ).write(path, text, ifUnchanged === undefined ? {} : { ifUnchanged }),
    })),
  files: () =>
    attempt(async () => {
      const current = await vault()
      const files: Record<string, string> = {}
      for (const entry of await current.list('', { recursive: true })) {
        if (entry.kind === 'file')
          files[entry.path] = toBase64((await current.readBytes(entry.path)).bytes)
      }
      return { files }
    }),
  startWatching: () =>
    attempt(async () => {
      ;(await vault()).watch((paths) => changes.push(paths))
      return {}
    }),
  changes: () => Promise.resolve(changes.map((paths) => [...paths])),
  exportZip: () => attempt(async () => ({ base64: toBase64(await exportVault(await vault())) })),
  replaceWith: (base64) =>
    attempt(async () => {
      const replaced = await replaceVault(platform, fromBase64(base64))
      fs = replaced.fs
      return { vaultId: replaced.info.vaultId }
    }),
  stageImport: (base64) =>
    attempt(async () => {
      staged = await platform.stageVault()
      await importVault(staged.fs, fromBase64(base64))
      return {}
    }),
  commitStaged: () =>
    attempt(async () => {
      const current = staged
      staged = null
      if (current === null) throw new Error('nothing staged')
      try {
        await current.commit()
      } catch (error) {
        await current.discard()
        throw error
      }
      fs = current.fs
      return {}
    }),
  sampleArchive: (kind) => Promise.resolve(toBase64(sampleArchive(kind))),
  indexStart: () =>
    attempt(async () => {
      const opened = await openVault(await vault())
      if (opened.status !== 'ok') throw new Error(`no vault to index: ${opened.status}`)
      index?.dispose()
      index = createIndexClient({
        vaultId: opened.vault.info.vaultId,
        ...(namespace === null ? {} : { namespace }),
      })
      index.subscribe((event) => indexChanges.push(...event.changed))
      return {}
    }),
  indexStatus: async () => {
    if (index === null) return null
    const { phase, indexed, total, errorCode } = await index.status()
    return errorCode === undefined
      ? { phase, indexed, total }
      : { phase, indexed, total, errorCode }
  },
  indexQuery: (method, arg) =>
    attempt(async () => {
      if (index === null) throw new Error('the index was not started')
      switch (method) {
        case 'tree':
          return { value: await index.tree() }
        case 'notes':
          return { value: await index.notes() }
        case 'search':
          return { value: await index.search(arg ?? '') }
        case 'backlinks':
          return { value: await index.backlinks(arg ?? '') }
      }
    }),
  indexChanges: () => Promise.resolve([...indexChanges]),
  indexStop: () => {
    index?.dispose()
    index = null
    return Promise.resolve()
  },
  // The spec sends JSON values; the harness API only types them loosely.
  runCode: (request) => run(request as RunRequest),
}

window.studyDomHarness = api
document.body.dataset['harness'] = 'ready'
