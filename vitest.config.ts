import { playwright } from '@vitest/browser-playwright'
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

const browserTests = 'src/**/*.browser.test.{ts,tsx}'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // `npm test -- --coverage`: the storage domain, the memory adapter, the vault session and
      // the app's own rules (commands, shortcuts, theme, routes) must stay covered.
      coverage: {
        provider: 'v8',
        include: [
          'src/vault/**/*.ts',
          'src/platform/memory/**/*.ts',
          'src/session/**/*.ts',
          'src/app/commands/{registry,shortcuts}.ts',
          'src/app/theme/theme.ts',
          'src/app/{router,preferences}.ts',
          'src/app/shell/sidebar-state.ts',
          'src/features/home/greeting.ts',
          'src/features/settings/format.ts',
        ],
        exclude: ['**/*.test.ts', 'src/vault/testing/**', 'src/session/index.ts'],
        reporter: ['text'],
        thresholds: { lines: 90 },
      },
      projects: [
        {
          extends: true,
          test: {
            name: 'unit',
            environment: 'node',
            include: ['src/**/*.test.{ts,tsx}'],
            exclude: [browserTests],
          },
        },
        {
          extends: true,
          test: {
            name: 'browser',
            include: [browserTests],
            // WebKit refuses the origin private file system in ephemeral contexts (like a private
            // window), so it runs in a persistent profile. A persistent profile serves one page at a
            // time, hence a single worker per browser.
            maxWorkers: 1,
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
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
