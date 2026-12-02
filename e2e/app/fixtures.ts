import { join } from 'node:path'
import { test as base, type BrowserContext, type Page } from '@playwright/test'
import { blankPath, startAppServer, type AppServer } from './static-server'

// Must match what the app uses: the OPFS folder and the device-state database.
const STORAGE_FOLDER = 'study-dom'
const LOCAL_DATABASE = 'study-dom-local'

/** Removes whatever the app stored on the page's origin. Run it on a page that is not the app. */
async function clearAppStorage(page: Page): Promise<void> {
  await page.evaluate(
    async ([folder, database]) => {
      try {
        await (await navigator.storage.getDirectory()).removeEntry(folder, { recursive: true })
      } catch {
        // Nothing stored yet, or no file storage at all.
      }
      await new Promise<void>((resolve) => {
        const request = indexedDB.deleteDatabase(database)
        request.onsuccess =
          request.onerror =
          request.onblocked =
            () => {
              resolve()
            }
      })
    },
    [STORAGE_FOLDER, LOCAL_DATABASE] as const,
  )
}

export interface AppFixture {
  server: AppServer
  context: BrowserContext
  page: Page
  /** Opens the app (or reloads it) and waits for its first screen. */
  open: (target?: Page) => Promise<void>
  /** Same origin, same storage, a new tab. */
  newTab: () => Promise<Page>
}

/**
 * Each test gets the built app on an origin of its own (see startAppServer) in a persistent
 * profile: WebKit refuses the origin private file system to Playwright's default ephemeral
 * contexts. Leftovers from an earlier run on the same port are cleared before the app loads.
 */
export const test = base.extend<{ app: AppFixture }>({
  app: async ({ playwright, browserName, viewport }, use, testInfo) => {
    const server = await startAppServer()
    // The profile lives under an ASCII-only name: the test's own output folder is named after its
    // title, and WebKit on Linux refuses to start with a non-ASCII --user-data-dir ("Próximas").
    const profile = join(
      testInfo.project.outputDir,
      `profile-${browserName}-${testInfo.testId}-${String(testInfo.repeatEachIndex)}-${String(testInfo.retry)}`,
    )
    const context = await playwright[browserName].launchPersistentContext(profile, {
      viewport: viewport ?? { width: 1280, height: 800 },
    })
    const page = context.pages()[0] ?? (await context.newPage())
    await page.goto(`${server.origin}${blankPath}`)
    await clearAppStorage(page)

    const open = async (target: Page = page) => {
      await target.goto(server.url)
      await target.getByRole('heading', { level: 1 }).waitFor()
    }
    await use({
      server,
      context,
      page,
      open,
      newTab: async () => {
        const tab = await context.newPage()
        await open(tab)
        return tab
      },
    })

    try {
      const cleaner = await context.newPage()
      await cleaner.goto(`${server.origin}${blankPath}`)
      await clearAppStorage(cleaner)
    } catch {
      // The test closed the browser itself.
    }
    await context.close().catch(() => undefined)
    await server.close()
  },
})

export { expect } from '@playwright/test'

/** Every file of the open vault, read straight from the browser's storage: path → text. */
export async function vaultFiles(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async (folder) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
    const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
    const vault = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
    const files: Record<string, string> = {}
    async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
      for await (const [name, handle] of (
        dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
      ).entries()) {
        const path = prefix === '' ? name : `${prefix}/${name}`
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, path)
        else {
          const file = await (handle as FileSystemFileHandle).getFile()
          files[path] = `${String(file.lastModified)} ${await file.text()}`
        }
      }
    }
    await walk(vault, '')
    return files
  }, STORAGE_FOLDER)
}

/**
 * Holds the storage's exclusive lock on one file of the open vault, as a write in progress would:
 * every read and write of that file, in any tab, waits until the returned function is called.
 * The lock's name follows the storage adapter's (namespace:path:vault:key).
 */
export async function holdVaultFileLock(page: Page, path: string): Promise<() => Promise<void>> {
  await page.evaluate(
    async ([folder, filePath]) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
      const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
      const key = filePath.normalize('NFC').toLowerCase().normalize('NFC')
      const name = [folder, 'path', id, key].join(':')
      await new Promise<void>((granted) => {
        void navigator.locks.request(name, { mode: 'exclusive' }, () => {
          granted()
          return new Promise<void>((release) => {
            ;(window as unknown as { releaseTestLock: () => void }).releaseTestLock = release
          })
        })
      })
    },
    [STORAGE_FOLDER, path] as const,
  )
  return async () => {
    await page.evaluate(() => {
      ;(window as unknown as { releaseTestLock: () => void }).releaseTestLock()
    })
  }
}

/** Writes a file into the open vault behind the app's back, as another program would. */
export async function writeVaultFile(page: Page, path: string, text: string): Promise<void> {
  await page.evaluate(
    async ([folder, filePath, content]) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
      const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
      let dir = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
      const parts = filePath.split('/')
      const name = parts.pop() ?? ''
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
      const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await writable.write(content)
      await writable.close()
    },
    [STORAGE_FOLDER, path, text] as const,
  )
}

/** Deletes a file of the open vault behind the app's back. */
export async function removeVaultFile(page: Page, path: string): Promise<void> {
  await page.evaluate(
    async ([folder, filePath]) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
      const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
      let dir = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
      const parts = filePath.split('/')
      const name = parts.pop() ?? ''
      for (const part of parts) dir = await dir.getDirectoryHandle(part)
      await dir.removeEntry(name)
    },
    [STORAGE_FOLDER, path] as const,
  )
}

/** Overwrites the record of which vault is active. */
export async function writePointer(page: Page, text: string): Promise<void> {
  await page.evaluate(
    async ([folder, content]) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
      const writable = await (await root.getFileHandle('current')).createWritable()
      await writable.write(content)
      await writable.close()
    },
    [STORAGE_FOLDER, text] as const,
  )
}
