import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError, rejectionOf } from '@/platform/testing/vaultfs-contract'
import {
  VaultFsError,
  type Platform,
  type StagedVault,
  type VaultFS,
  type VaultPath,
  type WriteOptions,
} from '@/platform/types'
import {
  ARCHIVE_LIMITS,
  ArchiveError,
  exportFileName,
  exportVault,
  importVault,
  inspectArchive,
  replaceVault,
  type ArchiveLimits,
  type ArchiveProblem,
} from './archive'
import { buildZip, deflatedZeros, type RawEntry } from './testing/raw-zip'
import { createVault, openVault } from './vault'
import { crc32 } from './zip'

const now = new Date('2026-12-01T22:10:03.120Z')
const vaultJson = JSON.stringify({
  schemaVersion: 1,
  vaultId: '01JE5Z1AXRQ2N4V6B8D0F2H4K6',
  createdAt: '2026-12-01T22:10:03.120Z',
})
const vaultEntry: RawEntry = { name: '.studydom/vault.json', data: strToU8(vaultJson) }

async function sampleVault(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await createVault(fs, now)
  await fs.write('notes/algoritmos/grafos.md', '# Grafos\n\nBusca em largura.\n')
  await fs.write('notes/Árvore de decisão.md', '\uFEFFacentuação e ação\n')
  await fs.write(
    'attachments/diagrama.bin',
    Uint8Array.from({ length: 2048 }, (_, i) => (i * 31) % 256),
  )
  await fs.write('daily/2026-12-01.md', '')
  await fs.write('.studydom/settings.json', '{"fsrs":{}}\n')
  return fs
}

async function contents(fs: VaultFS): Promise<Record<VaultPath, string>> {
  const result: Record<VaultPath, string> = {}
  for (const entry of await fs.list('', { recursive: true })) {
    result[entry.path] =
      entry.kind === 'dir' ? '<dir>' : Array.from((await fs.readBytes(entry.path)).bytes).join(',')
  }
  return result
}

async function expectRefused(zip: Uint8Array, problem: ArchiveProblem, limits?: ArchiveLimits) {
  expect(await inspectArchive(zip, limits)).toEqual({ ok: false, problem })

  const target = createMemoryVaultFS()
  const error = await rejectionOf(importVault(target, zip, limits))
  expect(error).toBeInstanceOf(ArchiveError)
  expect((error as ArchiveError).problem).toBe(problem)
  expect(await target.list('', { recursive: true })).toEqual([])
}

describe('export and import', () => {
  it('round-trips every path and byte, including the metadata folder', async () => {
    const source = await sampleVault()

    const zip = await exportVault(source)
    const target = createMemoryVaultFS()
    const info = await importVault(target, zip)

    expect(await contents(target)).toEqual(await contents(source))
    expect(Object.keys(await contents(target))).toContain('.studydom/vault.json')
    const opened = await openVault(target)
    expect(opened).toMatchObject({ status: 'ok', vault: { info } })
  })

  it('describes a valid archive before importing it', async () => {
    const source = await sampleVault()
    const zip = await exportVault(source)
    const files = (await source.list('', { recursive: true })).filter(
      (entry) => entry.kind === 'file',
    )

    const report = await inspectArchive(zip)

    const opened = await openVault(source)
    if (opened.status !== 'ok') throw new Error('sample vault must open')
    expect(report).toEqual({
      ok: true,
      info: opened.vault.info,
      fileCount: files.length,
      totalBytes: files.reduce((total, file) => total + file.size, 0),
    })
  })

  it('writes vault.json last, so an interrupted import never looks like a complete vault', async () => {
    const zip = await exportVault(await sampleVault())
    const target = createMemoryVaultFS()
    const order: VaultPath[] = []
    target.watch((paths) => order.push(...paths))

    await importVault(target, zip)

    await expect.poll(() => order.length).toBe(6)
    expect(order.at(-1)).toBe('.studydom/vault.json')
  })

  it('imports archives made by other ZIP tools', async () => {
    const zip = zipSync({
      '.studydom': { 'vault.json': strToU8(vaultJson) },
      notes: { 'a.md': strToU8('a') },
    })
    const target = createMemoryVaultFS()

    await importVault(target, zip)

    expect((await target.readText('notes/a.md')).text).toBe('a')
  })

  it('leaves out the files a system added to the folder before it was zipped', async () => {
    // A vault folder compressed in the Finder or the Explorer carries them along.
    const zip = zipSync({
      '.studydom': { 'vault.json': strToU8(vaultJson) },
      notes: { 'a.md': strToU8('a'), '.DS_Store': strToU8('x'), '._a.md': strToU8('x') },
      'Thumbs.db': strToU8('x'),
    })
    const target = createMemoryVaultFS()

    await importVault(target, zip)

    expect(Object.keys(await contents(target)).sort()).toEqual([
      '.studydom',
      '.studydom/vault.json',
      'notes',
      'notes/a.md',
    ])
  })

  it('refuses to import into a folder that is not empty', async () => {
    const zip = await exportVault(await sampleVault())
    const target = createMemoryVaultFS()
    await target.write('mine.md', 'keep me')

    await expectVaultFsError(importVault(target, zip), 'exists')
    expect(await contents(target)).toEqual({ 'mine.md': Array.from(strToU8('keep me')).join(',') })
  })

  it('names the export after the local date', () => {
    expect(exportFileName(new Date(2026, 11, 1, 12, 30))).toBe('study-dom-export-2026-12-01.zip')
    expect(exportFileName(new Date(2027, 0, 9, 0, 5))).toBe('study-dom-export-2027-01-09.zip')
  })
})

