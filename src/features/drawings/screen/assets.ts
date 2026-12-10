// Excalidraw fetches its fonts from `window.EXCALIDRAW_ASSET_PATH`, falling back to a public CDN.
// The build copies them next to the app (see vite.config.ts), under `excalidraw/`, so they come
// from the app's own address and nothing leaves it. Set before anything is drawn.
//
// Excalidraw still names the CDN after the app's copy in every font face it makes. The app's
// content policy refuses the CDN, and browsers report that refusal (and Chromium a blocked request)
// for each source the moment a face is made, hundreds per drawing, though the app's copy loads.
// So the CDN source is taken out of each face before it is made: a font never comes from the CDN.

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[]
  }
}

/** Excalidraw's fallback for its fonts (its ASSETS_FALLBACK_URL). */
const CDN_SOURCE = /^url\(\s*["']?https:\/\/esm\.sh\//u

/** A font face's source list without the CDN, unless the CDN is all it names. */
export function ownFontSources(source: string): string {
  const sources = source.split(/,\s*(?=url\()/u)
  const own = sources.filter((entry) => !CDN_SOURCE.test(entry.trim()))
  return own.length === 0 || own.length === sources.length ? source : own.join(', ')
}

let fontFacesPatched = false

/** Font faces made from a source list keep only the app's own sources (see ownFontSources). */
function dropCdnFontSources(): void {
  if (fontFacesPatched || typeof FontFace === 'undefined') return
  fontFacesPatched = true
  const Native = FontFace
  window.FontFace = class extends Native {
    constructor(family: string, source: string | BufferSource, descriptors?: FontFaceDescriptors) {
      super(family, typeof source === 'string' ? ownFontSources(source) : source, descriptors)
    }
  }
}

/** Points Excalidraw at the fonts served with the app. An absolute URL: Excalidraw resolves a
 * relative one against the site's root, not the app's folder. */
export function pointExcalidrawAtAppAssets(): void {
  window.EXCALIDRAW_ASSET_PATH = new URL('excalidraw/', document.baseURI).href
  dropCdnFontSources()
}
