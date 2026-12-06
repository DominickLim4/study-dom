import { defineConfig, devices } from '@playwright/test'
import perf from './perf.config.ts'

// CPU profiles of the slowest measurements (npm run perf:profile), on a build without
// minification; Chromium only.

export default defineConfig({
  ...perf,
  testMatch: 'profile.spec.ts',
  testIgnore: [],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
