import { describe, expect, it } from 'vitest'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import {
  dropSlot,
  endOf,
  lessonSlot,
  moduleRemoval,
  positionChoices,
  stepLesson,
  stepModule,
} from './structure'

function lesson(target: string, module: number): IndexedLesson {
  return {
    target,
    path: `courses/c/${target}.md`,
    title: target,
    module,
    done: false,
    activities: [],
    brokenActivities: 0,
    issues: [],
  }
}

function courseOf(modules: string[], lessons: IndexedLesson[]): IndexedCourse {
  return {
    path: 'courses/c/course.md',
    dir: 'courses/c',
    title: 'C',
    modules,
    lessons,
    done: 0,
    total: lessons.length,
    next: null,
    size: 1,
    mtime: 1,
    issues: [],
  }
}

// a (loose) | Base: b, c | Vazio: — | Prática: d
const course = courseOf(
  ['Base', 'Vazio', 'Prática'],
  [lesson('a', -1), lesson('b', 0), lesson('c', 0), lesson('d', 2)],
)

describe('where a lesson is, and where it can go', () => {
  it('reads a lesson’s module and position among that module’s lessons', () => {
    expect(lessonSlot(course, 'c')).toEqual({ module: 0, position: 1, count: 2 })
    expect(lessonSlot(course, 'A')).toEqual({ module: -1, position: 0, count: 1 })
    expect(lessonSlot(course, 'nenhuma')).toBeNull()
  })

  it('ends a module after its lessons, the moving lesson not counted', () => {
    expect(endOf(course, 0)).toBe(2)
    expect(endOf(course, 0, 'b')).toBe(1)
    expect(endOf(course, 1)).toBe(0)
  })

  it('offers each position of the lesson’s module, numbered from 1', () => {
    expect(positionChoices(course, 'b')).toEqual([1, 2])
    expect(positionChoices(course, 'd')).toEqual([1])
  })
})

describe('moving a lesson one place with the keyboard (↑ / ↓ on its handle)', () => {
  it('moves within its module', () => {
    expect(stepLesson(course, 'b', 1)).toEqual({ module: 0, position: 1 })
    expect(stepLesson(course, 'c', -1)).toEqual({ module: 0, position: 0 })
  })

  it('crosses into the next module at its start, empty ones included', () => {
    expect(stepLesson(course, 'c', 1)).toEqual({ module: 1, position: 0 })
    expect(stepLesson(course, 'a', 1)).toEqual({ module: 0, position: 0 })
  })

  it('crosses into the previous module at its end, and out of the first one to the loose ones', () => {
    expect(stepLesson(course, 'd', -1)).toEqual({ module: 1, position: 0 })
    expect(stepLesson(course, 'b', -1)).toEqual({ module: -1, position: 1 })
  })

  it('stops at either end of the outline', () => {
    expect(stepLesson(course, 'a', -1)).toBeNull()
    expect(stepLesson(course, 'd', 1)).toBeNull()
    expect(stepLesson(courseOf([], [lesson('x', -1)]), 'x', 1)).toBeNull()
  })
})

describe('dropping a dragged lesson', () => {
  it('lands before the lesson it is dropped on, counted without itself', () => {
    expect(dropSlot(course, 'b', { module: 0, before: null })).toEqual({ module: 0, position: 1 })
    expect(dropSlot(course, 'c', { module: 0, before: 'b' })).toEqual({ module: 0, position: 0 })
    expect(dropSlot(course, 'a', { module: 2, before: 'd' })).toEqual({ module: 2, position: 0 })
    expect(dropSlot(course, 'd', { module: 1, before: null })).toEqual({ module: 1, position: 0 })
  })

  it('is no move at all when the lesson would land where it is', () => {
    expect(dropSlot(course, 'b', { module: 0, before: 'b' })).toBeNull()
    expect(dropSlot(course, 'b', { module: 0, before: 'c' })).toBeNull()
    expect(dropSlot(course, 'c', { module: 0, before: null })).toBeNull()
  })

  it('ignores a place that is not in the course', () => {
    expect(dropSlot(course, 'b', { module: 7, before: null })).toBeNull()
    expect(dropSlot(course, 'b', { module: 0, before: 'd' })).toBeNull()
    expect(dropSlot(course, 'zz', { module: 0, before: null })).toBeNull()
  })
})

describe('modules', () => {
  it('steps a module up or down, not past either end', () => {
    expect(stepModule(course, 1, -1)).toEqual({ from: 1, to: 0 })
    expect(stepModule(course, 1, 1)).toEqual({ from: 1, to: 2 })
    expect(stepModule(course, 0, -1)).toBeNull()
    expect(stepModule(course, 2, 1)).toBeNull()
  })

  it('says where the lessons of a removed module go: the module before, or before the first', () => {
    expect(moduleRemoval(course, 2)).toEqual({ lessons: 1, into: 'Vazio' })
    expect(moduleRemoval(course, 0)).toEqual({ lessons: 2, into: null })
    expect(moduleRemoval(course, 9)).toBeNull()
  })
})
