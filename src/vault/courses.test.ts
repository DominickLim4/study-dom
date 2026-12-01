import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { isVaultFsError } from '@/platform/types'
import {
  COURSE_LIMITS,
  courseDirOf,
  isCoursePath,
  lessonTarget,
  readOutline,
  resolveOutline,
} from './course-format'
import { readCourse, readCourseFrontmatter, readLesson, readLessonFrontmatter } from './courses'

const front = (...lines: string[]) => ['---', ...lines, '---', ''].join('\n')

describe('course paths', () => {
  it('knows course files and folders', () => {
    expect(isCoursePath('courses/Heap/course.md')).toBe(true)
    expect(isCoursePath('Courses/Heap/COURSE.md')).toBe(true)
    expect(isCoursePath('courses/course.md')).toBe(false)
    expect(isCoursePath('courses/Heap/x/course.md')).toBe(false)
    expect(courseDirOf('courses/Heap/01-a.md')).toBe('courses/Heap')
    expect(courseDirOf('courses/Heap')).toBeNull()
    expect(courseDirOf('notes/Heap/a.md')).toBeNull()
    expect(lessonTarget('courses/Heap/01-a.md')).toBe('01-a')
    expect(lessonTarget('courses/Heap/a.txt')).toBe('a.txt')
  })
})

describe('readOutline', () => {
  it('reads modules and lesson items in order', () => {
    const body = [
      'Apresentação com [[link solto]].',
      '',
      '- [[00-antes]]',
      '## Fundamentos',
      '',
      '- [[01-intro|Introdução]]',
      '- [[02-heap]] e um comentário',
      '  - [[03-aninhada]]',
      '1. [[04-numerada]]',
      '- ![[imagem.png]]',
      '- [[#Seção]]',
      '- texto [[05-nao]]',
      '```',
      '- [[06-codigo]]',
      '```',
      '## Prática ##',
      '* [[07-pratica]]',
      '- [[01-INTRO]]',
    ].join('\n')
    const outline = readOutline(body)
    expect(outline.modules).toEqual(['Fundamentos', 'Prática'])
    expect(outline.lessons).toEqual([
      { target: '00-antes', module: -1, line: 2 },
      { target: '01-intro', title: 'Introdução', module: 0, line: 5 },
      { target: '02-heap', module: 0, line: 6 },
      { target: '03-aninhada', module: 0, line: 7 },
      { target: '04-numerada', module: 0, line: 8 },
      { target: '07-pratica', module: 1, line: 16 },
    ])
    expect(outline.issues).toEqual([
      { field: 'outline', message: '"01-INTRO" is in the outline more than once' },
    ])
  })

  it('reports an outline without lessons and caps its size', () => {
    expect(readOutline('Só texto.\r\n').issues).toEqual([
      { field: 'outline', message: 'the outline names no lesson' },
    ])
    const many = Array.from(
      { length: COURSE_LIMITS.maxLessons + 5 },
      (_, index) => `- [[l${String(index)}]]`,
    )
    const modules = Array.from(
      { length: COURSE_LIMITS.maxModules + 2 },
      (_, i) => `## M${String(i)}`,
    )
    const outline = readOutline([...modules, ...many].join('\n'))
    expect(outline.lessons).toHaveLength(COURSE_LIMITS.maxLessons)
    expect(outline.modules).toHaveLength(COURSE_LIMITS.maxModules)
    expect(outline.lessons[0]?.module).toBe(COURSE_LIMITS.maxModules - 1)
    expect(outline.issues.map((issue) => issue.message)).toEqual([
      'too many modules; later lessons stay in the last one',
      'too many lessons; the rest are left out',
    ])
  })
})

describe('resolveOutline', () => {
  it('prefers the course folder, then the vault rule; drops repeats', () => {
    const files = new Map([
      ['courses/A/01-intro', 'courses/A/01-intro.md'],
      ['01-intro', 'courses/B/01-intro.md'],
      ['geral', 'notes/geral.md'],
      ['course', 'courses/A/course.md'],
    ])
    const lookups: string[] = []
    const resolve = (target: string, from: string) => {
      lookups.push(`${target} from ${from}`)
      const key = target.startsWith('./') ? `courses/A/${target.slice(2)}` : target
      return files.get(key) ?? null
    }
    const result = resolveOutline(
      'courses/A/course.md',
      [
        { target: '01-intro', module: 0, line: 0 },
        { target: 'geral', module: 0, line: 1 },
        { target: 'falta', module: 0, line: 2 },
        { target: 'course', module: 0, line: 3 },
        { target: 'courses/A/01-intro', module: 0, line: 4 },
      ],
      resolve,
    )
    expect(result.lessons.map((lesson) => lesson.path)).toEqual([
      'courses/A/01-intro.md',
      'notes/geral.md',
      null,
    ])
    expect(result.issues.map((issue) => issue.message)).toEqual([
      '"course" is the course itself',
      '"courses/A/01-intro" names a lesson already listed',
    ])
    expect(lookups).toContain('courses/A/01-intro from courses/A/course.md')
  })
})

