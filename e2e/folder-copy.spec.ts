import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeDeviceValues } from './app/fixtures'

// Cópia automática in the built app (Configurações › Dados). Chrome and Edge only: the copy goes
// into a real folder of the computer, chosen in the system's picker. Firefox says plainly that it
// cannot, and keeps the manual copy.
//
// The system picker cannot open under Playwright. The test point is the browser's own entry: an
// init script replaces showDirectoryPicker with one that returns a folder of the origin's private
// file system, which has the same directory-handle interface. Nothing in the app knows about it.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const FOLDER = 'Cópias do teste'

async function openSettingsData(page: Page): Promise<void> {
  // The sidebar's notes tree grows while the new vault is first read (a "Lendo seus dados…" line,
  // then the empty state) and pushes the links below it down: a click in that moment can press on
  // Configurações and let go on Perfil, and nothing opens. The vaults here are empty.
  await expect(page.locator('.app-sidebar .files-empty')).toBeVisible()
  await expect(page.locator('.app-sidebar .files-status')).toHaveCount(0)
  await page.getByRole('link', { name: 'Configurações' }).click()
  await page.getByRole('link', { name: 'Dados' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dados' })).toBeVisible()
}

/** What sits right inside the test folder: a file's first bytes as text, or 'dir'. */
async function folderListing(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async (name) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name)
    const out: Record<string, string> = {}
    for await (const [entry, handle] of (
      dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
    ).entries()) {
      out[entry] =
        handle.kind === 'directory'
          ? 'dir'
          : await (await (handle as FileSystemFileHandle).getFile()).text()
    }
    return out
  }, FOLDER)
}

