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

/** Writes `values` into the device-state database (idb-keyval's 'values' store), creating it. */
export async function writeDeviceValues(
  page: Page,
  values: Record<string, unknown>,
): Promise<void> {
  await page.evaluate(
    async ([database, entries]) => {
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
    [LOCAL_DATABASE, values] as const,
  )
}

/** Reads one value of the device-state database; undefined when it is not there. */
export async function readDeviceValue(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    async ([database, name]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(database)
        request.onsuccess = () => {
          resolve(request.result)
        }
        request.onerror = () => {
          reject(new Error('no device store'))
        }
      })
      try {
        if (!db.objectStoreNames.contains('values')) return undefined
        return await new Promise<unknown>((resolve, reject) => {
          const request = db.transaction('values').objectStore('values').get(name)
          request.onsuccess = () => {
            resolve(request.result)
          }
          request.onerror = () => {
            reject(new Error('read failed'))
          }
        })
      } finally {
        db.close()
      }
    },
    [LOCAL_DATABASE, key] as const,
  )
}

/**
 * The open vault's id (from .studydom/vault.json): what the device keeps of a vault is stored
 * under it (`courses-categories-collapsed:<id>`, `note-tabs:<id>`, `pane-layout:<id>`…).
 */
export async function openVaultId(page: Page): Promise<string> {
  const record = (await vaultFiles(page))['.studydom/vault.json'] ?? ''
  return (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string }).vaultId
}

/**
 * What a test's device holds before the app first loads. The specs were written against the
 * sidebar, a theme that follows the system, no guide over the screen and lessons that open on
 * their text (no "Antes de ler"); a spec about the defaults, the guides or that step sets its own
 * (`test.use({ device: {} })`).
 */
export const DEVICE_DEFAULTS: Record<string, unknown> = {
  'nav-mode': 'sidebar',
  theme: 'system',
  guides: 'off',
  'lesson-pretest': { v: 1, enabled: false },
}

/** A violation of the app's content policy, as the page reported it. */
export interface PolicyViolation {
  directive: string
  blocked: string
  /** The document that reported it. */
  page: string
  sample: string
  /** The script that made the refused request, when the browser knows it. */
  source: string
}

/**
 * Refusals that are not the app's doing: Playwright's trace recorder reads the page's blob: images
 * with fetch, from no script of the app (the browser names no source file for it).
 */
function notTheApps({ directive, blocked, source }: PolicyViolation): boolean {
  return directive === 'connect-src' && blocked === 'blob' && source === ''
}

/** How the console tells the test about a violation (see watchPolicyViolations). */
const VIOLATION_TAG = '[study-dom:csp-violation]'

/**
 * Every violation of the content policy in a document of the app at the top of a tab is reported
 * to the test through the console. Frames are left out: the code runner's sandbox is built to
 * refuse what the code in it tries, and its own tests check that it does.
 */
async function watchPolicyViolations(
  context: BrowserContext,
  violations: PolicyViolation[],
): Promise<void> {
  await context.addInitScript((tag) => {
    if (window.top !== window) return
    document.addEventListener('securitypolicyviolation', (event) => {
      console.warn(
        `${tag} ${JSON.stringify({
          directive: event.effectiveDirective || event.violatedDirective,
          blocked: event.blockedURI,
          page: event.documentURI,
          sample: event.sample,
          source: event.sourceFile,
        })}`,
      )
    })
  }, VIOLATION_TAG)
  context.on('console', (message) => {
    const text = message.text()
    if (text.startsWith(VIOLATION_TAG)) {
      violations.push(JSON.parse(text.slice(VIOLATION_TAG.length)) as PolicyViolation)
    }
  })
}