describe('refused archives leave the target empty', () => {
  it.each([
    ['random bytes', Uint8Array.from({ length: 512 }, (_, i) => (i * 97) % 251)],
    ['nothing at all', new Uint8Array(0)],
    ['a text file', strToU8('# Not an archive\n')],
  ])('%s is not-a-zip', async (_label, bytes) => {
    await expectRefused(bytes, 'not-a-zip')
  })

  it('a truncated export is not-a-zip', async () => {
    const zip = await exportVault(await sampleVault())

    await expectRefused(zip.subarray(0, zip.length - 30), 'not-a-zip')
    await expectRefused(zip.subarray(0, Math.floor(zip.length / 2)), 'not-a-zip')
  })

  it('an export with a corrupted byte is not-a-zip', async () => {
    const zip = await exportVault(await sampleVault())
    const corrupted = zip.slice()
    // The first entry's data starts right after its 30-byte header and name.
    const nameLength = new DataView(corrupted.buffer).getUint16(26, true)
    const dataStart = 30 + nameLength
    corrupted[dataStart + 1] = (corrupted[dataStart + 1] ?? 0) ^ 0x55

    await expectRefused(corrupted, 'not-a-zip')
  })

  it.each<[string, RawEntry[]]>([
    ['an archive without vault.json', [{ name: 'notes/a.md', data: strToU8('a') }]],
    ['an empty archive', []],
    [
      'a vault inside a wrapper folder',
      [{ ...vaultEntry, name: 'meu-vault/.studydom/vault.json' }],
    ],
    ['a vault.json that is not JSON', [{ ...vaultEntry, data: strToU8('{ nope') }]],
    ['a vault.json without an id', [{ ...vaultEntry, data: strToU8('{"schemaVersion":1}') }]],
    ['a vault.json that is not UTF-8', [{ ...vaultEntry, data: Uint8Array.of(0x7b, 0xff, 0x7d) }]],
    ['a vault.json folder', [{ name: '.studydom/vault.json/', method: 0 }]],
    [
      'an oversized vault.json',
      [{ ...vaultEntry, data: strToU8(vaultJson + ' '.repeat(70 * 1024)) }],
    ],
  ])('%s is no-vault', async (_label, entries) => {
    await expectRefused(buildZip(entries), 'no-vault')
  })

  it('a newer schema is newer-schema', async () => {
    const newer = { ...vaultEntry, data: strToU8('{"schemaVersion":2,"vaultId":"x"}') }

    await expectRefused(
      buildZip([newer, { name: 'notes/a.md', data: strToU8('a') }]),
      'newer-schema',
    )
  })

  it.each([
    '../fora-do-vault.md',
    'notes/../../fora.md',
    '/etc/passwd',
    'C:/Windows/system.ini',
    'notes\\a.md',
    'AUX.md',
    'nota.md.',
    'x.md.crswap',
  ])('an entry named %j is unsafe-path', async (name) => {
    await expectRefused(buildZip([vaultEntry, { name, data: strToU8('x') }]), 'unsafe-path')
  })

  it.each<[string, RawEntry[]]>([
    ['names that differ only by case', [{ name: 'Nota.md' }, { name: 'nota.md' }]],
    [
      'names that differ only by Unicode form',
      [{ name: '\u00c1rvore.md' }, { name: 'A\u0301rvore.md' }],
    ],
    [
      'a duplicated entry',
      [
        { name: 'a.md', data: strToU8('1') },
        { name: 'a.md', data: strToU8('2') },
      ],
    ],
    [
      'a symbolic link',
      [{ name: 'link', data: strToU8('/etc'), externalAttributes: (0o120777 << 16) >>> 0 }],
    ],
  ])('%s is unsafe-path', async (_label, entries) => {
    await expectRefused(buildZip([vaultEntry, ...entries]), 'unsafe-path')
  })

  it('more entries than the limit is too-large', async () => {
    const limits = { maxFiles: 3, maxTotalBytes: 1_000_000 }
    const entries = [vaultEntry, { name: 'a.md' }, { name: 'b.md' }, { name: 'c.md' }]

    await expectRefused(buildZip(entries), 'too-large', limits)
    expect(await inspectArchive(buildZip(entries.slice(0, 3)), limits)).toMatchObject({ ok: true })
  })

  it('more real bytes than the limit is too-large', async () => {
    const limits = { maxFiles: 10, maxTotalBytes: 5000 }
    const entries = [vaultEntry, { name: 'big.bin', data: new Uint8Array(5000) }]

    await expectRefused(buildZip(entries), 'too-large', limits)
  })

  it('a header that understates the real size is too-large when the real size is over the limit', async () => {
    const limits = { maxFiles: 10, maxTotalBytes: 100_000 }
    const lying = {
      name: 'bomb.bin',
      stored: deflatedZeros(200_000),
      declaredSize: 16,
      crc: crc32(new Uint8Array(16)),
    }

    await expectRefused(buildZip([vaultEntry, lying]), 'too-large', limits)
  })

  it('a vault.json that understates its real size is refused like any other entry', async () => {
    const lyingInfo = {
      name: '.studydom/vault.json',
      stored: deflatedZeros(200_000),
      declaredSize: 16,
      crc: crc32(new Uint8Array(16)),
    }

    await expectRefused(buildZip([lyingInfo]), 'too-large', {
      maxFiles: 10,
      maxTotalBytes: 100_000,
    })
    await expectRefused(buildZip([lyingInfo]), 'not-a-zip', {
      maxFiles: 10,
      maxTotalBytes: 300_000,
    })
  })

  // The costliest test of the suite, by necessity: refusing the bomb by its real size under the
  // real limit means inflating 1 GiB, once for inspectArchive and once for importVault. Measured
  // on the development Mac (processor time per pass): 2.3 s, or 7 s with coverage instrumentation;
  // the checksum is no longer computed past an entry's declared size, which halved it. A runner
  // 3 to 4 times slower needs about 60 s with coverage, hence the generous timeout.
  it('the default limits stop a decompression bomb by its real size', async () => {
    const bomb = {
      name: 'bomb.bin',
      stored: deflatedZeros(ARCHIVE_LIMITS.maxTotalBytes + 1),
      declaredSize: 1,
      crc: crc32(new Uint8Array(1)),
    }
    const zip = buildZip([vaultEntry, bomb])
    expect(zip.length).toBeLessThan(10 * 1024 * 1024)

    await expectRefused(zip, 'too-large')
  }, 180_000)

  it('the default limits refuse more entries than allowed', async () => {
    const entries: RawEntry[] = [vaultEntry]
    for (let i = 0; i < ARCHIVE_LIMITS.maxFiles; i++) {
      entries.push({ name: `notes/${String(i)}.md`, method: 0 })
    }

    await expectRefused(buildZip(entries), 'too-large')
  }, 60_000)

  it('uses limits that fit a personal vault', () => {
    expect(ARCHIVE_LIMITS.maxFiles).toBeGreaterThanOrEqual(10_000)
    expect(ARCHIVE_LIMITS.maxTotalBytes).toBeGreaterThanOrEqual(512 * 1024 * 1024)
  })
})

