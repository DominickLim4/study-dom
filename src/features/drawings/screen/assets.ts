// Excalidraw fetches its fonts from `window.EXCALIDRAW_ASSET_PATH`, falling back to a public CDN.
// The build copies them next to the app (see vite.config.ts), under `excalidraw/`, so they come
// from the app's own address and nothing leaves it. Set before anything is drawn.

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[]
  }
}

/** Points Excalidraw at the fonts served with the app. An absolute URL: Excalidraw resolves a
 * relative one against the site's root, not the app's folder. */
export function pointExcalidrawAtAppAssets(): void {
  window.EXCALIDRAW_ASSET_PATH = new URL('excalidraw/', document.baseURI).href
}
