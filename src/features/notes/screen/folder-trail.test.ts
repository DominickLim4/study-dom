import { describe, expect, it } from 'vitest'
import { folderTrail } from './NoteView'

describe('folderTrail', () => {
  it("says the app's own folders by their names, the reading list's included", () => {
    expect(folderTrail('daily')).toBe('Diário')
    expect(folderTrail('drawings/rascunhos')).toBe('Desenhos / rascunhos')
    expect(folderTrail('reading')).toBe('Leituras')
    expect(folderTrail('projetos/ideias')).toBe('projetos / ideias')
  })
})
