// Drawings for the development page: a small study diagram (breadth-first search on a graph),
// a note that embeds it, and a change left by a closed page that meets a newer file.
import type { MemoryRecoveryDevice } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { createDrawingDrafts } from '@/features/drawings/buffer/drafts'
import { readDrawing, serializeDrawing, type DrawingElement, type DrawingScene } from '@/vault'

export const BFS_DRAWING = 'drawings/Busca em largura.excalidraw'
export const BFS_NOTE = 'notes/Busca em largura.md'

let seed = 1000

function base(id: string, type: string, x: number, y: number, width: number, height: number) {
  seed += 7
  return {
    id,
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed,
    version: 1,
    versionNonce: seed,
    isDeleted: false,
    boundElements: null,
    updated: 1_796_000_000_000,
    link: null,
    locked: false,
  }
}

function text(id: string, x: number, y: number, value: string, size = 20): DrawingElement {
  const lines = value.split('\n')
  const longest = Math.max(...lines.map((line) => line.length))
  return {
    ...base(id, 'text', x, y, longest * size * 0.62, lines.length * size * 1.25),
    text: value,
    originalText: value,
    fontSize: size,
    fontFamily: 5,
    textAlign: 'left',
    verticalAlign: 'top',
    containerId: null,
    autoResize: true,
    lineHeight: 1.25,
  }
}

function node(id: string, x: number, y: number, label: string, fill: string): DrawingElement[] {
  return [
    { ...base(id, 'ellipse', x, y, 64, 64), backgroundColor: fill, fillStyle: 'hachure' },
    text(`${id}-label`, x + 25, y + 19, label),
  ]
}

function arrow(id: string, from: [number, number], to: [number, number]): DrawingElement {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  return {
    ...base(id, 'arrow', from[0], from[1], Math.abs(dx), Math.abs(dy)),
    points: [
      [0, 0],
      [dx, dy],
    ],
    startBinding: null,
    endBinding: null,
    startArrowhead: null,
    endArrowhead: 'arrow',
    elbowed: false,
  }
}

export const BFS_SCENE: DrawingScene = {
  elements: [
    text('title', 40, 20, 'Busca em largura a partir de A', 28),
    ...node('a', 220, 100, 'A', '#a5d8ff'),
    ...node('b', 100, 240, 'B', '#b2f2bb'),
    ...node('c', 340, 240, 'C', '#b2f2bb'),
    ...node('d', 40, 380, 'D', '#ffec99'),
    ...node('e', 200, 380, 'E', '#ffec99'),
    ...node('f', 420, 380, 'F', '#ffec99'),
    arrow('ab', [230, 160], [150, 245]),
    arrow('ac', [275, 160], [360, 245]),
    arrow('bd', [115, 300], [80, 385]),
    arrow('be', [150, 300], [215, 385]),
    arrow('cf', [390, 302], [440, 384]),
    { ...base('queue', 'rectangle', 560, 120, 300, 120), roundness: { type: 3 } },
    text('queue-title', 580, 136, 'Fila', 20),
    text('queue-items', 580, 176, 'A → B → C → D → E → F', 18),
    text('levels', 560, 280, 'Nível 0: A\nNível 1: B, C\nNível 2: D, E, F', 18),
  ],
  files: {},
}

export async function seedDrawings(fs: VaultFS): Promise<void> {
  await fs.write(BFS_DRAWING, serializeDrawing(BFS_SCENE))
  await fs.write(
    BFS_NOTE,
    '---\nid: 01JF0000000000000000000031\n---\n# Busca em largura\n\nVisita os vértices por camadas, usando uma fila. Cada vértice entra na fila uma vez.\n\n![[Busca em largura.excalidraw]]\n\nCusto: `O(V + E)` com lista de adjacência.\n',
  )
}

/** Leaves, as a page that closed would, a change made on an older version of the drawing. */
export async function leaveDrawingDraft(
  device: MemoryRecoveryDevice,
  vaultId: string,
  fs: VaultFS,
): Promise<void> {
  const file = await readDrawing(fs, BFS_DRAWING)
  const page = device.openPage()
  createDrawingDrafts(page.recovery(vaultId)).write({
    v: 1,
    path: BFS_DRAWING,
    base: { size: file.stat.size + 1, mtime: file.stat.mtime - 1 },
    scene: {
      elements: [
        ...BFS_SCENE.elements,
        {
          ...base('g', 'ellipse', 560, 400, 64, 64),
          backgroundColor: '#ffc9c9',
          fillStyle: 'hachure',
        },
        text('g-label', 585, 419, 'G'),
        arrow('fg', [484, 412], [560, 430]),
      ],
      files: {},
    },
    at: new Date().toISOString(),
  })
  await page.close()
}
