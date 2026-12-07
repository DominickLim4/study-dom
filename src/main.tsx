// First: takes a music login's return out of the address before anything else can read it.
import { capturedLoginReturn } from '@/app/login-return'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { createAppEnvironment } from '@/app/platform'
import { startOffline } from '@/app/offline/controller'

const container = document.getElementById('root')
if (!container) {
  throw new Error('Missing #root element in index.html')
}

const environment = await createAppEnvironment()
const props = await bootstrap(environment.platform, {
  createIndex: environment.createIndex,
  loginReturn: capturedLoginReturn,
})

// The service worker exists only in the published web build (never in development, tests or the
// desktop app, whose files are already on the computer).
const offline = environment.offline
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
