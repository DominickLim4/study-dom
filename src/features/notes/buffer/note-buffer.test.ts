import { getSchema, type JSONContent } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type Stat, type VaultFS, type WriteOptions } from '@/platform/types'
import { readNote } from '@/vault'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { semanticKey } from '@/features/notes/markdown/semantic'
import { createDraftStore, type DraftStore } from './drafts'
import { openNoteBuffer, recoverNoteBuffer, type NoteBuffer } from './note-buffer'

const schema = getSchema(noteSchemaExtensions())
const now = new Date('2026-12-01T22:10:03.120Z')

/** The document as the editor holds it: every attribute filled in by the schema. */
function editorDoc(body: string): JSONContent {
  return schema.nodeFromJSON(parseMarkdown(body)).toJSON() as JSONContent
}

/** `doc` with the text of top-level block `index` replaced (a paragraph or a heading). */
function withText(doc: JSONContent, index: number, text: string): JSONContent {
  const content = [...(doc.content ?? [])]
  const block = content[index]
  if (!block) throw new Error(`no block ${String(index)}`)
  content[index] = { ...block, content: [{ type: 'text', text }] }
  return { ...doc, content }
}

/** A file system whose writes can be held, counted and made to fail. */
function instrumented(base: VaultFS = createMemoryVaultFS()) {
  let inFlight = 0
  let maxInFlight = 0
  let held: Promise<void> | null = null
  let statHeld: Promise<void> | null = null
  let failWith: VaultFsError | null = null
  const writes: { path: string; data: string }[] = []
  const gate = () => {
    let release: () => void = () => undefined
    const promise = new Promise<void>((resolve) => {
      release = resolve
    })
    return { promise, release }
  }
  const fs: VaultFS = {
    ...base,
    list: (...args) => base.list(...args),
    // A held stat answers with the disk as it is when released, as a slow one would.
    async stat(path: string) {
      if (statHeld) await statHeld
      return base.stat(path)
    },
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    async write(path: string, data: string | Uint8Array, opts?: WriteOptions): Promise<Stat> {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        if (held) await held
        if (failWith) throw failWith
        const stat = await base.write(path, data, opts)
        writes.push({ path, data: typeof data === 'string' ? data : '<bytes>' })
        return stat
      } finally {
        inFlight--
      }
    },
  }
  return {
    fs,
    base,
    writes,
    maxInFlight: () => maxInFlight,
    hold() {
      const { promise, release } = gate()
      held = promise
      return () => {
        held = null
        release()
      }
    },
    holdStat() {
      const { promise, release } = gate()
      statHeld = promise
      return () => {
        statHeld = null
        release()
      }
    },
    fail(error: VaultFsError | null) {
      failWith = error
    },
  }
}

function memoryDrafts(): { drafts: DraftStore; raw: () => string[] } {
  const store = createMemoryPlatform().recovery('vault')
  return {
    drafts: createDraftStore(store),
    raw: () => store.keys().map((key) => store.get(key) ?? ''),
  }
}

async function statOf(fs: VaultFS, path: string): Promise<Stat> {
  const stat = await fs.stat(path)
  if (stat === null) throw new Error(`${path} is missing`)
  return stat
}

const NOTE = 'notes/Grafos.md'
const FRONTMATTER = '---\r\nid: 01JF0000000000000000000001\r\ntags: [grafos]\r\n---\r\n'
const BODY = [
  '# Grafos',
  '',
  'Um grafo tem _vértices_ e arestas.',
  '',
  '* lista com asterisco',
  '* outro item',
  '',
  'Fim do texto.',
  '',
].join('\n')

let buffers: NoteBuffer[] = []

async function open(fs: VaultFS, drafts: DraftStore | null = null, path = NOTE) {
  const buffer = await openNoteBuffer(fs, path, { drafts, now: () => now })
  buffers.push(buffer)
  return buffer
}

async function writtenNote(fs: VaultFS, text = FRONTMATTER + BODY) {
  await fs.write(NOTE, text)
  return fs
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  for (const buffer of buffers) buffer.dispose()
  buffers = []
  vi.useRealTimers()
})

