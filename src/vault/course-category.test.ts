import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  categoryKey,
  categoryTree,
  findCategory,
  itemsBelow,
  formatCourseCategory,
  isInCategory,
  parseCourseCategory,
  withCourseCategory,
  writeCourseCategory,
} from './course-category'
import { planCourse, CourseInputError } from './course-create'
import { readCourseFrontmatter } from './courses'
import { createIndex, whenIdle } from './indexer/core'
import { createMemoryIndexCache } from './indexer/memory-cache'
import type { VaultIndexHandle } from './indexer/types'
import { splitFrontmatter } from './notes'

const course = (extra: string) =>
  `---\ntype: course\nid: C1\ntitle: Heaps\n${extra}---\nApresentação.\n\n## Base\n- [[01-intro|Introdução]]\n`

describe('course category: reading', () => {
  it('reads a path of names, widest first, with spaces cleaned', () => {
    expect(parseCourseCategory('Backend/Python')).toEqual(['Backend', 'Python'])
    expect(parseCourseCategory('  Ciência  de dados / ML ')).toEqual(['Ciência de dados', 'ML'])
    expect(parseCourseCategory('C++')).toEqual(['C++'])
    expect(parseCourseCategory('A/B/C/D')).toEqual(['A', 'B', 'C', 'D'])
  })

  it('refuses what is not a category', () => {
    for (const value of [
      '',
      '   ',
      'Backend//Python',
      '/Backend',
      'Backend/',
      'A/B/C/D/E',
      'x'.repeat(61),
      'Back\u0000end',
      '<script>',
      42,
      true,
      null,
      ['Backend'],
      { name: 'Backend' },
    ]) {
      expect(parseCourseCategory(value), JSON.stringify(value)).toBeNull()
    }
  })

  it('compares names without case', () => {
    expect(categoryKey(['Backend', 'Python'])).toBe(categoryKey(['backend', 'PYTHON']))
    expect(isInCategory(['Backend', 'Python'], ['backend'])).toBe(true)
    expect(isInCategory(['Backend'], ['Backend', 'Python'])).toBe(false)
    expect(isInCategory(['Frontend', 'Python'], ['Backend'])).toBe(false)
    expect(formatCourseCategory(['Backend', 'Python'])).toBe('Backend/Python')
  })

  it('is read from course.md, and an invalid one is reported and left out', () => {
    const read = (text: string) => readCourseFrontmatter(splitFrontmatter(text).frontmatterRaw)
    expect(read(course('category: Backend/Python\n')).category).toEqual(['Backend', 'Python'])
    expect(read(course('category: "Backend/Python"\n')).category).toEqual(['Backend', 'Python'])
    const none = read(course(''))
    expect(none.category).toBeUndefined()
    expect(none.issues).toEqual([])

    for (const bad of ['category: 12\n', 'category: [a, b]\n', 'category: "a//b"\n']) {
      const facts = read(course(bad))
      expect(facts.category, bad).toBeUndefined()
      expect(facts.title, bad).toBe('Heaps')
      expect(
        facts.issues.map((issue) => issue.field),
        bad,
      ).toEqual(['category'])
    }
    expect(read(course('category:\n')).issues).toEqual([])
  })
})

describe('course category tree', () => {
  it('files items by category, names without case, the first spelling kept', () => {
    const items = [
      { id: 1, category: ['Backend', 'Python'] },
      { id: 2, category: undefined },
      { id: 3, category: ['backend', 'Go'] },
      { id: 4, category: ['Backend'] },
      { id: 5, category: ['Álgebra'] },
      { id: 6, category: ['BACKEND', 'python'] },
    ]
    const { root, uncategorized } = categoryTree(items, (item) => item.category)
    expect(uncategorized.map((item) => item.id)).toEqual([2])
    expect(root.total).toBe(5)
    expect(root.children.map((node) => node.names)).toEqual([['Álgebra'], ['Backend']])
    const backend = root.children[1]
    expect(backend?.items.map((item) => item.id)).toEqual([4])
    expect(backend?.total).toBe(4)
    expect(backend?.children.map((node) => node.names)).toEqual([
      ['Backend', 'Go'],
      ['Backend', 'Python'],
    ])
    const python = findCategory(root, ['backend', 'PYTHON'])
    expect(python?.items.map((item) => item.id)).toEqual([1, 6])
    expect(findCategory(root, ['Backend', 'Rust'])).toBeNull()
    expect(findCategory(root, [])).toBe(root)
    expect(backend === undefined ? [] : itemsBelow(backend).map((item) => item.id)).toEqual([
      4, 3, 1, 6,
    ])
  })
})

