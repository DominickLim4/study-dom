// First: takes a music login's return out of the address before anything else can read it.
import { capturedLoginReturn } from '@/app/login-return'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { createPlatform } from '@/app/platform'
import { createIndexClient } from '@/app/workers/index-client'
import { startOffline } from '@/app/offline/controller'

const container = document.getElementById('root')
if (!container) {
  throw new Error('Missing #root element in index.html')
}

const props = await bootstrap(createPlatform(), {
  createIndex: (vault) => createIndexClient({ vaultId: vault.info.vaultId }),
  loginReturn: capturedLoginReturn,
})

// The service worker exists only in the published build (never in development or tests).
const offline = import.meta.env.PROD
  ? startOffline({
      flush: () => props.session.flushPending(),
      entryUrl: import.meta.url,
      base: document.baseURI,
    })
  : undefined

createRoot(container).render(
  <StrictMode>
    <App {...props} {...(offline === undefined ? {} : { offline })} />
  </StrictMode>,
)
