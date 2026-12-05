import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  COURSE_MEDIA_LIMITS,
  courseImageProblem,
  readCourseImage,
  storeCourseImage,
} from './course-media'
import { createLinkResolver, extractWikiLinks } from './links'
import { PACKAGE_LIMITS } from './package-format'
import { importPackage } from './packages'
import { writeZip } from './zip'
import { GIF, PNG, SVG } from './testing/deck-sample'

const DIR = 'courses/Heaps'
const encode = (text: string) => new TextEncoder().encode(text)

async function seed(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(`${DIR}/course.md`, '---\ntype: course\nid: C1\ntitle: Heaps\n---\n## Um\n')
  await fs.write(`${DIR}/01-a.md`, '---\ntype: lesson\n---\nTexto.\n')
  return fs
}

async function files(fs: VaultFS): Promise<string[]> {
  return (await fs.list('', { recursive: true }))
    .filter((entry) => entry.kind === 'file')
    .map((entry) => entry.path)
    .sort()
}

describe('storeCourseImage', () => {
  it('stores a checked image in the course’s assets folder and gives an embed the lesson resolves', async () => {
    const fs = await seed()
    const first = await storeCourseImage(fs, DIR, PNG, 'Captura de tela.png')
    const second = await storeCourseImage(fs, DIR, PNG, 'Captura de tela.png')
    expect(first).toEqual({
      kind: 'saved',
      path: `${DIR}/assets/Captura de tela.png`,
      ref: './assets/Captura de tela.png',
      embed: '![[./assets/Captura de tela.png]]',
    })
    expect(second).toMatchObject({ kind: 'saved', ref: './assets/Captura de tela 2.png' })
    expect((await fs.readBytes(`${DIR}/assets/Captura de tela.png`)).bytes).toEqual(PNG)
    const [link] = extractWikiLinks(first.kind === 'saved' ? first.embed : '')
    expect(link?.embed).toBe(true)
    const resolver = createLinkResolver(await files(fs))
    expect(resolver.resolve(link?.target ?? '', `${DIR}/01-a.md`)).toEqual({
      path: `${DIR}/assets/Captura de tela.png`,
      ambiguous: false,
    })
  })

  it('stays inside its own course: another course’s image of the same name is not taken', async () => {
    const fs = await seed()
    await fs.write('courses/Outro/course.md', '---\ntype: course\nid: C2\ntitle: Outro\n---\n')
    await fs.write('courses/Outro/assets/x.png', PNG)
    const stored = await storeCourseImage(fs, DIR, GIF, 'x.gif')
    expect(stored).toMatchObject({ kind: 'saved', ref: './assets/x.gif' })
    await storeCourseImage(fs, 'courses/Outro', GIF, 'x.gif')
    const resolver = createLinkResolver(await files(fs))
    expect(resolver.resolve('./assets/x.gif', `${DIR}/01-a.md`)?.path).toBe(`${DIR}/assets/x.gif`)
    expect(resolver.resolve('./assets/x.gif', 'courses/Outro/l.md')?.path).toBe(
      'courses/Outro/assets/x.gif',
    )
  })

  it('writes the reference relative to a lesson in a subfolder', async () => {
    const fs = await seed()
    expect(await storeCourseImage(fs, DIR, PNG, 'a.png', `${DIR}/extra/02-b.md`)).toMatchObject({
      ref: '../assets/a.png',
      embed: '![[../assets/a.png]]',
    })
  })

  it('keeps hostile names inside the assets folder, with a name a link can reach', async () => {
    const fs = await seed()
    for (const name of [
      '../../../.studydom/vault.json.png',
      '..\\..\\x.png',
      '/etc/passwd.png',
      'a|b#c^d[e].png',
      'nul\u0000l.png',
      'CON.png',
      '   .png',
    ]) {
      const stored = await storeCourseImage(fs, DIR, PNG, name)
      if (stored.kind !== 'saved') throw new Error(`${name}: ${stored.reason}`)
      expect(stored.path.startsWith(`${DIR}/assets/`), name).toBe(true)
      expect(stored.path.slice(`${DIR}/assets/`.length), name).not.toMatch(/[/\\|#^[\]\p{Cc}]/u)
    }
    expect((await files(fs)).filter((path) => !path.startsWith(`${DIR}/`))).toEqual([])
  })

  it('refuses a wrong type, a disguised file, a huge one, a full course and a folder that is no course', async () => {
    const fs = await seed()
    const refused = async (bytes: Uint8Array, name: string, dir = DIR) =>
      ((await storeCourseImage(fs, dir, bytes, name)) as { reason?: string }).reason
    expect(await refused(PNG, 'x.bmp')).toBe('type')
    expect(await refused(PNG, 'x.html')).toBe('type')
    expect(await refused(PNG, 'x.svg.html')).toBe('type')
    expect(await refused(PNG, 'semextensao')).toBe('type')
    expect(await refused(encode('<script>alert(1)</script>'), 'x.png')).toBe('content')
    expect(await refused(GIF, 'x.png')).toBe('content')
    expect(await refused(PNG, 'x.svg')).toBe('content')
    expect(await refused(new Uint8Array(0), 'x.png')).toBe('content')
    const big = new Uint8Array(COURSE_MEDIA_LIMITS.maxImageBytes + 1)
    big.set(PNG)
    expect(await refused(big, 'x.png')).toBe('too-large')
    expect(await refused(PNG, 'x.png', 'courses/Nada')).toBe('place')
    expect(await refused(PNG, 'x.png', 'notes')).toBe('place')
    expect(await refused(PNG, 'x.png', `${DIR}/assets`)).toBe('place')
    await fs.write(
      `${DIR}/assets/grande.png`,
      new Uint8Array(COURSE_MEDIA_LIMITS.maxCourseMediaBytes - 10),
    )
    expect(await refused(PNG, 'x.png')).toBe('course-full')
    expect((await files(fs)).filter((path) => path.includes('/assets/'))).toEqual([
      `${DIR}/assets/grande.png`,
    ])
  })

  it('stores an SVG with a script as a file, untouched, behind an image embed', async () => {
    const fs = await seed()
    const svg = encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    const stored = await storeCourseImage(fs, DIR, svg, 'diagrama.svg')
    expect(stored).toMatchObject({ kind: 'saved', embed: '![[./assets/diagrama.svg]]' })
    expect((await fs.readBytes(`${DIR}/assets/diagrama.svg`)).bytes).toEqual(svg)
    const read = await readCourseImage(fs, `${DIR}/assets/diagrama.svg`)
    expect(read).toMatchObject({ file: { type: 'image/svg+xml' } })
  })

  it('keeps its limits within what a content package carries', () => {
    expect(COURSE_MEDIA_LIMITS.maxImageBytes).toBeLessThanOrEqual(PACKAGE_LIMITS.maxImageBytes)
    expect(COURSE_MEDIA_LIMITS.maxCourseMediaBytes).toBeLessThanOrEqual(
      PACKAGE_LIMITS.maxTotalBytes,
    )
  })
})

describe('a course with images, as a content package', () => {
  /** The course folder of `fs` as a .zip package, every file at its vault path. */
  async function zipOf(fs: VaultFS): Promise<Uint8Array> {
    const entries = []
    for (const path of (await files(fs)).filter((file) => file.startsWith(`${DIR}/`))) {
      entries.push({ path, bytes: (await fs.readBytes(path)).bytes, mtime: 0 })
    }
    return writeZip(entries)
  }

  it('imports with its raster images under the existing rules', async () => {
    const fs = await seed()
    await fs.write(
      `${DIR}/course.md`,
      '---\ntype: course\nid: C1\ntitle: Heaps\n---\n## Um\n- [[01-a|A]]\n',
    )
    await fs.write(
      `${DIR}/01-a.md`,
      '---\ntype: lesson\nid: L1\ncourse: C1\ntitle: A\n---\n![[./assets/a.png]]\n',
    )
    await storeCourseImage(fs, DIR, PNG, 'a.png')
    await storeCourseImage(fs, DIR, GIF, 'b.gif')
    const other = createMemoryVaultFS()
    const result = await importPackage(other, { kind: 'zip', bytes: await zipOf(fs) })
    expect(result.status).toBe('imported')
    expect((await other.readBytes(`${DIR}/assets/a.png`)).bytes).toEqual(PNG)
    expect(await other.stat(`${DIR}/assets/b.gif`)).not.toBeNull()
  })

  it('is refused by the importer when it holds an SVG (packages carry PNG, JPEG, GIF and WebP)', async () => {
    const fs = await seed()
    await fs.write(
      `${DIR}/course.md`,
      '---\ntype: course\nid: C1\ntitle: Heaps\n---\n## Um\n- [[01-a|A]]\n',
    )
    await fs.write(
      `${DIR}/01-a.md`,
      '---\ntype: lesson\nid: L1\ncourse: C1\ntitle: A\n---\nTexto.\n',
    )
    await storeCourseImage(fs, DIR, SVG, 'c.svg')
    const result = await importPackage(createMemoryVaultFS(), {
      kind: 'zip',
      bytes: await zipOf(fs),
    })
    expect(result).toMatchObject({
      status: 'invalid',
      problems: [{ path: `${DIR}/assets/c.svg`, code: 'type' }],
    })
  })
})

describe('readCourseImage', () => {
  it('reads a course image with every check', async () => {
    const fs = await seed()
    await fs.write(`${DIR}/assets/a.png`, PNG)
    await fs.write(`${DIR}/assets/sub/b.svg`, SVG)
    await fs.write(`${DIR}/assets/falso.png`, encode('<html>'))
    await fs.write(`${DIR}/assets/c.bmp`, PNG)
    await fs.write(
      `${DIR}/assets/grande.gif`,
      new Uint8Array(COURSE_MEDIA_LIMITS.maxImageBytes + 1),
    )
    await fs.write('attachments/x.png', PNG)
    expect(await readCourseImage(fs, `${DIR}/assets/a.png`)).toEqual({
      file: { path: `${DIR}/assets/a.png`, bytes: PNG, type: 'image/png' },
    })
    expect(await readCourseImage(fs, `${DIR}/assets/sub/b.svg`)).toMatchObject({
      file: { type: 'image/svg+xml' },
    })
    const problem = async (path: string) =>
      ((await readCourseImage(fs, path)) as { problem?: { code: string } }).problem?.code
    expect(await problem(`${DIR}/assets/falso.png`)).toBe('content')
    expect(await problem(`${DIR}/assets/c.bmp`)).toBe('type')
    expect(await problem(`${DIR}/assets/grande.gif`)).toBe('too-large')
    expect(await problem(`${DIR}/assets/nada.png`)).toBe('missing')
    expect(await problem('attachments/x.png')).toBe('path')
    expect(await problem(`${DIR}/assets/../../../attachments/x.png`)).toBe('path')
    expect(await problem(`${DIR}/01-a.md`)).toBe('path')
    expect(await problem(`courses/assets/x.png`)).toBe('path')
  })
})

describe('courseImageProblem', () => {
  it('says why an image a lesson embeds would not show or not travel with the course', () => {
    expect(
      courseImageProblem(DIR, './assets/a.png', { path: `${DIR}/assets/a.png`, size: 10 }),
    ).toBeNull()
    expect(courseImageProblem(DIR, './assets/a.png', null)).toMatchObject({ code: 'missing' })
    expect(courseImageProblem(DIR, 'x.png', { path: 'attachments/x.png', size: 10 })).toMatchObject(
      {
        code: 'outside',
      },
    )
    expect(
      courseImageProblem(DIR, './assets/a.bmp', { path: `${DIR}/assets/a.bmp`, size: 10 }),
    ).toMatchObject({ code: 'type' })
    expect(
      courseImageProblem(DIR, './assets/a.png', {
        path: `${DIR}/assets/a.png`,
        size: COURSE_MEDIA_LIMITS.maxImageBytes + 1,
      }),
    ).toMatchObject({ code: 'too-large' })
    expect(
      courseImageProblem(DIR, 'Outra nota', { path: 'notes/Outra nota.md', size: 1 }),
    ).toBeNull()
  })
})
