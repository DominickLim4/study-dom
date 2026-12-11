import { describe, expect, it } from 'vitest'
import {
  COURSES_FOLDER,
  COURSES_ID,
  coursesListPlace,
  coursesRecentKey,
  coursesScreen,
  coursesStartsTour,
  formatCourses,
  parseCourses,
  type CoursesLocation,
} from './places'

// Cursos' addresses below '#/courses', read and written the way the app's router treats a module's
// segment (src/app/router.ts, moduleRoute and routeHref's 'module' case): the path after the
// segment split at '/', each piece decoded (a piece that cannot be decoded makes the whole path
// empty), trailing slashes left out, the part after '?' given as typed; then each piece of what
// `format` gives encoded and joined with '/'. The addresses are the ones the app writes today
// (src/app/courses-shell.test.ts), so a device's links and history keep opening the same place.

const SEGMENT = '#/courses'

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

/** The location an address under '#/courses' gives. */
function read(address: string): CoursesLocation {
  const rest = address.slice(SEGMENT.length)
  const mark = rest.indexOf('?')
  const query = mark === -1 ? '' : rest.slice(mark + 1)
  const text = (mark === -1 ? rest : rest.slice(0, mark)).replace(/^\//, '').replace(/\/+$/, '')
  const segments = text === '' ? [] : text.split('/').map(decode)
  const path = segments.every((segment) => segment !== null) ? segments : []
  return parseCourses(path, query)
}

/** The address of a location. */
function href(location: CoursesLocation): string {
  const { path, query } = formatCourses(location)
  const encoded = path.map(encodeURIComponent).join('/')
  return `${SEGMENT}${encoded === '' ? '' : `/${encoded}`}${query === '' ? '' : `?${query}`}`
}

/** The address the app writes for what `address` opens. */
const written = (address: string): string => href(read(address))

describe('the addresses of Cursos', () => {
  it('writes each place the way it reads it', () => {
    for (const address of [
      '#/courses',
      '#/courses?categoria=Backend%2FPython',
      '#/courses?categoria=Ci%C3%AAncia+de+dados',
      '#/courses?sem-categoria',
      '#/courses/Grafos%20em%20Python',
      '#/courses/Grafos%20em%20Python/01-introdu%C3%A7%C3%A3o',
      '#/courses/py/aulas%2F02%20la%C3%A7os',
      '#/courses/py?modulo=Fun%C3%A7%C3%B5es+%26+mais',
      '#/courses/py?escrever',
      '#/courses/py/01-intro?escrever',
      '#/courses/py?modulo=Base&escrever',
    ]) {
      expect(written(address), address).toBe(address)
    }
  })

  it('reads an address written another way as the same place', () => {
    expect(written('#/courses/')).toBe('#/courses')
    expect(written('#/courses/py/')).toBe('#/courses/py')
    expect(written('#/courses/py/01-intro/')).toBe('#/courses/py/01-intro')
    expect(written('#/courses?categoria=Backend/Python')).toBe(
      '#/courses?categoria=Backend%2FPython',
    )
    expect(written('#/courses?categoria=%20Backend%20/%20Python%20')).toBe(
      '#/courses?categoria=Backend%2FPython',
    )
    expect(written('#/courses/py?modulo=%20Base%20')).toBe('#/courses/py?modulo=Base')
    expect(written('#/courses/py/?modulo=Base')).toBe('#/courses/py?modulo=Base')
    // The order of the two marks is the app's, whatever was typed; a value on the flag is ignored.
    expect(written('#/courses/py?escrever&modulo=Base')).toBe('#/courses/py?modulo=Base&escrever')
    expect(written('#/courses/py?escrever=0&modulo=Base')).toBe('#/courses/py?modulo=Base&escrever')
    expect(written('#/courses/py/01-intro?escrever=sim')).toBe('#/courses/py/01-intro?escrever')
  })

  it('leaves out what it does not understand, and falls back to the course or to the list', () => {
    // An unknown mark, an empty or a huge module: the course, as it is without them.
    expect(written('#/courses/py?outro=1')).toBe('#/courses/py')
    expect(written('#/courses/py?modulo=')).toBe('#/courses/py')
    expect(written(`#/courses/py?modulo=${'a'.repeat(301)}`)).toBe('#/courses/py')
    // A blank or huge lesson: the course's presentation.
    expect(written('#/courses/py/%20')).toBe('#/courses/py')
    expect(written(`#/courses/py/${'a'.repeat(301)}`)).toBe('#/courses/py')
    // A folder that is not one folder of courses/: the list.
    expect(written('#/courses/a%2Fb')).toBe('#/courses')
    expect(written('#/courses/..')).toBe('#/courses')
    expect(written('#/courses/../x')).toBe('#/courses')
    // A category that is not one: the whole list.
    for (const wrong of ['?categoria=', '?categoria=a//b', '?categoria=a/b/c/d/e', '?outro=1']) {
      expect(written(`#/courses${wrong}`), wrong).toBe('#/courses')
    }
  })

  it('reads two addresses the app never writes as the module router has them', () => {
    // A path that cannot be decoded is no path: the list (the app's own route opened the course).
    expect(written('#/courses/py/%E0%A4%A')).toBe('#/courses')
    // A category after an empty path is the category (the app's own route opened the whole list).
    expect(written('#/courses/?categoria=Backend')).toBe('#/courses?categoria=Backend')
  })

  it('keeps the lesson’s own slashes in its one segment, and the course’s folder alone', () => {
    // A lesson's target with a slash, typed with or without encoding it.
    expect(read('#/courses/py/aulas/02')).toEqual({
      screen: 'course',
      dir: 'courses/py',
      lesson: 'aulas/02',
    })
    expect(written('#/courses/py/aulas/02')).toBe('#/courses/py/aulas%2F02')
    expect(read('#/courses/py/01-intro?modulo=Base&escrever')).toEqual({
      screen: 'course',
      dir: 'courses/py',
      lesson: '01-intro',
      module: 'Base',
      write: true,
    })
    expect(read('#/courses?sem-categoria')).toEqual({ screen: 'list', category: '' })
    expect(read('#/courses?categoria=%20Backend%20/%20Python%20')).toEqual({
      screen: 'list',
      category: 'Backend/Python',
    })
  })

  it('writes the places the other areas send to: a lesson in its course, a course at a section', () => {
    expect(href({ screen: 'course', dir: 'courses/py', lesson: 'aulas/02' })).toBe(
      '#/courses/py/aulas%2F02',
    )
    expect(href({ screen: 'course', dir: 'courses/Py 3' })).toBe('#/courses/Py%203')
    expect(href({ screen: 'course', dir: 'courses/py', module: 'Base' })).toBe(
      '#/courses/py?modulo=Base',
    )
  })

  it('never throws, whatever it is given', () => {
    for (const [path, query] of [
      [['\u0000'], ''],
      [['py', ''], '%'],
      [[''], 'categoria=%E0'],
      [['a'.repeat(5000)], ''],
    ] as const) {
      expect(() => parseCourses(path, query)).not.toThrow()
    }
  })
})

describe('the list of courses from the navigation', () => {
  it('is the module’s place at its empty path, or at a category', () => {
    expect(coursesListPlace()).toEqual({ name: 'module', module: COURSES_ID, path: [], query: '' })
    expect(coursesListPlace('Backend/Python')).toEqual({
      name: 'module',
      module: COURSES_ID,
      path: [],
      query: 'categoria=Backend%2FPython',
    })
    expect(COURSES_ID).toBe('courses')
    expect(COURSES_FOLDER).toBe('courses')
  })
})

describe('one screen for a course', () => {
  const screenHref = (address: string) => href(coursesScreen(read(address)))

  it('whatever lesson, module or mode it shows', () => {
    const course = screenHref('#/courses/py')
    for (const address of [
      '#/courses/py/01-intro',
      '#/courses/py/02-lacos',
      '#/courses/py/01-intro?escrever',
      '#/courses/py?modulo=Base',
      '#/courses/py?escrever',
    ]) {
      expect(screenHref(address), address).toBe(course)
    }
  })

  it('another for another course, for the list, and for each category of the list', () => {
    const course = screenHref('#/courses/py')
    expect(screenHref('#/courses/go')).not.toBe(course)
    expect(screenHref('#/courses')).not.toBe(course)
    expect(screenHref('#/courses?categoria=Backend')).not.toBe(screenHref('#/courses'))
    expect(screenHref('#/courses?categoria=Backend')).not.toBe(
      screenHref('#/courses?sem-categoria'),
    )
  })
})

describe('what was opened last', () => {
  const key = (address: string) => coursesRecentKey(read(address))

  it('remembers a course and a lesson, each once, however they were shown', () => {
    expect(key('#/courses/Grafos')).toBe('course:courses/grafos')
    expect(key('#/courses/Grafos?modulo=Base')).toBe('course:courses/grafos')
    expect(key('#/courses/Grafos?escrever')).toBe('course:courses/grafos')
    expect(key('#/courses/Grafos/01-Intro')).toBe('lesson:courses/grafos#01-intro')
    expect(key('#/courses/grafos/01-intro?escrever')).toBe('lesson:courses/grafos#01-intro')
    expect(key('#/courses/Grafos%20em%20Python')).toBe('course:courses/grafos em python')
    expect(key('#/courses/Grafos%20em%20Python/01-Intro')).toBe(
      'lesson:courses/grafos em python#01-intro',
    )
  })

  it('does not remember the list', () => {
    expect(key('#/courses')).toBeNull()
    expect(key('#/courses?categoria=Backend')).toBeNull()
  })
})

describe('the guides of Cursos', () => {
  it('may start by themselves on the list and on a course', () => {
    for (const address of [
      '#/courses',
      '#/courses?categoria=Backend',
      '#/courses?sem-categoria',
      '#/courses/py',
      '#/courses/py/01-intro',
      '#/courses/py/01?escrever',
    ]) {
      expect(coursesStartsTour(read(address)), address).toBe(true)
    }
  })
})
