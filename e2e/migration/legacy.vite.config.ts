import { fileURLToPath } from 'node:url'
import { mergeConfig, type Plugin, type PluginOption } from 'vite'
import { serviceWorker } from '../../build/service-worker.ts'
import appConfig from '../../vite.config.ts'

// The app as it was published until v0.26.0, for the migration test (e2e/migration.spec.ts): the
// app at the site's root, with the service worker and the page's side of it exactly as released.
// Everything the move to app/ depends on lives in those files (registration and its scope, which
// requests the worker answers, cache names and which caches it deletes, the tabs' channel and the
// update protocol), and legacy/ holds them byte for byte from the tag v0.26.0. The rest of the app
// is today's: the move changes nothing of the vault, so a vault it writes is what v0.26.0 wrote.
// Built with --outDir; served at the site's root folder (/study-dom/).

const legacy = (path: string) => fileURLToPath(new URL(`./legacy/${path}`, import.meta.url))

/** Swaps the released page controller (and the protocol it speaks) in for today's. */
function releasedOfflineController(): Plugin {
  const swaps: [RegExp, string][] = [
    [/(?:^@|\/src)\/app\/offline\/controller(?:\.ts)?$/u, legacy('offline/controller.ts')],
    [/(?:^@|\/src)\/app\/offline\/update(?:\.ts)?$/u, legacy('offline/update.ts')],
    [/(?:^@|\/src)\/service-worker\/protocol(?:\.ts)?$/u, legacy('service-worker/protocol.ts')],
  ]
  return {
    name: 'released-offline-controller',
    enforce: 'pre',
    resolveId(source) {
      const normalized = source.split('\\').join('/')
      return swaps.find(([pattern]) => pattern.test(normalized))?.[1] ?? null
    },
  }
}

const isPlugin = (option: PluginOption): option is Plugin =>
  typeof option === 'object' && option !== null && !Array.isArray(option) && 'name' in option

const plugins = (appConfig.plugins ?? []).map((option) =>
  isPlugin(option) && option.name === 'study-dom-service-worker'
    ? {
        ...serviceWorker({
          version: '0.26.0',
          entry: legacy('service-worker/sw.ts'),
        }),
        apply: option.apply,
      }
    : option,
)

export default mergeConfig(
  { ...appConfig, plugins },
  {
    plugins: [releasedOfflineController()],
    define: { __APP_VERSION__: JSON.stringify('0.26.0') },
  },
)
