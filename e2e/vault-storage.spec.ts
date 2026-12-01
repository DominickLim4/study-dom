import {
  call,
  expect,
  harnessURL,
  openHarness,
  profilePath,
  reloadHarness,
  test,
} from './harness/fixtures'

// The real browser adapter and vault modules, driven through the storage harness page.

test.describe('vault kept in the browser', () => {
  test('survives a reload and closing the browser', async ({
    storageContext,
    namespace,
    playwright,
    browserName,
  }, testInfo) => {
    const page = await openHarness(storageContext, namespace)
    expect(await call(page, 'open')).toEqual({ ok: true, status: 'empty' })
    const created = await call(page, 'create')
    if (!created.ok) throw new Error(created.message)
    await call(page, 'write', 'notes/grafos.md', '# Grafos\n')

    await reloadHarness(page)
    expect(await call(page, 'open')).toEqual({ ok: true, status: 'ok', vaultId: created.vaultId })

    await storageContext.close()
    const reopened = await playwright[browserName].launchPersistentContext(profilePath(testInfo))
    const again = await openHarness(reopened, namespace)
    expect(await call(again, 'open')).toEqual({ ok: true, status: 'ok', vaultId: created.vaultId })
    expect(await call(again, 'read', 'notes/grafos.md')).toMatchObject({
      ok: true,
      text: '# Grafos\n',
    })
    await reopened.close()
  })

  test('a tab never overwrites a change from another tab it has not seen (F2)', async ({
    storageContext,
    namespace,
  }) => {
    const tabA = await openHarness(storageContext, namespace)
    const tabB = await openHarness(storageContext, namespace)
    await call(tabA, 'create')
    await call(tabA, 'write', 'nota.md', 'versão 1')
    await call(tabA, 'startWatching')
    const read = await call(tabA, 'read', 'nota.md')
    if (!read.ok) throw new Error(read.message)

    await call(tabB, 'open')
    // Same size as the version tab A read, written right away: only the stat tells them apart.
    expect(await call(tabB, 'write', 'nota.md', 'versão 2')).toMatchObject({ ok: true })

    expect(await call(tabA, 'write', 'nota.md', 'edição antiga', read.stat)).toMatchObject({
      ok: false,
      code: 'changed',
    })
    expect(await call(tabB, 'read', 'nota.md')).toMatchObject({ ok: true, text: 'versão 2' })
    await expect.poll(() => call(tabA, 'changes')).toContainEqual(['nota.md'])
  })

  test('a tab reading a note while another tab rewrites it gets only whole versions', async ({
    storageContext,
    namespace,
  }) => {
    const writer = await openHarness(storageContext, namespace)
    const reader = await openHarness(storageContext, namespace)
    await call(writer, 'create')
    await call(reader, 'open')
    const path = 'notes/busy.md'
    // Each version is one letter repeated: sizes that change, and rewrites that keep the size.
    const lengths = [1_000, 300_000, 2_000_000, 2_000_000, 80, 700_000, 700_000]
    const stopKey = `${namespace}:stop-reading`
    const write = (letter: string, length: number) =>
      writer.evaluate(
        ([target, text, times]) => {
          const harness = window.studyDomHarness
          if (harness === undefined) throw new Error('the storage harness did not load')
          return harness.write(target, text.repeat(times))
        },
        [path, letter, length] as const,
      )
    const versions: { first: string; length: number; stat: unknown }[] = []
    const record = async (letter: string, length: number) => {
      const written = await write(letter, length)
      if (!written.ok) throw new Error(written.message)
      versions.push({ first: letter, length, stat: written.stat })
    }
    await record('A', lengths[0] ?? 1)

    const reading = reader.evaluate(
      async ([target, key]) => {
        const harness = window.studyDomHarness
        if (harness === undefined) throw new Error('the storage harness did not load')
        const seen: { first: string; length: number; uniform: boolean; stat: unknown }[] = []
        const failures: string[] = []
        while (localStorage.getItem(key) === null) {
          const read = await harness.read(target)
          if (!read.ok) {
            failures.push(read.code ?? read.message)
            continue
          }
          const first = read.text.charAt(0)
          const uniform = read.text === first.repeat(read.text.length)
          seen.push({ first, length: read.text.length, uniform, stat: read.stat })
        }
        return { seen, failures }
      },
      [path, stopKey] as const,
    )
    for (const [index, length] of lengths.slice(1).entries()) {
      await record('BCDEFGH'.charAt(index), length)
    }
    await writer.evaluate((key) => {
      localStorage.setItem(key, 'stop')
    }, stopKey)
    const { seen, failures } = await reading

    expect(failures).toEqual([])
    expect(seen.length).toBeGreaterThan(0)
    const torn = seen.filter(
      (read) =>
        !read.uniform ||
        !versions.some(
          (version) =>
            version.first === read.first &&
            version.length === read.length &&
            JSON.stringify(version.stat) === JSON.stringify(read.stat),
        ),
    )
    expect(torn).toEqual([])
  })
})

