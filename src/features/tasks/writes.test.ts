import { describe, expect, it, vi } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { createIndex, createMemoryIndexCache, type IndexedTask } from '@/vault'
import { createTaskWriter, type TaskFeedback } from './writes'

const now = new Date(2026, 11, 1, 10, 0, 0)

async function setup(files: Record<string, string>, options: { flushes?: boolean } = {}) {
  const fs = createMemoryVaultFS()
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  const index = createIndex(fs, 'vault', createMemoryIndexCache())
  const tasks = await index.tasks()
  index.dispose()
  const reports: TaskFeedback[] = []
  const opened: string[] = []
  const flushed: string[] = []
  const deps = {
    fs,
    flushPending: (path: string) => {
      flushed.push(path)
      return Promise.resolve(options.flushes ?? true)
    },
    report: (feedback: TaskFeedback) => reports.push(feedback),
    openNote: (path: string) => opened.push(path),
    now: () => now,
  }
  return { fs, tasks, reports, opened, flushed, writer: createTaskWriter(deps), deps }
}

/** The same storage, with writes replaced. */
function withWrite(fs: VaultFS, write: VaultFS['write']): VaultFS {
  return {
    list: (...args) => fs.list(...args),
    stat: (...args) => fs.stat(...args),
    readText: (...args) => fs.readText(...args),
    readBytes: (...args) => fs.readBytes(...args),
    rename: (...args) => fs.rename(...args),
    remove: (...args) => fs.remove(...args),
    watch: (...args) => fs.watch(...args),
    write,
  }
}

function first(tasks: IndexedTask[]): IndexedTask {
  const task = tasks[0]
  if (task === undefined) throw new Error('no task')
  return task
}

async function text(fs: VaultFS, path: string): Promise<string> {
  return (await fs.readText(path)).text
}

describe('task writes', () => {
  it('saved: flushes the note first, changes the line and says so', async () => {
    const { fs, tasks, reports, flushed, writer } = await setup({
      'notes/a.md': 'Intro\r\n- [ ] heaps @due(2026-12-01)\r\n- [ ] grafos\r\n',
    })
    expect(await writer.toggle(first(tasks), true)).toBe('saved')
    expect(flushed).toEqual(['notes/a.md'])
    expect(await text(fs, 'notes/a.md')).toBe(
      'Intro\r\n- [x] heaps @due(2026-12-01) @done(2026-12-01)\r\n- [ ] grafos\r\n',
    )
    expect(reports).toEqual([{ message: 'Tarefa concluída.', tone: 'positive' }])
  })

  it('saved: sets a date and a priority', async () => {
    const { fs, tasks, reports, writer } = await setup({ 'a.md': '- [ ] heaps\n' })
    expect(await writer.setMeta(first(tasks), { due: '2026-12-02', priority: 'high' })).toBe(
      'saved',
    )
    expect(await text(fs, 'a.md')).toBe('- [ ] heaps @due(2026-12-02) @priority(high)\n')
    expect(reports.at(-1)?.message).toBe('Tarefa atualizada.')
  })

  it('stale: the line changed since the index read it; nothing is written', async () => {
    const { fs, tasks, reports, writer } = await setup({ 'a.md': '- [ ] heaps\n' })
    await fs.write('a.md', '- [ ] heaps binários\n')
    expect(await writer.toggle(first(tasks), true)).toBe('stale')
    expect(await text(fs, 'a.md')).toBe('- [ ] heaps binários\n')
    expect(reports).toEqual([{ message: 'A nota mudou; a lista foi atualizada', tone: 'negative' }])
  })

  it('missing: the note is gone', async () => {
    const { fs, tasks, reports, writer } = await setup({ 'notes/Heaps.md': '- [ ] heaps\n' })
    await fs.remove('notes/Heaps.md')
    expect(await writer.toggle(first(tasks), true)).toBe('missing')
    expect(reports[0]?.message).toBe('A nota Heaps não existe mais; a tarefa não foi alterada.')
  })

  it('unsaved: the editor could not save the note, so the task is left alone', async () => {
    const { fs, tasks, reports, writer } = await setup(
      { 'notes/Heaps.md': '- [ ] heaps\n' },
      { flushes: false },
    )
    expect(await writer.toggle(first(tasks), true)).toBe('unsaved')
    expect(await text(fs, 'notes/Heaps.md')).toBe('- [ ] heaps\n')
    expect(reports[0]?.message).toMatch(/^A nota Heaps tem texto que não pôde ser salvo/)
  })

  it('error: storage failed; the status line offers to try again, which works', async () => {
    const { fs, tasks, reports, deps } = await setup({ 'a.md': '- [ ] heaps\n' })
    let failing = true
    const flaky = withWrite(fs, (...args) =>
      failing ? Promise.reject(new VaultFsError('quota', args[0])) : fs.write(...args),
    )
    const writer = createTaskWriter({ ...deps, fs: flaky })
    expect(await writer.toggle(first(tasks), true)).toBe('error')
    expect(await text(fs, 'a.md')).toBe('- [ ] heaps\n')
    const failure = reports[0]
    expect(failure?.message).toBe('Não foi possível gravar a tarefa.')
    expect(failure?.action?.label).toBe('Tentar de novo')

    failing = false
    failure?.action?.run()
    await vi.waitFor(async () => {
      expect(await text(fs, 'a.md')).toBe('- [x] heaps @done(2026-12-01)\n')
    })
  })
})

describe('quick capture', () => {
  it('appends to the daily note and offers to open it', async () => {
    const { fs, reports, opened, flushed, writer } = await setup({})
    const outcome = await writer.capture('revisar heaps', { due: '2026-12-02', priority: 'low' })
    expect(outcome).toMatchObject({ ok: true, ref: { path: 'daily/2026-12-01.md' } })
    expect(flushed).toEqual(['daily/2026-12-01.md'])
    expect(await text(fs, 'daily/2026-12-01.md')).toMatch(
      /\n- \[ \] revisar heaps @due\(2026-12-02\) @priority\(low\)\n$/,
    )
    expect(reports[0]?.message).toBe('Tarefa anotada na nota de hoje.')
    reports[0]?.action?.run()
    expect(opened).toEqual(['daily/2026-12-01.md'])
  })

  it('refuses a daily note that ends inside an open code block, with its own message', async () => {
    const daily = '---\nid: x\n---\n```\ncódigo aberto\n'
    const { fs, reports, writer } = await setup({ 'daily/2026-12-01.md': daily })
    expect(await writer.capture('revisar', {})).toEqual({ ok: false, reason: 'blocked' })
    expect(await text(fs, 'daily/2026-12-01.md')).toBe(daily)
    expect(reports[0]?.message).toMatch(/termina dentro de um bloco de código/)
  })

  it('reports a failed write without claiming the task', async () => {
    const { reports, deps } = await setup({})
    const broken = createTaskWriter({
      ...deps,
      fs: withWrite(deps.fs, (path) => Promise.reject(new VaultFsError('quota', path))),
    })
    expect(await broken.capture('revisar', {})).toEqual({ ok: false, reason: 'error' })
    expect(reports[0]?.message).toBe('Não foi possível anotar a tarefa; o texto continua no campo.')
  })

  it('does not write over unsaved text of the daily note', async () => {
    const { reports, writer } = await setup({}, { flushes: false })
    expect(await writer.capture('revisar', {})).toEqual({ ok: false, reason: 'unsaved' })
    expect(reports[0]?.message).toMatch(/^A nota de hoje tem texto que não pôde ser salvo/)
  })
})
