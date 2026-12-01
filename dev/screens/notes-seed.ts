// Synthetic study notes for the development screens. Invented content only.
import type { VaultFS, VaultPath } from '@/platform/types'
import { createDraftStore } from '@/features/notes/buffer/drafts'
import { openNote } from '@/features/notes/markdown/preserve'
import type { MemoryRecoveryDevice } from '@/platform/memory/memory'

const frontmatter = (id: string) => `---\nid: ${id}\ncreated: 2026-11-20T14:30:00.000Z\n---\n`

export const LONG_NOTE: VaultPath = 'notes/estruturas/Busca em largura.md'
export const GRAPHS: VaultPath = 'notes/estruturas/Grafos.md'
export const HEAPS: VaultPath = 'notes/estruturas/Heaps.md'
export const GONE: VaultPath = 'notes/Rascunho de revisão.md'

const LONG_BODY = `A busca em largura (BFS) percorre um grafo por camadas a partir de uma origem: primeiro os vizinhos diretos, depois os vizinhos deles, e assim por diante. Ver também [[Grafos]] e [[Busca em profundidade|DFS]].

## Ideia

1. Coloque a origem numa fila e marque-a como vista.
2. Enquanto a fila não estiver vazia:
   - retire o primeiro vértice;
   - enfileire os vizinhos ainda não vistos.

> A ordem de visita por camadas é o que garante o menor caminho em grafos sem pesos.

## Código

\`\`\`python
from collections import deque

def bfs(grafo, origem):
    vistos = {origem}
    fila = deque([origem])
    while fila:
        v = fila.popleft()
        for w in grafo[v]:
            if w not in vistos:
                vistos.add(w)
                fila.append(w)
    return vistos
\`\`\`

## Comparação

| Algoritmo | Estrutura | Menor caminho? |
| --- | --- | --- |
| BFS | fila | sim, sem pesos |
| DFS | pilha | não |
| Dijkstra | heap | sim, pesos não negativos |

![[bfs-camadas.png]]

## Complexidade

Tempo \`O(V + E)\` e espaço \`O(V)\`: cada vértice entra na fila uma vez e cada aresta é olhada uma vez (duas, se o grafo não tem direção).

## Revisão

- [x] anotar a prova de que a primeira visita é pelo menor caminho
- [ ] refazer o exercício do labirinto em grade
- [ ] comparar com [[Heaps]] no Dijkstra
- [ ] ler sobre BFS bidirecional

## Exercícios

O labirinto em grade é o caso clássico: cada célula livre é um vértice, e as arestas ligam células vizinhas. A distância até a saída é o número da camada em que ela aparece pela primeira vez. Guardar o pai de cada célula permite reconstruir o caminho no fim.

Para o problema das palavras (trocar uma letra por vez até chegar à palavra alvo), o grafo nem precisa existir em memória: os vizinhos de uma palavra são gerados na hora, trocando cada posição por cada letra do alfabeto.
`

const NOTES: Record<VaultPath, string> = {
  [LONG_NOTE]: frontmatter('01JF0000000000000000000001') + LONG_BODY,
  [GRAPHS]: `${frontmatter('01JF0000000000000000000002')}# Grafos\n\nUm grafo é um conjunto de vértices ligados por arestas.\n\n## Representação\n\nLista de adjacência para grafos esparsos; matriz para densos.\n`,
  [HEAPS]: `${frontmatter('01JF0000000000000000000003')}Um heap binário mantém o menor elemento na raiz.\n\n- inserir: \`O(log n)\`\n- remover o mínimo: \`O(log n)\`\n`,
  'notes/estruturas/Busca em profundidade.md': `${frontmatter('01JF0000000000000000000004')}A busca em profundidade segue um caminho até o fim antes de voltar.\n`,
  'notes/Revisão da semana.md': `${frontmatter('01JF0000000000000000000005')}- [ ] revisar [[Grafos]]\n- [ ] refazer dois problemas de heaps\n`,
  'daily/2026-11-30.md': `${frontmatter('01JF0000000000000000000006')}Estudei BFS e anotei dúvidas sobre o Dijkstra.\n`,
}

