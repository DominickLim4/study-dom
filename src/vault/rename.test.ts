import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { renameEntry } from './files'
import { extractWikiLinks } from './links'
import { expectUntouched, files, withHooks } from './testing/fs-helpers'
import { compose, seededRandom } from './testing/random'

async function vault(contents: Record<VaultPath, string | Uint8Array>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

async function text(fs: VaultFS, path: VaultPath): Promise<string> {
  return (await fs.readText(path)).text
}

describe('renameEntry: links to a renamed note (G3)', () => {
  it('rewrites name links keeping alias, heading, embed, extension and every other byte', async () => {
    const ref = [
      '# Referências',
      '',
      'Ver [[A]], [[A|apelido]], [[A#Título]], [[A#Título|x]] e ![[A]].',
      'Também [[A.md]], [[a]], [[ A ]], [[notes/A]] e [[A#^bloco]].',
      'Parecidos: [[AB]], [[A B]], [[B]], [[A-1]].',
      '',
      '```md',
      'exemplo:',
      '',
      '[[A]] em bloco de código',
      '```',
      '`[[A]]` em código, <!-- [[A]] --> em comentário, \\[[A]] escapado.',
      '',
    ].join('\n')
    const fs = await vault({
      'notes/A.md': 'nota A\n',
      'notes/AB.md': 'x',
      'notes/A B.md': 'x',
      'notes/B.md': 'x',
      'ref.md': ref,
    })

    const result = await renameEntry(fs, 'notes/A.md', 'notes/Nova.md')

    expect(await text(fs, 'ref.md')).toBe(
      [
        '# Referências',
        '',
        'Ver [[Nova]], [[Nova|apelido]], [[Nova#Título]], [[Nova#Título|x]] e ![[Nova]].',
        'Também [[Nova.md]], [[Nova]], [[ Nova ]], [[notes/Nova]] e [[Nova#^bloco]].',
        'Parecidos: [[AB]], [[A B]], [[B]], [[A-1]].',
        '',
        '```md',
        'exemplo:',
        '',
        '[[A]] em bloco de código',
        '```',
        '`[[A]]` em código, <!-- [[A]] --> em comentário, \\[[A]] escapado.',
        '',
      ].join('\n'),
    )
    expect(await text(fs, 'notes/Nova.md')).toBe('nota A\n')
    expect(await fs.stat('notes/A.md')).toBeNull()
    expect(result).toEqual({ updatedLinks: [{ path: 'ref.md', count: 10 }], skipped: [] })
  })

  it('does not touch a link to another note of the same name when the link uses a path', async () => {
    const fs = await vault({
      'pasta/A.md': 'a',
      'outra/A.md': 'a',
      'AB.md': 'x',
      'ref.md': '[[pasta/A]] [[pasta/A|x]] [[pasta/A#h]] ![[pasta/A]] [[outra/A]] [[AB]]\n',
    })

    await renameEntry(fs, 'pasta/A.md', 'pasta/Nova.md')

    expect(await text(fs, 'ref.md')).toBe(
      '[[pasta/Nova]] [[pasta/Nova|x]] [[pasta/Nova#h]] ![[pasta/Nova]] [[outra/A]] [[AB]]\n',
    )
  })

  it('keeps tables, CRLF line breaks and the frontmatter exactly as they were', async () => {
    const frontmatter = '---\r\nrelated: "[[A]]"\r\n---\r\n'
    const body = '| nota | link |\r\n| --- | --- |\r\n| a | [[A\\|apelido]] |\r\n\r\n[[A]]\r\n'
    const fs = await vault({ 'A.md': 'a', 'ref.md': frontmatter + body })

    await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await text(fs, 'ref.md')).toBe(
      `${frontmatter}| nota | link |\r\n| --- | --- |\r\n| a | [[Nova\\|apelido]] |\r\n\r\n[[Nova]]\r\n`,
    )
  })

  it('rewrites the links a note makes to itself, leaving same-note heading links alone', async () => {
    const fs = await vault({ 'A.md': '[[A#Fim]] e [[#Fim]]\n\n# Fim\n' })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await files(fs)).toEqual({ 'Nova.md': '[[Nova#Fim]] e [[#Fim]]\n\n# Fim\n' })
    expect(result.updatedLinks).toEqual([{ path: 'Nova.md', count: 1 }])
  })

  it('changes only link targets, for generated notes', async () => {
    const random = seededRandom(3)
    const fragments = [
      '[[A]]',
      '![[A|x]]',
      '[[A#h]]',
      '[[a]]',
      '[[B]]',
      '[[AB]]',
      '`',
      '\n',
      '\r\n',
      '```\n',
      '<!--',
      '-->',
      'texto ',
      '\\',
      '[[',
      ']]',
      '|',
      '[[A\\|y]]',
      '\n\n',
    ]
    for (let run = 0; run < 150; run++) {
      const body = compose(random, fragments, 16)
      const fs = await vault({ 'A.md': 'a', 'B.md': 'b', 'AB.md': 'ab', 'ref.md': body })

      await renameEntry(fs, 'A.md', 'Nova.md')

      const expected = extractWikiLinks(body)
        .reverse()
        .reduce((current, link) => {
          if (link.target !== 'A' && link.target !== 'a') return current
          const raw = link.raw.replace(/^(!?\[\[)[Aa]/u, '$1Nova')
          return current.slice(0, link.start) + raw + current.slice(link.end)
        }, body)
      expect(await text(fs, 'ref.md'), JSON.stringify(body)).toBe(expected)
    }
  })
})

describe('renameEntry: other files', () => {
  it('rewrites embeds and links to attachments and drawings by their full name', async () => {
    const fs = await vault({
      'attachments/img.png': new Uint8Array([1, 2, 3]),
      'drawings/diagrama.excalidraw': '{}',
      'ref.md': '![[img.png]] ![[img.png|300]] [[diagrama.excalidraw]] ![[diagrama.excalidraw]]\n',
    })

    await renameEntry(fs, 'attachments/img.png', 'attachments/foto.png')
    await renameEntry(fs, 'drawings/diagrama.excalidraw', 'drawings/fluxo.excalidraw')

    expect(await text(fs, 'ref.md')).toBe(
      '![[foto.png]] ![[foto.png|300]] [[fluxo.excalidraw]] ![[fluxo.excalidraw]]\n',
    )
    expect(Array.from((await fs.readBytes('attachments/foto.png')).bytes)).toEqual([1, 2, 3])
  })

  it('renames a folder, rewriting path links into it and leaving unique name links alone', async () => {
    const fs = await vault({
      'notes/sub/A.md': 'a',
      'notes/sub/img.png': 'png',
      'notes/sub/.keep': '',
      'ref.md': '[[notes/sub/A]] [[A]] ![[notes/sub/img.png]] [[sub/A|x]] [[notes/sub/A.md]]\n',
    })

    const result = await renameEntry(fs, 'notes/sub', 'notes/outra')

    expect(await files(fs)).toEqual({
      'notes/outra/.keep': '',
      'notes/outra/A.md': 'a',
      'notes/outra/img.png': 'png',
      'ref.md':
        '[[notes/outra/A]] [[A]] ![[notes/outra/img.png]] [[outra/A|x]] [[notes/outra/A.md]]\n',
    })
    expect(result.updatedLinks).toEqual([{ path: 'ref.md', count: 4 }])
  })

  it('moving without changing the name rewrites path links only', async () => {
    const fs = await vault({
      'notes/A.md': 'a',
      'ref.md': '[[A]] [[a]] [[A|x]] [[notes/A]] [[notes/A#h|y]]\n',
    })

    await renameEntry(fs, 'notes/A.md', 'arquivo/2026/A.md')

    expect(await text(fs, 'ref.md')).toBe(
      '[[A]] [[a]] [[A|x]] [[arquivo/2026/A]] [[arquivo/2026/A#h|y]]\n',
    )
  })

  it('a case-only rename rewrites the links to the new spelling', async () => {
    const fs = await vault({
      'notes/nota.md': 'n',
      'ref.md': '[[nota]] [[NOTA|x]] [[notes/nota]]\n',
    })

    await renameEntry(fs, 'notes/nota.md', 'notes/Nota.md')

    expect(await files(fs)).toEqual({
      'notes/Nota.md': 'n',
      'ref.md': '[[Nota]] [[Nota|x]] [[notes/Nota]]\n',
    })
  })

  it('moves a note with relative links, keeping them pointed at the same files', async () => {
    const fs = await vault({
      'notes/A.md': 'a',
      'notes/sub/x.md': '[[../A]] [[./irmã]] [[./irmã|i]]\n',
      'notes/sub/irmã.md': 'i',
      'notes/sub/y.md': '[[./x]]\n',
    })

    await renameEntry(fs, 'notes/sub', 'arquivo/sub')

    expect(await files(fs)).toEqual({
      'arquivo/sub/irmã.md': 'i',
      'arquivo/sub/x.md': '[[../../notes/A]] [[./irmã]] [[./irmã|i]]\n',
      'arquivo/sub/y.md': '[[./x]]\n',
      'notes/A.md': 'a',
    })
  })

  it('rewrites a relative link to a renamed note, staying relative', async () => {
    const fs = await vault({ 'notes/A.md': 'a', 'notes/sub/x.md': '[[../A]]\n' })

    await renameEntry(fs, 'notes/A.md', 'notes/sub/Nova.md')

    expect(await text(fs, 'notes/sub/x.md')).toBe('[[./Nova]]\n')
  })
})

describe('renameEntry: ambiguity', () => {
  it('a rename that makes a unique name ambiguous keeps every link on its file', async () => {
    const fs = await vault({
      'x/A.md': 'a',
      'y/B.md': 'b',
      'ref.md': '[[A]] [[B]] [[A|apelido]]\n',
    })

    await renameEntry(fs, 'y/B.md', 'y/A.md')

    expect(await text(fs, 'ref.md')).toBe('[[x/A]] [[y/A]] [[x/A|apelido]]\n')
  })

  it('a rename that makes an ambiguous name unique rewrites only links to the renamed file', async () => {
    const fs = await vault({
      'x/A.md': 'a',
      'y/A.md': 'a',
      'ref.md': '[[x/A]] [[y/A]] [[A]]\n',
    })

    await renameEntry(fs, 'y/A.md', 'y/C.md')

    expect(await text(fs, 'ref.md')).toBe('[[x/A]] [[y/C]] [[A]]\n')
  })

  it('a name link that resolved to the renamed one of two files follows it', async () => {
    const fs = await vault({
      'x/A.md': 'a',
      'y/A.md': 'a',
      'ref.md': '[[A]]\n',
    })

    await renameEntry(fs, 'x/A.md', 'x/C.md')

    expect(await text(fs, 'ref.md')).toBe('[[C]]\n')
  })

  it('leaves alone a link that only now finds a file', async () => {
    const fs = await vault({ 'A.md': 'a', 'ref.md': '[[Nova]] [[A]]\n' })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await text(fs, 'ref.md')).toBe('[[Nova]] [[Nova]]\n')
    expect(result.updatedLinks).toEqual([{ path: 'ref.md', count: 1 }])
  })

  it('files in the trash neither receive rewrites nor make names ambiguous', async () => {
    const trashed = '.studydom/trash/01JE5Z1AXRQ2N4V6B8D0F2H4K6/files/A.md'
    const fs = await vault({ 'notes/A.md': 'a', [trashed]: '[[A]]\n', 'ref.md': '[[A]]\n' })

    await renameEntry(fs, 'notes/A.md', 'notes/Nova.md')

    expect(await text(fs, 'ref.md')).toBe('[[Nova]]\n')
    expect(await text(fs, trashed)).toBe('[[A]]\n')
  })

  it('reports a link it cannot rewrite to the same file, and keeps it', async () => {
    const fs = await vault({
      'notes/A.md': 'a',
      'outros/A.md': 'a',
      'C#/x.md': 'x',
      'ref.md': '[[notes/A]] [[outros/A]]\n',
    })

    const result = await renameEntry(fs, 'notes/A.md', 'C#/A.md')

    expect(await text(fs, 'ref.md')).toBe('[[notes/A]] [[outros/A]]\n')
    expect(result).toEqual({
      updatedLinks: [],
      skipped: [{ path: 'ref.md', reason: 'unlinkable' }],
    })
    expect(await fs.stat('C#/A.md')).not.toBeNull()
  })
})

