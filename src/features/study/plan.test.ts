import { describe, expect, it } from 'vitest'
import type {
  IndexedCourse,
  IndexedLesson,
  IndexedTrack,
  IndexedTrackItem,
  PatternReport,
  PatternStats,
  ReviewItem,
} from '@/vault'
import { lessonInProgress, planStudy, type PlanInput } from './plan'

// What "Estudar agora" puts together: the reviews due, one problem, the next lesson.

function lesson(
  target: string,
  done: boolean,
  doneAt?: string,
  path?: string | null,
): IndexedLesson {
  return {
    target,
    path: path === undefined ? `courses/x/${target}.md` : path,
    title: `Aula ${target}`,
    module: -1,
    id: `l-${target}`,
    done,
    ...(doneAt === undefined ? {} : { doneAt }),
    activities: [],
    brokenActivities: 0,
    issues: [],
  }
}

function course(folder: string, lessons: IndexedLesson[]): IndexedCourse {
  return {
    path: `courses/${folder}/course.md`,
    dir: `courses/${folder}`,
    title: `Curso ${folder}`,
    id: `c-${folder}`,
    modules: [],
    lessons: lessons.map((item) =>
      item.path === null ? item : { ...item, path: `courses/${folder}/${item.target}.md` },
    ),
    done: lessons.filter((item) => item.done).length,
    total: lessons.length,
    next: null,
    size: 1,
    mtime: 1,
    issues: [],
  }
}

function stats(label: string, practice: PatternStats['practice']): PatternStats {
  return {
    label,
    problems: 2,
    tried: 1,
    solved: 0,
    firstTry: { solved: 0, tried: 1 },
    medianSolveMs: null,
    lastPracticeAt: null,
    daysSincePractice: null,
    practice,
  }
}

const NO_PATTERNS: PatternReport = { patterns: [], tried: 0, ready: false }

function dueProblem(slug: string): ReviewItem {
  return {
    key: `problem:p-${slug}`,
    kind: 'problem',
    id: `p-${slug}`,
    memory: null,
    preview: [],
    problem: {
      path: `problems/${slug}/problem.md`,
      dir: `problems/${slug}`,
      title: `Problema ${slug}`,
      paths: [],
    },
  }
}

function input(extra: Partial<PlanInput> = {}): PlanInput {
  return {
    review: { ready: false, due: 0, fresh: 0 },
    dueItems: [],
    patterns: NO_PATTERNS,
    courses: [],
    tracks: [],
    ...extra,
  }
}

describe('planStudy', () => {
  it('has the three steps in order, each empty with its reason when there is nothing', () => {
    expect(planStudy(input())).toEqual([
      { kind: 'empty', of: 'review', reason: 'nothing-due' },
      { kind: 'empty', of: 'problem', reason: 'no-problem' },
      { kind: 'empty', of: 'lesson', reason: 'no-course' },
    ])
  })

  it('reviews what the queue has ready', () => {
    const [review] = planStudy(input({ review: { ready: true, due: 7, fresh: 3 } }))
    expect(review).toEqual({ kind: 'review', due: 7, fresh: 3 })
  })

  it('redoes a due problem before practising the weakest pattern', () => {
    const report: PatternReport = {
      patterns: [
        stats('Grafos', {
          path: 'problems/g/problem.md',
          dir: 'problems/g',
          title: 'G',
          reason: 'unsolved',
        }),
      ],
      tried: 3,
      ready: true,
    }
    const due = planStudy(
      input({ dueItems: [dueProblem('a'), dueProblem('b')], patterns: report }),
    )[1]
    expect(due).toEqual({
      kind: 'problem',
      dir: 'problems/a',
      path: 'problems/a/problem.md',
      title: 'Problema a',
      id: 'p-a',
      reason: 'due',
    })
    const practice = planStudy(input({ patterns: report }))[1]
    expect(practice).toEqual({
      kind: 'problem',
      dir: 'problems/g',
      path: 'problems/g/problem.md',
      title: 'G',
      reason: 'unsolved',
      pattern: 'Grafos',
    })
  })

  it('names the weakest pattern only once the report can compare', () => {
    const report: PatternReport = {
      patterns: [
        stats('Pilhas', null),
        stats('Grafos', {
          path: 'problems/g/problem.md',
          dir: 'problems/g',
          title: 'G',
          reason: 'untried',
        }),
      ],
      tried: 1,
      ready: false,
    }
    expect(planStudy(input({ patterns: report }))[1]).toEqual({
      kind: 'problem',
      dir: 'problems/g',
      path: 'problems/g/problem.md',
      title: 'G',
      reason: 'untried',
    })
  })

  it('reads the next lesson of the course in progress', () => {
    const steps = planStudy(
      input({
        courses: [course('py', [lesson('a', true, '2026-12-01T10:00:00Z'), lesson('b', false)])],
      }),
    )
    expect(steps[2]).toEqual({
      kind: 'lesson',
      dir: 'courses/py',
      course: 'Curso py',
      target: 'b',
      path: 'courses/py/b.md',
      title: 'Aula b',
      id: 'l-b',
    })
  })
})

