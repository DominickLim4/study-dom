import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import {
  BLOG_SETTINGS_PATH,
  archiveOf,
  cleanLabels,
  createPost,
  filterPosts,
  labelCounts,
  neighbours,
  pageOf,
  parseBlogSettings,
  parsePost,
  readBlog,
  writeBlogSettings,
  type BlogPost,
} from './blog'
import { frontmatterYamlOf, isFrontmatterYaml, setFrontmatterYaml } from './frontmatter-edit'

function post(path: string, date: string, labels: string[] = [], draft = false): BlogPost {
  return { path, title: path, date, time: null, labels, draft, body: '' }
}

describe('frontmatterYamlOf and setFrontmatterYaml', () => {
  it('writes words and dates plain, other text and lists as JSON, yes or no as booleans', () => {
    expect(frontmatterYamlOf('post')).toBe('post')
    expect(frontmatterYamlOf('2026-12-02')).toBe('2026-12-02')
    expect(frontmatterYamlOf('true')).toBe('"true"')
    expect(frontmatterYamlOf('Meu post: parte 1')).toBe('"Meu post: parte 1"')
    expect(frontmatterYamlOf('linha\nquebrada')).toBe('"linha\\nquebrada"')
    expect(frontmatterYamlOf(['a', 'b c'])).toBe('["a","b c"]')
    expect(frontmatterYamlOf(false)).toBe('false')
  })

  it('accepts only one-line values it can write', () => {
    expect(isFrontmatterYaml('"x"')).toBe(true)
    expect(isFrontmatterYaml('["x"]')).toBe(true)
    expect(isFrontmatterYaml('[1]')).toBe(false)
    expect(isFrontmatterYaml('{"a":1}')).toBe(false)
    expect(isFrontmatterYaml('a: b')).toBe(false)
    expect(isFrontmatterYaml('"a"\n')).toBe(false)
    expect(() => setFrontmatterYaml('', 'title', 'a: b')).toThrow(TypeError)
  })

  it('replaces a list on its line and leaves a value that reads the same', () => {
    const text = '---\ntitle: "Olá"\nlabels: [a]\n---\ncorpo\n'
    const labels = setFrontmatterYaml(text, 'labels', frontmatterYamlOf(['a', 'b']))
    expect(labels).toEqual({
      ok: true,
      changed: true,
      text: '---\ntitle: "Olá"\nlabels: ["a","b"]\n---\ncorpo\n',
    })
    expect(setFrontmatterYaml(text, 'title', frontmatterYamlOf('Olá'))).toMatchObject({
      changed: false,
    })
  })
})

describe('parsePost', () => {
  it('reads the fields of a post and leaves notes of other types', () => {
    const text =
      '---\ntype: post\ncreated: 2026-12-02T15:04:00\ntitle: "Primeiro"\ndate: 2026-11-30\nlabels: ["Rust", "rust", " Web "]\ndraft: false\n---\nCorpo\n'
    expect(parsePost('blog/a.md', text)).toEqual({
      path: 'blog/a.md',
      title: 'Primeiro',
      date: '2026-11-30',
      time: '15:04',
      labels: ['Rust', 'Web'],
      draft: false,
      body: 'Corpo\n',
    })
    expect(parsePost('blog/b.md', '---\ntype: note\n---\nx')).toBeNull()
    expect(parsePost('blog/c.md', 'sem frontmatter')).toBeNull()
  })

  it('keeps a post a draft unless it says draft: false', () => {
    for (const draft of ['', 'draft: "false"', 'draft: no', 'draft: 0', 'draft: true']) {
      const parsed = parsePost('blog/a.md', `---\ntype: post\n${draft}\n---\n`)
      expect(parsed?.draft).toBe(true)
    }
  })

  it('falls back to the file name and to the creation day for a missing or invalid date', () => {
    const parsed = parsePost(
      'blog/Sem nome.md',
      '---\ntype: post\ncreated: 2026-10-05T10:00:00\ndate: 2026-02-31\ntitle: 3\n---\n',
    )
    expect(parsed).toMatchObject({ title: 'Sem nome', date: '2026-10-05' })
  })

  it('cleans labels: texts only, trimmed, one spelling each, bounded', () => {
    expect(cleanLabels(['a', 2, null, ' b ', 'A', ''])).toEqual(['a', 'b'])
    expect(cleanLabels('solo')).toEqual(['solo'])
    expect(cleanLabels(Array.from({ length: 50 }, (_, i) => `l${String(i)}`))).toHaveLength(20)
  })
})

