import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_BASE, PAGES_BASE } from '../../build/pages.ts'

const distDir = fileURLToPath(new URL('../../dist', import.meta.url))
/** The app's address, as on GitHub Pages. */
export const basePath = APP_BASE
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
  /** The project's address on GitHub Pages, where the site is (the app's folder is inside it). */
  pagesUrl: string
  /** Serves another build from now on, at the same address (a new version being published). */
  serve: (dir: string) => void
  /**
   * Serves a whole published folder from now on at the project's address, as GitHub Pages does:
   * a folder's index.html, a redirect to the folder for its address without the slash, and the
   * folder's 404.html for anything missing.
   */
  servePages: (dir: string) => void
  /** Answers these paths with 503 Service Unavailable while set (a deploy half-propagated). */
  setUnavailable: (paths: string[]) => void
  /**
   * Holds the next request for this path until `release` is called: a network that is slow at one
   * precise moment. `arrived` settles when the request comes in.
   */
  hold: (path: string) => { arrived: Promise<void>; release: () => void }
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
  let mount = { prefix: basePath, root: distDir, pages: false }
  let reachable = true
  let unavailable = new Set<string>()
  const held = new Map<string, { arrive: () => void; released: Promise<void> }>()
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
      const hold = held.get(path)
      if (hold !== undefined) {
        held.delete(path)
        hold.arrive()
        await hold.released
      }
      if (unavailable.has(path)) {
        response.writeHead(503, { 'cache-control': 'no-store' }).end()
        return
      }
      const { prefix, root, pages } = mount
      if (pages && `${path}/` === prefix) {
        response.writeHead(301, { location: prefix }).end()
        return
      }
      if (!path.startsWith(prefix)) {
        response.writeHead(404).end()
        return
      }
      const relative = path.slice(prefix.length)
      const file = normalize(
        join(root, relative === '' || relative.endsWith('/') ? `${relative}index.html` : relative),
      )
      if (!file.startsWith(root + sep)) {
        response.writeHead(403).end()
        return
      }
      const info = await stat(file).catch(() => null)
      if (info?.isFile() === true) {
        sendFile(response, 200, file, info.size)
        return
      }
      if (pages && info?.isDirectory() === true) {
        response.writeHead(301, { location: `${path}/` }).end()
        return
      }
      const missing = join(root, '404.html')
      const notFound = pages ? await stat(missing).catch(() => null) : null
      if (notFound?.isFile() === true) sendFile(response, 404, missing, notFound.size)
      else response.writeHead(404).end()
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
    pagesUrl: `${origin}${PAGES_BASE}`,
    serve: (dir) => {
      mount = { prefix: basePath, root: normalize(dir), pages: false }
    },
    servePages: (dir) => {
      mount = { prefix: PAGES_BASE, root: normalize(dir), pages: true }
    },
    setUnavailable: (paths) => {
      unavailable = new Set(paths)
    },
    hold: (path) => {
      let arrive: () => void = () => undefined
      let release: () => void = () => undefined
      const arrived = new Promise<void>((resolve) => {
        arrive = resolve
      })
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      held.set(path, { arrive, released })
      return { arrived, release }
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

function sendFile(response: ServerResponse, status: number, file: string, size: number): void {
  response.writeHead(status, {
    'content-type': types[extname(file)] ?? 'application/octet-stream',
    'content-length': size,
    'cache-control': 'no-store',
  })
  createReadStream(file).pipe(response)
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
