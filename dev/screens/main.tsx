// Development page: the real app on an in-memory vault, so each screen can be looked at with its
// data. Not part of the app build. ?state=first-run | home (default) | corrupt | newer
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createVault } from '@/vault'

const state = new URL(location.href).searchParams.get('state') ?? 'home'
const platform = createMemoryPlatform()
const fs = await platform.restoreVault()
if (fs === null) throw new Error('the memory platform always has a vault')
if (state !== 'first-run') await createVault(fs)
if (state === 'corrupt') await fs.write('.studydom/vault.json', '{ not json')
if (state === 'newer') {
  await fs.write(
    '.studydom/vault.json',
    JSON.stringify({ schemaVersion: 2, vaultId: 'x', createdAt: 'y' }),
  )
}

const container = document.getElementById('root')
if (container === null) throw new Error('Missing #root')
const props = await bootstrap(platform)
createRoot(container).render(
  <StrictMode>
    <App {...props} />
  </StrictMode>,
)
