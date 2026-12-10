import { createHash } from 'node:crypto'

// What the web build (web-shell.ts) and the desktop build (desktop-shell.ts) do alike to put a
// content policy into the app's page: hash its inline scripts and write the policy as a <meta>
// element before every script.

export const sha256 = (text: string): string =>
  `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`

/** The text of each inline script of the page (scripts with a src have no text to hash). */
export function inlineScripts(html: string): string[] {
  const scripts: string[] = []
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu)) {
    const [, attributes = '', text = ''] = match
    if (!/\bsrc\s*=/iu.test(attributes) && text.trim() !== '') scripts.push(text)
  }
  return scripts
}

/**
 * Before any module: Zod is told the policy allows no eval, so it never tries (a try the policy
 * reports as a violation, though Zod falls back without it). Zod reads this object when it loads.
 * Workers (the vault index) do not run this script and keep Zod's compiled parsers: a policy given
 * in a <meta> element does not reach them.
 */
const ZOD_WITHOUT_EVAL = 'globalThis.__zod_globalConfig = { jitless: true }'

export function withZodWithoutEval(html: string): string {
  if (!html.includes('</head>')) throw new Error('index.html must have a </head>')
  return html.replace(/<\/head>/u, `  <script>${ZOD_WITHOUT_EVAL}</script>\n  </head>`)
}

/** Writes `policy` right after the charset, which must come first, and before every script. */
export function writePolicy(html: string, policy: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`
  const charset = /<meta charset="[^"]*"\s*\/?>/iu
  if (!charset.test(html)) throw new Error('index.html must declare its charset')
  return html.replace(charset, (tag) => `${tag}\n    ${meta}`)
}
