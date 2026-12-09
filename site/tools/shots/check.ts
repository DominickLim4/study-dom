// Opens the demo vault and prints what the app itself reports about it (Saúde dos dados and a few
// counts), with a screenshot of each place into the folder given. For checking the vault.
import { mkdir } from 'node:fs/promises'
import { openDemo, settled } from './lib/demo.ts'
process.env.TZ = 'America/Sao_Paulo'
const out = process.argv[2] ?? 'check-out'
await mkdir(out, { recursive: true })
const demo = await openDemo({ width: 1440, height: 900 }, new Date())
demo.page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 300)) })
try {
  for (const [name, hash] of [['inicio', '/'], ['saude', '/saude'], ['problems', '/problems'], ['review', '/review'], ['perfil', '/perfil'], ['decks', '/flashcards'], ['tracks', '/tracks'], ['courses', '/courses'], ['tasks', '/tasks/hoje'], ['blog', '/blog'], ['notes', '/notes']] as const) {
    await demo.go(hash)
    await demo.page.waitForTimeout(2500)
    await settled(demo.page)
    await demo.page.screenshot({ path: `${out}/${name}.png` })
    if (name === 'saude') console.log((await demo.page.locator('main').innerText()).slice(0, 3000))
  }
} finally { await demo.close() }
