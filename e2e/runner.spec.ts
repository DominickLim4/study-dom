import { call, expect, openHarness, test } from './harness/fixtures'
import { harnessBase } from './harness/harness-api'

// The code runner as built for production: its sandbox scripts bundled, Pyodide's files served by
// the build itself under a subpath, and nothing fetched from anywhere else.

test.describe('code runner', () => {
  test('runs JavaScript, TypeScript and Python from the built files under a subpath', async ({
    storageContext,
    namespace,
  }) => {
    test.setTimeout(120_000)
    const page = await openHarness(storageContext, namespace)
    const requests: string[] = []
    const failed: string[] = []
    page.on('request', (request) => requests.push(request.url()))
    page.on('response', (response) => {
      if (response.status() >= 400) failed.push(`${String(response.status())} ${response.url()}`)
    })
    page.on('requestfailed', (request) => failed.push(`failed ${request.url()}`))

    const cases = [
      { id: 'a', args: [2, 3], expected: 5 },
      { id: 'b', args: [2, 2], expected: 5 },
    ]
    const solutions = {
      js: 'function add(a, b) {\n  return a + b\n}\n',
      ts: 'function add(a: number, b: number): number {\n  return a + b\n}\n',
      py: 'def add(a, b):\n    return a + b\n',
    } as const
    for (const [lang, code] of Object.entries(solutions)) {
      const result = await call(page, 'runCode', {
        lang: lang as keyof typeof solutions,
        code,
        entry: 'add',
        cases,
      })
      expect(result, lang).toMatchObject({ outcome: 'completed', passed: 1, total: 2 })
    }

    expect(failed).toEqual([])
    // Network requests all go to the app's own server; the sandbox only loads blob: URLs it made.
    const origin = new URL(page.url()).origin
    const network = requests.filter((url) => /^(https?|wss?):/u.test(url))
    expect(network.filter((url) => !url.startsWith(`${origin}/`))).toEqual([])
    const paths = network.map((url) => new URL(url).pathname)
    expect(paths).toContainEqual(
      expect.stringMatching(new RegExp(`^${harnessBase}assets/pyodide\\.asm-[\\w-]+\\.wasm$`, 'u')),
    )
    expect(paths).toContainEqual(
      expect.stringMatching(new RegExp(`^${harnessBase}assets/python_stdlib-[\\w-]+\\.zip$`, 'u')),
    )
  })
})
