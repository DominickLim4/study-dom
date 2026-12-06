import { defineConfig, devices } from '@playwright/test'

// Performance measurements, apart from the test suite (the main config ignores e2e/perf):
// `npm run perf`. Each spec serves dist/ on a port of its own (e2e/app/static-server.ts), so no
// web server is started here; build first. One worker, so measurements do not compete.

// Lets Chromium report the service worker's own requests (what it caches in the background).
process.env['PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS'] ??= '1'

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  // CPU profiles are diagnostics with a build of their own: npm run perf:profile.
  testIgnore: 'profile.spec.ts',
  outputDir: '../../test-results/perf-run',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 12 * 60_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  use: { trace: 'off', actionTimeout: 30_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Firefox only measures what is tagged @firefox (opening and typing).
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@firefox/ },
  ],
})
