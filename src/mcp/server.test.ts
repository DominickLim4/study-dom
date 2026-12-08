import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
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
  'vault_overview',
  'write_lesson',
]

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
  it('offers exactly the ten tools, with read-only ones marked', async () => {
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
      expect(tool.annotations?.destructiveHint).toBe(false)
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
})
