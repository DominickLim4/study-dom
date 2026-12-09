/**
 * The review pass over the built site, in a real browser (installed Chrome, through playwright-core):
 *
 * - screenshots of every page at 390, 768 and 1440 px (light), and the home also in dark, into
 *   .review/ (gitignored);
 * - console errors, page errors and failed requests on every page (any of them fails the run);
 * - a keyboard pass on every page: Tab through, record what gets focus, and fail if a focused
 *   element has no visible focus indicator or sits outside the viewport;
 * - the two live controls of the home (themes, day stops) driven by the arrow keys;
 * - a reduced-motion pass: with prefers-reduced-motion, every revealed element is visible at once.
 *
 * Usage: npm run build && npm run review   (exit 1 when anything fails)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'
import { features } from '../src/data/features.mjs'

// A file path on every system (a URL's pathname is "/C:/..." on Windows).
const out = fileURLToPath(new URL('../.review/', import.meta.url))
mkdirSync(out, { recursive: true })

// Every page of the site: the fixed ones and each feature page in the registry. ONLY=<name,...>
// limits the run (e.g. ONLY=cursos while finishing that page).
const pages = [
  ['inicio', ''],
  ['funcionalidades', 'funcionalidades/'],
  ...features.map((f) => [f.slug, `funcionalidades/${f.slug}/`]),
  ['precos', 'precos/'],
  ['baixar', 'baixar/'],
  ['404', 'nao-existe/'],
].filter(([name]) => !process.env.ONLY || process.env.ONLY.split(',').includes(name))
const widths = [390, 768, 1440]
const problems = []
const log = []

const { server, url: root } = await serve(0)
const browser = await chromium.launch({ channel: 'chrome', headless: true })

async function open(path, { width = 1440, height = 900, scheme = 'light', reduced = 'no-preference' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    colorScheme: scheme,
    reducedMotion: reduced,
  })
  const page = await context.newPage()
  const errors = []
  page.on('console', (m) => {
    // The 404 page is itself served with status 404; the browser logs that as an error.
    if (m.type() === 'error' && !(path === 'nao-existe/' && m.text().includes('404'))) errors.push(`console: ${m.text()}`)
  })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()}`))
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/nao-existe/')) errors.push(`${r.status()}: ${r.url()}`)
  })
  await page.goto(root + path, { waitUntil: 'networkidle' })
  return { context, page, errors }
}

/** Scrolls to the bottom and back so lazy pictures load and reveals run, then waits. */
async function settle(page) {
  await page.evaluate(async () => {
    const step = window.innerHeight * 0.6
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 60))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(900)
}

// 1. Screenshots and errors.
for (const [name, path] of pages) {
  for (const width of widths) {
    const { context, page, errors } = await open(path, { width })
    await settle(page)
    await page.screenshot({ path: `${out}${name}-${width}.jpg`, fullPage: true, quality: 70 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 0) problems.push(`${name} @${width}: página mais larga que a janela (${overflow}px)`)
    for (const e of errors) problems.push(`${name} @${width}: ${e}`)
    await context.close()
  }
}
if (pages.some(([name]) => name === 'inicio')) {
  const { context, page } = await open('', { width: 1440, scheme: 'dark' })
  await settle(page)
  await page.screenshot({ path: `${out}inicio-1440-escuro.jpg`, fullPage: true, quality: 70 })
  await context.close()
}

// 2. Keyboard: every Tab stop has a visible indicator and is on screen.
for (const [name, path] of pages) {
  for (const width of [1440, 390]) {
    // Reduced motion turns smooth scrolling off, so a focused element is in place when measured.
    const { context, page } = await open(path, { width, reduced: 'reduce' })
    const stops = []
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab')
      const info = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return null
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        const target = el.closest('label') ?? el
        const ts = getComputedStyle(target)
        const ring =
          (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) ||
          (ts.outlineStyle !== 'none' && parseFloat(ts.outlineWidth) > 0) ||
          !!target.querySelector('[class*="thumb"], [class*="mark"]')
        const label = (el.getAttribute('aria-label') || el.textContent || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 40)
        return {
          tag: el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : ''),
          label,
          ring,
          inView: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth,
          w: r.width,
          h: r.height,
        }
      })
      if (!info) break
      const key = `${info.tag}:${info.label}`
      if (stops.length && stops[0] === key) break
      stops.push(key)
      if (!info.ring) problems.push(`${name} @${width}: foco sem indicador visível em ${key}`)
      if (!info.inView && info.tag !== 'main') problems.push(`${name} @${width}: foco fora da tela em ${key}`)
    }
    log.push(`teclado ${name} @${width}: ${stops.length} paradas: ${stops.join(' | ')}`)
    await context.close()
  }
}

// 3. The live controls, by keyboard.
if (pages.some(([name]) => name === 'inicio')) {
  const { context, page } = await open('', { width: 1440 })
  const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('.themes')).backgroundColor)
  const before = await bg()
  // Aurora is the resting theme; the arrow moves to the next one, Papel.
  await page.focus('#tema-aurora')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(500)
  const after = await bg()
  const checked = await page.evaluate(() => document.querySelector('input[name="tema"]:checked').id)
  const shown = await page.evaluate(
    () => [...document.querySelectorAll('[data-theme-shot]')].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.dataset.themeShot),
  )
  log.push(`temas: fundo ${before} -> ${after}; escolhido ${checked}; captura visível ${shown.join(',')}`)
  if (before === after || checked !== 'tema-light' || shown.join() !== 'light') problems.push('temas: a seta não trocou o tema')
  await page.locator('.themes').screenshot({ path: `${out}inicio-temas-papel.jpg`, quality: 75 })

  await page.focus('#etapa-hoje')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(400)
  const stage = await page.evaluate(
    () => [...document.querySelectorAll('.day__stage')].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.dataset.stage),
  )
  log.push(`dia: etapa visível depois da seta ${stage.join(',')}`)
  if (stage.join() !== 'aula') problems.push('dia: a seta não trocou a etapa')
  await page.locator('.day').screenshot({ path: `${out}inicio-dia-aula.jpg`, quality: 75 })
  await context.close()
}

// 4. Reduced motion: everything revealed at once, nothing transitions.
for (const [name, path] of pages) {
  const { context, page } = await open(path, { width: 1440, reduced: 'reduce' })
  await page.waitForTimeout(200)
  const hidden = await page.evaluate(() =>
    [...document.querySelectorAll('[data-reveal] > *, [data-reveal-picture], [data-rise]')].filter((e) => parseFloat(getComputedStyle(e).opacity) < 1).length,
  )
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll('*')].filter((e) => {
      const s = getComputedStyle(e)
      return s.animationName !== 'none' && s.animationDuration !== '0s'
    }).length,
  )
  log.push(`movimento reduzido ${name}: ${hidden} escondidos, ${moving} animando`)
  if (hidden || moving) problems.push(`${name}: com movimento reduzido, ${hidden} elementos escondidos e ${moving} animando`)
  await context.close()
}

await browser.close()
server.close()
writeFileSync(`${out}review.txt`, [...log, '', ...problems.map((p) => `PROBLEMA ${p}`)].join('\n') + '\n')
console.log(log.join('\n'))
if (problems.length) {
  console.error(`\n${problems.length} problema(s):\n` + problems.join('\n'))
  process.exit(1)
}
console.log(`\nRevisão sem problemas. Capturas em ${out}`)
