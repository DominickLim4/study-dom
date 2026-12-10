import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { webContentPolicy } from '../src/platform/web/content-policy.ts'
import { frameContentPolicy } from '../src/runner/frame-policy.ts'
import { inlineScripts, sha256, withZodWithoutEval, writePolicy } from './page-policy.ts'
import {
  RUNNER_HOST_FILE,
  bundleSandboxScript,
  isWebBuild,
  runnerFrameEntry,
} from './sandbox-scripts.ts'

// The web app's production build: a content policy written into the page (GitHub Pages sends no
// headers of the app's choosing), and the code runner's host document. The runner's frame is built
// in place (srcdoc) and inherits the policy of the document it sits in; the page's allows neither
// eval nor scripts from blob: URLs, which the language runtimes need. So the frame is created
// inside runner-host.html, an empty document of the app's own origin, loaded like any other file
// (the service worker keeps it for offline use), whose policy is the frame's own. The development
// server and the browser tests have no page policy and build the frame in the page, as before.

const root = fileURLToPath(new URL('..', import.meta.url))

/** The app's page with its policy: Zod told not to use eval, every inline script by its hash. */
export function webPage(source: string): string {
  const html = withZodWithoutEval(source)
  return writePolicy(html, webContentPolicy({ scripts: inlineScripts(html).map(sha256) }))
}

/**
 * The runner's host document: no script of its own, and the policy of the runner's frame, which
 * allows the frame's one script by its hash (the frame's own policy also allows it by a nonce).
 */
export function runnerHostDocument(frameScript: string): string {
  const policy = frameContentPolicy(`'${sha256(frameScript)}'`)
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    '<title>Code runner</title></head><body></body></html>'
  )
}

export function webShell(): Plugin {
  /** Only the app's own page: the storage harness reuses this configuration with another root. */
  let appRoot = false
  return {
    name: 'study-dom-web-shell',
    apply: (_config, env) => isWebBuild(env),
    configResolved(config) {
      appRoot = resolve(config.root) === resolve(root)
    },
    transformIndexHtml: {
      order: 'post',
      handler: (source) => (appRoot ? webPage(source) : source),
    },
    async generateBundle() {
      // The same entry, bundled the same way, as the text the page puts into the frame (see the
      // sandbox-scripts plugin): its hash is what the host's policy allows.
      const { code } = await bundleSandboxScript(runnerFrameEntry, true)
      this.emitFile({ type: 'asset', fileName: RUNNER_HOST_FILE, source: runnerHostDocument(code) })
    },
  }
}