test.describe('cópia automática numa pasta', () => {
  test('copies the export into the folder, keeps the 10 newest copies and leaves every other file alone', async ({
    app,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'The folder picker exists only in Chrome and Edge.')
    const { page } = app
    await page.addInitScript((name) => {
      ;(
        window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
      ).showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(name)
    }, FOLDER)

    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    // Never copied: the Home reminds to make a copy.
    await expect(
      page.getByText('Você ainda não fez uma cópia de segurança dos seus dados.'),
    ).toBeVisible()
    // A copy's name says whose it is: the last 8 characters of the vault id, in lower case.
    const record = (await vaultFiles(page))['.studydom/vault.json'] ?? ''
    const vaultId = (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string })
      .vaultId
    const tag = vaultId.slice(-8).toLowerCase()
    const mine = (day: number) => `study-dom-${tag}-2026-01-${String(day).padStart(2, '0')}.zip`
    // Another vault's copies (another computer sharing the folder), and copies named the old way.
    const strangers: Record<string, string> = {
      'notas.txt': 'minhas notas',
      'study-dom-export-2026-01-01.zip': 'uma exportação feita à mão',
      [`${mine(1)}.bak`]: 'outro programa',
    }
    for (let day = 1; day <= 12; day++) {
      const date = `2025-03-${String(day).padStart(2, '0')}`
      strangers[`study-dom-${date}.zip`] = `antiga ${String(day)}`
      strangers[`study-dom-0123abcd-${date}.zip`] = `de outro cofre ${String(day)}`
    }
    // The folder, before the copy: twelve older copies of this vault and things that are not.
    await page.evaluate(
      async ([name, entries]) => {
        const root = await navigator.storage.getDirectory()
        await root.removeEntry(name, { recursive: true }).catch(() => undefined)
        const dir = await root.getDirectoryHandle(name, { create: true })
        const put = async (into: FileSystemDirectoryHandle, file: string, content: string) => {
          const writable = await (await into.getFileHandle(file, { create: true })).createWritable()
          await writable.write(content)
          await writable.close()
        }
        for (const [file, content] of Object.entries(entries)) await put(dir, file, content)
        await put(await dir.getDirectoryHandle('fotos', { create: true }), 'praia.txt', 'férias')
      },
      [
        FOLDER,
        {
          ...strangers,
          ...Object.fromEntries(
            Array.from({ length: 12 }, (_, i) => [mine(i + 1), `antiga ${String(i + 1)}`]),
          ),
        },
      ] as const,
    )
    await openSettingsData(page)
    const row = page.getByRole('region', { name: 'Cópia automática' })
    await row.getByRole('button', { name: 'Escolher pasta' }).click()

    const today = await page.evaluate((vault) => {
      const now = new Date()
      const pad = (value: number) => String(value).padStart(2, '0')
      return `study-dom-${vault}-${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`
    }, tag)
    await expect(row.getByRole('status')).toHaveText(`Cópia salva na pasta ${FOLDER}: ${today}.`)
    await expect(row).toContainText(`Pasta${FOLDER}`)
    await expect(row.getByRole('radio', { name: 'Toda semana' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    const listing = await folderListing(page)
    const copies = Object.keys(listing)
      .filter((name) => name.startsWith(`study-dom-${tag}-`) && name.endsWith('.zip'))
      .sort()
    expect(copies).toEqual([...Array.from({ length: 9 }, (_, i) => mine(i + 4)), today])
    // The copy is the export: a zip that holds the vault's own record.
    expect(listing[today]?.startsWith('PK\u0003\u0004')).toBe(true)
    expect(listing[today]).toContain('.studydom/vault.json')
    // Nothing else was touched, and no temporary file was left behind.
    expect(listing).toMatchObject({ ...strangers, fotos: 'dir' })
    expect(Object.keys(listing).filter((name) => name.endsWith('.tmp'))).toEqual([])
    expect(
      await page.evaluate(async (name) => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name)
        const photo = await (await dir.getDirectoryHandle('fotos')).getFileHandle('praia.txt')
        return (await photo.getFile()).text()
      }, FOLDER),
    ).toBe('férias')

    // The copy counts as the last backup: the Home stops asking for one.
    await page.getByRole('link', { name: 'Início' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expect(
      page.getByText('Você ainda não fez uma cópia de segurança dos seus dados.'),
    ).toHaveCount(0)

    // A second copy the same day replaces the day's file.
    await openSettingsData(page)
    await row.getByRole('button', { name: 'Copiar agora' }).click()
    await expect(row.getByRole('status')).toHaveText(`Cópia salva na pasta ${FOLDER}: ${today}.`)
    const again = await folderListing(page)
    expect(Object.keys(again).sort()).toEqual(Object.keys(listing).sort())

    // After a reload the folder is still the chosen one (its handle is kept in IndexedDB).
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Dados' })).toBeVisible()
    await expect(row).toContainText(`Pasta${FOLDER}`)

    await page.evaluate(async (name) => {
      await (await navigator.storage.getDirectory()).removeEntry(name, { recursive: true })
    }, FOLDER)
  })

  test('on Início, a copy waiting for permission is the one sentence about copies, and the keyboard stays on the page', async ({
    app,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'The folder picker exists only in Chrome and Edge.')
    const { page } = app
    await page.addInitScript((name) => {
      ;(
        window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
      ).showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })
      // As after the browser restarted: the folder must be allowed again, once, by a click.
      let allowed = false
      const handle = FileSystemDirectoryHandle.prototype as unknown as Record<string, unknown>
      handle['queryPermission'] = () => Promise.resolve(allowed ? 'granted' : 'prompt')
      handle['requestPermission'] = () => {
        allowed = true
        return Promise.resolve('granted')
      }
    }, FOLDER)
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await openSettingsData(page)
    const row = page.getByRole('region', { name: 'Cópia automática' })
    await row.getByRole('button', { name: 'Escolher pasta' }).click()
    await expect(row.getByRole('status')).toContainText('Cópia salva na pasta')
    // Ten days later: the weekly copy is owed, and so would be the reminder to export.
    const record = (await vaultFiles(page))['.studydom/vault.json'] ?? ''
    const vaultId = (JSON.parse(record.slice(record.indexOf(' ') + 1)) as { vaultId: string })
      .vaultId
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString()
    await writeDeviceValues(page, {
      [`last-export:${vaultId}`]: tenDaysAgo,
      [`folder-copy:${vaultId}`]: { frequency: 'weekly', lastCopyAt: tenDaysAgo },
    })
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Dados' })).toBeVisible()
    await page.getByRole('link', { name: 'Início' }).click()
    const heading = page.getByRole('heading', { level: 1, name: greeting })
    await expect(heading).toBeVisible()

    await expect(page.getByText(`A cópia automática para a pasta ${FOLDER} espera`)).toBeVisible()
    await expect(page.getByText(/Sua última cópia de segurança foi há/u)).toHaveCount(0)

    const allow = page.getByRole('button', { name: 'Permitir cópia' })
    await allow.focus()
    await page.keyboard.press('Enter')

    await expect(page.getByText(`Cópia salva na pasta ${FOLDER}.`)).toBeVisible()
    await expect(allow).toHaveCount(0)
    await expect(heading).toBeFocused()
    await expect(page.getByText(/Sua última cópia de segurança foi há/u)).toHaveCount(0)

    await page.evaluate(async (name) => {
      await (await navigator.storage.getDirectory()).removeEntry(name, { recursive: true })
    }, FOLDER)
  })

  test('Firefox says it cannot copy to a folder and keeps the manual copy', async ({
    app,
    browserName,
  }) => {
    test.skip(browserName !== 'firefox', 'Only Firefox lacks the folder picker here.')
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await openSettingsData(page)

    const row = page.getByRole('region', { name: 'Cópia automática' })
    await expect(row).toContainText('A cópia automática funciona no Chrome e no Edge')
    await expect(row.getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Fazer cópia de segurança' })).toBeVisible()
  })
})
