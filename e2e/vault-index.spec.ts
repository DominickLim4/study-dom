import { call, expect, openHarness, test } from './harness/fixtures'
import { harnessBase } from './harness/harness-api'

// The vault index worker as built for production (relative URLs), served under a subpath.

test.describe('vault index worker', () => {
  test('loads from the built files under a subpath and indexes the vault', async ({
    storageContext,
    namespace,
  }) => {
    const page = await openHarness(storageContext, namespace)
    const workers: string[] = []
    const failed: string[] = []
    page.on('worker', (worker) => workers.push(worker.url()))
    page.on('response', (response) => {
      if (response.status() >= 400) failed.push(`${String(response.status())} ${response.url()}`)
    })
    page.on('requestfailed', (request) => failed.push(`failed ${request.url()}`))
    await call(page, 'create')
    await call(page, 'write', 'notes/Grafos.md', '# Grafos\n\nBusca em largura e [[Árvores]].\n')
    await call(page, 'write', 'notes/Árvores.md', 'Ver [[Grafos]]. Revisão espaçada.\n')

    expect(await call(page, 'indexStart')).toEqual({ ok: true })
    await expect.poll(() => call(page, 'indexStatus')).toMatchObject({ phase: 'ready', total: 2 })

    expect(workers).toHaveLength(1)
    expect(new URL(workers[0] ?? '').pathname).toMatch(
      new RegExp(`^${harnessBase}assets/index\\.worker-[\\w-]+\\.js$`, 'u'),
    )
    expect(failed).toEqual([])
    expect(await call(page, 'indexQuery', 'search', 'revisao')).toMatchObject({
      ok: true,
      value: [{ path: 'notes/Árvores.md' }],
    })
  })

  test("another tab's write reaches this tab's index", async ({ storageContext, namespace }) => {
    const tabA = await openHarness(storageContext, namespace)
    const tabB = await openHarness(storageContext, namespace)
    await call(tabA, 'create')
    await call(tabA, 'write', 'notes/Grafos.md', '# Grafos\n')
    await call(tabA, 'indexStart')
    await expect.poll(() => call(tabA, 'indexStatus')).toMatchObject({ phase: 'ready' })

    await call(tabB, 'open')
    await call(tabB, 'write', 'notes/Filas.md', 'Filas usam [[Grafos]].\n')

    await expect.poll(() => call(tabA, 'indexChanges')).toContain('notes/Filas.md')
    expect(await call(tabA, 'indexQuery', 'backlinks', 'notes/Grafos.md')).toMatchObject({
      ok: true,
      value: [{ from: 'notes/Filas.md', context: 'Filas usam Grafos.' }],
    })
  })
})