describe('readCourseFrontmatter and readLessonFrontmatter', () => {
  it('reads every field of a course', () => {
    const raw = front(
      'type: course',
      'id: 01JE5Z1AXRQ2N4V6B8D0F2H4K6',
      'title: "  Heaps   e filas "',
      'level: iniciante',
      'language: pt-BR',
      'origin: { by: gerado, at: 2026-12-01 }',
    )
    expect(readCourseFrontmatter(raw)).toEqual({
      id: '01JE5Z1AXRQ2N4V6B8D0F2H4K6',
      title: 'Heaps e filas',
      level: 'iniciante',
      language: 'pt-BR',
      origin: { by: 'gerado', at: '2026-12-01' },
      issues: [],
    })
  })

  it('reports wrong fields one by one and never throws', () => {
    expect(readCourseFrontmatter(null).issues.map((issue) => issue.field)).toEqual([
      'type',
      'id',
      'title',
    ])
    expect(
      readCourseFrontmatter(
        front(
          'type: lesson',
          'id: [1]',
          'title: 3',
          'level: [x]',
          'language: português',
          'origin: x',
        ),
      ).issues.map((issue) => issue.field),
    ).toEqual(['type', 'id', 'title', 'level', 'language', 'origin'])
    expect(readCourseFrontmatter(front('title: [aberto')).issues.map((i) => i.field)).toEqual([
      'frontmatter',
    ])
    expect(readCourseFrontmatter(front('origin: { at: 2026-12-01T10:00:00Z }')).origin).toEqual({
      at: '2026-12-01T10:00:00Z',
    })
  })

  it('reads a lesson', () => {
    expect(
      readLessonFrontmatter(front('type: lesson', 'id: L1', 'course: C1', 'title: Intro')),
    ).toEqual({ id: 'L1', course: 'C1', title: 'Intro', issues: [] })
    expect(readLessonFrontmatter(front('type: course', 'course: [x]')).issues).toEqual([
      { field: 'type', message: 'type is not "lesson"' },
      { field: 'id', message: 'no id' },
      { field: 'title', message: 'no title of 1 to 200 characters' },
      { field: 'course', message: 'course is not the id of a course' },
    ])
    expect(readLessonFrontmatter(front('a: [')).issues.map((i) => i.field)).toEqual(['frontmatter'])
  })
})

describe('readCourse and readLesson', () => {
  async function vault() {
    const fs = createMemoryVaultFS()
    await fs.write(
      'courses/Heap/course.md',
      `${front('type: course', 'id: C1', 'title: Heap')}Intro.\n\n## Base\n\n- [[01-intro]]\n- [[02-falta|Ainda não]]\n- [[03-binaria]]\n`,
    )
    await fs.write(
      'courses/Heap/01-intro.md',
      `${front('type: lesson', 'id: L1', 'course: C1', 'title: Intro')}Texto.\n\n\`\`\`card\nid: c-1\nfront: a\nback: b\n\`\`\`\n`,
    )
    await fs.write('courses/Heap/03-binaria.md', Uint8Array.of(0xc3, 0x28))
    await fs.write('courses/Outro/01-intro.md', front('type: lesson', 'id: X'))
    return fs
  }

  it('reads the outline, the lessons that exist and the pending ones', async () => {
    const fs = await vault()
    const course = await readCourse(fs, 'courses/Heap')
    expect(course).toMatchObject({
      id: 'C1',
      title: 'Heap',
      dir: 'courses/Heap',
      path: 'courses/Heap/course.md',
      modules: ['Base'],
      issues: [],
      pending: [{ target: '02-falta', title: 'Ainda não', module: 0, line: 5 }],
    })
    expect(
      course.lessons.map((lesson) => [lesson.target, lesson.path, lesson.lesson?.issues]),
    ).toEqual([
      ['01-intro', 'courses/Heap/01-intro.md', []],
      ['02-falta', null, undefined],
      [
        '03-binaria',
        'courses/Heap/03-binaria.md',
        [{ field: 'file', message: 'the lesson is not UTF-8 text' }],
      ],
    ])
    const lesson = await readLesson(fs, 'courses/Heap/01-intro.md')
    expect(lesson).toMatchObject({ id: 'L1', course: 'C1', title: 'Intro', issues: [] })
    expect(lesson.activities.map((block) => block.activity?.id)).toEqual(['c-1'])
    expect((await readLesson(fs, 'courses/Heap/03-binaria.md')).issues[0]?.field).toBe('file')
  })

  it('tolerates a broken course.md and throws only when it is missing', async () => {
    const fs = await vault()
    await fs.write('courses/Ruim/course.md', Uint8Array.of(0xff))
    expect((await readCourse(fs, 'courses/Ruim')).issues).toEqual([
      { field: 'file', message: 'course.md is not UTF-8 text' },
    ])
    await fs.write('courses/Quebrado/course.md', '---\ntitle: [\n---\n- [[x]]\n')
    const broken = await readCourse(fs, 'courses/Quebrado')
    expect(broken.issues.map((issue) => issue.field)).toEqual(['frontmatter'])
    expect(broken.pending.map((entry) => entry.target)).toEqual(['x'])
    await expect(readCourse(fs, 'courses/Nada')).rejects.toSatisfy((error) =>
      isVaultFsError(error, 'not-found'),
    )
  })
})
