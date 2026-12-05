import { describe, expect, it } from 'vitest'
import { isFolderIconName } from '@/vault'
import { COMMON_FOLDER_ICONS } from './folder-icons'
import { ICON_CATALOG, ICON_GROUPS } from './icon-catalog'
import { searchIcons } from './icon-search'

describe('the folder icon catalog', () => {
  it('offers a few hundred icons, each once, under a name the vault stores', () => {
    expect(ICON_CATALOG.length).toBeGreaterThanOrEqual(300)
    const names = ICON_CATALOG.map((entry) => entry.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names.filter((name) => !isFolderIconName(name))).toEqual([])
    expect(ICON_CATALOG.every((entry) => ICON_GROUPS[entry.group] !== undefined)).toBe(true)
    expect(ICON_CATALOG.every((entry) => entry.words.trim() !== '')).toBe(true)
  })

  it('holds the icons that come with the first page, drawn the same', () => {
    for (const [name, icon] of Object.entries(COMMON_FOLDER_ICONS)) {
      expect(ICON_CATALOG.find((entry) => entry.name === name)?.icon).toBe(icon)
    }
  })

  it('is found by everyday Portuguese words', () => {
    const first = (query: string) => searchIcons(ICON_CATALOG, query)[0]?.name
    expect(first('química')).toBe('flask-conical')
    expect(first('faculdade')).toBe('graduation-cap')
    expect(searchIcons(ICON_CATALOG, 'musica').length).toBeGreaterThan(2)
    expect(searchIcons(ICON_CATALOG, 'viagem').length).toBeGreaterThan(2)
  })
})
