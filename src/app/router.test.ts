import { describe, expect, it } from 'vitest'
import { parseHash, routeHref } from './router'

describe('hash routes', () => {
  it('reads Início and each settings section', () => {
    expect(parseHash('')).toEqual({ name: 'home' })
    expect(parseHash('#/')).toEqual({ name: 'home' })
    expect(parseHash('#/configuracoes/dados')).toEqual({ name: 'settings', section: 'dados' })
    expect(parseHash('#/configuracoes/sobre/')).toEqual({ name: 'settings', section: 'sobre' })
  })

  it('opens the first settings section for the settings path alone', () => {
    expect(parseHash('#/configuracoes')).toEqual({ name: 'settings', section: 'aparencia' })
  })

  it('falls back to Início for anything unknown', () => {
    expect(parseHash('#/notas')).toEqual({ name: 'home' })
    expect(parseHash('#/configuracoes/contas')).toEqual({ name: 'home' })
  })

  it('writes the links it reads', () => {
    for (const route of [
      { name: 'home' },
      { name: 'settings', section: 'aparencia' },
      { name: 'settings', section: 'dados' },
      { name: 'settings', section: 'sobre' },
    ] as const) {
      expect(parseHash(routeHref(route))).toEqual(route)
    }
    expect(routeHref({ name: 'settings', section: 'dados' })).toBe('#/configuracoes/dados')
  })
})
