// Put inline at the top of the <head> of the site's root pages by build/assemble-pages.ts, which
// fills in the two quoted placeholders (build/pages.ts). Until v0.26.0 the app lived at the site's
// root; it now lives in app/. Before anything paints, this sends to the app, at the same place:
// - an address of the app's own routes (`/study-dom/#/notes/…`): to app/ with the same fragment;
// - the app installed from the old address (it opens the old address in its own window): to app/.
// Anything else stays on the site. Only the fragment, and only when it is a route of the app, is
// carried: the destination is always the app's fixed address. Without JavaScript the site shows.
;(function () {
  var route = new RegExp('__APP_ROUTE__')
  var hash = location.hash
  var carried = route.test(hash)
  var installed = false
  try {
    installed =
      window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  } catch {
    // No matchMedia: a page in a browser tab.
  }
  if (carried || installed) location.replace('__APP_BASE__' + (carried ? hash : ''))
})()
