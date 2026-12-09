import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { openNodeFolderVault } from '@/platform/node/folder'
import type { VaultFS } from '@/platform/types'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { createVault } from '@/vault/vault'
import { createStudyDomServer, SERVER_NAME } from './server'
import { memoryVault, sourceOf, vaultFiles } from './testing/memory-vault'
import type { VaultSource } from './vault'

const TOOLS = [
  'add_lesson',
  'create_course',
  'create_roadmap',
  'format_guide',
  'get_course',
  'get_roadmap',
  'list_courses',
  'list_roadmaps',
  'update_course',
  'update_lesson',
  'update_roadmap',
  'vault_overview',
  'write_lesson',
]
const EDITS = ['update_course', 'update_lesson', 'update_roadmap']

const ROADMAP = {
  title: 'Redes',
  blocks: [
    { title: 'Camadas', topics: [{ title: 'Modelo OSI' }, { title: 'TCP/IP' }] },
    { title: 'Transporte', topics: [{ title: 'TCP' }, { title: 'UDP' }] },
  ],
}

const COURSE = {
  title: 'Redes na prática',
  modules: [
    {
      title: 'Base',
      lessons: [{ title: 'Pacotes', markdown: 'Um pacote leva dados.\n' }, { title: 'Portas' }],
    },
  ],
}

async function connect(source: VaultSource) {
  const server = createStudyDomServer(source, {
    version: '0.0.0-test',
    now: () => new Date(Date.UTC(2026, 11, 8)),
  })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(clientSide)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args })
  const [first] = result.content
  return { error: result.isError === true, text: first?.type === 'text' ? first.text : '' }
}

const temps: string[] = []
afterEach(async () => {
  for (const dir of temps.splice(0)) await rm(dir, { recursive: true, force: true })
})

