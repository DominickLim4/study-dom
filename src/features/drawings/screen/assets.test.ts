import { describe, expect, it } from 'vitest'
import { ownFontSources } from './assets'

const OWN = 'http://localhost:4173/study-dom/app/excalidraw/fonts/Virgil/Virgil-Regular.woff2'
const CDN =
  'https://esm.sh/@excalidraw/excalidraw@0.18.1/dist/prod/fonts/Virgil/Virgil-Regular.woff2'

describe("Excalidraw's font sources", () => {
  it('keeps the copy served with the app and drops the public CDN', () => {
    expect(ownFontSources(`url(${OWN}) format('woff2'), url(${CDN}) format('woff2')`)).toBe(
      `url(${OWN}) format('woff2')`,
    )
  })

  it('leaves alone a source list that names no CDN', () => {
    const local = `url(${OWN}) format('woff2'), url(data:font/woff2;base64,AAAA)`
    expect(ownFontSources(local)).toBe(local)
  })

  it('never leaves a font face without any source', () => {
    const onlyCdn = `url(${CDN}) format('woff2')`
    expect(ownFontSources(onlyCdn)).toBe(onlyCdn)
  })
})
