import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import {
  VaultFsError,
  type RecoveryStore,
  type Stat,
  type VaultFS,
  type WriteOptions,
} from '@/platform/types'
import { createProblem, readTests, testsText, type ProblemTests } from '@/vault'
import { MAX_DRAFT_CHARS, createFileDrafts, parseFileDraft, type FileDrafts } from './drafts'
import {
  DRAFT_DELAY_MS,
  FileBuffer,
  SAVE_DELAY_MS,
  recoverFileBuffer,
  type FileBufferOptions,
} from './file-buffer'
import { testsFileStore, textFileStore } from './stores'

const PATH = 'problems/two-sum/solutions/solucao.js'
const now = new Date('2026-12-01T22:10:03.120Z')

/** A file system whose writes can be counted, held and made to fail. */
function instrumented(base: VaultFS = createMemoryVaultFS()) {
  let held: Promise<void> | null = null
  let failWith: VaultFsError | null = null
  let inFlight = 0
  let maxInFlight = 0
  const writes: { path: string; text: string; opts: WriteOptions | undefined }[] = []
  const fs: VaultFS = {
    list: (...args) => base.list(...args),
    stat: (...args) => base.stat(...args),
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    async write(path, data, opts) {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        if (held) await held
        if (failWith) throw failWith
        // Only writes that landed: a refused conditional write changes nothing.
        const stat = await base.write(path, data, opts)
        writes.push({ path, text: String(data), opts })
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
      let release: () => void = () => undefined
      held = new Promise<void>((resolve) => {
        release = () => {
          held = null
          resolve()
        }
      })
      return release
    },
    failWith(error: VaultFsError | null) {
      failWith = error
    },
  }
}

async function makeBuffer(text = 'function f() {}\n', options: Partial<FileBufferOptions> = {}) {
  const io = instrumented()
  const stat: Stat = await io.base.write(PATH, text)
  const drafts: FileDrafts | null = options.drafts ?? null
  const buffer = new FileBuffer(
    textFileStore(io.fs, PATH),
    { text, stat },
    {
      now: () => now,
      ...options,
      drafts,
    },
  )
  return { ...io, buffer }
}

async function disk(fs: VaultFS, path = PATH): Promise<string> {
  return (await fs.readText(path)).text
}

function recoveryStore(): RecoveryStore {
  const platform = createMemoryPlatform()
  return platform.recovery('vault-1')
}

