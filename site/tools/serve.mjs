/**
 * Serves dist/ under the base path the way GitHub Pages does: /study-dom/precos/ -> dist/precos/
 * index.html, unknown paths -> dist/404.html with status 404. Used by the checks and the review;
 * also runnable on its own: node tools/serve.mjs [port]  (default 4321).
 */
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const raw = process.env.SITE_BASE || '/study-dom/'
export const base = `/${raw.replace(/^\/+|\/+$/g, '')}/`.replace('//', '/')

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

function fileFor(pathname) {
  if (!pathname.startsWith(base)) return null
  const rel = decodeURIComponent(pathname.slice(base.length))
  let file = resolve(join(root, rel))
  if (file !== root && !file.startsWith(root + sep)) return null
  if (existsSync(file) && statSync(file).isDirectory()) {
    // GitHub Pages redirects /x to /x/; the site only links with the slash.
    if (!pathname.endsWith('/')) return { redirect: `${pathname}/` }
    file = join(file, 'index.html')
  }
  return existsSync(file) ? { file } : null
}

export function serve(port = 0) {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://local')
    const found = fileFor(pathname)
    if (found?.redirect) {
      res.writeHead(301, { location: found.redirect })
      return res.end()
    }
    const file = found?.file ?? join(root, '404.html')
    const status = found ? 200 : 404
    res.writeHead(status, {
      'content-type': types[extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    })
    createReadStream(file).pipe(res)
  })
  return new Promise((done) => {
    server.listen(port, '127.0.0.1', () => {
      const { port: actual } = server.address()
      done({ server, origin: `http://127.0.0.1:${actual}`, url: `http://127.0.0.1:${actual}${base}` })
    })
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.argv[2] || 4321))
  console.log(`Servindo dist/ em ${url}`)
}