describe('study-dom MCP server', () => {
  it('offers exactly the thirteen tools, read-only ones and edits marked', async () => {
    const client = await connect(sourceOf(await memoryVault()))
    expect(client.getServerVersion()?.name).toBe(SERVER_NAME)
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual(TOOLS)
    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(40)
      const reads = [
        'vault_overview',
        'format_guide',
        'list_roadmaps',
        'get_roadmap',
        'list_courses',
        'get_course',
      ]
      expect(tool.annotations?.readOnlyHint).toBe(reads.includes(tool.name))
      // An edit replaces what exists (its previous version kept in the trash): clients may confirm.
      expect(tool.annotations?.destructiveHint).toBe(EDITS.includes(tool.name))
    }
    const create = tools.find((tool) => tool.name === 'create_roadmap')
    expect(create?.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
  })

  it('creates and reads back a roadmap and a course over the protocol', async () => {
    const fs = await memoryVault()
    const client = await connect(sourceOf(fs))

    const roadmap = await call(client, 'create_roadmap', ROADMAP)
    expect(roadmap).toMatchObject({ error: false })
    expect(roadmap.text).toContain('Caminho: tracks/Redes.md')
    expect((await call(client, 'get_roadmap', { roadmap: 'Redes' })).text).toContain(
      '## Transporte',
    )

    const course = await call(client, 'create_course', COURSE)
    expect(course.error).toBe(false)
    expect(course.text).toContain('courses/Redes na prática')
    expect((await call(client, 'list_courses')).text).toContain('1 pendente')
    expect((await call(client, 'vault_overview')).text).toContain('Roadmaps: 1')
    expect((await call(client, 'format_guide', { topic: 'course' })).text).toContain('```quiz')
  })

  it('answers a bad call with a tool error the model can act on, and writes nothing', async () => {
    const fs = await memoryVault()
    const client = await connect(sourceOf(fs))
    const extra = await call(client, 'create_roadmap', { ...ROADMAP, id: 'x' })
    expect(extra.error).toBe(true)
    const tooFew = await call(client, 'create_roadmap', {
      ...ROADMAP,
      blocks: ROADMAP.blocks.slice(1),
    })
    expect(tooFew.error).toBe(true)
    expect(tooFew.text).toContain('blocks')
    const missing = await call(client, 'get_course', { course: 'Nada' })
    expect(missing).toMatchObject({ error: true })
    expect(missing.text).toContain('Nada')
    expect(extra.text).toContain('id')
    expect(await vaultFiles(fs)).toEqual({})
  })

  it('refuses a folder that is not a vault', async () => {
    const client = await connect(sourceOf(createMemoryVaultFS()))
    const result = await call(client, 'vault_overview')
    expect(result.error).toBe(true)
    expect(result.text).toContain('não é um cofre')
  })

  it('works on a real folder and runs calls one at a time', async () => {
    const root = await mkdtemp(join(tmpdir(), 'study-dom-mcp-'))
    temps.push(root)
    const setup = await openNodeFolderVault(root)
    await createVault(setup, new Date(Date.UTC(2026, 11, 1)))
    await writeFile(join(root, 'notes-outside.txt'), 'x')
    const source: VaultSource = async () => {
      const fs: VaultFS = await openNodeFolderVault(root)
      return { fs, name: 'tmp', close: () => undefined }
    }
    const client = await connect(source)
    const [a, b] = await Promise.all([
      call(client, 'create_roadmap', ROADMAP),
      call(client, 'create_roadmap', ROADMAP),
    ])
    expect([a.error, b.error]).toEqual([false, false])
    expect((await readdir(join(root, 'tracks'))).sort()).toEqual(['Redes 2.md', 'Redes.md'])
    const created = await call(client, 'create_course', COURSE)
    expect(created.error).toBe(false)
    const added = await call(client, 'add_lesson', {
      course: 'courses/Redes na prática',
      title: 'Sockets',
      markdown: 'Um socket liga dois programas.\n',
    })
    expect(added.error).toBe(false)
    expect(
      (await call(client, 'get_course', { course: 'Redes na prática', lesson: 'Sockets' })).text,
    ).toContain('Um socket')

    const index = createIndex(setup, 'check', createMemoryIndexCache())
    try {
      expect((await index.tracks()).map((track) => track.title).sort()).toEqual(['Redes', 'Redes'])
      const [course] = await index.courses()
      expect(course?.lessons.map((lesson) => lesson.path !== null)).toEqual([true, false, true])
    } finally {
      index.dispose()
    }
  })

  it('edits a lesson, a course and a roadmap over the protocol, each from its revision', async () => {
    const fs = await memoryVault()
    const client = await connect(sourceOf(fs))
    await call(client, 'create_roadmap', ROADMAP)
    await call(client, 'create_course', COURSE)

    const lesson = await call(client, 'get_course', {
      course: 'Redes na prática',
      lesson: 'Pacotes',
    })
    const edited = await call(client, 'update_lesson', {
      course: 'Redes na prática',
      lesson: 'Pacotes',
      revision: revisionIn(lesson.text),
      markdown: 'Um pacote leva dados e um cabeçalho.\n',
    })
    expect(edited).toMatchObject({ error: false })
    expect(edited.text).toContain('Lixeira')

    const outline = await call(client, 'get_course', { course: 'Redes na prática' })
    const course = await call(client, 'update_course', {
      course: 'Redes na prática',
      revision: revisionIn(outline.text),
      title: 'Redes, na prática',
      removeLessons: ['Portas'],
    })
    expect(course).toMatchObject({ error: false })

    const roadmap = await call(client, 'get_roadmap', { roadmap: 'Redes' })
    const updated = await call(client, 'update_roadmap', {
      roadmap: 'Redes',
      revision: revisionIn(roadmap.text),
      title: 'Redes de computadores',
    })
    expect(updated).toMatchObject({ error: false })

    // The same revision again is a read that is no longer current: refused, nothing written.
    const again = await call(client, 'update_roadmap', {
      roadmap: 'tracks/Redes.md',
      revision: revisionIn(roadmap.text),
      title: 'Outro',
    })
    expect(again.error).toBe(true)
    expect(again.text).toContain('get_roadmap')
  })

  it('on a real folder, never writes over a lesson another program saves between the read and the write (rule 2)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'study-dom-mcp-race-'))
    temps.push(root)
    await createVault(await openNodeFolderVault(root), new Date(Date.UTC(2026, 11, 1)))
    const lessonFile = join(root, 'courses', 'Redes na prática', '01-pacotes.md')
    let raced = false
    const source: VaultSource = async () => {
      const real = await openNodeFolderVault(root)
      const fs: VaultFS = {
        list: (dir, opts) => real.list(dir, opts),
        stat: (path) => real.stat(path),
        readText: (path) => real.readText(path),
        readBytes: (path) => real.readBytes(path),
        rename: (from, to) => real.rename(from, to),
        remove: (path) => real.remove(path),
        watch: (on) => real.watch(on),
        write: async (path, data, opts) => {
          if (!raced && path.endsWith('01-pacotes.md') && opts?.ifUnchanged) {
            raced = true
            // The app (another program) saves the lesson right now.
            await writeFile(lessonFile, '---\ntype: lesson\n---\nSalvo pelo app, mais longo.\n')
          }
          return real.write(path, data, opts)
        },
      }
      return { fs, name: 'tmp', close: () => undefined }
    }
    const client = await connect(source)
    await call(client, 'create_course', COURSE)
    const lesson = await call(client, 'get_course', {
      course: 'Redes na prática',
      lesson: 'Pacotes',
    })
    const result = await call(client, 'update_lesson', {
      course: 'Redes na prática',
      lesson: 'Pacotes',
      revision: revisionIn(lesson.text),
      markdown: 'Do modelo.\n',
    })
    expect(raced).toBe(true)
    expect(result.error).toBe(true)
    expect(result.text).toContain('nada foi gravado')
    expect(await readFile(lessonFile, 'utf8')).toBe(
      '---\ntype: lesson\n---\nSalvo pelo app, mais longo.\n',
    )
  })

  it('is, to the app open on the same folder, an outside change it sees, and no reader ever gets half a file (rule 7)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'study-dom-mcp-app-'))
    temps.push(root)
    const app = await openNodeFolderVault(root)
    await createVault(app, new Date(Date.UTC(2026, 11, 1)))
    const source: VaultSource = async () => {
      const fs: VaultFS = await openNodeFolderVault(root)
      return { fs, name: 'tmp', close: () => undefined }
    }
    const client = await connect(source)
    await call(client, 'create_course', COURSE)
    const path = 'courses/Redes na prática/01-pacotes.md'
    const before = await readFile(join(root, path), 'utf8')
    const seen: string[] = []
    const stop = app.watch((paths) => seen.push(...paths))
    await new Promise((resolve) => setTimeout(resolve, 150))

    const lesson = await call(client, 'get_course', {
      course: 'Redes na prática',
      lesson: 'Pacotes',
    })
    const long = `${'Um pacote leva dados. '.repeat(20_000)}\n`
    const state = { reading: true }
    const reads: string[] = []
    const reader = (async () => {
      while (state.reading) reads.push(await readFile(join(root, path), 'utf8'))
    })()
    const result = await call(client, 'update_lesson', {
      course: 'Redes na prática',
      lesson: 'Pacotes',
      revision: revisionIn(lesson.text),
      markdown: long,
    })
    state.reading = false
    await reader
    expect(result.error).toBe(false)
    const after = await readFile(join(root, path), 'utf8')
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.every((text) => text === before || text === after)).toBe(true)
    await expect.poll(() => seen, { timeout: 3000 }).toContain(path)
    stop()
    app.retire()
  })

  it('edits nothing in a vault of a newer version (rule 6)', async () => {
    const fs = await memoryVault()
    const client = await connect(sourceOf(fs))
    await call(client, 'create_roadmap', ROADMAP)
    const shown = await call(client, 'get_roadmap', { roadmap: 'Redes' })
    const { text } = await fs.readText('.studydom/vault.json')
    await fs.write('.studydom/vault.json', text.replace('"schemaVersion": 1', '"schemaVersion": 2'))
    const before = await vaultFiles(fs)
    const result = await call(client, 'update_roadmap', {
      roadmap: 'Redes',
      revision: revisionIn(shown.text),
      title: 'Outro',
    })
    expect(result.error).toBe(true)
    expect(result.text).toContain('versão mais nova')
    expect(await vaultFiles(fs)).toEqual(before)
  })

  it('never edits a lesson that is a link to a file outside the vault (rule 6)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'study-dom-mcp-link-'))
    const outside = await mkdtemp(join(tmpdir(), 'study-dom-mcp-outside-'))
    temps.push(root, outside)
    await createVault(await openNodeFolderVault(root), new Date(Date.UTC(2026, 11, 1)))
    const source: VaultSource = async () => {
      const fs: VaultFS = await openNodeFolderVault(root)
      return { fs, name: 'tmp', close: () => undefined }
    }
    const client = await connect(source)
    await call(client, 'create_course', COURSE)
    const secret = join(outside, 'segredo.md')
    await writeFile(secret, '---\ntype: lesson\n---\nFora do cofre.\n')
    const lessonPath = join(root, 'courses', 'Redes na prática', '02-portas.md')
    await symlink(secret, lessonPath)
    const shown = await call(client, 'get_course', { course: 'Redes na prática', lesson: 'Portas' })
    expect(shown.text).not.toContain('Fora do cofre')
    const result = await call(client, 'update_lesson', {
      course: 'Redes na prática',
      lesson: 'Portas',
      revision: '0'.repeat(32),
      markdown: 'Escrito pelo modelo.\n',
    })
    expect(result.error).toBe(true)
    expect(await readFile(secret, 'utf8')).toBe('---\ntype: lesson\n---\nFora do cofre.\n')
  })
})

function revisionIn(text: string): string {
  const revision = /Revisão: ([0-9a-f]{32})/u.exec(text)?.[1]
  if (revision === undefined) throw new Error(`no revision in: ${text}`)
  return revision
}