describe('FileBuffer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('saves a change after the delay, with the stat it read as the condition', async () => {
    const { buffer, writes, base } = await makeBuffer()
    const before = buffer.getFile().stat
    buffer.edit('function f() { return 1 }\n')
    expect(buffer.getView().status.kind).toBe('dirty')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1)
    expect(writes).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => {
      expect(buffer.getView().status.kind).toBe('saved')
    })
    expect(writes).toHaveLength(1)
    expect(writes[0]?.opts).toEqual({ ifUnchanged: before })
    expect(await disk(base)).toBe('function f() { return 1 }\n')
    expect(buffer.getView().unsaved).toBe(false)
    expect(buffer.getView().savedAt).toEqual(now)
  })

  it('writes nothing when the text is what the file holds', async () => {
    const { buffer, writes } = await makeBuffer('a\n')
    buffer.edit('b\n')
    buffer.edit('a\n')
    expect(await buffer.flush()).toBe(true)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2)
    expect(writes).toHaveLength(0)
    expect(buffer.getView().status.kind).toBe('saved')
    expect(await buffer.flush()).toBe(true)
    expect(writes).toHaveLength(0)
  })

  it('keeps one write in flight and saves the latest text after it', async () => {
    const io = await makeBuffer('0')
    const release = io.hold()
    io.buffer.edit('1')
    const first = io.buffer.flush()
    io.buffer.edit('12')
    io.buffer.edit('123')
    const second = io.buffer.flush()
    expect(io.buffer.getView().status.kind).toBe('saving')
    release()
    expect(await first).toBe(true)
    expect(await second).toBe(true)
    expect(io.maxInFlight()).toBe(1)
    expect(await disk(io.base)).toBe('123')
    expect(io.writes.map((write) => write.text)).toEqual(['1', '123'])
  })

  it('reloads a clean buffer when the file changes elsewhere', async () => {
    const { buffer, base } = await makeBuffer('a')
    const revision = buffer.getView().revision
    await base.write(PATH, 'from elsewhere')
    await buffer.checkDisk()
    expect(buffer.getText()).toBe('from elsewhere')
    expect(buffer.getView().revision).toBe(revision + 1)
    expect(buffer.getView().status.kind).toBe('saved')
  })

  it('ignores the notice of its own write', async () => {
    const { buffer } = await makeBuffer('a')
    buffer.edit('b')
    await buffer.flush()
    const revision = buffer.getView().revision
    await buffer.checkDisk()
    expect(buffer.getView().revision).toBe(revision)
    expect(buffer.getText()).toBe('b')
  })

  describe('conflict', () => {
    async function conflicted() {
      const io = await makeBuffer('base')
      await io.base.write(PATH, 'theirs')
      io.buffer.edit('mine')
      expect(await io.buffer.flush()).toBe(false)
      const status = io.buffer.getView().status
      expect(status.kind).toBe('conflict')
      return io
    }

    it('never overwrites a file changed elsewhere, and stops saving until a choice', async () => {
      const { buffer, base, writes } = await conflicted()
      expect(await disk(base)).toBe('theirs')
      const status = buffer.getView().status
      expect(status.kind === 'conflict' && status.theirs.text).toBe('theirs')
      // Still editable: the text changes, nothing is written.
      buffer.edit('mine, more')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
      expect(buffer.getText()).toBe('mine, more')
      expect(writes).toHaveLength(0)
      expect(await disk(base)).toBe('theirs')
    })

    it('finds no conflict when the other text is the same as mine', async () => {
      const io = await makeBuffer('base')
      await io.base.write(PATH, 'same')
      io.buffer.edit('same')
      expect(await io.buffer.flush()).toBe(true)
      expect(io.buffer.getView().status.kind).toBe('saved')
      expect(io.writes).toHaveLength(0)
    })

    it('keep mine writes my text over theirs', async () => {
      const { buffer, base } = await conflicted()
      buffer.edit('mine, final')
      await buffer.keepMine()
      expect(buffer.getView().status.kind).toBe('saved')
      expect(await disk(base)).toBe('mine, final')
    })

    it('take theirs shows their text and drops mine', async () => {
      const { buffer, base } = await conflicted()
      const revision = buffer.getView().revision
      await buffer.takeTheirs()
      expect(buffer.getText()).toBe('theirs')
      expect(buffer.getView().revision).toBe(revision + 1)
      expect(buffer.getView().unsaved).toBe(false)
      expect(await disk(base)).toBe('theirs')
    })

    it('keep both writes mine to a dated copy beside it and shows theirs', async () => {
      const { buffer, base } = await conflicted()
      const copy = await buffer.keepBoth()
      expect(copy).toMatch(/^problems\/two-sum\/solutions\/solucao \(conflito .+\)\.js$/u)
      expect(await disk(base, copy ?? '')).toBe('mine\n')
      expect(await disk(base)).toBe('theirs')
      expect(buffer.getText()).toBe('theirs')
      expect(buffer.getView().status.kind).toBe('saved')
    })

    it('finds the conflict on a disk check while there are unsaved changes', async () => {
      const { buffer, base } = await makeBuffer('a')
      buffer.edit('mine')
      await base.write(PATH, 'theirs')
      await buffer.checkDisk()
      expect(buffer.getView().status.kind).toBe('conflict')
      expect(buffer.getText()).toBe('mine')
    })
  })

  describe('missing file', () => {
    it('stops at missing, can save a copy or discard', async () => {
      const io = await makeBuffer('a')
      await io.base.remove(PATH)
      io.buffer.edit('mine')
      expect(await io.buffer.flush()).toBe(false)
      expect(io.buffer.getView().status.kind).toBe('missing')
      const copy = await io.buffer.keepBoth()
      expect(copy).not.toBeNull()
      expect(await disk(io.base, copy ?? '')).toBe('mine\n')
      expect(io.buffer.getView().unsaved).toBe(false)
    })

    it('discard forgets the unsaved text', async () => {
      const io = await makeBuffer('a')
      await io.base.remove(PATH)
      io.buffer.edit('mine')
      await io.buffer.checkDisk()
      expect(io.buffer.getView().status.kind).toBe('missing')
      io.buffer.discard()
      expect(io.buffer.getView().unsaved).toBe(false)
      expect(await io.buffer.flush()).toBe(true)
    })
  })

  it('keeps the text on a storage error and tries again on the next change', async () => {
    const io = await makeBuffer('a')
    io.failWith(new VaultFsError('quota', PATH))
    io.buffer.edit('b')
    expect(await io.buffer.flush()).toBe(false)
    const status = io.buffer.getView().status
    expect(status.kind === 'error' && status.code).toBe('quota')
    expect(io.buffer.getText()).toBe('b')
    io.failWith(null)
    io.buffer.edit('bc')
    expect(await io.buffer.flush()).toBe(true)
    expect(await disk(io.base)).toBe('bc')
  })

  describe('device copy', () => {
    it('keeps a draft while unsaved and drops it once saved', async () => {
      const store = recoveryStore()
      const drafts = createFileDrafts(store)
      const io = await makeBuffer('a', { drafts })
      const release = io.hold()
      io.buffer.edit('b')
      await vi.advanceTimersByTimeAsync(DRAFT_DELAY_MS)
      const [entry] = drafts.list()
      expect(entry).toBeDefined()
      const draft = parseFileDraft(entry?.value ?? '')
      expect(draft).toMatchObject({ path: PATH, text: 'b', base: io.buffer.getFile().stat })
      expect(io.buffer.getView().draft.kind).toBe('kept')
      release()
      await io.buffer.flush()
      expect(drafts.list()).toEqual([])
      expect(io.buffer.getView().draft.kind).toBe('none')
    })

    it('writes the draft at once when the page hides', async () => {
      const drafts = createFileDrafts(recoveryStore())
      const io = await makeBuffer('a', { drafts })
      io.buffer.edit('b')
      io.buffer.keepDraftNow()
      expect(drafts.list()).toHaveLength(1)
    })

    it('does not keep a draft that is too large', async () => {
      const drafts = createFileDrafts(recoveryStore())
      const io = await makeBuffer('a', { drafts })
      io.buffer.edit('x'.repeat(MAX_DRAFT_CHARS))
      io.buffer.keepDraftNow()
      expect(drafts.list()).toEqual([])
      expect(io.buffer.getView().draft.kind).toBe('too-large')
    })

    it('reports a device that refuses the draft', async () => {
      const drafts: FileDrafts = {
        write: () => {
          throw new VaultFsError('quota')
        },
        remove: () => undefined,
        forget: () => undefined,
        list: () => [],
      }
      const io = await makeBuffer('a', { drafts })
      io.buffer.edit('b')
      io.buffer.keepDraftNow()
      expect(io.buffer.getView().draft).toEqual({ kind: 'failed', code: 'quota' })
    })
  })

  describe('recovery', () => {
    it('saves a draft whose file is as it found it', async () => {
      const io = instrumented()
      const stat = await io.base.write(PATH, 'a')
      const buffer = await recoverFileBuffer(
        textFileStore(io.fs, PATH),
        { v: 1, path: PATH, base: stat, text: 'from the closed page', at: now.toISOString() },
        { drafts: null },
      )
      expect(buffer.getView().unsaved).toBe(true)
      expect(await buffer.flush()).toBe(true)
      expect(await disk(io.base)).toBe('from the closed page')
    })

    it('meets the conflict when the file changed since the draft', async () => {
      const io = instrumented()
      const stat = await io.base.write(PATH, 'a')
      await io.base.write(PATH, 'changed elsewhere')
      const buffer = await recoverFileBuffer(
        textFileStore(io.fs, PATH),
        { v: 1, path: PATH, base: stat, text: 'from the closed page', at: now.toISOString() },
        { drafts: null },
      )
      expect(buffer.getView().status.kind).toBe('conflict')
      expect(buffer.getText()).toBe('from the closed page')
      expect(await disk(io.base)).toBe('changed elsewhere')
    })

    it('meets the missing flow when the file is gone', async () => {
      const io = instrumented()
      const stat = await io.base.write(PATH, 'a')
      await io.base.remove(PATH)
      const buffer = await recoverFileBuffer(
        textFileStore(io.fs, PATH),
        { v: 1, path: PATH, base: stat, text: 'lost?', at: now.toISOString() },
        { drafts: null },
      )
      expect(buffer.getView().status.kind).toBe('missing')
    })

    it('takes a draft into an open clean buffer, not one with changes of its own', async () => {
      const io = await makeBuffer('a')
      const draft = {
        v: 1 as const,
        path: PATH,
        base: io.buffer.getFile().stat,
        text: 'draft',
        at: now.toISOString(),
      }
      expect(await io.buffer.takeDraft(draft)).toBe(true)
      expect(io.buffer.getText()).toBe('draft')
      io.buffer.edit('mine')
      expect(await io.buffer.takeDraft({ ...draft, text: 'other' })).toBe(false)
    })
  })

  it('does nothing once disposed', async () => {
    const io = await makeBuffer('a')
    io.buffer.dispose()
    io.buffer.edit('b')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2)
    expect(io.writes).toHaveLength(0)
  })
})