describe('opening a note (restriction 11)', () => {
  it('reads the note into a document and writes nothing', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)

    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().unsaved).toBe(false)
    expect(semanticKey(buffer.getState().doc)).toBe(semanticKey(editorDoc(BODY)))
    expect(await buffer.flush()).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(io.writes).toEqual([])
  })

  it('writes nothing for an edit that leaves the text as it is on disk', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const doc = buffer.getState().doc

    buffer.edit(withText(doc, 1, 'Um grafo muda'))
    buffer.edit(doc)
    await vi.advanceTimersByTimeAsync(5000)

    expect(io.writes).toEqual([])
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().unsaved).toBe(false)
  })

  it('writes nothing for a CRLF note whose text did not change, and only LF after a real edit', async () => {
    const io = instrumented()
    const crlf = BODY.replaceAll('\n', '\r\n')
    await writtenNote(io.base, FRONTMATTER + crlf)
    const buffer = await open(io.fs)

    buffer.edit(buffer.getState().doc)
    await vi.advanceTimersByTimeAsync(5000)
    expect(io.writes).toEqual([])

    buffer.edit(withText(buffer.getState().doc, 3, 'Fim do texto, editado.'))
    await vi.advanceTimersByTimeAsync(600)

    // The frontmatter keeps its CRLF; the body becomes LF and keeps the style of untouched blocks.
    expect(io.writes).toHaveLength(1)
    expect((await io.base.readText(NOTE)).text).toBe(
      FRONTMATTER + BODY.replace('Fim do texto.', 'Fim do texto, editado.'),
    )
  })
})

describe('saving after an edit', () => {
  it('saves about 600 ms after the last edit, and only the edited block changes', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)

    buffer.edit(withText(buffer.getState().doc, 3, 'Fim'))
    await vi.advanceTimersByTimeAsync(300)
    buffer.edit(withText(buffer.getState().doc, 3, 'Fim do texto, revisado.'))
    expect(buffer.getState().status).toEqual({ kind: 'dirty' })
    await vi.advanceTimersByTimeAsync(599)
    expect(io.writes).toEqual([])
    await vi.advanceTimersByTimeAsync(1)

    expect(io.writes).toHaveLength(1)
    expect((await io.base.readText(NOTE)).text).toBe(
      FRONTMATTER + BODY.replace('Fim do texto.', 'Fim do texto, revisado.'),
    )
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().unsaved).toBe(false)
    expect(buffer.getState().savedAt).toEqual(now)
  })

  it('saves at once when flushed, and resolves once the text is on disk', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    buffer.edit(withText(buffer.getState().doc, 0, 'Grafos e árvores'))

    expect(await buffer.flush()).toBe(true)

    expect(io.writes).toHaveLength(1)
    expect((await io.base.readText(NOTE)).text).toContain('\n# Grafos e árvores\n')
    await vi.advanceTimersByTimeAsync(5000)
    expect(io.writes).toHaveLength(1)
  })

  it('never has two writes of the note in flight, and saves the latest text afterwards', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const release = io.hold()

    buffer.edit(withText(buffer.getState().doc, 3, 'primeira'))
    await vi.advanceTimersByTimeAsync(600)
    expect(buffer.getState().status).toEqual({ kind: 'saving' })
    buffer.edit(withText(buffer.getState().doc, 3, 'segunda'))
    await vi.advanceTimersByTimeAsync(600)
    buffer.edit(withText(buffer.getState().doc, 3, 'terceira'))
    const flushed = buffer.flush()
    await vi.advanceTimersByTimeAsync(2000)
    expect(io.writes).toHaveLength(0)

    release()
    expect(await flushed).toBe(true)

    expect(io.maxInFlight()).toBe(1)
    expect(io.writes.map((write) => /\n(\S+)\n$/.exec(write.data)?.[1])).toEqual([
      'primeira',
      'terceira',
    ])
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
  })

  it('saves against what it wrote last: no false conflict, and the next edit keeps the rest', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)

    buffer.edit(withText(buffer.getState().doc, 0, 'Grafos 1'))
    await buffer.flush()
    buffer.edit(withText(buffer.getState().doc, 3, 'Fim 2'))
    await buffer.flush()

    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect((await io.base.readText(NOTE)).text).toBe(
      FRONTMATTER + BODY.replace('# Grafos', '# Grafos 1').replace('Fim do texto.', 'Fim 2'),
    )
    expect(buffer.getState().note.stat).toEqual(await statOf(io.base, NOTE))
  })

  it('keeps typing free while a slow write runs', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const release = io.hold()
    buffer.edit(withText(buffer.getState().doc, 3, 'a'))
    await vi.advanceTimersByTimeAsync(600)

    // edit() returns at once, whatever the storage does.
    for (const text of ['ab', 'abc', 'abcd']) buffer.edit(withText(buffer.getState().doc, 3, text))
    expect(semanticKey(buffer.getState().doc)).toContain('abcd')
    release()
    await buffer.flush()
    expect((await io.base.readText(NOTE)).text).toContain('\nabcd\n')
  })
})

