import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { nodeVaultSource, parseArguments } from './cli'
import { ToolStateError } from './errors'

const temps: string[] = []
afterEach(async () => {
  for (const dir of temps.splice(0)) await rm(dir, { recursive: true, force: true })
})

describe('parseArguments', () => {
  it('reads --vault in both spellings', () => {
    expect(parseArguments([])).toEqual({ kind: 'serve' })
    expect(parseArguments(['--vault', '/cofre'])).toEqual({ kind: 'serve', vault: '/cofre' })
    expect(parseArguments(['--vault=/cofre'])).toEqual({ kind: 'serve', vault: '/cofre' })
    expect(parseArguments(['--help'])).toEqual({ kind: 'help' })
    expect(parseArguments(['--version'])).toEqual({ kind: 'version' })
  })

  it('refuses what it does not know', () => {
    for (const args of [['--vault'], ['--vault='], ['x'], ['--vault=/a', '--vault=/b']]) {
      expect(parseArguments(args).kind).toBe('invalid')
    }
  })
})

describe('nodeVaultSource', () => {
  const facts = { platform: 'darwin' as const, env: {}, home: '/home/ninguem' }

  it('opens the folder named and lets go of it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'study-dom-cli-'))
    temps.push(root)
    const source = nodeVaultSource({
      ...facts,
      argument: root,
      readFile: () => Promise.reject(new Error('unused')),
    })
    const folder = await source()
    expect(folder.name).toBe(basename(root))
    expect(await folder.fs.list('')).toEqual([])
    folder.close()
  })

  it('turns a missing folder into a message for the model', async () => {
    const source = nodeVaultSource({
      ...facts,
      readFile: () => Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })),
    })
    await expect(source()).rejects.toBeInstanceOf(ToolStateError)
    const named = nodeVaultSource({
      ...facts,
      argument: '/nao/existe/cofre',
      readFile: () => Promise.reject(new Error('unused')),
    })
    await expect(named()).rejects.toBeInstanceOf(ToolStateError)
  })
})
