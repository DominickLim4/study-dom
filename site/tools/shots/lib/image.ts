// The one picture inside the demo notes: a small "before and after" of a query plan, drawn as
// HTML and photographed by the browser, so the vault carries a real PNG made here.

import type { Page } from '@playwright/test'

const HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 880px; padding: 28px; background: #f7f6f2; font: 15px/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #24292f; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  .card { background: #fff; border: 1px solid #dcd8cf; border-radius: 12px; padding: 18px 20px; }
  h3 { font-size: 13px; letter-spacing: .04em; text-transform: uppercase; color: #6b6458; margin-bottom: 12px; }
  .node { font-family: ui-monospace, Menlo, monospace; font-size: 13.5px; padding: 8px 10px; border-radius: 8px; margin: 6px 0; }
  .bad { background: #fbe9e7; border-left: 4px solid #c0392b; }
  .ok { background: #e6f4ea; border-left: 4px solid #2e7d32; }
  .sub { margin-left: 22px; }
  .time { margin-top: 14px; font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .time small { font-size: 13px; font-weight: 400; color: #6b6458; }
</style></head><body><div class="row">
  <div class="card"><h3>Antes</h3>
    <div class="node bad">Limit</div>
    <div class="node bad sub">Sort · criado_em DESC</div>
    <div class="node bad sub" style="margin-left:44px">Seq Scan em pedidos<br>linhas lidas: 1.204.331</div>
    <div class="time">1.214 ms <small>tempo de execução</small></div>
  </div>
  <div class="card"><h3>Depois</h3>
    <div class="node ok">Limit</div>
    <div class="node ok sub">Index Scan em pedidos<br>pedidos_cliente_data_idx</div>
    <div class="node ok sub" style="opacity:.0">·</div>
    <div class="time">0,9 ms <small>tempo de execução</small></div>
  </div>
</div></body></html>`

export async function planImage(page: Page): Promise<Uint8Array> {
  await page.setViewportSize({ width: 880, height: 400 })
  await page.setContent(HTML)
  const body = page.locator('body')
  return new Uint8Array(await body.screenshot({ type: 'png', scale: 'css' }))
}