describe('testsFileStore', () => {
  async function problem() {
    const fs = createMemoryVaultFS()
    const created = await createProblem(fs, { title: 'Two Sum' })
    const read = await readTests(fs, created.dir)
    if (read.status !== 'ok') throw new Error('expected tests')
    return { fs, dir: created.dir, read }
  }

  const withCase = (tests: ProblemTests): ProblemTests => ({
    ...tests,
    cases: [{ id: 'c1', name: 'básico', args: [[2, 7], 9], expected: [0, 1] }],
  })

  it('saves through saveTests, conditional on the text and stat it read', async () => {
    const { fs, dir, read } = await problem()
    const store = testsFileStore(fs, dir)
    const text = testsText(withCase(read.tests))
    const result = await store.save(text, { text: read.text, stat: read.stat })
    expect(result.status).toBe('saved')
    const again = await readTests(fs, dir)
    expect(again.status === 'ok' && again.tests.cases).toHaveLength(1)
  })

  it('reports a conflict with what the file holds now', async () => {
    const { fs, dir, read } = await problem()
    await fs.write(`${dir}/tests.json`, '{ "changed": true }\n')
    const store = testsFileStore(fs, dir)
    const result = await store.save(testsText(withCase(read.tests)), {
      text: read.text,
      stat: read.stat,
    })
    expect(result.status).toBe('conflict')
    expect(result.status === 'conflict' && result.theirs.text).toBe('{ "changed": true }\n')
  })

  it('reports a missing file', async () => {
    const { fs, dir, read } = await problem()
    await fs.remove(`${dir}/tests.json`)
    const store = testsFileStore(fs, dir)
    expect(await store.read()).toBeNull()
    const result = await store.save(testsText(withCase(read.tests)), {
      text: read.text,
      stat: read.stat,
    })
    expect(result.status).toBe('missing')
  })

  it('refuses text that is not valid tests', async () => {
    const { fs, dir, read } = await problem()
    const store = testsFileStore(fs, dir)
    await expect(store.save('{', { text: read.text, stat: read.stat })).rejects.toThrow()
  })
})