describe('the file changed elsewhere (G2)', () => {
  it('stops at a conflict, writes nothing over the other version and keeps mine', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.write(NOTE, `${FRONTMATTER}# Grafos\n\nVersão de outra aba.\n`)

    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão.'))
    expect(await buffer.flush()).toBe(false)

    const status = buffer.getState().status
    expect(status.kind).toBe('conflict')
    if (status.kind === 'conflict') expect(status.theirs.body).toContain('Versão de outra aba.')
    expect(io.writes).toEqual([])
    expect(buffer.mine()).toContain('Minha versão.')

    // Automatic saving is off until the conflict is resolved.
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão, mais.'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(io.writes).toEqual([])
    expect((await io.base.readText(NOTE)).text).toContain('Versão de outra aba.')
  })

  it('keep mine: writes my version over the current file, keeping its frontmatter', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const theirsFrontmatter = '---\nid: 01JF0000000000000000000001\ntags: [outra]\n---\n'
    await io.base.write(NOTE, `${theirsFrontmatter}Versão de outra aba.\n`)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão.'))
    await buffer.flush()

    await buffer.keepMine()

    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect((await io.base.readText(NOTE)).text).toBe(
      theirsFrontmatter + BODY.replace('Fim do texto.', 'Minha versão.'),
    )
  })

  it('take theirs: shows the other version and writes nothing', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.write(NOTE, `${FRONTMATTER}Versão de outra aba.\n`)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão.'))
    await buffer.flush()
    const revision = buffer.getState().revision

    await buffer.takeTheirs()

    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().revision).toBe(revision + 1)
    expect(semanticKey(buffer.getState().doc)).toBe(
      semanticKey(editorDoc('Versão de outra aba.\n')),
    )
    expect(io.writes).toEqual([])
  })

  it('keep both: my version goes to a dated copy and the note shows the other one', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.write(NOTE, `${FRONTMATTER}Versão de outra aba.\n`)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão.'))
    await buffer.flush()

    const copy = await buffer.keepBoth()

    expect(copy?.path).toMatch(/^notes\/Grafos \(conflito 2026-12-01 \d{4}\)\.md$/)
    expect((await io.base.readText(copy?.path ?? '')).text).toBe(
      FRONTMATTER + BODY.replace('Fim do texto.', 'Minha versão.'),
    )
    expect((await io.base.readText(NOTE)).text).toBe(`${FRONTMATTER}Versão de outra aba.\n`)
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(semanticKey(buffer.getState().doc)).toBe(
      semanticKey(editorDoc('Versão de outra aba.\n')),
    )
  })

  it('keep mine meets yet another change: back to the conflict, nothing overwritten', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.write(NOTE, `${FRONTMATTER}Segunda versão.\n`)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão.'))
    await buffer.flush()
    await io.base.write(NOTE, `${FRONTMATTER}Terceira versão.\n`)

    await buffer.keepMine()

    const status = buffer.getState().status
    expect(status.kind).toBe('conflict')
    if (status.kind === 'conflict') expect(status.theirs.body).toBe('Terceira versão.\n')
    expect((await io.base.readText(NOTE)).text).toBe(`${FRONTMATTER}Terceira versão.\n`)
  })
})