describe('views of the posts', () => {
  const posts = [
    post('blog/d.md', '2026-12-02', ['Rust', 'Web']),
    post('blog/c.md', '2026-11-20', ['rust']),
    post('blog/b.md', '2026-11-01'),
    post('blog/a.md', '2025-06-10', ['Web']),
  ]

  it('groups the archive by year and month, newest first, with counts', () => {
    expect(archiveOf(posts).map((year) => [year.year, year.count, year.months])).toEqual([
      [
        '2026',
        3,
        [
          { month: '2026-12', count: 1, posts: [{ path: 'blog/d.md', title: 'blog/d.md' }] },
          {
            month: '2026-11',
            count: 2,
            posts: [
              { path: 'blog/c.md', title: 'blog/c.md' },
              { path: 'blog/b.md', title: 'blog/b.md' },
            ],
          },
        ],
      ],
      [
        '2025',
        1,
        [{ month: '2025-06', count: 1, posts: [{ path: 'blog/a.md', title: 'blog/a.md' }] }],
      ],
    ])
  })

  it('counts labels ignoring case, by name', () => {
    expect(labelCounts(posts)).toEqual([
      { label: 'Rust', count: 2 },
      { label: 'Web', count: 2 },
    ])
  })

  it('filters by label and by month, pages and finds neighbours', () => {
    expect(filterPosts(posts, { label: 'RUST' }).map((p) => p.path)).toEqual([
      'blog/d.md',
      'blog/c.md',
    ])
    expect(filterPosts(posts, { month: '2026-11' })).toHaveLength(2)
    expect(pageOf(posts, 2, 3)).toMatchObject({ page: 2, pages: 2, posts: [posts[3]] })
    expect(pageOf(posts, 9, 3).page).toBe(2)
    expect(pageOf([], 1).pages).toBe(1)
    expect(neighbours(posts, 'blog/c.md')).toEqual({ newer: posts[0], older: posts[2] })
    expect(neighbours(posts, 'blog/x.md')).toEqual({ newer: null, older: null })
  })
})

describe('reading and writing the blog', () => {
  it('reads nothing from a vault without blog/', async () => {
    const fs = createMemoryVaultFS()
    expect(await readBlog(fs)).toEqual({
      settings: { title: 'Meu blog', description: '', author: '', about: '' },
      configured: false,
      posts: [],
    })
  })

  it('creates a dated draft and blog.md the first time, numbering a second post the same day', async () => {
    const fs = createMemoryVaultFS()
    const now = new Date(2026, 11, 2, 9, 30)
    const first = await createPost(fs, 'Novo post', now)
    const second = await createPost(fs, 'Novo post', now)
    expect([first, second]).toEqual(['blog/2026-12-02.md', 'blog/2026-12-02 2.md'])
    const blog = await readBlog(fs)
    expect(blog.configured).toBe(true)
    expect(blog.posts).toHaveLength(2)
    expect(blog.posts[0]).toMatchObject({
      title: 'Novo post',
      date: '2026-12-02',
      time: '09:30',
      labels: [],
      draft: true,
      body: '',
    })
  })

  it('writes the settings keeping other keys, and reads them back', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(BLOG_SETTINGS_PATH, '---\ntype: blog\ncolor: teal\n---\nAntigo\n')
    await writeBlogSettings(fs, {
      title: 'Caderno: notas',
      description: 'Uma linha\nsó',
      author: 'Ana',
      about: 'Sobre **mim**\r\n',
    })
    const text = (await fs.readText(BLOG_SETTINGS_PATH)).text
    expect(text).toBe(
      '---\ntype: blog\ncolor: teal\ntitle: "Caderno: notas"\ndescription: "Uma linha só"\nauthor: Ana\n---\nSobre **mim**\n',
    )
    expect(parseBlogSettings(text)).toEqual({
      title: 'Caderno: notas',
      description: 'Uma linha só',
      author: 'Ana',
      about: 'Sobre **mim**',
    })
  })

  it('refuses to write over a blog.md changed meanwhile', async () => {
    const fs = createMemoryVaultFS()
    const settings = { title: 'A', description: '', author: '', about: '' }
    await writeBlogSettings(fs, settings)
    const realRead = fs.readText.bind(fs)
    fs.readText = async (path) => {
      const read = await realRead(path)
      await fs.write(BLOG_SETTINGS_PATH, '---\ntype: blog\ntitle: B\n---\n')
      return read
    }
    await expect(writeBlogSettings(fs, settings)).rejects.toMatchObject({ code: 'changed' })
  })
})
