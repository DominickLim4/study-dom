// The two Excalidraw drawings of the demo vault, element by element in Excalidraw's own format
// (the shape the app reads and writes, see src/vault/drawings.ts). Invented for the demo.

let seed = 4_200

function base(id: string, type: string, x: number, y: number, width: number, height: number) {
  seed += 17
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
    groupIds: [] as string[],
    frameId: null,
    roundness: null as { type: number } | null,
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

function text(id: string, x: number, y: number, value: string, size = 20, color = '#1e1e1e') {
  const lines = value.split('\n')
  const longest = Math.max(...lines.map((line) => line.length))
  return {
    ...base(id, 'text', x, y, longest * size * 0.55, lines.length * size * 1.25),
    strokeColor: color,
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

function circle(id: string, x: number, y: number, label: string, fill: string) {
  return [
    { ...base(id, 'ellipse', x, y, 64, 64), backgroundColor: fill, fillStyle: 'hachure' },
    text(`${id}-t`, x + 25, y + 19, label, 20),
  ]
}

function box(id: string, x: number, y: number, w: number, label: string, fill: string) {
  return [
    {
      ...base(id, 'rectangle', x, y, w, 64),
      backgroundColor: fill,
      fillStyle: 'solid',
      roundness: { type: 3 },
    },
    text(`${id}-t`, x + 18, y + 20, label, 18),
  ]
}

function arrow(id: string, from: [number, number], to: [number, number], dashed = false) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  return {
    ...base(id, 'arrow', from[0], from[1], Math.abs(dx), Math.abs(dy)),
    strokeStyle: dashed ? 'dashed' : 'solid',
    points: [
      [0, 0],
      [dx, dy],
    ],
    lastCommittedPoint: null,
    startBinding: null,
    endBinding: null,
    startArrowhead: null,
    endArrowhead: 'arrow',
    elbowed: false,
  }
}

function file(elements: unknown[]): string {
  return `${JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'study-dom',
      elements,
      appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
      files: {},
    },
    null,
    2,
  )}\n`
}

const BFS = [
  text('titulo', 40, 10, 'BFS a partir de A: uma camada por vez', 26),
  ...circle('a', 300, 90, 'A', '#a5d8ff'),
  ...circle('b', 150, 220, 'B', '#b2f2bb'),
  ...circle('c', 300, 220, 'C', '#b2f2bb'),
  ...circle('d', 450, 220, 'D', '#b2f2bb'),
  ...circle('e', 80, 360, 'E', '#ffec99'),
  ...circle('f', 230, 360, 'F', '#ffec99'),
  ...circle('g', 520, 360, 'G', '#ffec99'),
  arrow('ab', [308, 145], [195, 228]),
  arrow('ac', [332, 154], [332, 220]),
  arrow('ad', [356, 145], [468, 228]),
  arrow('be', [165, 280], [120, 365]),
  arrow('bf', [195, 280], [245, 364]),
  arrow('dg', [490, 282], [540, 364]),
  arrow('cf', [295, 275], [270, 362], true),
  text('camadas', 640, 110, 'Camada 0: A\nCamada 1: B, C, D\nCamada 2: E, F, G', 20),
  text('fila', 640, 230, 'Fila: A │ B C D │ E F G', 20, '#1971c2'),
  text('custo', 640, 300, 'Tempo O(V + E)\nMemória O(V)', 20),
  text('nota', 80, 450, 'C → F (tracejada) é ignorada: F já foi descoberto por B.', 16, '#868e96'),
]

const ENCURTADOR = [
  text('titulo', 40, 10, 'Encurtador de links: caminho de uma leitura', 26),
  ...box('cliente', 40, 110, 140, 'Cliente', '#e9ecef'),
  ...box('api', 260, 110, 170, 'API (Python)', '#a5d8ff'),
  ...box('redis', 520, 40, 170, 'Redis (cache)', '#ffc9c9'),
  ...box('pg', 520, 190, 170, 'PostgreSQL', '#b2f2bb'),
  ...box('fila', 260, 300, 170, 'Fila de cliques', '#ffec99'),
  ...box('worker', 520, 340, 170, 'Consumidor', '#d0bfff'),
  arrow('c-api', [180, 142], [260, 142]),
  arrow('api-redis', [430, 128], [520, 82]),
  arrow('api-pg', [430, 158], [520, 210], true),
  arrow('api-fila', [345, 174], [345, 300]),
  arrow('fila-worker', [430, 340], [520, 372]),
  arrow('worker-pg', [605, 340], [605, 254]),
  text('l1', 190, 116, 'GET /x7k', 14, '#495057'),
  text('l2', 350, 64, '1. tenta o cache', 14, '#495057'),
  text('l3', 398, 204, '2. se faltar', 14, '#495057'),
  text('l4', 355, 240, 'registra o clique', 14, '#495057'),
  text('nota', 40, 450, 'Resposta 302 sai antes de o clique ser gravado: a fila absorve os picos.', 16, '#868e96'),
]

export const DRAWINGS: [path: string, text: string][] = [
  ['drawings/BFS em camadas.excalidraw', file(BFS)],
  ['drawings/Arquitetura do encurtador.excalidraw', file(ENCURTADOR)],
]
