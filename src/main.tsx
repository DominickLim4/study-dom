import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { createPlatform } from '@/app/platform'

const container = document.getElementById('root')
if (!container) {
  throw new Error('Missing #root element in index.html')
}

const props = await bootstrap(createPlatform())

createRoot(container).render(
  <StrictMode>
    <App {...props} />
  </StrictMode>,
)
