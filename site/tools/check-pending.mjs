// Lists the feature pages still marked 'pending' in src/data/features.mjs, and the page files that
// still use <PendingBody>. Exits with 1 while anything is pending, so it can gate a publish.
import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { features } from '../src/data/features.mjs'

const pagesDir = fileURLToPath(new URL('../src/pages/funcionalidades/', import.meta.url))
const files = (await readdir(pagesDir)).filter((name) => name.endsWith('.astro'))

const pendingInRegistry = features.filter((f) => f.status === 'pending').map((f) => f.slug)
const pendingInFiles = []
for (const name of files) {
  const text = await readFile(`${pagesDir}${name}`, 'utf8')
  if (text.includes('<PendingBody')) pendingInFiles.push(name.replace(/\.astro$/, ''))
}
const missingFiles = features
  .map((f) => f.slug)
  .filter((slug) => !files.includes(`${slug}.astro`))

const lines = []
for (const slug of new Set([...pendingInRegistry, ...pendingInFiles])) {
  const reasons = []
  if (pendingInRegistry.includes(slug)) reasons.push("status 'pending' no registro")
  if (pendingInFiles.includes(slug)) reasons.push('ainda usa <PendingBody>')
  lines.push(`  /funcionalidades/${slug}/  (${reasons.join('; ')})`)
}
for (const slug of missingFiles) lines.push(`  /funcionalidades/${slug}/  (sem arquivo de página)`)

if (lines.length === 0) {
  console.log(`Nenhuma página pendente (${features.length} páginas de funcionalidade).`)
} else {
  console.log(`Páginas pendentes (${lines.length} de ${features.length}):`)
  console.log(lines.join('\n'))
  process.exitCode = 1
}
