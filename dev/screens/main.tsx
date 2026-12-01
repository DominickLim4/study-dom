// Development page: the real app on an in-memory vault, so each screen can be looked at with its
// data. Not part of the app build. ?state=
//   first-run | home (default) | corrupt | newer
//   notes-empty | notes | note | conflict | missing | save-error
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { createMemoryPlatform, createMemoryRecoveryDevice } from '@/platform/memory/memory'
import { VaultFsError, type Platform, type VaultFS } from '@/platform/types'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { GONE, GRAPHS, HEAPS, LONG_NOTE, leaveDraft, seedNotes } from './notes-seed'

const state = new URL(location.href).searchParams.get('state') ?? 'home'
const device = createMemoryRecoveryDevice()
const memory = createMemoryPlatform({ recoveryDevice: device })
const fs = await memory.restoreVault()
if (fs === null) throw new Error('the memory platform always has a vault')

/** Writes to `path` fail as a full browser storage would. */
function failingWritesTo(base: VaultFS, path: string): VaultFS {
  return {
    list: (...args) => base.list(...args),
    stat: (...args) => base.stat(...args),
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    write: (target, data, opts) =>
      target === path
        ? Promise.reject(new VaultFsError('quota', target))
        : base.write(target, data, opts),
  }
}

let platform: Platform = memory
const routes: Record<string, string> = {
  'notes-empty': '#/notes',
  notes: '#/notes?recentes',
  note: `#/notes/${LONG_NOTE.split('/').map(encodeURIComponent).join('/')}`,
}

if (state !== 'first-run') {
  const vault = await createVault(fs)
  const vaultId = vault.info.vaultId
  if (state === 'corrupt') await fs.write('.studydom/vault.json', '{ not json')
  if (state === 'newer') {
    await fs.write(
      '.studydom/vault.json',
      JSON.stringify({ schemaVersion: 2, vaultId: 'x', createdAt: 'y' }),
    )
  }
  if (['notes', 'note', 'conflict', 'missing', 'save-error'].includes(state)) await seedNotes(fs)
  if (state === 'conflict') {
    await leaveDraft(
      device,
      vaultId,
      fs,
      GRAPHS,
      '# Grafos\n\nUm grafo é um conjunto de vértices ligados por arestas, com ou sem direção.\n\n## Representação\n\nLista de adjacência para grafos esparsos; matriz para densos.\n',
      'stale',
    )
  }
  if (state === 'missing') {
    await leaveDraft(
      device,
      vaultId,
      fs,
      GONE,
      'Rever a prova de corretude do Dijkstra antes de sexta.\n\n- [ ] heaps\n- [ ] relaxamento\n',
      'stale',
    )
  }
  if (state === 'save-error') {
    await leaveDraft(
      device,
      vaultId,
      fs,
      HEAPS,
      'Um heap binário mantém o menor elemento na raiz.\n\n- inserir: `O(log n)`\n- remover o mínimo: `O(log n)`\n- construir a partir de uma lista: `O(n)`\n',
      'current',
    )
    platform = { ...memory, restoreVault: () => Promise.resolve(failingWritesTo(fs, HEAPS)) }
  }
}

const route = routes[state]
if (route !== undefined)
  history.replaceState(null, '', `${location.pathname}${location.search}${route}`)

const container = document.getElementById('root')
if (container === null) throw new Error('Missing #root')
const props = await bootstrap(platform, {
  createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
})
createRoot(container).render(
  <StrictMode>
    <App {...props} />
  </StrictMode>,
)
