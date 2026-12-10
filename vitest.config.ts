import { playwright } from '@vitest/browser-playwright'
import type { Plugin } from 'vite'
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

const browserTests = 'src/**/*.browser.test.{ts,tsx}'

// A witness for the runner's isolation tests: any request (HTTP or WebSocket upgrade) that reaches
// the test server under /__probe/ is recorded, and the tests ask for the list. The answer allows
// every origin, so a request that leaves the sandbox would also succeed in the sandbox.
const probeHits: string[] = []
const probePlugin: Plugin = {
  name: 'runner-network-probe',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (request.url?.startsWith('/__probe/') !== true) {
        next()
        return
      }
      probeHits.push(request.url)
      response.setHeader('access-control-allow-origin', '*')
      response.setHeader('content-type', 'text/javascript')
      response.end('/* probe */')
    })
    // Sockets opened by Python (emulated over WebSocket) ask for the 'binary' subprotocol.
    server.httpServer?.on(
      'upgrade',
      (request: { url?: string; headers: Record<string, string | string[] | undefined> }) => {
        const protocol = String(request.headers['sec-websocket-protocol'] ?? '')
        if (request.url?.startsWith('/__probe/') === true || protocol.includes('binary')) {
          probeHits.push(`ws:${request.url ?? ''}`)
        }
      },
    )
  },
}

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // `npm test -- --coverage`: the storage domain, the memory adapter, the vault session, the
      // kernel (the command registry), the app's own rules (shortcuts, theme, routes, panes) and
      // the notes and drawings save pipelines must stay covered.
      coverage: {
        provider: 'v8',
        include: [
          'src/vault/**/*.ts',
          'src/platform/memory/**/*.ts',
          'src/platform/node/**/*.ts',
          'src/mcp/**/*.ts',
          'src/session/**/*.ts',
          'src/kernel/**/*.ts',
          'src/app/commands/{shortcuts,palette-results}.ts',
          'src/app/theme/theme.ts',
          'src/app/{router,preferences,note-faces}.ts',
          'src/app/panes/{layout,store}.ts',
          'src/app/shell/{sidebar-state,nav-mode}.ts',
          'src/app/shell/menubar/menus.ts',
          'src/features/home/greeting.ts',
          'src/features/tasks/{views,day-clock,writes,format}.ts',
          'src/features/settings/format.ts',
          'src/features/notes/buffer/*.ts',
          'src/features/drawings/buffer/*.ts',
          'src/features/drawings/runtime.ts',
          'src/features/problems/buffer/*.ts',
          'src/features/problems/{filters,case-input,stopwatch}.ts',
          'src/app/device-id.ts',
          'src/features/notes/workspace/{workspace,link-directory}.ts',
          'src/features/notes/screen/line-diff.ts',
          'src/features/notes/files/{actions,names,tree-model,tree-keys}.ts',
          'src/features/courses/activities/logic.ts',
          'src/features/courses/import/flow.ts',
          'src/features/review/session.ts',
          'src/features/focus/controller.ts',
          'src/features/home/retention.ts',
          'src/service-worker/{routing,caches}.ts',
          'src/app/offline/update.ts',
          'src/app/updates/{app-update,controller}.ts',
          'src/app/music-enabled.ts',
          'src/app/attention-state.ts',
          'src/app/reading-state.ts',
          'src/features/settings/reading.ts',
          'src/ui/motion.ts',
          'src/app/shell/announcement-queue.ts',
          'src/features/attention/{prefs,lean,steps,presence}.ts',
          'src/features/music/{links,embed}.ts',
          'src/features/music/accounts/*.ts',
          'src/features/tracks/{roadmap-edit,roadmap-history,roadmap-nav,roadmap-geometry}.ts',
          'src/app/guides/{guides,seen,start,tours}.ts',
          'src/app/guides/tour/geometry.ts',
        ],
        // src/mcp/main.ts only wires the process; the stdio test runs it as a built file.
        exclude: [
          '**/*.test.ts',
          'src/vault/testing/**',
          'src/session/index.ts',
          'src/mcp/main.ts',
          'src/mcp/testing/**',
        ],
        reporter: ['text'],
        thresholds: { lines: 90 },
      },
      projects: [
        {
          extends: true,
          test: {
            name: 'unit',
            environment: 'node',
            // The blog's exported stylesheet reads these two files as text (`?raw`).
            css: { include: [/src\/ui\/tokens\.css/, /src\/features\/blog\/blog\.css/] },
            include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts', 'scripts/**/*.test.ts'],
            exclude: [browserTests],
          },
        },
        {
          extends: true,
          plugins: [probePlugin],
          // Found up front: discovering them mid-run reloads the page under the tests.
          optimizeDeps: {
            include: [
              '@tiptap/extensions',
              '@tiptap/pm/model',
              '@tiptap/pm/state',
              '@tiptap/pm/tables',
              '@tiptap/pm/view',
              '@tiptap/react',
              '@tiptap/react/menus',
              '@tiptap/suggestion',
              'lowlight',
              'highlight.js/lib/languages/*',
              'react-dom/client',
            ],
          },
          test: {
            name: 'browser',
            include: [browserTests],
            // The app's modules, installed as src/main.tsx installs them.
            setupFiles: ['src/app/testing/start-modules.ts'],
            // WebKit refuses the origin private file system in ephemeral contexts (like a private
            // window), so it runs in a persistent profile. A persistent profile serves one page at a
            // time, hence a single worker per browser.
            maxWorkers: 1,
            // The CI runners are slow and shared, so a test can starve under load. Retry there
            // (reported as flaky); real races are still fixed at the cause.
            retry: process.env['CI'] ? 2 : 0,
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
              commands: {
                probeHits: (_context, prefix: string) =>
                  probeHits.filter((url) => url.startsWith(prefix)),
              },
              instances: [
                { browser: 'chromium' },
                { browser: 'firefox' },
                {
                  browser: 'webkit',
                  provider: playwright({
                    persistentContext: 'node_modules/.cache/vitest-playwright-user-data/webkit',
                  }),
                },
              ],
            },
          },
        },
      ],
    },
  }),
)
