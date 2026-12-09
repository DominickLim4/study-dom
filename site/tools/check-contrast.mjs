/**
 * Contrast of every text/background pair that is actually rendered, in a real browser: each page
 * in the light and the dark scheme, and the home's themes section in each of its six themes.
 * For every visible text node it takes the text colour and the first opaque background behind it
 * (walking up the tree), and checks WCAG 2.2 AA: 4.5:1, or 3:1 for large text (24px, or 18.66px
 * bold). Text over a picture is reported separately (none is expected).
 *
 * Usage: npm run build && npm run check:contrast
 */
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'
import { features } from '../src/data/features.mjs'

const pages = ['', 'funcionalidades/', ...features.map((f) => `funcionalidades/${f.slug}/`), 'precos/', 'baixar/', 'nao-existe/']
const themes = ['light', 'aurora', 'geada', 'dark', 'madrugada', 'cerrado']

const { server, url: root } = await serve(0)
const browser = await chromium.launch({ channel: 'chrome', headless: true })

function collect() {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return { r, g, b, a }
  }
  const lum = ({ r, g, b }) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const ratio = (x, y) => {
    const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p)
    return (a + 0.05) / (b + 0.05)
  }
  const out = new Map()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue.trim()
    if (text.length < 1) continue
    const el = n.parentElement
    if (!el || el.closest('[aria-hidden="true"], .sr-only, script, style')) continue
    const cs = getComputedStyle(el)
    if (cs.visibility !== 'visible' || el.getClientRects().length === 0) continue
    let hidden = false
    for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).opacity === '0' || getComputedStyle(e).display === 'none') hidden = true
    if (hidden) continue
    const fg = parse(cs.color)
    let bg = null
    let overPicture = false
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.backgroundImage !== 'none') overPicture = true
      const c = parse(s.backgroundColor)
      if (c && c.a > 0.99) {
        bg = c
        break
      }
    }
    bg ??= { r: 255, g: 255, b: 255, a: 1 }
    const size = parseFloat(cs.fontSize)
    const bold = parseInt(cs.fontWeight, 10) >= 700
    const large = size >= 24 || (bold && size >= 18.66)
    const r = ratio(fg, bg)
    const key = `${cs.color} on ${`rgb(${bg.r}, ${bg.g}, ${bg.b})`} ${large ? 'grande' : 'normal'}`
    const prev = out.get(key)
    if (!prev) out.set(key, { key, ratio: Math.round(r * 100) / 100, need: large ? 3 : 4.5, sample: text.slice(0, 40), overPicture })
  }
  return [...out.values()]
}

const failures = []
let pairs = 0
for (const scheme of ['light', 'dark']) {
  for (const path of pages) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await page.goto(root + path, { waitUntil: 'networkidle' })
    const runs = path === '' ? themes : [null]
    for (const theme of runs) {
      if (theme) {
        await page.evaluate((id) => document.getElementById(`tema-${id}`).click(), theme)
        await page.waitForTimeout(700) // let colour transitions finish
      }
      for (const p of await page.evaluate(collect)) {
        pairs++
        const where = `${path || 'início'} (${scheme}${theme ? `, tema ${theme}` : ''})`
        if (p.overPicture) failures.push(`${where}: texto sobre imagem: "${p.sample}"`)
        if (p.ratio < p.need) failures.push(`${where}: ${p.key} = ${p.ratio}:1 (precisa ${p.need}) "${p.sample}"`)
      }
    }
    await context.close()
  }
}
await browser.close()
server.close()
console.log(`${pairs} pares de texto e fundo conferidos (páginas x esquemas x temas).`)
if (failures.length) {
  console.error([...new Set(failures)].join('\n'))
  process.exit(1)
}
console.log('Todos passam AA.')
