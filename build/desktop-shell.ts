import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { desktopContentPolicy } from '../src/platform/tauri/content-policy.ts'
import { frameContentPolicy } from '../src/runner/frame-policy.ts'
import {
  DESKTOP_MODE,
  RUNNER_FRAME_FILE,
  bundleSandboxScript,
  runnerFrameEntry,
} from './sandbox-scripts.ts'

// The build for the computer (`vite --mode desktop`, run by the desktop shell): served from the
// shell's own origin at '/', into dist-desktop/, without the service worker and the web manifest,
// with a content policy written into the page. The code runner's frame is a file of its own
// (runner-frame.html) with its own policy, so the window's policy needs neither eval nor scripts
// from blob: URLs, which only the language runtimes in that frame use.

export { DESKTOP_MODE }

const sha256 = (text: string): string =>
  `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`

/** The text of each inline script of the page (scripts with a src have no text to hash). */
function inlineScripts(html: string): string[] {
  const scripts: string[] = []
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu)) {
    const [, attributes = '', text = ''] = match
    if (!/\bsrc\s*=/iu.test(attributes) && text.trim() !== '') scripts.push(text)
  }
  return scripts
}

/** The runner frame as a document: its policy allows its one script by hash, and no network. */
export function runnerFrameDocument(script: string): string {
  const policy = frameContentPolicy(`'${sha256(script)}'`)
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<script>${script}</script></head><body></body></html>`
  )
}

const ZOD_WITHOUT_EVAL = 'globalThis.__zod_globalConfig = { jitless: true }'

export function desktopShell(): Plugin {
  let production = false
  let frameScript: Promise<string> | null = null
  const frame = (): Promise<string> =>
    (frameScript ??= bundleSandboxScript(runnerFrameEntry, production).then(({ code }) => code))

  return {
    name: 'study-dom-desktop-shell',
    apply: (_config, env) => env.mode === DESKTOP_MODE,
    config: () => ({
      base: '/',
      build: { outDir: 'dist-desktop', emptyOutDir: true },
      // The shell's own build (src-tauri/target) is no page source, and is locked while it builds.
      server: { watch: { ignored: ['**/src-tauri/**'] } },
    }),
    configResolved(config) {
      production = config.command === 'build'
    },
    // In development the frame script changes as its files are edited: bundle it again.
    handleHotUpdate() {
      if (!production) frameScript = null
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== RUNNER_FRAME_FILE) {
          next()
          return
        }
        frame().then(
          (script) => {
            response.setHeader('Content-Type', 'text/html; charset=utf-8')
            response.end(runnerFrameDocument(script))
          },
          (error: unknown) => {
            next(error)
          },
        )
      })
    },
    transformIndexHtml: {
      order: 'post',
      handler(source, context) {
        // Before any module: Zod is told the policy allows no eval, so it never tries (a try the
        // policy reports as a violation, though Zod falls back without it). Zod reads this object
        // when it loads; the web build has no policy and keeps Zod's compiled parsers.
        const html = source.replace(
          /<\/head>/u,
          `  <script>${ZOD_WITHOUT_EVAL}</script>\n  </head>`,
        )
        const port = context.server?.config.server.port
        const policy = desktopContentPolicy({
          scripts: inlineScripts(html).map(sha256),
          ...(context.server === undefined ? {} : { devServer: `localhost:${String(port)}` }),
        })
        // Right after the charset, which must come first, and before every script of the page.
        const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`
        const charset = /<meta charset="[^"]*"\s*\/?>/iu
        if (!charset.test(html)) throw new Error('index.html must declare its charset')
        return html
          .replace(/\s*<link rel="manifest"[^>]*>/u, '')
          .replace(charset, (tag) => `${tag}\n    ${meta}`)
      },
    },
    async generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: RUNNER_FRAME_FILE.slice(1),
        source: runnerFrameDocument(await frame()),
      })
    },
  }
}
