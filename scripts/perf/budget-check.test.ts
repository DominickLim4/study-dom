import { describe, expect, it } from 'vitest'
import { checkBudget, measuresOf, type MeasuredFile } from './budget-check.ts'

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
