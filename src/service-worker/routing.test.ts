import { describe, expect, it } from 'vitest'
import { pathInScope, routeRequest, type RequestFacts } from './routing'

const SCOPE = 'https://user.github.io/study-dom/'
const FILES = new Set([
  'index.html',
  'assets/index-AbC123.js',
  'assets/pyodide.asm-Xy.wasm',
  'excalidraw/fonts/Excalifont/Excalifont-Regular-1a2b.woff2',
  'manifest.webmanifest',
])

function get(url: string, extra: Partial<RequestFacts> = {}): RequestFacts {
  return { method: 'GET', url, mode: 'cors', range: false, ...extra }
}

describe('which requests the worker answers', () => {
  it('opens the app with its index.html, at the folder or at index.html, with any query', () => {
    for (const url of [SCOPE, `${SCOPE}index.html`, `${SCOPE}?x=1`, `${SCOPE}#/notes`]) {
      expect(routeRequest(get(url, { mode: 'navigate' }), SCOPE, FILES)).toEqual({ kind: 'shell' })
    }
  })

  it('leaves other page loads under the folder to the network', () => {
    expect(routeRequest(get(`${SCOPE}other/page`, { mode: 'navigate' }), SCOPE, FILES)).toEqual({
      kind: 'ignore',
    })
    expect(
      routeRequest(get(`${SCOPE}assets/index-AbC123.js`, { mode: 'navigate' }), SCOPE, FILES),
    ).toEqual({ kind: 'ignore' })
  })

  it("opens another page of this build (the code runner's host document) from its cache", () => {
    const files = new Set([...FILES, 'runner-host.html'])
    expect(
      routeRequest(get(`${SCOPE}runner-host.html`, { mode: 'navigate' }), SCOPE, files),
    ).toEqual({ kind: 'file', path: 'runner-host.html', known: true })
    // A page this build does not have is the network's.
    expect(routeRequest(get(`${SCOPE}other.html`, { mode: 'navigate' }), SCOPE, files)).toEqual({
      kind: 'ignore',
    })
  })

  it("serves this build's files, wherever they live under the folder", () => {
    expect(routeRequest(get(`${SCOPE}assets/index-AbC123.js`), SCOPE, FILES)).toEqual({
      kind: 'file',
      path: 'assets/index-AbC123.js',
      known: true,
    })
    expect(
      routeRequest(
        get(`${SCOPE}excalidraw/fonts/Excalifont/Excalifont-Regular-1a2b.woff2`),
        SCOPE,
        FILES,
      ),
    ).toMatchObject({ kind: 'file', known: true })
    // The query is not part of the file's name.
    expect(routeRequest(get(`${SCOPE}manifest.webmanifest?v=2`), SCOPE, FILES)).toMatchObject({
      kind: 'file',
      path: 'manifest.webmanifest',
    })
  })

  it("looks for another build's hashed files, and only those", () => {
    expect(routeRequest(get(`${SCOPE}assets/notes-Old999.js`), SCOPE, FILES)).toEqual({
      kind: 'file',
      path: 'assets/notes-Old999.js',
      known: false,
    })
    expect(routeRequest(get(`${SCOPE}assets/sub/x.js`), SCOPE, FILES)).toEqual({ kind: 'ignore' })
    expect(routeRequest(get(`${SCOPE}excalidraw/fonts/Gone.woff2`), SCOPE, FILES)).toEqual({
      kind: 'ignore',
    })
  })

  it('never answers for other origins, other folders of the site, or its own script', () => {
    const ignored = [
      get('https://cdn.example.com/study-dom/assets/index-AbC123.js'),
      get('https://user.github.io/other-app/assets/index-AbC123.js'),
      get('https://user.github.io/study-domX/assets/index-AbC123.js'),
      get('https://user.github.io/blank', { mode: 'navigate' }),
      get(`${SCOPE}sw.js`),
      get('blob:https://user.github.io/1234'),
      get('data:text/plain,hi'),
    ]
    for (const request of ignored) {
      expect(routeRequest(request, SCOPE, FILES)).toEqual({ kind: 'ignore' })
    }
  })

  it('leaves writes and partial requests alone', () => {
    expect(routeRequest({ ...get(`${SCOPE}index.html`), method: 'POST' }, SCOPE, FILES)).toEqual({
      kind: 'ignore',
    })
    expect(
      routeRequest(get(`${SCOPE}assets/pyodide.asm-Xy.wasm`, { range: true }), SCOPE, FILES),
    ).toEqual({ kind: 'ignore' })
  })

  it('works at the root of a site too (npm run preview)', () => {
    const root = 'http://localhost:4173/'
    expect(routeRequest(get(root, { mode: 'navigate' }), root, FILES)).toEqual({ kind: 'shell' })
    expect(routeRequest(get(`${root}assets/index-AbC123.js`), root, FILES)).toMatchObject({
      known: true,
    })
  })

  it('ignores addresses it cannot read', () => {
    expect(routeRequest(get(`${SCOPE}assets/%E0%A4%A.js`), SCOPE, FILES)).toEqual({
      kind: 'ignore',
    })
    expect(routeRequest(get('not a url'), SCOPE, FILES)).toEqual({ kind: 'ignore' })
  })
})

describe('paths of cached entries', () => {
  it('reads a path under the scope, decoded', () => {
    expect(pathInScope(`${SCOPE}excalidraw/fonts/A%20B.woff2`, SCOPE)).toBe(
      'excalidraw/fonts/A B.woff2',
    )
    expect(pathInScope('https://user.github.io/elsewhere/x.js', SCOPE)).toBeNull()
    expect(pathInScope('::', SCOPE)).toBeNull()
  })
})