describe('the file was deleted or moved elsewhere', () => {
  it('keeps the text and offers a copy', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.remove(NOTE)
    buffer.edit(withText(buffer.getState().doc, 3, 'Texto que não pode sumir.'))

    expect(await buffer.flush()).toBe(false)
    expect(buffer.getState().status).toEqual({ kind: 'missing' })
    expect(buffer.getState().unsaved).toBe(true)

    const copy = await buffer.saveCopy()

    expect(copy?.path).toMatch(/^notes\/Grafos \(conflito 2026-12-01 \d{4}\)\.md$/)
    expect((await io.base.readText(copy?.path ?? '')).text).toContain('Texto que não pode sumir.')
    expect(buffer.path).toBe(copy?.path)
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().unsaved).toBe(false)
  })

  it('drops the text only when told to', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const { drafts, raw } = memoryDrafts()
    const buffer = await open(io.fs, drafts)
    await io.base.remove(NOTE)
    buffer.edit(withText(buffer.getState().doc, 3, 'descartável'))
    await buffer.flush()
    expect(raw()).toHaveLength(1)

    buffer.discard()

    expect(buffer.getState().unsaved).toBe(false)
    expect(raw()).toEqual([])
    expect(await io.base.list('notes')).toEqual([])
  })
})

describe('storage errors', () => {
  it.each(['quota', 'unavailable', 'io'] as const)(
    'keep the text unsaved on %s, show it, and try again on the next edit or on demand',
    async (code) => {
      const io = instrumented()
      await writtenNote(io.base)
      const buffer = await open(io.fs)
      io.fail(new VaultFsError(code, NOTE))

      buffer.edit(withText(buffer.getState().doc, 3, 'não perca isto'))
      await vi.advanceTimersByTimeAsync(600)
      expect(buffer.getState().status).toEqual({ kind: 'error', code })
      expect(buffer.getState().unsaved).toBe(true)
      expect(await buffer.flush()).toBe(false)

      io.fail(null)
      buffer.edit(withText(buffer.getState().doc, 3, 'não perca isto, nunca'))
      expect(buffer.getState().status).toEqual({ kind: 'error', code })
      await vi.advanceTimersByTimeAsync(600)
      expect(buffer.getState().status).toEqual({ kind: 'saved' })
      expect((await io.base.readText(NOTE)).text).toContain('não perca isto, nunca')

      io.fail(new VaultFsError(code, NOTE))
      buffer.edit(withText(buffer.getState().doc, 3, 'de novo'))
      await vi.advanceTimersByTimeAsync(600)
      io.fail(null)
      expect(await buffer.flush()).toBe(true)
      expect((await io.base.readText(NOTE)).text).toContain('de novo')
    },
  )
})

describe('changes made elsewhere while the note is open', () => {
  it('reloads a buffer with nothing unsaved', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const revision = buffer.getState().revision
    await io.base.write(NOTE, `${FRONTMATTER}# Grafos\n\nNovo parágrafo de outra aba.\n`)

    await buffer.checkDisk()

    expect(buffer.getState().revision).toBe(revision + 1)
    expect(semanticKey(buffer.getState().doc)).toBe(
      semanticKey(editorDoc('# Grafos\n\nNovo parágrafo de outra aba.\n')),
    )
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(io.writes).toEqual([])
  })

  it('goes to the conflict when there is unsaved text', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha edição.'))
    await io.base.write(NOTE, `${FRONTMATTER}Outra aba.\n`)

    await buffer.checkDisk()

    expect(buffer.getState().status.kind).toBe('conflict')
    await vi.advanceTimersByTimeAsync(5000)
    expect(io.writes).toEqual([])
  })

  it('ignores the notice of its own write', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha edição.'))
    await buffer.flush()
    const revision = buffer.getState().revision

    await buffer.checkDisk()

    expect(buffer.getState().revision).toBe(revision)
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
  })

  it('checks again after a save that was running when the notice came', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const release = io.hold()
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha edição.'))
    const flushed = buffer.flush()
    const checked = buffer.checkDisk()
    release()
    await flushed
    await checked
    await io.base.write(NOTE, `${FRONTMATTER}Outra aba depois.\n`)

    await buffer.checkDisk()

    expect(semanticKey(buffer.getState().doc)).toBe(semanticKey(editorDoc('Outra aba depois.\n')))
  })

  it('reports a deleted file without unsaved text as missing, with nothing to lose', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.remove(NOTE)

    await buffer.checkDisk()

    expect(buffer.getState().status).toEqual({ kind: 'missing' })
    expect(buffer.getState().unsaved).toBe(false)
  })

  it('follows the note to its new path when it was renamed', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    buffer.edit(withText(buffer.getState().doc, 3, 'Edição antes de renomear.'))
    await io.base.rename(NOTE, 'notes/Teoria dos grafos.md')

    await buffer.retarget(await readNote(io.base, 'notes/Teoria dos grafos.md'))
    await buffer.flush()

    expect(buffer.path).toBe('notes/Teoria dos grafos.md')
    expect((await io.base.readText('notes/Teoria dos grafos.md')).text).toContain(
      'Edição antes de renomear.',
    )
    expect(await io.base.stat(NOTE)).toBeNull()
  })
})

