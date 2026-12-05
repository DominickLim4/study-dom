import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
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
  const handle = (request: IncomingMessage, response: ServerResponse) => {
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
  }
  const servers = await listenOnLoopback(handle)
  const [first] = servers
  if (first === undefined) throw new Error('the static server could not listen')
  const { port } = first.address() as AddressInfo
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
      if (!value) for (const server of servers) server.closeIdleConnections()
    },
    close: () =>
      Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((resolve) => {
              server.closeAllConnections()
              server.close(() => {
                resolve()
              })
            }),
        ),
      ).then(() => undefined),
  }
}

function listen(server: Server, port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const failed = () => {
      resolve(false)
    }
    server.once('error', failed)
    server.listen(port, host, () => {
      server.off('error', failed)
      resolve(true)
    })
  })
}

/**
 * Listens on both loopback addresses at one port. "localhost" is ::1 and 127.0.0.1: a browser
 * whose request is cut on one tries the other, and Windows takes about two seconds to refuse a
 * port nobody listens on. Firefox, whose offline mode leaves a service worker's requests to the
 * network, then took over two seconds per cut request, and a part made of a dozen files took
 * longer to fail than a test waits.
 */
async function listenOnLoopback(
  handle: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<Server[]> {
  const close = (server: Server) =>
    new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  // A machine without an IPv6 loopback serves on the one address it has.
  const probe = createServer()
  const ipv6 = await listen(probe, 0, '::1')
  if (ipv6) await close(probe)
  for (let attempt = 0; attempt < 10; attempt++) {
    const first = createServer(handle)
    if (!(await listen(first, 0, '127.0.0.1'))) throw new Error('no loopback address to serve on')
    if (!ipv6) return [first]
    const { port } = first.address() as AddressInfo
    const second = createServer(handle)
    if (await listen(second, port, '::1')) return [first, second]
    // That port is taken on ::1: another one.
    await close(first)
  }
  throw new Error('no port free on both loopback addresses')
}
