import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Draws the app's icons into public/icons/: the name's initials in the accent color on the frame
// color (both from src/ui/tokens.css), set in the interface's own typeface. A provisional mark:
// the product has no approved symbol yet. Run again with `node build/icons.ts` after changing it.

const FRAME = '#f6f6f4'
const ACCENT = '#1b6e66'
const OUTLINE = '#d9d9d6'
const LETTERS = 'sd'

const root = new URL('..', import.meta.url)
const out = fileURLToPath(new URL('public/icons/', root))
const font = readFileSync(
  new URL(
    'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2',
    root,
  ),
).toString('base64')

interface Icon {
  file: string
  size: number
  /**
   * `rounded`: a rounded tile on a transparent ground, for places that show the icon as it is.
   * `full`: the whole square in the frame color, for masks (Android) and Apple's own rounding.
   */
  shape: 'rounded' | 'full'
  /** The letters' height as a share of the icon: smaller inside a mask's safe zone. */
  scale: number
}

const ICONS: Icon[] = [
  { file: 'icon-192.png', size: 192, shape: 'rounded', scale: 0.52 },
  { file: 'icon-512.png', size: 512, shape: 'rounded', scale: 0.52 },
  { file: 'maskable-192.png', size: 192, shape: 'full', scale: 0.4 },
  { file: 'maskable-512.png', size: 512, shape: 'full', scale: 0.4 },
  { file: 'apple-touch-icon.png', size: 180, shape: 'full', scale: 0.48 },
  { file: 'favicon-32.png', size: 32, shape: 'rounded', scale: 0.62 },
]

function page(icon: Icon): string {
  const radius = icon.shape === 'rounded' ? Math.round(icon.size * 0.22) : 0
  const border = icon.shape === 'rounded' ? Math.max(1, Math.round(icon.size / 96)) : 0
  return `<!doctype html><html><head><style>
@font-face { font-family: 'Instrument Sans'; font-weight: 400 700;
  src: url(data:font/woff2;base64,${font}) format('woff2'); }
html, body { margin: 0; background: transparent; }
.tile { box-sizing: border-box; width: ${String(icon.size)}px; height: ${String(icon.size)}px;
  display: flex; align-items: center; justify-content: center;
  background: ${FRAME}; border-radius: ${String(radius)}px;
  border: ${String(border)}px solid ${border > 0 ? OUTLINE : FRAME};
  color: ${ACCENT}; font: 600 ${String(Math.round(icon.size * icon.scale))}px/1 'Instrument Sans';
  letter-spacing: -0.04em; padding-bottom: ${String(Math.round(icon.size * 0.04))}px; }
</style></head><body><div class="tile">${LETTERS}</div></body></html>`
}

mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
try {
  for (const icon of ICONS) {
    const tab = await browser.newPage({
      viewport: { width: icon.size, height: icon.size },
      deviceScaleFactor: 1,
    })
    await tab.setContent(page(icon))
    await tab.evaluate(() => document.fonts.ready)
    await tab.locator('.tile').screenshot({
      path: `${out}${icon.file}`,
      omitBackground: icon.shape === 'rounded',
    })
    await tab.close()
  }
} finally {
  await browser.close()
}
console.log(`icons written to ${out}`)
