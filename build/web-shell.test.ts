import { describe, expect, it } from 'vitest'
import { sha256 } from './page-policy.ts'
import { runnerHostDocument, webPage } from './web-shell.ts'

const SOURCE = [
  '<!doctype html>',
  '<html lang="pt-BR">',
  '  <head>',
  '    <meta charset="UTF-8" />',
  '    <link rel="manifest" href="./manifest.webmanifest" />',
  '    <script type="module" crossorigin src="./assets/index-AbC.js"></script>',
  '  </head>',
  '  <body><div id="root"></div></body>',
  '</html>',
].join('\n')

function policyOf(html: string): Map<string, string[]> {
  const content = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/u.exec(html)?.[1]
  if (content === undefined) throw new Error('no policy')
  return new Map(
    content.split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(/\s+/u)
      return [name, values]
    }),
  )
}

describe("the web build's page", () => {
  it('carries the policy right after the charset, before every script', () => {
    const html = webPage(SOURCE)
    const charset = html.indexOf('<meta charset')
    const policy = html.indexOf('http-equiv="Content-Security-Policy"')
    expect(charset).toBeGreaterThan(-1)
    expect(policy).toBeGreaterThan(charset)
    expect(policy).toBeLessThan(html.indexOf('<script'))
    expect(html.match(/Content-Security-Policy/gu)).toHaveLength(1)
  })

  it('keeps the web manifest, which the installed app needs', () => {
    expect(webPage(SOURCE)).toContain('<link rel="manifest"')
  })

  it('tells Zod not to use eval, and allows that one inline script by its hash', () => {
    const html = webPage(SOURCE)
    const inline = /<script>([^<]*)<\/script>/u.exec(html)?.[1]
    expect(inline).toContain('jitless: true')
    const scriptSrc = policyOf(html).get('script-src') ?? []
    expect(scriptSrc).toContain(`'${sha256(inline ?? '')}'`)
    expect(scriptSrc).not.toContain("'unsafe-inline'")
    expect(scriptSrc).not.toContain("'unsafe-eval'")
  })

  it('refuses a page without a charset rather than write the policy after a script', () => {
    expect(() => webPage(SOURCE.replace('<meta charset="UTF-8" />', ''))).toThrow(/charset/u)
  })
})

describe("the code runner's host document", () => {
  const script = 'console.log("frame")'

  it('has no script of its own', () => {
    expect(runnerHostDocument(script)).not.toMatch(/<script/iu)
  })

  it("carries the runner's policy, allowing the frame's script by its hash and no network", () => {
    const policy = policyOf(runnerHostDocument(script))
    expect(policy.get('default-src')).toEqual(["'none'"])
    expect(policy.get('script-src')).toEqual([
      `'${sha256(script)}'`,
      'blob:',
      "'unsafe-eval'",
      "'wasm-unsafe-eval'",
    ])
    expect(policy.get('worker-src')).toEqual(['blob:'])
    expect(policy.has('connect-src')).toBe(false)
  })
})
