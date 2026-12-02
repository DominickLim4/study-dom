import {
  captureLoginReturn,
  type AddressBar,
  type LoginReturn,
} from '@/features/music/accounts/login-return'
import { routeHref } from './router'

// Runs once, when the page's entry module is first evaluated, before the router or anything else
// reads the address: a provider's login return (`?code=…`, `#access_token=…`, `?error=…`) is taken
// out of it at once, without a new history entry, and the page shows Configurações › Música. The
// return itself is checked later, once the device preferences are read (see music-accounts.ts).

const address: AddressBar = {
  href: () => location.href,
  replace: (url) => {
    history.replaceState(null, '', url)
  },
}

const settingsHash = routeHref({ name: 'settings', section: 'musica' })

export const capturedLoginReturn: LoginReturn | null = captureLoginReturn(address, settingsHash)

// A provider's return always loads the page. A fragment that looks like one arriving later (a
// link followed inside the open app) is taken out of the address the same way, and dropped. This
// listener is added before the router's, so the router only ever sees the cleaned address.
window.addEventListener('hashchange', () => {
  captureLoginReturn(address, settingsHash)
})
