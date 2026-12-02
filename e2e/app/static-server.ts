import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const distDir = fileURLToPath(new URL('../../dist', import.meta.url))
export const basePath = '/study-dom/'
/** A page on the same origin that loads nothing of the app, for preparing its storage. */
export const blankPath = '/blank'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
}

export interface AppServer {
  origin: string
  /** The app's address, under the same subpath as on GitHub Pages. */
  url: string
  /** Serves another build from now on, at the same address (a new version being published). */
  serve: (dir: string) => void
  /**
   * Drops every request while true, as if the network were gone: the connection closes without an
   * answer. Playwright's offline mode does not reach a service worker's own requests in Firefox, so
   * offline tests cut the network here too.
   */
  setReachable: (reachable: boolean) => void
  close: () => Promise<void>
}

/**
 * Serves the production build from dist/ on a port of its own. Browser storage belongs to an
 * origin, and the app always uses the same storage namespace, so a fresh port gives each test
 * storage no other test can touch, in every browser.
 */
export async function startAppServer(): Promise<AppServer> {
  let root = distDir
  let reachable = true
  const server: Server = createServer((request, response) => {
    if (!reachable) {
      request.socket.destroy()
      return
    }
    void (async () => {
      const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      if (path === blankPath) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        response.end('<!doctype html><title>blank</title>')
        return
      }
      if (!path.startsWith(basePath)) {
        response.writeHead(404).end()
        return
      }
      const relative = path.slice(basePath.length) || 'index.html'
      const file = normalize(join(root, relative))
      if (!file.startsWith(root + sep)) {
        response.writeHead(403).end()
        return
      }
      try {
        const info = await stat(file)
        if (!info.isFile()) throw new Error('not a file')
        response.writeHead(200, {
          'content-type': types[extname(file)] ?? 'application/octet-stream',
          'content-length': info.size,
          'cache-control': 'no-store',
        })
        createReadStream(file).pipe(response)
      } catch {
        response.writeHead(404).end()
      }
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  const { port } = server.address() as AddressInfo
  const origin = `http://localhost:${String(port)}`
  return {
    origin,
    url: `${origin}${basePath}`,
    serve: (dir) => {
      root = normalize(dir)
    },
    setReachable: (value) => {
      reachable = value
      // Idle kept-alive connections would otherwise outlive the cut.
      if (!value) server.closeIdleConnections()
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => {
          resolve()
        })
      }),
  }
}
