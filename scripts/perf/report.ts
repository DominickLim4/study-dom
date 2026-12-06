// Gathers the results of npm run perf (test-results/perf/*.json) into one table:
// test-results/perf/report.md. Every number is the median of the runs ± the standard deviation.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../../test-results/perf', import.meta.url))

interface Summary {
  median: number
  sd: number
  n: number
}

const isSummary = (value: unknown): value is Summary =>
  typeof value === 'object' && value !== null && 'median' in value && 'sd' in value

const rows: string[] = []

function walk(file: string, path: string[], value: unknown): void {
  const skipped = ['raw', 'requests', 'runs', 'timeline', 'self', 'total']
  if (path.some((part) => skipped.includes(part))) return
  if (isSummary(value)) {
    rows.push(
      `| ${file} | ${path.join(' › ')} | ${String(value.median)} | ${String(value.sd)} | ${String(value.n)} |`,
    )
    return
  }
  if (typeof value === 'number' || typeof value === 'string') {
    rows.push(`| ${file} | ${path.join(' › ')} | ${String(value)} | | |`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walk(file, [...path, String(index)], item)
    })
    return
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) walk(file, [...path, key], item)
  }
}

if (!existsSync(dir)) throw new Error('no results: run npm run perf first')
for (const name of readdirSync(dir)
  .filter((item) => item.endsWith('.json'))
  .sort()) {
  if (name === 'bundle.json') continue
  walk(name.replace(/\.json$/u, ''), [], JSON.parse(readFileSync(join(dir, name), 'utf8')))
}

const lines = [
  '# Medições de desempenho',
  '',
  'Tempos em ms (desde o início da navegação, ou da ação medida); memória em MB.',
  'Mediana ± desvio padrão de n execuções. Tamanho do build em bundle.md.',
  '',
  '| Arquivo | Medida | Mediana | Desvio | n |',
  '| --- | --- | ---: | ---: | ---: |',
  ...rows,
]
writeFileSync(join(dir, 'report.md'), `${lines.join('\n')}\n`)
console.log(lines.join('\n'))
