// @ts-check
import { defineConfig } from 'astro/config'

/**
 * Where the site is served. Production: https://dominicklim4.github.io/study-dom/ (the app moves to
 * /study-dom/app/). SITE_BASE previews the same build somewhere else, e.g. SITE_BASE=/ npm run build.
 */
function siteBase() {
  const raw = process.env.SITE_BASE ?? '/study-dom/'
  const withLead = raw.startsWith('/') ? raw : `/${raw}`
  return withLead.endsWith('/') ? withLead : `${withLead}/`
}

export default defineConfig({
  site: 'https://dominicklim4.github.io',
  base: siteBase(),
  // GitHub Pages serves folders: every page is <path>/index.html and every link ends in a slash.
  trailingSlash: 'always',
  build: {
    format: 'directory',
    assets: '_astro',
    // Small stylesheets go inline: one request less on the first screen.
    inlineStylesheets: 'auto',
  },
  devToolbar: { enabled: false },
  prefetch: false,
  image: {
    // Screenshots are optimized at build time with sharp; nothing is fetched from elsewhere.
    service: { entrypoint: 'astro/assets/services/sharp' },
  },
})
