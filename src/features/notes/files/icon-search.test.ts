import { describe, expect, it } from 'vitest'
import { searchIcons } from './icon-search'

const CATALOG = [
  { name: 'book-open', words: 'livro aberto leitura estudo' },
  { name: 'flask-conical', words: 'frasco química laboratório' },
  { name: 'calculator', words: 'calculadora contas matemática' },
  { name: 'sigma', words: 'somatório matemática soma' },
]

const names = (found: readonly { name: string }[]) => found.map((icon) => icon.name)

describe('searchIcons', () => {
  it('gives every icon, in order, for an empty query', () => {
    expect(names(searchIcons(CATALOG, '  '))).toEqual(names(CATALOG))
  })

  it('finds by Portuguese words, accents and case ignored, the last word as a prefix', () => {
    expect(names(searchIcons(CATALOG, 'Quimica'))).toEqual(['flask-conical'])
    expect(names(searchIcons(CATALOG, 'mate'))).toEqual(['sigma', 'calculator'])
    expect(names(searchIcons(CATALOG, 'matemática soma'))).toEqual(['sigma'])
  })

  it('finds by the icon’s own name too', () => {
    expect(names(searchIcons(CATALOG, 'flask'))).toEqual(['flask-conical'])
    expect(names(searchIcons(CATALOG, 'book open'))).toEqual(['book-open'])
  })

  it('puts icons whose matching word comes earlier first', () => {
    expect(names(searchIcons(CATALOG, 'conta'))).toEqual(['calculator'])
    expect(names(searchIcons(CATALOG, 'lab'))).toEqual(['flask-conical'])
  })

  it('finds nothing for words no icon has', () => {
    expect(searchIcons(CATALOG, 'xyzzy')).toEqual([])
  })
})