/** A VaultFS that fails with `code` on the given write, counting from 1. */
function failingOnWrite(inner: VaultFS, failOn: number, code: VaultFsError['code']): VaultFS {
  let writes = 0
  return {
    list: (dir, opts) => inner.list(dir, opts),
    stat: (path) => inner.stat(path),
    readText: (path) => inner.readText(path),
    readBytes: (path) => inner.readBytes(path),
    write: (path: VaultPath, data: string | Uint8Array, opts?: WriteOptions) => {
      writes += 1
      if (writes === failOn) return Promise.reject(new VaultFsError(code, path))
      return inner.write(path, data, opts)
    },
    rename: (from, to) => inner.rename(from, to),
    remove: (path) => inner.remove(path),
    watch: (onChange) => inner.watch(onChange),
  }
}

describe('storage failures during import', () => {
  it('removes what it wrote when storage fails halfway', async () => {
    const zip = await exportVault(await sampleVault())
    const target = createMemoryVaultFS()

    await expectVaultFsError(importVault(failingOnWrite(target, 4, 'quota'), zip), 'quota')

    expect(await target.list('')).toEqual([])
  })

  it('removes only what it wrote, keeping files another program put there meanwhile', async () => {
    const zip = await exportVault(await sampleVault())
    const target = createMemoryVaultFS()
    let writes = 0
    const failing: VaultFS = {
      ...target,
      list: (dir, opts) => target.list(dir, opts),
      stat: (path) => target.stat(path),
      readText: (path) => target.readText(path),
      readBytes: (path) => target.readBytes(path),
      rename: (from, to) => target.rename(from, to),
      remove: (path) => target.remove(path),
      watch: (onChange) => target.watch(onChange),
      async write(path, data, opts) {
        writes += 1
        // A sync service drops its own files into the folder while the copy is restored.
        if (writes === 2) {
          await target.write('notes/de-outro-programa.md', 'not the app')
          await target.write('fotos/ferias.jpg', 'not the app')
        }
        if (writes === 4) throw new VaultFsError('quota', path)
        return target.write(path, data, opts)
      },
    }

    await expectVaultFsError(importVault(failing, zip), 'quota')

    expect((await target.list('', { recursive: true })).map((entry) => entry.path)).toEqual([
      'fotos',
      'fotos/ferias.jpg',
      'notes',
      'notes/de-outro-programa.md',
    ])
  })
})

