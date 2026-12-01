import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import appConfig from '../vite.config.ts'

// Development pages, served with `npm run dev:pages` and never part of the production build in
// dist/: /primitives/ shows every primitive in both themes; /screens/ opens the real app on an
// in-memory vault (?state=first-run, home, corrupt, newer), to look at each screen with its data.
export default mergeConfig(
  appConfig,
  defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    server: { port: 5180 },
  }),
)