test.describe('importing over an existing vault', () => {
  test('a refused archive leaves the previous vault intact (F3)', async ({
    storageContext,
    namespace,
  }) => {
    const page = await openHarness(storageContext, namespace)
    const created = await call(page, 'create')
    if (!created.ok) throw new Error(created.message)
    await call(page, 'write', 'notes/minha-nota.md', 'conteúdo que não pode sumir\n')
    const before = await call(page, 'files')

    const refusals = {
      'not-a-zip': 'not-a-zip',
      'zip-slip': 'unsafe-path',
      'no-vault': 'no-vault',
      'newer-schema': 'newer-schema',
    } as const
    for (const [kind, problem] of Object.entries(refusals)) {
      const archive = await call(page, 'sampleArchive', kind as keyof typeof refusals)
      expect(await call(page, 'replaceWith', archive), kind).toMatchObject({ ok: false, problem })
    }

    await reloadHarness(page)
    expect(await call(page, 'open')).toEqual({ ok: true, status: 'ok', vaultId: created.vaultId })
    expect(await call(page, 'files')).toEqual(before)
  })

  test('a valid archive replaces the vault, and the other tab stops writing to the old one', async ({
    storageContext,
    namespace,
  }) => {
    const tabA = await openHarness(storageContext, namespace)
    const tabB = await openHarness(storageContext, namespace)
    await call(tabA, 'create')
    await call(tabA, 'write', 'notes/antes.md', 'antes')
    const exported = await call(tabA, 'exportZip')
    if (!exported.ok) throw new Error(exported.message)
    const snapshot = await call(tabA, 'files')
    await call(tabA, 'write', 'notes/depois.md', 'depois')
    await call(tabB, 'open')
    await call(tabB, 'startWatching')

    expect(await call(tabA, 'replaceWith', exported.base64)).toMatchObject({ ok: true })

    expect(await call(tabA, 'files')).toEqual(snapshot)
    await expect.poll(() => call(tabB, 'changes')).toContainEqual([''])
    expect(await call(tabB, 'write', 'notes/tarde.md', 'tarde demais')).toMatchObject({
      ok: false,
      code: 'unavailable',
    })
    await call(tabB, 'open')
    expect(await call(tabB, 'files')).toEqual(snapshot)
  })

  test('an edit made in another tab during the import is kept, not replaced', async ({
    storageContext,
    namespace,
  }) => {
    const tabA = await openHarness(storageContext, namespace)
    const tabB = await openHarness(storageContext, namespace)
    const created = await call(tabA, 'create')
    if (!created.ok) throw new Error(created.message)
    const exported = await call(tabA, 'exportZip')
    if (!exported.ok) throw new Error(exported.message)
    await call(tabB, 'open')

    expect(await call(tabA, 'stageImport', exported.base64)).toMatchObject({ ok: true })
    await call(tabB, 'write', 'notes/feita-durante.md', 'escrita enquanto a outra aba importava')
    expect(await call(tabA, 'commitStaged')).toMatchObject({ ok: false, code: 'changed' })

    await call(tabA, 'open')
    expect(await call(tabA, 'read', 'notes/feita-durante.md')).toMatchObject({
      ok: true,
      text: 'escrita enquanto a outra aba importava',
    })
  })

  test('running out of space during an import keeps the vault (F4)', async ({
    storageContext,
    namespace,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'only Chromium lets a test lower the storage quota')
    const page = await openHarness(storageContext, namespace)
    const created = await call(page, 'create')
    if (!created.ok) throw new Error(created.message)
    await call(page, 'write', 'notes/minha-nota.md', 'conteúdo que não pode sumir\n')
    const before = await call(page, 'files')
    const archive = await call(page, 'sampleArchive', 'large')
    const cdp = await storageContext.newCDPSession(page)
    const origin = new URL(harnessURL).origin
    const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0)
    await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: usage + 256 * 1024 })

    expect(await call(page, 'replaceWith', archive)).toMatchObject({ ok: false, code: 'quota' })

    await cdp.send('Storage.overrideQuotaForOrigin', { origin })
    await reloadHarness(page)
    expect(await call(page, 'open')).toEqual({ ok: true, status: 'ok', vaultId: created.vaultId })
    expect(await call(page, 'files')).toEqual(before)
  })
})

test('a browser context without file storage reports the vault as unavailable (F4)', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'webkit', 'only WebKit refuses storage to ephemeral contexts')
  await page.goto(`${harnessURL}?namespace=e2e-ephemeral`)
  await page.locator('body[data-harness="ready"]').waitFor({ state: 'attached' })

  expect(await call(page, 'open')).toMatchObject({ ok: false, code: 'unavailable' })
})