describe('renameEntry: concurrent changes and failures', () => {
  it('skips and reports a note changed by another tab meanwhile, never forcing it', async () => {
    const base = await vault({ 'A.md': 'a', 'ref.md': '[[A]]\n', 'outra.md': '[[A]]\n' })
    const fs = withHooks(base, {
      beforeRename: async () => {
        await base.write('ref.md', '[[A]] e texto novo da outra aba\n')
      },
    })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await files(base)).toEqual({
      'Nova.md': 'a',
      'outra.md': '[[Nova]]\n',
      'ref.md': '[[A]] e texto novo da outra aba\n',
    })
    expect(result).toEqual({
      updatedLinks: [{ path: 'outra.md', count: 1 }],
      skipped: [{ path: 'ref.md', reason: 'changed' }],
    })
  })

  it('skips a note deleted or moved meanwhile without recreating it', async () => {
    const base = await vault({ 'A.md': 'a', 'ref.md': '[[A]]\n' })
    const fs = withHooks(base, {
      beforeRename: async () => {
        await base.rename('ref.md', 'movida.md')
      },
    })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await files(base)).toEqual({ 'Nova.md': 'a', 'movida.md': '[[A]]\n' })
    expect(result.skipped).toEqual([{ path: 'ref.md', reason: 'changed' }])
  })

  it('still updates a note whose stat moved while its text stayed the same', async () => {
    const base = await vault({ 'A.md': 'a', 'ref.md': '[[A]]\n' })
    const fs = withHooks(base, {
      beforeRename: async () => {
        await base.write('ref.md', '[[A]]\n')
      },
    })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await text(base, 'ref.md')).toBe('[[Nova]]\n')
    expect(result.skipped).toEqual([])
  })

  it('gives up on a note that keeps changing after it was found unchanged', async () => {
    const base = await vault({ 'A.md': 'a', 'ref.md': '[[A]]\n' })
    let writes = 0
    const fs = withHooks(base, {
      beforeRename: async () => {
        await base.write('ref.md', '[[A]]\n')
      },
      beforeWrite: async (path) => {
        writes += 1
        if (path === 'ref.md' && writes === 2) await base.write('ref.md', '[[A]] mudou de novo\n')
      },
    })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await text(base, 'ref.md')).toBe('[[A]] mudou de novo\n')
    expect(result.skipped).toEqual([{ path: 'ref.md', reason: 'changed' }])
  })

  it('reports a note storage refused to write and goes on with the others', async () => {
    const base = await vault({ 'A.md': 'a', 'b.md': '[[A]]\n', 'c.md': '[[A]]\n' })
    const fs = withHooks(base, {
      beforeWrite: (path) => {
        if (path === 'b.md') throw new VaultFsError('quota', path)
      },
    })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(await files(base)).toEqual({ 'Nova.md': 'a', 'b.md': '[[A]]\n', 'c.md': '[[Nova]]\n' })
    expect(result).toEqual({
      updatedLinks: [{ path: 'c.md', count: 1 }],
      skipped: [{ path: 'b.md', reason: 'failed' }],
    })
  })

  it('skips a note that cannot be read as text and still renames', async () => {
    const fs = await vault({
      'A.md': 'a',
      'binario.md': new Uint8Array([0xff, 0xfe, 0x00]),
      'ref.md': '[[A]]',
    })

    const result = await renameEntry(fs, 'A.md', 'Nova.md')

    expect(result).toEqual({
      updatedLinks: [{ path: 'ref.md', count: 1 }],
      skipped: [{ path: 'binario.md', reason: 'unreadable' }],
    })
  })

  it('interrupted after the rename, leaves every note whole, some with the old link', async () => {
    const base = await vault({ 'A.md': 'a', 'b.md': '[[A]] b\n', 'c.md': '[[A]] c\n' })
    const fs = withHooks(base, {
      beforeWrite: (path) => {
        if (path === 'c.md') throw new Error('the tab was closed')
      },
    })

    await expect(renameEntry(fs, 'A.md', 'Nova.md')).rejects.toThrow('the tab was closed')

    expect(await files(base)).toEqual({
      'Nova.md': 'a',
      'b.md': '[[Nova]] b\n',
      'c.md': '[[A]] c\n',
    })
  })

  it('writes nothing when the rename itself is refused', async () => {
    const fs = await vault({ 'A.md': 'a', 'B.md': 'b', 'ref.md': '[[A]]\n', 'pasta/x.md': 'x' })

    await expectUntouched(fs, async () => {
      await expectVaultFsError(renameEntry(fs, 'A.md', 'B.md'), 'exists')
      await expectVaultFsError(renameEntry(fs, 'A.md', 'b.md'), 'exists')
      await expectVaultFsError(renameEntry(fs, 'nada.md', 'C.md'), 'not-found')
      await expectVaultFsError(renameEntry(fs, 'pasta', 'pasta/dentro'), 'invalid-path')
      await expectVaultFsError(renameEntry(fs, 'A.md', '.studydom/A.md'), 'invalid-path')
      await expectVaultFsError(renameEntry(fs, '.studydom', 'meta'), 'invalid-path')
      await expectVaultFsError(renameEntry(fs, 'A.md', ''), 'invalid-path')
      await expectVaultFsError(renameEntry(fs, 'A.md', 'C#.md'), 'invalid-path')
      await expectVaultFsError(renameEntry(fs, 'A.md', 'a:b.md'), 'invalid-path')
    })
  })

  it('writes nothing when the rename fails in storage after the notes were read', async () => {
    const base = await vault({ 'A.md': 'a', 'ref.md': '[[A]]\n' })
    const fs = withHooks(base, {
      beforeRename: () => {
        throw new VaultFsError('io', 'A.md')
      },
    })

    await expectUntouched(base, () => expectVaultFsError(renameEntry(fs, 'A.md', 'B.md'), 'io'))
  })

  it('treats renaming onto the same path as nothing to do', async () => {
    const fs = await vault({ 'A.md': 'a', 'ref.md': '[[A]]' })

    expect(await expectUntouched(fs, () => renameEntry(fs, 'A.md', 'A.md'))).toEqual({
      updatedLinks: [],
      skipped: [],
    })
  })

  it('moves a file whose existing name cannot be linked, as long as the name stays', async () => {
    const fs = await vault({ 'C#.md': 'c' })

    await renameEntry(fs, 'C#.md', 'pasta/C#.md')

    expect(await files(fs)).toEqual({ 'pasta/C#.md': 'c' })
  })
})