export interface AppFixture {
  /** Violations of the content policy so far (see the policyViolations option). */
  violations: PolicyViolation[]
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
export const test = base.extend<{
  app: AppFixture
  device: Record<string, unknown>
  /**
   * 'fail': a test fails at its end if the app violated its content policy (every spec). A spec
   * that provokes violations on purpose sets 'record' and checks app.violations itself.
   */
  policyViolations: 'fail' | 'record'
}>({
  device: [DEVICE_DEFAULTS, { option: true }],
  policyViolations: ['fail', { option: true }],
  app: async ({ playwright, browserName, viewport, device, policyViolations }, use, testInfo) => {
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
    const violations: PolicyViolation[] = []
    await watchPolicyViolations(context, violations)
    const page = context.pages()[0] ?? (await context.newPage())
    await page.goto(`${server.origin}${blankPath}`)
    await clearAppStorage(page)
    if (Object.keys(device).length > 0) await writeDeviceValues(page, device)

    const open = async (target: Page = page) => {
      await target.goto(server.url)
      await target.getByRole('heading', { level: 1 }).waitFor()
    }
    await use({
      violations,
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
    const unexpected = violations.filter((violation) => !notTheApps(violation))
    if (policyViolations === 'fail' && unexpected.length > 0) {
      const lines = unexpected.map(
        ({ directive, blocked, page: at, sample, source }) =>
          `  ${directive} blocked ${blocked || '(inline)'} on ${at}` +
          `${source ? ` by ${source}` : ''}${sample ? ` (${sample})` : ''}`,
      )
      throw new Error(`The app violated its content policy:\n${lines.join('\n')}`)
    }
  },
})

export { expect } from '@playwright/test'

/**
 * Every file of the open vault, read straight from the browser's storage: path → text. The app may
 * be writing while this reads: a file replaced between its handle and its text (NotReadableError)
 * or gone once listed (NotFoundError) starts the whole read over, so what comes back is one moment.
 *
 * Each file is read under the storage adapter's own locks, as the app reads (src/platform/opfs):
 * the vault's lock and the locks of the file and of each folder above it, shared. A write holds
 * its file's lock from the moment it creates the file (empty) until the content is in place, so a
 * file is never seen half written.
 */
export async function vaultFiles(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async (folder) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
    const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
    const vault = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
    const pathLock = (path: string) =>
      [folder, 'path', id, path.normalize('NFC').toLowerCase().normalize('NFC')].join(':')
    /** The file's text under the shared locks of the file and its folders, taken in name order. */
    function readLocked(path: string, handle: FileSystemFileHandle): Promise<string> {
      const parts = path.split('/')
      const names = [
        ...new Set(parts.map((_, index) => pathLock(parts.slice(0, index + 1).join('/')))),
      ].sort()
      const acquire = async (index: number): Promise<string> => {
        const name = names[index]
        if (name === undefined) {
          const file = await handle.getFile()
          return `${String(file.lastModified)} ${await file.text()}`
        }
        return navigator.locks.request(name, { mode: 'shared' }, () => acquire(index + 1))
      }
      return acquire(0)
    }
    async function walk(
      dir: FileSystemDirectoryHandle,
      prefix: string,
      files: Record<string, string>,
    ): Promise<void> {
      for await (const [name, handle] of (
        dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
      ).entries()) {
        const path = prefix === '' ? name : `${prefix}/${name}`
        if (handle.kind === 'directory')
          await walk(handle as FileSystemDirectoryHandle, path, files)
        else files[path] = await readLocked(path, handle as FileSystemFileHandle)
      }
    }
    for (let attempt = 1; ; attempt++) {
      const files: Record<string, string> = {}
      try {
        // A commit (replacing the vault) takes this lock exclusively.
        await navigator.locks.request([folder, 'vault', id].join(':'), { mode: 'shared' }, () =>
          walk(vault, '', files),
        )
        return files
      } catch (error) {
        const name = error instanceof DOMException ? error.name : ''
        if (attempt >= 20 || (name !== 'NotReadableError' && name !== 'NotFoundError')) throw error
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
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