describe('answers from the disk are applied to the buffer as it is when they arrive', () => {
  it('a disk check started before retarget does not undo it', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/a.md', 'A\n')
    const buffer = await open(fs, null, 'notes/a.md')
    await fs.rename('notes/a.md', 'notes/b.md')

    const moved = await readNote(fs, 'notes/b.md')

    // The check asks the disk about the old path; the retarget lands before the answer does.
    const checking = buffer.checkDisk()
    const retargeting = buffer.retarget(moved)
    await Promise.all([checking, retargeting])

    expect(buffer.path).toBe('notes/b.md')
    expect(buffer.getView().status.kind).toBe('saved')
  })

  it('a disk check overlapping a save of this page does not reload the note', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const releaseStat = io.holdStat()

    // The check asks about the file as it was; this page's save lands before the answer does.
    const checking = buffer.checkDisk()
    buffer.edit(withText(buffer.getState().doc, 3, 'Salvo enquanto a conferência esperava.'))
    expect(await buffer.flush()).toBe(true)
    const revision = buffer.getState().revision
    releaseStat()
    await checking

    expect(buffer.getState().revision).toBe(revision)
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
  })

  it('keep both keeps text typed while the copy is being written', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.write(NOTE, `${FRONTMATTER}Versão de outra aba.\n`)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão.'))
    await buffer.flush()
    expect(buffer.getState().status.kind).toBe('conflict')
    const release = io.hold()

    const keeping = buffer.keepBoth()
    await vi.advanceTimersByTimeAsync(0)
    buffer.edit(withText(buffer.getState().doc, 3, 'Minha versão, e mais depois da escolha.'))
    release()
    const copy = await keeping

    // The copy holds the version chosen; what came after is still here, at the conflict.
    expect((await io.base.readText(copy?.path ?? '')).text).toContain('Minha versão.')
    expect(buffer.mine()).toContain('Minha versão, e mais depois da escolha.')
    expect(buffer.getState().status.kind).toBe('conflict')
    expect(buffer.getState().unsaved).toBe(true)
  })
})

describe('the device copy of unsaved text (G5)', () => {
  it('is written at once on every edit, and removed once the save is confirmed', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const { drafts, raw } = memoryDrafts()
    const buffer = await open(io.fs, drafts)
    const release = io.hold()

    buffer.edit(withText(buffer.getState().doc, 3, 'rascunho 1'))
    // Synchronous: there is no await between the edit and this check.
    expect(raw()).toHaveLength(1)
    const draft = JSON.parse(raw()[0] ?? '{}') as { path: string; base: Stat; doc: JSONContent }
    expect(draft.path).toBe(NOTE)
    expect(draft.base).toEqual(buffer.getState().note.stat)
    expect(semanticKey(draft.doc)).toContain('rascunho 1')
    expect(buffer.getState().draft).toEqual({ kind: 'kept' })

    const flushed = buffer.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(raw()).toHaveLength(1)
    release()
    await flushed
    expect(raw()).toEqual([])
    expect(buffer.getState().draft).toEqual({ kind: 'none' })
  })

  it('moves to the new base when edits continue after a save', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const { drafts, raw } = memoryDrafts()
    const buffer = await open(io.fs, drafts)
    const release = io.hold()
    buffer.edit(withText(buffer.getState().doc, 3, 'um'))
    const flushed = buffer.flush()
    await vi.advanceTimersByTimeAsync(0)
    buffer.edit(withText(buffer.getState().doc, 3, 'dois'))
    io.hold()
    release()
    await vi.advanceTimersByTimeAsync(0)
    await vi.waitFor(() => {
      expect(io.writes).toHaveLength(1)
    })

    const draft = JSON.parse(raw()[0] ?? '{}') as { base: Stat; doc: JSONContent }
    expect(draft.base).toEqual(await statOf(io.base, NOTE))
    expect(semanticKey(draft.doc)).toContain('dois')
    void flushed
  })

  it('reports when the device refuses the copy, and still saves', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const drafts: DraftStore = {
      write: () => {
        throw new VaultFsError('quota')
      },
      remove: () => undefined,
      forget: () => undefined,
      list: () => [],
    }
    const buffer = await open(io.fs, drafts)

    buffer.edit(withText(buffer.getState().doc, 3, 'sem cópia'))

    expect(buffer.getState().draft).toEqual({ kind: 'failed', code: 'quota' })
    expect(await buffer.flush()).toBe(true)
    expect((await io.base.readText(NOTE)).text).toContain('sem cópia')
  })
})

