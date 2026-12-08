import { describe, expect, it } from 'vitest'
import { writeRoadmapCategory } from '@/vault/roadmap-categories'
import { vaultOverview } from './overview'
import { memoryVault, sourceOf } from './testing/memory-vault'
import { withVault } from './vault'

describe('vault_overview', () => {
  it('counts what the vault holds and lists the categories in use', async () => {
    const fs = await memoryVault()
    await fs.write('notes/Heap.md', '# Heap\n')
    await fs.write('notes/Grafo.md', '# Grafo\n')
    await fs.write(
      'courses/Python/course.md',
      '---\ntype: course\nid: C1\ntitle: "Python"\ncategory: Backend/Python\n---\n## Base\n\n- [[01-intro|Introdução]]\n- [[02-tipos|Tipos]]\n',
    )
    await fs.write(
      'courses/Python/01-intro.md',
      '---\ntype: lesson\ncourse: C1\ntitle: "Introdução"\n---\nOi.\n',
    )
    await fs.write(
      'tracks/Git.md',
      '---\ntype: track\ntitle: "Git"\ncategory: Ferramentas\n---\n# Git\n',
    )
    await writeRoadmapCategory(fs, 'tracks/Git.md', 'ferramentas')

    const { text } = await withVault(sourceOf(fs, 'Estudos'), (vault) => vaultOverview(vault))
    expect(text).toContain('Cofre: Estudos')
    expect(text).toContain('Notas: 2')
    expect(text).toContain('Cursos: 1 (2 aulas, 1 pendentes)')
    expect(text).toContain('Roadmaps: 1')
    expect(text).toContain('Categorias de curso: Backend/Python')
    expect(text).toMatch(/Categorias de roadmap: [Ff]erramentas\n/u)
  })

  it('says when there is nothing yet', async () => {
    const { text } = await withVault(sourceOf(await memoryVault()), (vault) => vaultOverview(vault))
    expect(text).toContain('Cursos: 0 (0 aulas, 0 pendentes)')
    expect(text).toContain('Categorias de curso: (nenhuma)')
  })
})