/** Wraps a platform so the staged vault's fs can be replaced. */
function withStagedFs(platform: Platform, wrap: (fs: VaultFS) => VaultFS): Platform {
  return {
    ...platform,
    stageVault: async (): Promise<StagedVault> => {
      const staged = await platform.stageVault()
      return { ...staged, fs: wrap(staged.fs) }
    },
  }
}

describe('replaceVault', () => {
  async function platformWithVault(): Promise<{
    platform: Platform
    before: Record<VaultPath, string>
  }> {
    const platform = createMemoryPlatform()
    const active = await platform.restoreVault()
    if (active === null) throw new Error('memory platform always has a vault')
    await createVault(active, now)
    await active.write('notes/minha-nota.md', 'conteúdo que não pode sumir\n')
    return { platform, before: await contents(active) }
  }

  async function activeContents(platform: Platform) {
    const active = await platform.restoreVault()
    if (active === null) throw new Error('memory platform always has a vault')
    return contents(active)
  }

  it('replaces the active vault with a valid archive', async () => {
    const { platform } = await platformWithVault()
    const source = await sampleVault()
    const zip = await exportVault(source)

    const vault = await replaceVault(platform, zip)

    expect(await activeContents(platform)).toEqual(await contents(source))
    expect(await contents(vault.fs)).toEqual(await contents(source))
  })

  it.each([
    ['not a zip', strToU8('nope')],
    ['zip slip', buildZip([vaultEntry, { name: '../evil.md', data: strToU8('x') }])],
    ['no vault', buildZip([{ name: 'a.md', data: strToU8('a') }])],
    ['newer schema', buildZip([{ ...vaultEntry, data: strToU8('{"schemaVersion":9}') }])],
  ])('keeps the previous vault intact when the archive is refused (%s)', async (_label, zip) => {
    const { platform, before } = await platformWithVault()

    expect(await rejectionOf(replaceVault(platform, zip))).toBeInstanceOf(ArchiveError)

    expect(await activeContents(platform)).toEqual(before)
  })

  it('keeps the previous vault intact when storage fails during the import', async () => {
    const { platform, before } = await platformWithVault()
    const failing = withStagedFs(platform, (fs) => failingOnWrite(fs, 3, 'quota'))
    const zip = await exportVault(await sampleVault())

    await expectVaultFsError(replaceVault(failing, zip), 'quota')

    expect(await activeContents(platform)).toEqual(before)
  })

  it('keeps an edit made elsewhere during the import instead of replacing it', async () => {
    const { platform } = await platformWithVault()
    const otherTab = await platform.restoreVault()
    if (otherTab === null) throw new Error('memory platform always has a vault')
    let edited = false
    const racing = withStagedFs(platform, (fs) => ({
      ...wrapAll(fs),
      write: async (path, data, opts) => {
        if (!edited) {
          edited = true
          await otherTab.write('notes/minha-nota.md', 'editada durante a importação\n')
        }
        return fs.write(path, data, opts)
      },
    }))
    const zip = await exportVault(await sampleVault())

    await expectVaultFsError(replaceVault(racing, zip), 'changed')

    expect((await (await activeContentsFs(platform)).readText('notes/minha-nota.md')).text).toBe(
      'editada durante a importação\n',
    )
  })
})

function wrapAll(fs: VaultFS): VaultFS {
  return {
    list: (dir, opts) => fs.list(dir, opts),
    stat: (path) => fs.stat(path),
    readText: (path) => fs.readText(path),
    readBytes: (path) => fs.readBytes(path),
    write: (path, data, opts) => fs.write(path, data, opts),
    rename: (from, to) => fs.rename(from, to),
    remove: (path) => fs.remove(path),
    watch: (onChange) => fs.watch(onChange),
  }
}

async function activeContentsFs(platform: Platform): Promise<VaultFS> {
  const active = await platform.restoreVault()
  if (active === null) throw new Error('memory platform always has a vault')
  return active
}