describe('recovering a copy left by a page that closed', () => {
  async function leftover(fs: VaultFS, edit: (doc: JSONContent) => JSONContent) {
    const { drafts } = memoryDrafts()
    const buffer = await open(fs, drafts)
    buffer.edit(edit(buffer.getState().doc))
    buffer.dispose()
    const [draft] = drafts.list()
    if (!draft) throw new Error('no draft written')
    return draft
  }

  it('applies it and saves it when the file is as it was', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const draft = await leftover(io.fs, (doc) => withText(doc, 3, 'Digitado antes de fechar.'))
    const { drafts, raw } = memoryDrafts()

    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts, now: () => now })
    buffers.push(buffer)
    expect(buffer.getState().unsaved).toBe(true)
    await buffer.flush()

    expect((await io.base.readText(NOTE)).text).toBe(
      FRONTMATTER + BODY.replace('Fim do texto.', 'Digitado antes de fechar.'),
    )
    expect(raw()).toEqual([])
  })

  it('goes to the conflict when the file changed since', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const draft = await leftover(io.fs, (doc) => withText(doc, 3, 'Digitado antes de fechar.'))
    await io.base.write(NOTE, `${FRONTMATTER}Mudou depois.\n`)

    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts: null, now: () => now })
    buffers.push(buffer)

    expect(buffer.getState().status.kind).toBe('conflict')
    expect(buffer.mine()).toContain('Digitado antes de fechar.')
    expect(io.writes.filter((write) => write.path === NOTE)).toHaveLength(0)
  })

  it('goes to the missing flow when the file is gone', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const draft = await leftover(io.fs, (doc) => withText(doc, 3, 'Digitado antes de fechar.'))
    await io.base.remove(NOTE)

    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts: null, now: () => now })
    buffers.push(buffer)

    expect(buffer.getState().status).toEqual({ kind: 'missing' })
    expect(buffer.getState().unsaved).toBe(true)
    expect(buffer.mine()).toContain('Digitado antes de fechar.')
  })

  it('has nothing to do when the file already holds that text', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const text = FRONTMATTER + BODY.replace('Fim do texto.', 'Já salvo.')
    const draft = await leftover(io.fs, (doc) => withText(doc, 3, 'Já salvo.'))
    await io.base.write(NOTE, text)

    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts: null, now: () => now })
    buffers.push(buffer)

    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().unsaved).toBe(false)
    expect((await io.base.readText(NOTE)).text).toBe(text)
  })

  it('refuses a copy it cannot read', async () => {
    const io = instrumented()
    await expect(
      recoverNoteBuffer(io.fs, '{"v":99}', { drafts: null, now: () => now }),
    ).rejects.toThrow()
  })
})

