import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import appConfig from '../../vite.config.ts'

// Builds the storage harness page on its own, so the production build never contains it.
export default mergeConfig(
  appConfig,
  defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    build: {
      outDir: fileURLToPath(new URL('../../dist-e2e', import.meta.url)),
      emptyOutDir: true,
    },
  }),
)
