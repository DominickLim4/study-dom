import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Draws the app's icons into public/icons/: Lume, an open book whose pages hold a flame, on
// Ardósia's slate, in that theme's grey ink and yellow (src/ui/tokens.css). Flat shapes on a
// 1024 grid, no letters, so the mark outlives a change of name. The same shapes, without the tile,
// are the symbol beside the name in the top bar (src/app/shell/BrandMark.tsx). Run again with
// `node build/icons.ts` after changing them; the desktop icons (src-tauri/icons/) are made from
// icon-512.png's drawing at 1024 by `tauri icon`, and the Mac one by build/macos-icon.ts.

const TILE = '#22272e'
const PAGES = '#adbac7'
const FLAME = '#d4a94a'

/** The two pages, then the flame with its core cut out (even-odd). */
const LUME_PAGES = [
  'M 196 584 Q 400 566 494 676 L 494 862 Q 400 760 196 774 Z',
  'M 828 584 Q 624 566 530 676 L 530 862 Q 624 760 828 774 Z',
]
const LUME_FLAME =
  'M 530 150 C 582 236 616 322 616 470 A 104 104 0 0 1 408 470 C 408 352 470 262 530 150 Z ' +
  'M 520 352 C 540 392 556 420 556 470 A 44 44 0 0 1 468 470 C 468 432 492 396 520 352 Z'

/**
 * `rounded`: a rounded tile on a transparent ground, for places that show the icon as it is.
 * `full`: the whole square in the tile's colour, for masks (Android) and Apple's own rounding;
 * the symbol stays inside the mask's safe zone (a circle of 40% of the side around the centre).
 */
type Shape = 'rounded' | 'full'

/** The icon as SVG. `scale` grows the symbol about the centre: a rounded tile has room to spare. */
function lumeSvg(shape: Shape, scale = 1): string {
  const tile =
    shape === 'rounded'
      ? `<rect width="1024" height="1024" rx="226" fill="${TILE}"/>`
      : `<rect width="1024" height="1024" fill="${TILE}"/>`
  const moved =
    scale === 1
      ? ''
      : ` transform="translate(512 506) scale(${String(scale)}) translate(-512 -506)"`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${tile}<g${moved}>${LUME_PAGES.map(
    (d) => `<path d="${d}" fill="${PAGES}"/>`,
  ).join('')}<path d="${LUME_FLAME}" fill="${FLAME}" fill-rule="evenodd"/></g></svg>`
}

interface Icon {
  file: string
  size: number
  shape: Shape
  scale: number
}

const ICONS: Icon[] = [
  { file: 'icon-192.png', size: 192, shape: 'rounded', scale: 1.1 },
  { file: 'icon-512.png', size: 512, shape: 'rounded', scale: 1.1 },
  { file: 'maskable-192.png', size: 192, shape: 'full', scale: 1 },
  { file: 'maskable-512.png', size: 512, shape: 'full', scale: 1 },
  { file: 'apple-touch-icon.png', size: 180, shape: 'full', scale: 1.1 },
  // At 32 px every pixel counts: the symbol a little larger still.
  { file: 'favicon-32.png', size: 32, shape: 'rounded', scale: 1.2 },
]

const root = new URL('..', import.meta.url)
const out = fileURLToPath(new URL('public/icons/', root))

/** Renders the icon to a PNG at `size`, transparent where the tile is not. */
async function renderIcon(
  svg: string,
  size: number,
  path: string,
  browser: Awaited<ReturnType<typeof chromium.launch>>,
): Promise<void> {
  const tab = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  })
  await tab.setContent(
    `<!doctype html><html><head><style>html, body { margin: 0; background: transparent; }
svg { display: block; width: ${String(size)}px; height: ${String(size)}px; }</style></head><body>${svg}</body></html>`,
  )
  await tab.locator('svg').screenshot({ path, omitBackground: true })
  await tab.close()
}

mkdirSync(out, { recursive: true })
writeFileSync(`${out}favicon.svg`, `${lumeSvg('rounded', 1.2)}\n`)
const browser = await chromium.launch()
try {
  for (const icon of ICONS) {
    await renderIcon(lumeSvg(icon.shape, icon.scale), icon.size, `${out}${icon.file}`, browser)
  }
} finally {
  await browser.close()
}
console.log(`icons written to ${out}`)
