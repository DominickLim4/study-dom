/**
 * The few facts every page needs. Change them here and nowhere else.
 */

/** The origin the site is published at (canonical URLs, sitemap, sharing cards). */
export const SITE_ORIGIN = 'https://dominicklim4.github.io'

/** The base path, always with both slashes: '/study-dom/' in production (astro.config.mjs). */
export const BASE = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`

/**
 * Where "Testar o app" goes. Production: the app at /study-dom/app/. For a preview (the app still
 * lives at /study-dom/ until the site is published), set PUBLIC_APP_URL, e.g.
 * PUBLIC_APP_URL=https://dominicklim4.github.io/study-dom/ npm run build
 */
export const APP_URL: string = import.meta.env.PUBLIC_APP_URL || '/study-dom/app/'

/** The desktop installers: the latest release on GitHub, files under "Assets". */
export const RELEASES_URL = 'https://github.com/DominickLim4/study-dom/releases/latest'

/** The public repository (code readable, all rights reserved; not open source). */
export const REPO_URL = 'https://github.com/DominickLim4/study-dom'

/**
 * Whether the Mac installer (study-dom_<versão>_universal.dmg) is in the latest release. It is from
 * v0.26.0 on. If the site must go out before that release is published, set this to false: the
 * Baixar page, the home and the pricing list then say plainly that there is no Mac installer yet
 * and offer the browser instead (docs/site/fatos.md, "App de computador").
 */
export const MACOS_AVAILABLE = true

/** A path inside the site, with the base in front: href('precos/') -> '/study-dom/precos/'. */
export function href(path = ''): string {
  const clean = path.replace(/^\/+/, '')
  return `${BASE}${clean}`
}

/** The absolute URL of a path inside the site (canonical links, sitemap). */
export function absolute(path = ''): string {
  return `${SITE_ORIGIN}${href(path)}`
}
