import { describe, expect, it } from 'vitest'
import {
  checkBudget,
  checkForbidden,
  measuresOf,
  parseBudget,
  type MeasuredFile,
} from './budget-check.ts'

describe('checkBudget', () => {
  it('reports nothing when every measure is within its limit', () => {
    expect(checkBudget({ js: 100, css: 50 }, { js: { max: 100 }, css: { max: 60 } })).toEqual([])
  })

  it('reports each measure above its limit with its value and limit', () => {
    expect(checkBudget({ js: 101, css: 50 }, { js: { max: 100 }, css: { max: 60 } })).toEqual([
      { measure: 'js', value: 101, max: 100 },
    ])
  })

  it('refuses a budget that names a measure the measurement does not have', () => {
    expect(() => checkBudget({ js: 10 }, { js: { max: 100 }, worker: { max: 5 } })).toThrow(
      /worker/u,
    )
  })

  it('ignores measures the budget does not name', () => {
    expect(checkBudget({ js: 10, extra: 1e9 }, { js: { max: 100 } })).toEqual([])
  })
})

describe('measuresOf', () => {
  const file = (path: string, load: string, kind: MeasuredFile['kind'], gzip: number) => ({
    path,
    load,
    kind,
    gzip,
  })

  it('sums the first load by kind, the index worker and the whole shell group', () => {
    const files = [
      file('assets/index-a.js', 'initial', 'js', 100),
      file('assets/vendor-b.js', 'initial', 'js', 50),
      file('assets/index-c.css', 'initial', 'css', 20),
      file('assets/index.worker-d.js', 'shell', 'js', 30),
      file('fonts/x.woff2', 'shell', 'font', 7),
      file('index.html', 'shell', 'other', 3),
      file('assets/notes-e.js', 'notes', 'js', 900),
    ]
    expect(measuresOf(files)).toEqual({
      'initial-js': 150,
      'initial-css': 20,
      'index-worker': 30,
      'shell-total': 40,
    })
  })

  it('leaves out the index worker when the build has none, so the budget check refuses it', () => {
    const measured = measuresOf([file('assets/index-a.js', 'initial', 'js', 100)])
    expect(measured).not.toHaveProperty('index-worker')
    expect(() => checkBudget(measured, { 'index-worker': { max: 1 } })).toThrow(/index-worker/u)
  })
})

describe('parseBudget', () => {
  it('reads the limits and the files kept out of the first load', () => {
    expect(
      parseBudget({
        'initial-js': { max: 10 },
        forbiddenInitial: ['src/features/readings/route.tsx'],
      }),
    ).toEqual({
      limits: { 'initial-js': { max: 10 } },
      forbiddenInitial: ['src/features/readings/route.tsx'],
    })
    expect(parseBudget({ 'initial-js': { max: 10 } }).forbiddenInitial).toEqual([])
  })

  it('refuses what it does not understand', () => {
    expect(() => parseBudget({ forbiddenInitial: 'src/a.ts' })).toThrow(/forbiddenInitial/u)
    expect(() => parseBudget({ 'initial-js': 10 })).toThrow(/initial-js/u)
  })
})

describe('checkForbidden', () => {
  const chunk = (file: string, initial: boolean, modules: string[]) => ({ file, initial, modules })
  const chunks = [
    chunk('assets/index-a.js', true, ['src/main.tsx', 'src/features/readings/module.ts']),
    chunk('assets/route-b.js', false, [
      'src/features/readings/route.tsx',
      'src/features/readings/ReadingsScreen.tsx',
    ]),
  ]

  it('passes while each file is built and loaded on demand only', () => {
    expect(
      checkForbidden(chunks, [
        'src/features/readings/route.tsx',
        'src/features/readings/ReadingsScreen.tsx',
      ]),
    ).toEqual([])
  })

  it('names each file the first load carries, with the chunk that carries it', () => {
    const grown = [
      chunk('assets/index-a.js', true, ['src/main.tsx', 'src/features/readings/route.tsx']),
      ...chunks.slice(1),
    ]
    expect(checkForbidden(grown, ['src/features/readings/route.tsx'])).toEqual([
      { module: 'src/features/readings/route.tsx', chunk: 'assets/index-a.js' },
    ])
  })

  it('refuses a file the build does not have, so a renamed file does not pass unseen', () => {
    expect(() => checkForbidden(chunks, ['src/features/readings/Gone.tsx'])).toThrow(/Gone\.tsx/u)
  })

  describe('a path ending in "/" names every file under that folder (a library)', () => {
    const library = [
      chunk('assets/index-a.js', true, ['src/main.tsx', 'node_modules/yamlish/x.js']),
      chunk('assets/lazy-b.js', false, [
        'node_modules/yaml/browser/dist/public-api.js',
        'node_modules/yaml/browser/dist/parse/parser.js',
      ]),
    ]

    it('passes while every file under the folder loads on demand only', () => {
      expect(checkForbidden(library, ['node_modules/yaml/'])).toEqual([])
    })

    it('names a file under the folder the first load carries, with its chunk', () => {
      const grown = [
        chunk('assets/index-a.js', true, [
          'src/main.tsx',
          'node_modules/yaml/browser/dist/parse/parser.js',
        ]),
        ...library.slice(1),
      ]
      expect(checkForbidden(grown, ['node_modules/yaml/'])).toEqual([
        { module: 'node_modules/yaml/browser/dist/parse/parser.js', chunk: 'assets/index-a.js' },
      ])
    })

    it('refuses a folder no file of the build is under', () => {
      expect(() => checkForbidden(library, ['node_modules/gone/'])).toThrow(/node_modules\/gone\//u)
    })
  })
})