describe('lessonInProgress', () => {
  it('is the course with the latest lesson done that still has a lesson to read', () => {
    const older = course('old', [lesson('a', true, '2026-11-01T10:00:00Z'), lesson('b', false)])
    const newer = course('new', [lesson('a', true, '2026-12-01T10:00:00Z'), lesson('b', false)])
    const finished = course('all', [lesson('a', true, '2026-12-05T10:00:00Z')])
    expect(lessonInProgress([older, finished, newer], [])?.dir).toBe('courses/new')
  })

  it('skips lessons not written yet, and courses never begun', () => {
    const pending = course('p', [
      lesson('a', true, '2026-12-01T10:00:00Z'),
      lesson('b', false, undefined, null),
      lesson('c', false),
    ])
    expect(lessonInProgress([pending], [])?.target).toBe('c')
    const fresh = course('f', [lesson('a', false)])
    expect(lessonInProgress([fresh], [])).toBeNull()
  })

  it('falls back to a lesson of a roadmap block being studied', () => {
    const fresh = course('f', [lesson('a', false), lesson('b', false)])
    const item = (kind: IndexedTrackItem['kind'], path: string): IndexedTrackItem => ({
      target: path,
      node: 'n1',
      text: '',
      line: 0,
      kind,
      path,
      title: path,
      status: 'open',
    })
    const track: IndexedTrack = {
      path: 'tracks/Backend.md',
      title: 'Backend',
      items: [item('note', 'notes/x.md'), item('course', 'courses/f/course.md')],
      repeated: [],
      done: 0,
      total: 2,
      next: null,
      size: 1,
      mtime: 1,
      issues: [],
      format: 'roadmap',
      nodes: [
        {
          key: 'n0',
          title: 'Antes',
          kind: 'main',
          status: null,
          source: 'none',
          done: 0,
          total: 0,
          items: [0],
        },
        {
          key: 'n1',
          title: 'APIs',
          kind: 'main',
          status: 'doing',
          source: 'mark',
          done: 0,
          total: 1,
          items: [1],
        },
      ],
      roadmap: { done: 0, doing: 1, skipped: 0, total: 2, next: 'n1' },
    }
    expect(lessonInProgress([fresh], [track])).toEqual({
      kind: 'lesson',
      dir: 'courses/f',
      course: 'Curso f',
      target: 'a',
      path: 'courses/f/a.md',
      title: 'Aula a',
      id: 'l-a',
      roadmap: 'Backend',
    })
    // Without a block being studied, the roadmap says nothing.
    const idle = { ...track, nodes: track.nodes.map((node) => ({ ...node, status: null })) }
    expect(lessonInProgress([fresh], [idle])).toBeNull()
  })
})
