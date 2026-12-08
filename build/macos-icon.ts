import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Draws the Mac app's icon into src-tauri/icons/: the app's provisional mark (src-tauri/icons/
// icon.png, the rounded tile the other icons use) in the shape macOS gives app icons: a tile of
// 824 px with a soft shadow, centred on a transparent 1024 px square, so it sits in the Dock and
// in Finder at the size of the system's own icons. Then `tauri icon` packs it into icon.icns. Run
// with `node build/macos-icon.ts` after changing the mark.

const CANVAS = 1024
const TILE = 824

const root = new URL('..', import.meta.url)
const icons = fileURLToPath(new URL('src-tauri/icons/', root))
const mark = readFileSync(join(icons, 'icon.png')).toString('base64')

const page = `<!doctype html><html><head><style>
html, body { margin: 0; background: transparent; }
.canvas { width: ${String(CANVAS)}px; height: ${String(CANVAS)}px; display: flex;
  align-items: center; justify-content: center; }
.tile { width: ${String(TILE)}px; height: ${String(TILE)}px;
  filter: drop-shadow(0 10px 12px rgb(0 0 0 / 0.22)); }
</style></head><body><div class="canvas">
<img class="tile" alt="" src="data:image/png;base64,${mark}"></div></body></html>`

const work = mkdtempSync(join(tmpdir(), 'study-dom-icon-'))
try {
  const drawn = join(work, 'macos-1024.png')
  const browser = await chromium.launch()
  try {
    const tab = await browser.newPage({
      viewport: { width: CANVAS, height: CANVAS },
      deviceScaleFactor: 1,
    })
    await tab.setContent(page)
    await tab.locator('.tile').evaluate((image: HTMLImageElement) => image.decode())
    await tab.locator('.canvas').screenshot({ path: drawn, omitBackground: true })
  } finally {
    await browser.close()
  }
  const out = join(work, 'out')
  execFileSync('npx', ['tauri', 'icon', drawn, '--output', out], { stdio: 'inherit' })
  copyFileSync(join(out, 'icon.icns'), join(icons, 'icon.icns'))
} finally {
  rmSync(work, { recursive: true, force: true })
}
console.log(`icon.icns written to ${icons}`)
