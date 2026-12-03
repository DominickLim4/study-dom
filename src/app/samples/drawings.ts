import { serializeDrawing, type DrawingElement, type DrawingScene } from '@/vault'

// Two small study diagrams for the example content, drawn element by element in Excalidraw's
// own shape and written by the vault's serializer. Invented here.

let seed = 7_000

function base(id: string, type: string, x: number, y: number, width: number, height: number) {
  seed += 13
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

function circle(id: string, x: number, y: number, label: string, fill: string): DrawingElement[] {
  return [
    { ...base(id, 'ellipse', x, y, 64, 64), backgroundColor: fill, fillStyle: 'hachure' },
    text(`${id}-label`, x + 24, y + 19, label),
  ]
}

function box(id: string, x: number, y: number, label: string, fill: string): DrawingElement[] {
  return [
    {
      ...base(id, 'rectangle', x, y, 150, 56),
      backgroundColor: fill,
      fillStyle: 'solid',
      roundness: { type: 3 },
    },
    text(`${id}-label`, x + 16, y + 16, label, 18),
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

const GRAPH: DrawingScene = {
  elements: [
    text('titulo', 40, 20, 'Grafo de exemplo: BFS a partir de 1', 26),
    ...circle('n1', 240, 100, '1', '#a5d8ff'),
    ...circle('n2', 110, 230, '2', '#b2f2bb'),
    ...circle('n3', 370, 230, '3', '#b2f2bb'),
    ...circle('n4', 40, 370, '4', '#ffec99'),
    ...circle('n5', 200, 370, '5', '#ffec99'),
    ...circle('n6', 440, 370, '6', '#ffec99'),
    arrow('a12', [250, 160], [160, 235]),
    arrow('a13', [295, 160], [385, 235]),
    arrow('a24', [125, 290], [80, 375]),
    arrow('a25', [160, 290], [220, 375]),
    arrow('a36', [415, 292], [460, 374]),
    text('niveis', 580, 120, 'Nível 0: 1\nNível 1: 2, 3\nNível 2: 4, 5, 6', 20),
    text('custo', 580, 240, 'Tempo O(V + E)\nEspaço O(V)', 20),
  ],
  files: {},
}

const GIT: DrawingScene = {
  elements: [
    text('titulo', 40, 20, 'Fluxo do Git: do arquivo ao GitHub', 26),
    ...box('trabalho', 40, 110, 'Área de trabalho', '#ffec99'),
    ...box('stage', 260, 110, 'Stage (index)', '#b2f2bb'),
    ...box('local', 480, 110, 'Repositório local', '#a5d8ff'),
    ...box('remoto', 700, 110, 'GitHub (remoto)', '#d0bfff'),
    arrow('add', [190, 138], [260, 138]),
    arrow('commit', [410, 138], [480, 138]),
    arrow('push', [630, 138], [700, 138]),
    text('add-l', 200, 80, 'git add', 16),
    text('commit-l', 415, 80, 'git commit', 16),
    text('push-l', 640, 80, 'git push', 16),
    arrow('pull', [775, 166], [555, 250]),
    text('pull-l', 600, 250, 'git pull (fetch + merge)', 16),
  ],
  files: {},
}

export const DRAWINGS = [
  { path: 'drawings/Exemplos/Grafo de exemplo.excalidraw', text: () => serializeDrawing(GRAPH) },
  { path: 'drawings/Exemplos/Fluxo do Git.excalidraw', text: () => serializeDrawing(GIT) },
] as const
