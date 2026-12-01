import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { createPlatform } from '@/app/platform'
import { createIndexClient } from '@/app/workers/index-client'

const container = document.getElementById('root')
if (!container) {
  throw new Error('Missing #root element in index.html')
}

const props = await bootstrap(createPlatform(), {
  createIndex: (vault) => createIndexClient({ vaultId: vault.info.vaultId }),
})

createRoot(container).render(
  <StrictMode>
    <App {...props} />
  </StrictMode>,
)
