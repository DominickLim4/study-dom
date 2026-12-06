import { describe, expect, it } from 'vitest'
import type { IndexedActivity, IndexedCourse, IndexedLesson } from '@/vault'
import { LOOSE_COUNT, pickLooseQuizzes } from './loose'

// Loose practice: a few quizzes of lessons already done, picked from the index's courses.

function quiz(id: string, facts: Partial<IndexedActivity> = {}): IndexedActivity {
  return { id, kind: 'quiz', attempts: 0, correct: null, everCorrect: false, ...facts }
}

function lesson(target: string, activities: IndexedActivity[], done = true): IndexedLesson {
  return {
    target,
    path: `courses/c/${target}.md`,
    title: `Aula ${target}`,
    module: -1,
    id: `l-${target}`,
    done,
    activities,
    brokenActivities: 0,
    issues: [],
  }
}

function course(title: string, lessons: IndexedLesson[]): IndexedCourse {
  return {
    path: `courses/${title}/course.md`,
    dir: `courses/${title}`,
    title,
    modules: [],
    lessons,
    done: lessons.filter((item) => item.done).length,
    total: lessons.length,
    next: null,
    size: 1,
    mtime: 1,
    issues: [],
  }
}

const keys = (picks: { key: string }[]) => picks.map((pick) => pick.key)

describe('pickLooseQuizzes', () => {
  it('takes quizzes of lessons done only, never exercises or cards', () => {
    const picks = pickLooseQuizzes([
      course('Python', [
        lesson('a', [
          quiz('q1'),
          { ...quiz('e1'), kind: 'exercise' },
          { ...quiz('k1'), kind: 'card' },
        ]),
        lesson('b', [quiz('q2')], false),
      ]),
    ])
    expect(picks).toEqual([
      {
        key: 'quiz:courses/c/a.md#q1',
        activity: 'q1',
        path: 'courses/c/a.md',
        lesson: 'Aula a',
        course: 'Python',
      },
    ])
  })

  it('puts a quiz last answered wrong first, then one never answered, then the oldest right one', () => {
    const picks = pickLooseQuizzes(
      [
        course('Python', [
          lesson('a', [
            quiz('right-new', { attempts: 1, correct: true, lastAt: '2026-11-30T10:00:00Z' }),
          ]),
          lesson('b', [
            quiz('right-old', { attempts: 1, correct: true, lastAt: '2026-10-01T10:00:00Z' }),
          ]),
          lesson('c', [quiz('never')]),
          lesson('d', [
            quiz('wrong', { attempts: 2, correct: false, lastAt: '2026-11-30T10:00:00Z' }),
          ]),
        ]),
      ],
      4,
    )
    expect(picks.map((pick) => pick.activity)).toEqual(['wrong', 'never', 'right-old', 'right-new'])
  })

  it('takes one quiz a lesson, at most LOOSE_COUNT, in the same order every time', () => {
    const many = course('Python', [
      lesson('a', [quiz('a1'), quiz('a2')]),
      lesson('b', [quiz('b1')]),
      lesson('c', [quiz('c1')]),
      lesson('d', [quiz('d1')]),
    ])
    const picks = pickLooseQuizzes([many])
    expect(picks).toHaveLength(LOOSE_COUNT)
    expect(picks.map((pick) => pick.activity)).toEqual(['a1', 'b1', 'c1'])
    expect(keys(pickLooseQuizzes([many]))).toEqual(keys(picks))
  })

  it('has nothing to give without a lesson done', () => {
    expect(pickLooseQuizzes([])).toEqual([])
    expect(pickLooseQuizzes([course('Python', [lesson('a', [quiz('q')], false)])])).toEqual([])
  })
})
