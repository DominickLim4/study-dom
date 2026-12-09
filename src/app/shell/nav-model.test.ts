import { describe, expect, it } from 'vitest'
import { routeHref } from '@/app/router'
import {
  NAV_GROUPS,
  areaOf,
  countLabel,
  destinationLabel,
  destinationRoute,
  shownCount,
} from './nav-model'

describe('the sidebar groups', () => {
  it('go in the order of a study day, each destination once, Configurações apart', () => {
    expect(NAV_GROUPS.map((group) => [group.label, group.items.map(destinationLabel)])).toEqual([
      ['Hoje', ['Início', 'Tarefas', 'Revisão']],
      ['Biblioteca', ['Notas', 'Cursos', 'Roadmaps', 'Flashcards', 'Leituras']],
      ['Prática', ['Problemas', 'Questões']],
      ['Escrita', ['Blog']],
    ])
    const all = NAV_GROUPS.flatMap((group) => group.items)
    expect(new Set(all).size).toBe(all.length)
    expect(all).not.toContain('settings')
  })

  it('lead each destination to its screen', () => {
    const hrefs = NAV_GROUPS.flatMap((group) => group.items).map((name) =>
      routeHref(destinationRoute(name)),
    )
    expect(hrefs).toEqual([
      '#/',
      '#/tasks',
      '#/review',
      '#/notes',
      '#/courses',
      '#/tracks',
      '#/flashcards',
      '#/leituras',
      '#/problems',
      '#/questions',
      '#/blog',
    ])
    expect(routeHref(destinationRoute('settings'))).toBe('#/configuracoes/aparencia')
  })

  it('mark the area of nested things: a lesson its course, a statement its problem', () => {
    expect(areaOf({ name: 'note', path: 'notes/estruturas/Grafos.md' })).toBe('notes')
    expect(areaOf({ name: 'note', path: 'daily/2026-12-01.md' })).toBe('notes')
    expect(areaOf({ name: 'drawing', path: 'drawings/BFS.excalidraw' })).toBe('notes')
    expect(areaOf({ name: 'file', path: 'attachments/bfs.png' })).toBe('notes')
    // Estudar agora starts from Início and belongs to it.
    expect(areaOf({ name: 'study' })).toBe('home')
    expect(areaOf({ name: 'readings' })).toBe('readings')
    // Saúde dos dados is reached from Configurações › Dados.
    expect(areaOf({ name: 'health' })).toBe('settings')
    expect(areaOf({ name: 'trash' })).toBe('notes')
    expect(areaOf({ name: 'note', path: 'courses/grafos/01-introducao.md' })).toBe('courses')
    expect(areaOf({ name: 'course', dir: 'courses/grafos' })).toBe('courses')
    expect(areaOf({ name: 'note', path: 'problems/Ilhas/problem.md' })).toBe('problems')
    expect(areaOf({ name: 'problem', dir: 'problems/Ilhas' })).toBe('problems')
    expect(areaOf({ name: 'questions' })).toBe('questions')
    expect(areaOf({ name: 'questions', topic: 'courses/Go/aula.md' })).toBe('questions')
    expect(areaOf({ name: 'note', path: 'questions/Redes.md' })).toBe('questions')
    expect(areaOf({ name: 'note', path: 'tracks/Grafos do zero.md' })).toBe('tracks')
    expect(areaOf({ name: 'track', path: 'tracks/Grafos do zero.md' })).toBe('tracks')
    expect(areaOf({ name: 'decks', category: 'flashcards/Idiomas' })).toBe('decks')
    expect(areaOf({ name: 'deck', dir: 'flashcards/Idiomas/Verbos' })).toBe('decks')
    expect(areaOf({ name: 'note', path: 'flashcards/Idiomas/Verbos/deck.md' })).toBe('decks')
    expect(areaOf({ name: 'blog', label: 'Rust', month: null, page: 2 })).toBe('blog')
    expect(areaOf({ name: 'post', path: 'blog/2026-12-02.md' })).toBe('blog')
    expect(areaOf({ name: 'note', path: 'blog/2026-12-02.md' })).toBe('blog')
    expect(areaOf({ name: 'review', start: true })).toBe('review')
    expect(areaOf({ name: 'tasks', view: 'hoje' })).toBe('tasks')
    expect(areaOf({ name: 'settings', section: 'dados' })).toBe('settings')
    expect(areaOf({ name: 'home' })).toBe('home')
  })

  it('show a count only when something waits, and name it for a screen reader', () => {
    expect(shownCount(null)).toBeNull()
    expect(shownCount(undefined)).toBeNull()
    expect(shownCount(0)).toBeNull()
    expect(shownCount(4)).toBe(4)
    expect(countLabel('review', 1)).toBe(', 1 revisão para hoje')
    expect(countLabel('review', 12)).toBe(', 12 revisões para hoje')
    expect(countLabel('tasks', 3)).toBe(', 3 tarefas para hoje')
  })
})
