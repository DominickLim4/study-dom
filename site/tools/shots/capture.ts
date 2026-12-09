// Captures the marketing screenshots of study-dom from the real production build over the demo
// vault. Usage (from the repository root, after `npm run build`):
//   node site/tools/shots/capture.ts                 every capture
//   node site/tools/shots/capture.ts notas-editor    only captures whose file name contains that
//   node site/tools/shots/capture.ts a b              …or any of several
// Writes PNGs and manifest.json into site/src/assets/shots/. See README.md.

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from '@playwright/test'
import { writeDevice } from './lib/app.ts'
import { baseDevice, openDemo, settled, type Demo } from './lib/demo.ts'
import { SHOTS, type Clip, type Shot } from './shots.ts'

process.env.TZ = 'America/Sao_Paulo'
const OUT = fileURLToPath(new URL('../../src/assets/shots/', import.meta.url))
const MANIFEST = `${OUT}manifest.json`

interface Entry {
  file: string
  screen: string
  theme: string
  width: number
  height: number
  scale: number
  description: string
  crop: boolean
}

/** Keeps captures still: no caret, no hover, scrollbars hidden. */
const STILL_CSS = `
  *, *::before, *::after { caret-color: transparent !important; }
  ::-webkit-scrollbar { display: none !important; }
`

/** Beyond the base device: no "antes de ler" questions before a lesson. */
const DEVICE_EXTRA = { 'lesson-pretest': { v: 1, enabled: false } }

function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

async function prepare(demo: Demo, shot: Shot): Promise<void> {
  const page = demo.page
  // Every capture starts from the same device state: the app is unloaded, the device store is
  // emptied and filled again, so nothing a capture changed (a focus session, the lean layout, a
  // folded sidebar, panes and tabs) reaches the next one.
  await page.goto(`${demo.server.origin}/blank`)
  await writeDevice(
    page,
    {
      ...baseDevice(demo.vaultId, demo.now),
      ...DEVICE_EXTRA,
      theme: shot.theme,
      'nav-mode': shot.nav ?? 'menubar',
      attention: shot.attention ?? { shown: false, on: false },
      ...(shot.device?.(demo) ?? {}),
    },
    true,
  )
  const viewport = shot.viewport ?? { width: 1440, height: 900 }
  await page.setViewportSize(viewport)
  await page.goto(`${demo.server.url}#${shot.hash}`)
  await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 30_000 })
  await page.addStyleTag({ content: STILL_CSS })
}

async function take(demo: Demo, shot: Shot): Promise<Entry> {
  const page: Page = demo.page
  await prepare(demo, shot)
  await page.waitForTimeout(shot.wait ?? 1500)
  let target: Locator | Clip | null | void
  let bytes: Buffer
  try {
    target = await shot.run?.(page, demo)
    await settled(page)
    if (shot.mouse !== null) await page.mouse.move(shot.mouse?.[0] ?? 2, shot.mouse?.[1] ?? 898)
    await page.waitForTimeout(shot.after ?? 400)
    await settled(page)
    const path = `${OUT}${shot.file}`
    bytes =
      target === null || target === undefined
        ? await page.screenshot({ path, animations: 'disabled' })
        : 'screenshot' in target
          ? await target.screenshot({ path, animations: 'disabled' })
          : await page.screenshot({ path, animations: 'disabled', clip: target })
  } finally {
    // Also when the capture failed half-way: what it wrote must not reach the next captures.
    await shot.undo?.(page)
  }
  const size = pngSize(bytes)
  return {
    file: shot.file,
    screen: shot.screen,
    theme: shot.theme,
    width: size.width,
    height: size.height,
    scale: 2,
    description: shot.description,
    crop: target !== null && target !== undefined,
  }
}

const filters = process.argv.slice(2)
const chosen = SHOTS.filter(
  (shot) => filters.length === 0 || filters.some((filter) => shot.file.includes(filter)),
)
await mkdir(OUT, { recursive: true })
let manifest: Entry[] = []
try {
  manifest = JSON.parse(await readFile(MANIFEST, 'utf8')) as Entry[]
} catch {
  // First run.
}

const started = Date.now()
const now = new Date()
const demo = await openDemo({ width: 1440, height: 900 }, now, DEVICE_EXTRA)
const failures: string[] = []
try {
  for (const shot of chosen) {
    try {
      const entry = await take(demo, shot)
      manifest = manifest.filter((item) => item.file !== entry.file)
      manifest.push(entry)
      console.log(`ok   ${shot.file} ${String(entry.width)}×${String(entry.height)}`)
    } catch (error) {
      failures.push(shot.file)
      console.log(`FAIL ${shot.file}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`)
    }
  }
} finally {
  await demo.close()
}
const order = new Map(SHOTS.map((shot, index) => [shot.file, index]))
manifest = manifest
  .filter((item) => order.has(item.file))
  .sort((a, b) => (order.get(a.file) ?? 0) - (order.get(b.file) ?? 0))
await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(
  `${String(chosen.length - failures.length)} of ${String(chosen.length)} captures in ${String(Math.round((Date.now() - started) / 1000))} s`,
)
if (failures.length > 0) process.exitCode = 1