/** A small diagram of a graph in layers, drawn here so no image file is needed. */
async function layersPicture(): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(480, 200)
  const context = canvas.getContext('2d')
  if (context === null) return new Uint8Array()
  context.fillStyle = '#f9f9f9'
  context.fillRect(0, 0, 480, 200)
  const layers = [[240], [140, 340], [80, 200, 280, 400]]
  context.strokeStyle = '#9a9a96'
  context.lineWidth = 2
  layers.forEach((layer, depth) => {
    for (const x of layer) {
      const next = layers[depth + 1] ?? []
      for (const to of next.filter((candidate) => Math.abs(candidate - x) < 130)) {
        context.beginPath()
        context.moveTo(x, 40 + depth * 60)
        context.lineTo(to, 40 + (depth + 1) * 60)
        context.stroke()
      }
    }
  })
  layers.forEach((layer, depth) => {
    for (const x of layer) {
      context.beginPath()
      context.fillStyle = depth === 0 ? '#1b6e66' : '#ffffff'
      context.arc(x, 40 + depth * 60, 14, 0, Math.PI * 2)
      context.fill()
      context.stroke()
    }
  })
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

export async function seedNotes(fs: VaultFS): Promise<void> {
  for (const [path, text] of Object.entries(NOTES)) await fs.write(path, text)
  await fs.write('attachments/bfs-camadas.png', await layersPicture())
}

/**
 * Leaves unsaved edits as a page that closed would, so the app opens them: at a conflict
 * (`base` differs from the file), at the missing flow (the file is gone), or saved normally.
 */
export async function leaveDraft(
  device: MemoryRecoveryDevice,
  vaultId: string,
  fs: VaultFS,
  path: VaultPath,
  body: string,
  base: 'current' | 'stale',
): Promise<void> {
  const page = device.openPage()
  const stat = (await fs.stat(path)) ?? { size: 0, mtime: 0 }
  createDraftStore(page.recovery(vaultId)).write({
    v: 1,
    path,
    base: base === 'current' ? stat : { size: stat.size + 1, mtime: stat.mtime - 1 },
    frontmatterRaw: frontmatter('01JF0000000000000000000009'),
    doc: openNote(body).doc,
    at: new Date().toISOString(),
  })
  await page.close()
}

/** More of a study vault for the file tree: nested folders, an empty one, files that are not notes. */
export async function seedTree(fs: VaultFS): Promise<void> {
  const extra: Record<VaultPath, string> = {
    'notes/estruturas/árvores/Árvore AVL.md': `${frontmatter('01JF0000000000000000000011')}Rotações mantêm a altura em \`O(log n)\`. Ver [[Heaps]].\n`,
    'notes/estruturas/árvores/Árvore rubro-negra.md': `${frontmatter('01JF0000000000000000000012')}Cores e rotações. Comparar com [[Árvore AVL]].\n`,
    'notes/estruturas/árvores/B-tree 2.md': `${frontmatter('01JF0000000000000000000013')}Nós com muitas chaves.\n`,
    'notes/estruturas/árvores/B-tree 10.md': `${frontmatter('01JF0000000000000000000014')}Variações para disco.\n`,
    'notes/algoritmos/Ordenação por intercalação.md': `${frontmatter('01JF0000000000000000000015')}Dividir, ordenar e intercalar. Ver [[Grafos]] para outro exemplo de recursão.\n`,
    'notes/algoritmos/Programação dinâmica.md': '---\ntags: [dp\n---\nSubproblemas sobrepostos.\n',
    'notes/Rascunho antigo.md': `${frontmatter('01JF0000000000000000000016')}Ideias soltas.\n`,
    'notes/arquivo morto/Plano de 2025.md': `${frontmatter('01JF0000000000000000000017')}Metas antigas.\n`,
    'notes/leituras/.keep': '',
    'notes/Notas de aula.md': `${frontmatter('01JF0000000000000000000018')}Resumo da aula sobre árvores.\n`,
    'notes/algoritmos/Divisão e conquista.md': `${frontmatter('01JF0000000000000000000019')}Cada nota desta pasta liga a um problema resolvido.\n`,
  }
  for (const [path, text] of Object.entries(extra)) await fs.write(path, text)
  await fs.write('attachments/lista de exercícios.pdf', new Uint8Array(48_213).fill(37))
}
