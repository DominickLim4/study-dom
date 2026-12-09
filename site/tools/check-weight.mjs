/**
 * First-load weight of the home page: everything the browser fetches before the visitor scrolls,
 * at 1440x900 and at 390x844, by type. Text files are also shown gzipped (GitHub Pages compresses
 * them; the local server does not). Fails if the first load passes the budget.
 *
 * Usage: npm run build && npm run check:weight
 */
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'

const BUDGET_KB = 900 // first load, compressed, at either width

const { server, url: root } = await serve(0)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
let over = false
for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 3 : 2 })
  const page = await context.newPage()
  const rows = []
  page.on('response', async (r) => {
    try {
      const body = await r.body()
      const type = (r.headers()['content-type'] || '').split(';')[0]
      const text = /text|javascript|json|xml|svg/.test(type)
      rows.push({ url: r.url().replace(root, '/'), type, raw: body.length, sent: text ? gzipSync(body).length : body.length })
    } catch {}
  })
  await page.goto(root, { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  const byType = {}
  for (const r of rows) {
    const k = r.type.split('/')[1] || r.type
    byType[k] = (byType[k] || 0) + r.sent
  }
  const total = rows.reduce((a, r) => a + r.sent, 0)
  console.log(`\nInício @${width}px (DPR ${width < 600 ? 3 : 2}): ${rows.length} arquivos, ${(total / 1024).toFixed(0)} KB (texto com gzip)`)
  for (const [k, v] of Object.entries(byType).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(8)} ${(v / 1024).toFixed(0)} KB`)
  for (const r of rows.sort((a, b) => b.sent - a.sent).slice(0, 6)) console.log(`    ${(r.sent / 1024).toFixed(0).padStart(4)} KB  ${r.url}`)
  if (total / 1024 > BUDGET_KB) over = true
  await context.close()
}
await browser.close()
server.close()
if (over) {
  console.error(`\nPrimeira carga acima de ${BUDGET_KB} KB.`)
  process.exit(1)
}
console.log(`\nDentro do orçamento de ${BUDGET_KB} KB.`)