describe('course category: writing', () => {
  it('changes only the category line, keeping every other byte', () => {
    const text = '---\r\ntype: course\r\nid: C1 # mine\r\ntitle: "Heaps"\r\n---\r\nCorpo.\r\n'
    const set = withCourseCategory(text, ['Backend', 'Python'])
    expect(set).toEqual({
      ok: true,
      changed: true,
      text: '---\r\ntype: course\r\nid: C1 # mine\r\ntitle: "Heaps"\r\ncategory: "Backend/Python"\r\n---\r\nCorpo.\r\n',
    })
    if (!set.ok) return
    const again = withCourseCategory(set.text, ['Frontend'])
    expect(again.ok && again.text).toBe(
      text.replace('---\r\nCorpo', 'category: "Frontend"\r\n---\r\nCorpo'),
    )
    const removed = withCourseCategory(set.text, null)
    expect(removed.ok && removed.text).toBe(text)
    expect(withCourseCategory(set.text, ['Backend', 'Python'])).toEqual({
      ok: true,
      changed: false,
      text: set.text,
    })
  })

  it('refuses a frontmatter it cannot edit line by line, writing nothing', async () => {
    const fs = createMemoryVaultFS()
    const text = '---\ntype: course\ncategory:\n  - a\n---\n'
    await fs.write('courses/x/course.md', text)
    expect(await writeCourseCategory(fs, 'courses/x', ['Backend'])).toEqual({
      ok: false,
      reason: 'refused',
    })
    expect((await fs.readText('courses/x/course.md')).text).toBe(text)
  })

  it('writes the course.md of a folder, and says when there is none', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('courses/x/course.md', course(''))
    expect(await writeCourseCategory(fs, 'courses/x', ['Backend', 'Python'])).toEqual({
      ok: true,
      changed: true,
    })
    const { text } = await fs.readText('courses/x/course.md')
    expect(text).toBe(course('category: "Backend/Python"\n'))
    expect(await writeCourseCategory(fs, 'courses/x', ['Backend', 'Python'])).toEqual({
      ok: true,
      changed: false,
    })
    expect(await writeCourseCategory(fs, 'courses/nada', ['Backend'])).toEqual({
      ok: false,
      reason: 'not-found',
    })
    await expect(writeCourseCategory(fs, 'courses/x', ['a//b'])).rejects.toThrow(TypeError)
  })

  it('writes nothing when the file changed after it was read', async () => {
    const base = createMemoryVaultFS()
    await base.write('courses/x/course.md', course(''))
    const racing: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: async (path) => {
        const read = await base.readText(path)
        await base.write(path, course('level: x\n'))
        return read
      },
      readBytes: (path) => base.readBytes(path),
      write: (path, data, opts) => base.write(path, data, opts),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (onChange) => base.watch(onChange),
    }
    expect(await writeCourseCategory(racing, 'courses/x', ['Backend'])).toEqual({
      ok: false,
      reason: 'changed',
    })
    expect((await base.readText('courses/x/course.md')).text).toBe(course('level: x\n'))
  })

  it('is written by the course guide, and a wrong one is refused there', () => {
    const plan = planCourse({
      title: 'Python',
      category: ' Backend / Python ',
      modules: [{ title: 'M', lessons: [{ title: 'A' }] }],
    })
    const text = plan.plan.files[0]?.text ?? ''
    expect(text).toContain('\ncategory: "Backend/Python"\n')
    expect(readCourseFrontmatter(splitFrontmatter(text).frontmatterRaw).category).toEqual([
      'Backend',
      'Python',
    ])
    const plain = planCourse({ title: 'P', modules: [{ title: 'M', lessons: [{ title: 'A' }] }] })
    expect(plain.plan.files[0]?.text).not.toContain('category')
    expect(() =>
      planCourse({
        title: 'P',
        category: 'a//b',
        modules: [{ title: 'M', lessons: [{ title: 'A' }] }],
      }),
    ).toThrow(CourseInputError)
  })
})

describe('course category in the index', () => {
  const open: VaultIndexHandle[] = []
  afterEach(() => {
    for (const index of open.splice(0)) index.dispose()
  })

  it('lists every course, with its category or without one when it cannot be read', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('courses/a/course.md', course('category: Backend/Python\n'))
    await fs.write('courses/b/course.md', course('category: [1, 2]\n').replace('C1', 'C2'))
    await fs.write('courses/c/course.md', course('').replace('C1', 'C3'))
    await fs.write('courses/d/course.md', '---\ntype: course\ncategory: "a//b\n---\n')
    const before = await fs.readText('courses/b/course.md')
    const index = createIndex(fs, 'vault-1', createMemoryIndexCache(), {
      settleMs: 0,
      maxSettleMs: 0,
      saveDelayMs: 0,
      retryDelayMs: 5,
      progressIntervalMs: 0,
    })
    open.push(index)
    await whenIdle(index)
    const courses = await index.courses()
    expect(courses.map((item) => [item.dir, item.category ?? null])).toEqual([
      ['courses/a', ['Backend', 'Python']],
      ['courses/b', null],
      ['courses/c', null],
      ['courses/d', null],
    ])
    expect(courses[1]?.issues.map((issue) => issue.field)).toEqual(['category'])
    // Reading never rewrites the file.
    expect((await fs.readText('courses/b/course.md')).text).toBe(before.text)
  })
})
