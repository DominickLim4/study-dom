import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { desktopContentPolicy } from '../src/platform/tauri/content-policy.ts'
import { bundleSandboxScript, runnerFrameEntry } from './sandbox-scripts.ts'

// The build for the computer (`vite --mode desktop`, run by the desktop shell): served from the
// shell's own origin at '/', into dist-desktop/, without the service worker and the web manifest,
// with a content policy written into the page.

export const DESKTOP_MODE = 'desktop'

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
    transformIndexHtml: {
      order: 'post',
      async handler(html, context) {
        const port = context.server?.config.server.port
        const policy = desktopContentPolicy({
          scripts: [sha256(await frame()), ...inlineScripts(html).map(sha256)],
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
    // The frame's text in the bundle must be exactly the one hashed, or the runner cannot start.
    async generateBundle(_options, bundle) {
      const expected = JSON.stringify(await frame())
      const found = Object.values(bundle).some(
        (item) => item.type === 'chunk' && item.code.includes(expected),
      )
      if (!found) this.error('the runner frame script in the bundle differs from the one hashed')
    },
  }
}