describe('changing a frontmatter key goes through the same pipeline as typing (N2)', () => {
  const FONT_LINE = 'font-title: fraunces\r\n'
  const withFont = (text: string) =>
    text.replace('tags: [grafos]\r\n', `tags: [grafos]\r\n${FONT_LINE}`)

  it('is pending, then saved touching only that line: the CRLF body stays byte for byte', async () => {
    const io = instrumented()
    const crlf = BODY.replaceAll('\n', '\r\n')
    await writtenNote(io.base, FRONTMATTER + crlf)
    const buffer = await open(io.fs)

    const result = buffer.setFrontmatterKey('font-title', 'fraunces')

    expect(result).toMatchObject({ ok: true, changed: true })
    expect(buffer.getState().status).toEqual({ kind: 'dirty' })
    expect(buffer.getState().unsaved).toBe(true)
    // Shown at once, before the save.
    expect(buffer.getView().frontmatter).toBe(withFont(FRONTMATTER))
    await vi.advanceTimersByTimeAsync(600)

    expect(io.writes).toHaveLength(1)
    expect((await io.base.readText(NOTE)).text).toBe(withFont(FRONTMATTER) + crlf)
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getView().frontmatter).toBe(withFont(FRONTMATTER))
  })

  it('writes a pending body edit and the key in one write, nothing lost', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)

    buffer.edit(withText(buffer.getState().doc, 3, 'Fim, editado.'))
    buffer.setFrontmatterKey('font-title', 'fraunces')
    await vi.advanceTimersByTimeAsync(600)

    expect(io.writes).toHaveLength(1)
    expect((await io.base.readText(NOTE)).text).toBe(
      withFont(FRONTMATTER) + BODY.replace('Fim do texto.', 'Fim, editado.'),
    )
  })

  it('keeps a change made while a save runs pending, and saves it next', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const release = io.hold()
    buffer.edit(withText(buffer.getState().doc, 3, 'primeira'))
    await vi.advanceTimersByTimeAsync(600)

    buffer.setFrontmatterKey('font-text', 'jost')
    release()
    expect(await buffer.flush()).toBe(true)

    expect(io.writes).toHaveLength(2)
    const text = (await io.base.readText(NOTE)).text
    expect(text).toContain('font-text: jost\r\n---\r\n')
    expect(text).toContain('\nprimeira\n')
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
  })

  it('writes nothing when the key is set back before the save', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)

    buffer.setFrontmatterKey('font-title', 'fraunces')
    buffer.setFrontmatterKey('font-title', null)
    await vi.advanceTimersByTimeAsync(5000)

    expect(io.writes).toEqual([])
    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getView().frontmatter).toBe(FRONTMATTER)
  })

  it('refuses a frontmatter it cannot edit, changing nothing', async () => {
    const io = instrumented()
    await writtenNote(io.base, `---\n{id: 1}\n---\n${BODY}`)
    const buffer = await open(io.fs)

    expect(buffer.setFrontmatterKey('font-title', 'jost')).toEqual({
      ok: false,
      reason: 'flow-style',
    })
    expect(buffer.getState().unsaved).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(io.writes).toEqual([])
  })

  it('stops at a conflict when the file changed elsewhere, overwriting nothing', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const theirs = `${FRONTMATTER}Versão de outra aba.\n`
    await io.base.write(NOTE, theirs)

    buffer.setFrontmatterKey('font-title', 'fraunces')
    expect(await buffer.flush()).toBe(false)

    expect(buffer.getState().status.kind).toBe('conflict')
    expect(io.writes).toEqual([])
    expect((await io.base.readText(NOTE)).text).toBe(theirs)
    // Still shown as chosen, and still pending.
    expect(buffer.getView().frontmatter).toBe(withFont(FRONTMATTER))
    expect(buffer.getState().unsaved).toBe(true)
  })

  it('goes to the conflict when a check finds the file changed, like unsaved text', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    buffer.setFrontmatterKey('font-title', 'fraunces')
    await io.base.write(NOTE, `${FRONTMATTER}Mudou.\n`)

    await buffer.checkDisk()

    expect(buffer.getState().status.kind).toBe('conflict')
  })

  it('keep mine carries the key over the other version; take theirs drops it', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const mine = await open(io.fs)
    const theirsText = `${FRONTMATTER}Versão de outra aba.\n`
    await io.base.write(NOTE, theirsText)
    mine.setFrontmatterKey('font-title', 'fraunces')
    await mine.flush()

    await mine.keepMine()
    expect((await io.base.readText(NOTE)).text).toBe(withFont(FRONTMATTER) + BODY)
    expect(mine.getState().status).toEqual({ kind: 'saved' })

    await io.base.write(NOTE, theirsText)
    mine.setFrontmatterKey('font-text', 'jost')
    await mine.flush()
    await mine.takeTheirs()
    expect(mine.getState().unsaved).toBe(false)
    expect(mine.getView().frontmatter).toBe(FRONTMATTER)
    expect((await io.base.readText(NOTE)).text).toBe(theirsText)
  })

  it('keep both puts the key in the copy, and the original keeps the other version', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    const theirsText = `${FRONTMATTER}Versão de outra aba.\n`
    await io.base.write(NOTE, theirsText)
    buffer.setFrontmatterKey('font-title', 'fraunces')
    await buffer.flush()

    const copy = await buffer.keepBoth()

    if (copy === null) throw new Error('no copy')
    expect((await io.base.readText(copy.path)).text).toContain(FONT_LINE)
    expect((await io.base.readText(NOTE)).text).toBe(theirsText)
    expect(buffer.getView().frontmatter).toBe(FRONTMATTER)
  })

  it('discarding with the file gone drops the change', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    await io.base.remove(NOTE)
    buffer.setFrontmatterKey('font-title', 'fraunces')
    await buffer.flush()
    expect(buffer.getState().status).toEqual({ kind: 'missing' })

    buffer.discard()

    expect(buffer.getState().unsaved).toBe(false)
    expect(buffer.getView().frontmatter).toBe(FRONTMATTER)
  })

  it('is kept in the device copy and recovered after the page closed', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const left = memoryDrafts()
    const closed = await open(io.fs, left.drafts)
    closed.edit(withText(closed.getState().doc, 3, 'Digitado antes de fechar.'))
    closed.setFrontmatterKey('font-title', 'fraunces')
    closed.dispose()
    const [draft] = left.drafts.list()
    if (!draft) throw new Error('no draft written')
    expect(draft.value).toContain('"frontmatter":[["font-title","fraunces"]]')

    const { drafts, raw } = memoryDrafts()
    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts, now: () => now })
    buffers.push(buffer)
    expect(buffer.getView().frontmatter).toBe(withFont(FRONTMATTER))
    await buffer.flush()

    expect((await io.base.readText(NOTE)).text).toBe(
      withFont(FRONTMATTER) + BODY.replace('Fim do texto.', 'Digitado antes de fechar.'),
    )
    expect(raw()).toEqual([])
  })

  it('writes a text, a list and a yes or no as one-line YAML, also through the device copy', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const left = memoryDrafts()
    const closed = await open(io.fs, left.drafts)
    closed.setFrontmatterValue('title', 'Título: "um"')
    closed.setFrontmatterValue('labels', ['a', 'b c'])
    closed.setFrontmatterValue('draft', false)
    closed.dispose()
    const [draft] = left.drafts.list()
    if (!draft) throw new Error('no draft written')

    const { drafts } = memoryDrafts()
    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts, now: () => now })
    buffers.push(buffer)
    await buffer.flush()

    expect((await io.base.readText(NOTE)).text).toBe(
      FRONTMATTER.replace(
        'tags: [grafos]\r\n',
        'tags: [grafos]\r\ntitle: "Título: \\"um\\""\r\nlabels: ["a","b c"]\r\ndraft: false\r\n',
      ) + BODY,
    )
  })

  it('recovers a change of the key alone, and meets a changed file at the conflict', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const left = memoryDrafts()
    const closed = await open(io.fs, left.drafts)
    closed.setFrontmatterKey('font-text', 'newsreader')
    closed.dispose()
    const [draft] = left.drafts.list()
    if (!draft) throw new Error('no draft written')
    await io.base.write(NOTE, `${FRONTMATTER}Mudou depois.\n`)

    const buffer = await recoverNoteBuffer(io.fs, draft.value, { drafts: null, now: () => now })
    buffers.push(buffer)

    expect(buffer.getState().status.kind).toBe('conflict')
    expect(buffer.getView().frontmatter).toContain('font-text: newsreader')
    expect(io.writes.filter((write) => write.path === NOTE)).toHaveLength(0)
  })

  it('has nothing to do when the file already holds the change', async () => {
    const io = instrumented()
    await writtenNote(io.base)
    const buffer = await open(io.fs)
    buffer.setFrontmatterKey('font-title', 'fraunces')
    await io.base.write(NOTE, withFont(FRONTMATTER) + BODY)

    await buffer.checkDisk()

    expect(buffer.getState().status).toEqual({ kind: 'saved' })
    expect(buffer.getState().unsaved).toBe(false)
  })
})
