import type { ComponentType } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { defineModule, type AnyModule, type HomeBlockSpec } from './module'
import { createModuleRegistry, loadHomeBlock } from './registry'

// Blocks a module adds to Início, as the registry checks and loads them.

const NONE = { slugs: [], areas: [] }
const Block: ComponentType = () => null

function homeBlock(id: string, overrides: Partial<HomeBlockSpec> = {}): HomeBlockSpec {
  return {
    id,
    label: `Bloco ${id}`,
    order: 35,
    load: () => Promise.resolve({ Block }),
    ...overrides,
  }
}

function withHome(id: string, blocks: readonly HomeBlockSpec[]): AnyModule {
  return defineModule({ id, label: id, home: blocks })
}

describe('Início blocks in the registry', () => {
  it('has no blocks for a set that declares none', () => {
    expect(createModuleRegistry([withHome('blog', [])], NONE).home).toEqual([])
  })

  it('keeps the blocks in the order of the module list, each module in its declared order', () => {
    const blog = withHome('blog', [homeBlock('blog-posts'), homeBlock('blog')])
    const quiet = defineModule({ id: 'quiet', label: 'quiet' })
    const decks = withHome('decks', [homeBlock('decks-due', { order: 5 })])

    const registry = createModuleRegistry([decks, quiet, blog], NONE)

    expect(registry.home.map(({ module, block }) => [module.id, block.id])).toEqual([
      ['decks', 'decks-due'],
      ['blog', 'blog-posts'],
      ['blog', 'blog'],
    ])
    expect(registry.home[0]?.module).toBe(decks)
  })

  it('refuses an id outside the rule the vault keeps', () => {
    for (const id of ['', 'Blog', 'blog_posts', 'blog.posts', '-blog', `blog-${'a'.repeat(36)}`]) {
      expect(() => createModuleRegistry([withHome('blog', [homeBlock(id)])], NONE)).toThrow(
        `module "blog": the block "${id}" must match ^[a-z0-9][a-z0-9-]{0,39}$`,
      )
    }
    expect(() =>
      createModuleRegistry([withHome('blog', [homeBlock(`blog-${'a'.repeat(35)}`)])], NONE),
    ).not.toThrow()
  })

  it('refuses an id that is not the module’s nor starts with "<module>-"', () => {
    for (const id of ['decks', 'blogs', 'blog-', 'posts-blog', 'blogposts']) {
      expect(() => createModuleRegistry([withHome('blog', [homeBlock(id)])], NONE)).toThrow(
        `module "blog": the block "${id}" must be "blog" or "blog-<name>"`,
      )
    }
  })

  it('refuses a block id given twice, within a module or across modules', () => {
    expect(() =>
      createModuleRegistry([withHome('blog', [homeBlock('blog-a'), homeBlock('blog-a')])], NONE),
    ).toThrow('module "blog": the block "blog-a" is declared twice')
    // A module called "blog-a" owns "blog-a" too.
    expect(() =>
      createModuleRegistry(
        [withHome('blog', [homeBlock('blog-a')]), withHome('blog-a', [homeBlock('blog-a')])],
        NONE,
      ),
    ).toThrow('module "blog-a": the block "blog-a" is declared twice')
  })

  it('refuses an id the app keeps for its own blocks', () => {
    expect(() =>
      createModuleRegistry([withHome('today', [homeBlock('today')])], {
        ...NONE,
        blocks: ['study-now', 'today'],
      }),
    ).toThrow('module "today": the block "today" is one of Início’s own')
  })

  it('refuses an order that is not a finite number', () => {
    for (const order of [Number.NaN, Number.POSITIVE_INFINITY, '35']) {
      const block = { ...homeBlock('blog'), order } as unknown as HomeBlockSpec
      expect(() => createModuleRegistry([withHome('blog', [block])], NONE)).toThrow(
        'module "blog": the block "blog" needs a finite order',
      )
    }
  })

  it('refuses an empty label', () => {
    for (const label of ['', '  ']) {
      expect(() =>
        createModuleRegistry([withHome('blog', [homeBlock('blog', { label })])], NONE),
      ).toThrow('module "blog": the block "blog" needs a label')
    }
  })
})

describe('loadHomeBlock', () => {
  it('loads a block once and keeps the result', async () => {
    const load = vi.fn(() => Promise.resolve({ Block }))
    const [entry] = createModuleRegistry(
      [withHome('sonda', [homeBlock('sonda', { load })])],
      NONE,
    ).home
    if (entry === undefined) throw new Error('the block is missing')

    const first = loadHomeBlock(entry)
    expect(loadHomeBlock(entry)).toBe(first)
    expect((await first).Block).toBe(Block)
    expect(loadHomeBlock(entry)).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('forgets a failed load, so the next try loads again', async () => {
    const failure = new Error('offline')
    const load = vi
      .fn<() => Promise<{ Block: ComponentType }>>()
      .mockRejectedValueOnce(failure)
      .mockImplementationOnce(() => {
        throw failure
      })
      .mockResolvedValue({ Block })
    const [entry] = createModuleRegistry(
      [withHome('sonda', [homeBlock('sonda', { load })])],
      NONE,
    ).home
    if (entry === undefined) throw new Error('the block is missing')

    await expect(loadHomeBlock(entry)).rejects.toBe(failure)
    await expect(loadHomeBlock(entry)).rejects.toBe(failure)
    expect((await loadHomeBlock(entry)).Block).toBe(Block)
    expect(load).toHaveBeenCalledTimes(3)
  })
})
