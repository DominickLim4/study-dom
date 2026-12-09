// Where the project is published on GitHub Pages, and what lives where. The one place that knows
// these addresses: the assembly of the published folder (build/assemble-pages.ts), the pieces it
// puts at the site's root (deploy/root/) and the end-to-end tests read them from here. The app's
// own build does not: it uses relative addresses only and runs under any folder.

/** The project's folder on GitHub Pages: https://dominicklim4.github.io/study-dom/ (the site). */
export const PAGES_BASE = '/study-dom/'

/** The app's folder inside it. */
export const APP_FOLDER = 'app'

/** The app's address: https://dominicklim4.github.io/study-dom/app/ */
export const APP_BASE = `${PAGES_BASE}${APP_FOLDER}/`

/**
 * The fragments that are routes of the app (src/app/router.ts makes every one of them with
 * `routeHref`): '#/' and '#/<area>…' for the app's areas. Until v0.26.0 the app lived at the site's
 * root, so links and bookmarks to it look like `/study-dom/#/notes/…`; those, and only those, are
 * carried to the app. A test checks it against every route the router makes.
 */
export const APP_ROUTE_SOURCE =
  '^#/(?:(?:configuracoes|notes|arquivos|desenhos|tasks|problems|courses|tracks|review|estudar|leituras|saude|perfil|flashcards|blog)(?:[/?]|$)|$)'
