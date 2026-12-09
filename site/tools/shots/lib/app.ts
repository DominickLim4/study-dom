// Drives the real production build (dist/, served under /study-dom/app/ like GitHub Pages) in a
// headless Chromium with a profile of its own, and puts the demo vault straight into the browser's
// storage before the app first loads, exactly where the app keeps a vault it created itself.

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Page } from '@playwright/test'
import { blankPath, startAppServer, type AppServer } from '../../../../e2e/app/static-server.ts'

/** Must match the app: the OPFS namespace folder and the device-state database. */
const STORAGE_FOLDER = 'study-dom'
const LOCAL_DATABASE = 'study-dom-local'

export type VaultFiles = Map<string, string | Uint8Array>

export interface Session {
  server: AppServer
  context: BrowserContext
  page: Page
  close: () => Promise<void>
}

export async function startSession(viewport: { width: number; height: number }): Promise<Session> {
  const server = await startAppServer()
  // A short path: Chromium's storage fails under the long paths of worktrees (architecture,
  // "Desempenho").
  const profile = await mkdtemp(join(tmpdir(), 'sd-shots-'))
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    viewport,
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    // Overlay scrollbars never flash into a capture and never take width from the page.
    args: ['--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none'],
  })
  // Nothing leaves the machine: only the local server answers (the music dock's saved items are
  // listed, never played, and no request to a provider is ever made during a capture).
  await context.route(
    (url) => url.hostname !== '127.0.0.1' && url.hostname !== 'localhost',
    (route) => route.abort('blockedbyclient'),
  )
  const page = context.pages()[0] ?? (await context.newPage())
  return {
    server,
    context,
    page,
    close: async () => {
      await context.close().catch(() => undefined)
      await server.close()
      await rm(profile, { recursive: true, force: true })
    },
  }
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

/**
 * Writes the vault into the origin's private file system as the app lays it out
 * (study-dom/current → study-dom/vaults/<id>/...) and the device values into the app's device
 * database. Must run on a page of the origin that is not the app (blankPath).
 */
export async function seedStorage(
  session: Session,
  vaultId: string,
  files: VaultFiles,
  device: Record<string, unknown>,
): Promise<void> {
  const { page, server } = session
  await page.goto(`${server.origin}${blankPath}`)
  const entries = [...files].map(([path, data]) =>
    typeof data === 'string'
      ? { path, text: data, b64: null }
      : { path, text: null, b64: toBase64(data) },
  )
  // In slices, so no single evaluate carries megabytes.
  const slices: (typeof entries)[] = []
  for (let i = 0; i < entries.length; i += 40) slices.push(entries.slice(i, i + 40))
  await page.evaluate(
    async ([folder, id]) => {
      const root = await navigator.storage.getDirectory()
      try {
        await root.removeEntry(folder, { recursive: true })
      } catch {
        // Nothing there yet.
      }
      const ns = await root.getDirectoryHandle(folder, { create: true })
      await (await ns.getDirectoryHandle('vaults', { create: true })).getDirectoryHandle(id, {
        create: true,
      })
      const pointer = await (await ns.getFileHandle('current', { create: true })).createWritable()
      await pointer.write(id)
      await pointer.close()
    },
    [STORAGE_FOLDER, vaultId] as const,
  )
  for (const slice of slices) {
    await page.evaluate(
      async ([folder, id, list]) => {
        const root = await navigator.storage.getDirectory()
        const vault = await (
          await (await root.getDirectoryHandle(folder)).getDirectoryHandle('vaults')
        ).getDirectoryHandle(id)
        for (const entry of list) {
          const parts = entry.path.split('/')
          const name = parts.pop() ?? ''
          let dir = vault
          for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
          const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
          if (entry.text !== null) await writable.write(entry.text)
          else {
            const binary = atob(entry.b64 ?? '')
            const bytes = new Uint8Array(binary.length)
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
            await writable.write(bytes)
          }
          await writable.close()
        }
      },
      [STORAGE_FOLDER, vaultId, slice] as const,
    )
  }
  await writeDevice(page, device, true)
}

/** Puts values into the device database (idb-keyval's 'values' store); `reset` empties it first. */
export async function writeDevice(
  page: Page,
  values: Record<string, unknown>,
  reset = false,
): Promise<void> {
  await page.evaluate(
    async ([database, entries, clear]) => {
      if (clear) {
        await new Promise<void>((resolve) => {
          const request = indexedDB.deleteDatabase(database)
          request.onsuccess = request.onerror = request.onblocked = () => {
            resolve()
          }
        })
      }
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(database)
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('values')) {
            request.result.createObjectStore('values')
          }
        }
        request.onsuccess = () => {
          resolve(request.result)
        }
        request.onerror = () => {
          reject(new Error('no device store'))
        }
      })
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('values', 'readwrite')
        for (const [key, value] of Object.entries(entries)) tx.objectStore('values').put(value, key)
        tx.oncomplete = () => {
          resolve()
        }
        tx.onerror = () => {
          reject(new Error('write failed'))
        }
      })
      db.close()
    },
    [LOCAL_DATABASE, values, reset] as const,
  )
}
