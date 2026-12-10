import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startModules } from '@/app/modules'
import type { Route } from '@/app/router'
import { NAV_GROUPS } from '@/app/shell/nav-model'
import { guidesStrings } from './strings'
import { TOUR_IDS, isTourId, startingArea, tourIdFor, tourOf } from './tours'

describe('the guides of the areas', () => {
  // The app as it starts: its modules installed (Leituras is one).
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules()
  })
  afterEach(() => {
    stop()
  })

  it('cover every area of the navigation, Configurações and Perfil', () => {
    const areas = NAV_GROUPS.flatMap((group) => group.items)
    expect([...TOUR_IDS].sort()).toEqual([...areas, 'settings', 'profile', 'course'].sort())
    expect(isTourId('tracks')).toBe(true)
    expect(isTourId('music')).toBe(false)
  })

  it('have 3 to 6 steps, each with a title and a text, the first one pointing at something', () => {
    for (const id of TOUR_IDS) {
      const tour = tourOf(id)
      expect(tour.steps.length).toBeGreaterThanOrEqual(3)
      expect(tour.steps.length).toBeLessThanOrEqual(6)
      expect(tour.steps.length).toBe(guidesStrings.tours[id].length)
      expect(tour.steps[0]?.target).not.toBeNull()
      expect(tour.steps[0]?.optional).toBeUndefined()
      for (const step of tour.steps) {
        expect(step.title.trim()).not.toBe('')
        expect(step.text.length).toBeGreaterThan(20)
        expect(step.text.length).toBeLessThan(260)
      }
    }
  })

  it('are named after their area', () => {
    expect(tourOf('tracks').area).toBe('Roadmaps')
    expect(tourOf('home').area).toBe('Início')
  })

  it('name in Início’s guide only the areas shown in the navigation', () => {
    const say = (hidden: ReadonlySet<string>, target: string) =>
      tourOf('home', hidden).steps.find((step) => step.target === target)?.text ?? ''
    expect(say(new Set(), 'nav')).toContain('Problemas, Questões e Blog')
    const fewer = say(new Set(['decks', 'blog']), 'nav')
    expect(fewer).toContain('Leituras, Problemas e Questões')
    expect(fewer).not.toContain('Flashcards')
    expect(fewer).not.toContain('Blog')
    expect(say(new Set(), 'new')).toContain('um pacote de flashcards')
    expect(say(new Set(['decks', 'courses']), 'new')).not.toMatch(/flashcards|curso/u)
  })

  it('mark the steps whose part may not be on screen', () => {
    const notes = tourOf('notes').steps
    expect(notes.map((step) => step.optional === true)).toEqual([false, true, true, false, true])
    expect(notes[3]?.target).toBeNull()
  })

  it('belong to the area of what is shown, and start only on the area’s own screen', () => {
    expect(tourIdFor({ name: 'course', dir: 'courses/python' })).toBe('course')
    expect(tourIdFor({ name: 'course', dir: 'courses/python', lesson: '01' })).toBe('course')
    expect(tourIdFor({ name: 'note', path: 'courses/python/01.md' })).toBe('courses')
    expect(tourIdFor({ name: 'note', path: 'notes/a.md' })).toBe('notes')
    expect(startingArea({ name: 'tracks' })).toBe('tracks')
    // Leituras, a module, keeps the app's guide (until it declares its own), also at a reading.
    const readings = (path: string[]): Route => ({
      name: 'module',
      module: 'readings',
      path,
      query: '',
    })
    expect(startingArea(readings([]))).toBe('readings')
    expect(startingArea(readings(['reading', 'Redes.md']))).toBe('readings')
    expect(tourIdFor(readings(['reading', 'Redes.md']))).toBe('readings')
    expect(startingArea({ name: 'questions' })).toBe('questions')
    expect(startingArea({ name: 'questions', topic: 'questions/Redes.md' })).toBeNull()
    expect(startingArea({ name: 'health' })).toBeNull()
    expect(startingArea({ name: 'home' })).toBe('home')
    expect(startingArea({ name: 'settings', section: 'dados' })).toBe('settings')
    expect(startingArea({ name: 'blog', label: null, month: null, page: 1 })).toBe('blog')
    expect(startingArea({ name: 'notes', resume: true })).toBe('notes')
    expect(startingArea({ name: 'note', path: 'notes/a.md' })).toBe('notes')
    expect(startingArea({ name: 'note', path: 'courses/python/01.md' })).toBeNull()
    expect(startingArea({ name: 'review', start: false })).toBe('review')
    expect(startingArea({ name: 'review', start: true })).toBeNull()
    expect(startingArea({ name: 'course', dir: 'courses/python' })).toBe('course')
    expect(tourOf('course').area).toBe('Curso')
    expect(startingArea({ name: 'trash' })).toBeNull()
  })
})
