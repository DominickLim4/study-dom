import { defineConfig, devices } from '@playwright/test'
import { APP_BASE } from './build/pages.ts'
import { harnessBase, harnessPort, harnessURL } from './e2e/harness/harness-api.ts'

const port = 4173
// Served at the app's address on GitHub Pages, to prove the build only uses relative URLs.
const basePath = APP_BASE
const baseURL = `http://localhost:${String(port)}${basePath}`

export default defineConfig({
  testDir: 'e2e',
  // Performance measurements run on their own: npm run perf (e2e/perf/perf.config.ts).
  testIgnore: '**/perf/**',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  // The CI runners are slow and shared, so a test can starve under load. Retry (reported as
  // flaky) and cap the workers there; real races are still fixed at the cause.
  retries: process.env['CI'] ? 2 : 0,
  ...(process.env['CI'] ? { workers: 2 } : {}),
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --base ${basePath} --port ${String(port)} --strictPort`,
      url: baseURL,
      reuseExistingServer: false,
    },
    {
      // A test-only page that drives the storage modules; built apart from the app, see e2e/harness.
      command: `npx vite build --config e2e/harness/vite.config.ts && npx vite preview --config e2e/harness/vite.config.ts --base ${harnessBase} --port ${String(harnessPort)} --strictPort`,
      url: harnessURL,
      reuseExistingServer: false,
    },
  ],
})
