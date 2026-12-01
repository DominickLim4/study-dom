import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  DrawingFormatError,
  MAX_DRAWING_BYTES,
  createDrawing,
  isDrawingPath,
  isEmptyScene,
  keepBothDrawings,
  parseDrawing,
  readDrawing,
  sameScene,
  saveDrawing,
  sceneKey,
  serializeDrawing,
  type DrawingElement,
  type DrawingProblem,
  type DrawingScene,
} from './drawings'
import { expectUntouched, files } from './testing/fs-helpers'

function rect(id: string, extra: Record<string, unknown> = {}): DrawingElement {
  return {
    id,
    type: 'rectangle',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    seed: 7,
    version: 3,
    versionNonce: 991,
    updated: 1_700_000_000_000,
    index: 'a0',
    isDeleted: false,
    groupIds: [],
    boundElements: null,
    ...extra,
  }
}

function image(id: string, fileId: string): DrawingElement {
  return { ...rect(id), type: 'image', fileId, status: 'saved' }
}

const PNG = { id: 'f1', mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA', created: 1 }

/** A file as another Excalidraw writes it: different key order, extra fields, version 2. */
const FOREIGN = `{
  "source": "https://excalidraw.com",
  "version": 2,
  "type": "excalidraw",
  "elements": [
    { "type": "rectangle", "id": "r1", "x": 10, "y": 20, "width": 100, "height": 50,
      "angle": 0, "strokeColor": "#1e1e1e", "backgroundColor": "transparent", "seed": 7,
      "version": 12, "versionNonce": 4, "updated": 1, "isDeleted": false, "groupIds": [],
      "boundElements": null, "index": "Zz", "someFutureField": { "b": 1, "a": 2 } }
  ],
  "appState": { "gridSize": null, "viewBackgroundColor": "#fff8e7" },
  "files": {},
  "libraryItems": []
}`

async function problemOf(fs: VaultFS, path: string): Promise<DrawingProblem | 'none'> {
  try {
    await readDrawing(fs, path)
    return 'none'
  } catch (error) {
    if (error instanceof DrawingFormatError) return error.problem
    throw error
  }
}

describe('reading a drawing (D3)', () => {
  it('reads a file written by another Excalidraw, keeping every field', () => {
    const { scene, document } = parseDrawing(FOREIGN)
    expect(scene.elements).toHaveLength(1)
    expect(scene.elements[0]?.['someFutureField']).toEqual({ b: 1, a: 2 })
    expect(document['libraryItems']).toEqual([])
    expect(isEmptyScene(scene)).toBe(false)
  })

  it('accepts a byte order mark, a version 1 file and a file without version or lists', () => {
    expect(parseDrawing(`${String.fromCharCode(0xfeff)}${FOREIGN}`).scene.elements).toHaveLength(1)
    expect(parseDrawing('{"type":"excalidraw","version":1,"elements":[]}').scene.elements).toEqual(
      [],
    )
    const bare = parseDrawing('{"type":"excalidraw"}')
    expect(bare.scene).toEqual({ elements: [], files: {} })
    expect(isEmptyScene(bare.scene)).toBe(true)
  })

  it.each([
    ['', 'not-json'],
    ['{"type":"excalidraw",', 'not-json'],
    ['[]', 'not-drawing'],
    ['{"type":"excalidrawlib","libraryItems":[]}', 'not-drawing'],
    ['{"type":"excalidraw","version":3,"elements":[]}', 'newer-version'],
    ['{"type":"excalidraw","version":"2","elements":[]}', 'invalid'],
    ['{"type":"excalidraw","version":2,"elements":{}}', 'invalid'],
    ['{"type":"excalidraw","version":2,"elements":[{"type":"rectangle"}]}', 'invalid'],
    ['{"type":"excalidraw","version":2,"elements":[null]}', 'invalid'],
    ['{"type":"excalidraw","version":2,"appState":[]}', 'invalid'],
    ['{"type":"excalidraw","version":2,"files":{"f":{"mimeType":"image/png"}}}', 'invalid'],
  ] as const)('refuses %j as %s, without writing anything', async (text, problem) => {
    const fs = createMemoryVaultFS()
    await fs.write('drawings/x.excalidraw', text)
    expect(await expectUntouched(fs, () => problemOf(fs, 'drawings/x.excalidraw'))).toBe(problem)
  })

  it('does not read a file over the size limit at all', async () => {
    const base = createMemoryVaultFS()
    await base.write('drawings/huge.excalidraw', 'x'.repeat(16))
    let reads = 0
    const fs: VaultFS = {
      ...base,
      stat: () => Promise.resolve({ size: MAX_DRAWING_BYTES + 1, mtime: 1 }),
      readText: (path) => {
        reads++
        return base.readText(path)
      },
    }
    expect(await problemOf(fs, 'drawings/huge.excalidraw')).toBe('too-large')
    expect(reads).toBe(0)
    expect(() => parseDrawing(' '.repeat(MAX_DRAWING_BYTES + 1))).toThrow(DrawingFormatError)
  })

  it('reading a valid drawing writes nothing either', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('drawings/a.excalidraw', FOREIGN)
    const read = await expectUntouched(fs, () => readDrawing(fs, 'drawings/a.excalidraw'))
    expect(read.path).toBe('drawings/a.excalidraw')
    expect(read.stat.size).toBeGreaterThan(0)
  })

  it('recognizes drawing paths by extension', () => {
    expect(isDrawingPath('drawings/Fluxo.excalidraw')).toBe(true)
    expect(isDrawingPath('drawings/Fluxo.EXCALIDRAW')).toBe(true)
    expect(isDrawingPath('notes/Fluxo.md')).toBe(false)
  })
})

describe('what counts as a change (D1)', () => {
  const scene: DrawingScene = { elements: [rect('r1'), rect('r2', { x: 300 })], files: {} }

  it('ignores the counters, the touch time, the fractional index and the key order', () => {
    const touched: DrawingScene = {
      elements: scene.elements.map((element) => {
        const { id, type, ...rest } = element
        // Same values, another key order, and the fields Excalidraw changes on its own.
        return { ...rest, type, id, version: 40, versionNonce: 5, updated: 2, index: 'b7' }
      }),
      files: {},
    }
    expect(sameScene(scene, touched)).toBe(true)
    expect(sceneKey(scene)).toBe(sceneKey(touched))
  })

  it('ignores deleted elements and images no element shows', () => {
    const withLeftovers: DrawingScene = {
      elements: [rect('gone', { isDeleted: true }), ...scene.elements],
      files: { f1: PNG },
    }
    expect(sameScene(scene, withLeftovers)).toBe(true)
  })

  it('ignores when an image was last looked at, but not which image it is', () => {
    const a: DrawingScene = { elements: [image('i1', 'f1')], files: { f1: PNG } }
    const b: DrawingScene = {
      elements: [image('i1', 'f1')],
      files: { f1: { ...PNG, created: 99, lastRetrieved: 100 } },
    }
    const c: DrawingScene = {
      elements: [image('i1', 'f1')],
      files: { f1: { ...PNG, dataURL: `${PNG.dataURL}BBBB` } },
    }
    expect(sameScene(a, b)).toBe(true)
    expect(sameScene(a, c)).toBe(false)
  })

  it('sees a moved, added, removed or reordered element', () => {
    const [first, second] = scene.elements
    if (first === undefined || second === undefined) throw new Error('two elements')
    expect(sameScene(scene, { elements: [first, { ...second, x: 301 }], files: {} })).toBe(false)
    expect(sameScene(scene, { elements: [...scene.elements, rect('r3')], files: {} })).toBe(false)
    expect(sameScene(scene, { elements: [first], files: {} })).toBe(false)
    expect(sameScene(scene, { elements: [second, first], files: {} })).toBe(false)
    expect(sameScene(scene, { elements: [first, { ...second, isDeleted: true }], files: {} })).toBe(
      false,
    )
  })

  it('reads a scene back from its own text as the same scene', () => {
    const withImage: DrawingScene = {
      elements: [...scene.elements, image('i1', 'f1')],
      files: { f1: PNG },
    }
    expect(sameScene(parseDrawing(serializeDrawing(withImage)).scene, withImage)).toBe(true)
  })
})

describe('writing a drawing', () => {
  it('keeps the view settings and unknown fields of the file it replaces', () => {
    const { document } = parseDrawing(FOREIGN)
    const text = serializeDrawing(
      {
        elements: [rect('r1'), rect('old', { isDeleted: true }), image('i', 'f1')],
        files: { f1: PNG, unused: PNG },
      },
      document,
    )
    const written = JSON.parse(text) as Record<string, unknown>
    expect(Object.keys(written)).toEqual([
      'type',
      'version',
      'source',
      'elements',
      'appState',
      'files',
      'libraryItems',
    ])
    expect(written['source']).toBe('https://excalidraw.com')
    expect(written['appState']).toEqual({ gridSize: null, viewBackgroundColor: '#fff8e7' })
    expect((written['elements'] as DrawingElement[]).map((element) => element.id)).toEqual([
      'r1',
      'i',
    ])
    expect(Object.keys(written['files'] as object)).toEqual(['f1'])
    expect(text.endsWith('}\n')).toBe(true)
  })

  it('creates empty drawings under unique names in drawings/', async () => {
    const fs = createMemoryVaultFS()
    const first = await createDrawing(fs)
    const second = await createDrawing(fs)
    expect([first.path, second.path]).toEqual([
      'drawings/Desenho.excalidraw',
      'drawings/Desenho 2.excalidraw',
    ])
    expect(isEmptyScene(first.scene)).toBe(true)
    const read = await readDrawing(fs, first.path)
    expect(read.stat).toEqual(first.stat)
    expect(read.document['type']).toBe('excalidraw')
    await expect(createDrawing(fs, '.studydom/x')).rejects.toMatchObject({ code: 'invalid-path' })
  })

  it('saves over the file only while it is as it was read', async () => {
    const fs = createMemoryVaultFS()
    const base = await createDrawing(fs)
    const mine: DrawingScene = { elements: [rect('r1')], files: {} }
    const saved = await saveDrawing(fs, base, mine)
    if (saved.status !== 'saved') throw new Error(saved.status)
    expect(sameScene((await readDrawing(fs, base.path)).scene, mine)).toBe(true)

    // Another tab wrote something else since: nothing is written, theirs comes back.
    const theirs: DrawingScene = { elements: [rect('t1', { x: 999 })], files: {} }
    await fs.write(base.path, serializeDrawing(theirs))
    const before = await files(fs)
    const conflict = await saveDrawing(fs, saved.file, { elements: [rect('r2')], files: {} })
    expect(conflict.status).toBe('conflict')
    if (conflict.status === 'conflict' && conflict.current.kind === 'drawing') {
      expect(sameScene(conflict.current.file.scene, theirs)).toBe(true)
    } else throw new Error('expected a readable conflict')
    expect(await files(fs)).toEqual(before)
  })

  it('counts a change elsewhere to this very scene as saved', async () => {
    const fs = createMemoryVaultFS()
    const base = await createDrawing(fs)
    const mine: DrawingScene = { elements: [rect('r1')], files: {} }
    await fs.write(
      base.path,
      serializeDrawing({ elements: [rect('r1', { version: 9 })], files: {} }),
    )
    const result = await saveDrawing(fs, base, mine)
    expect(result.status).toBe('saved')
  })

  it('reports an unreadable change and a missing file without writing', async () => {
    const fs = createMemoryVaultFS()
    const base = await createDrawing(fs)
    await fs.write(base.path, 'not json')
    const unreadable = await saveDrawing(fs, base, { elements: [rect('r1')], files: {} })
    expect(unreadable).toMatchObject({
      status: 'conflict',
      current: { kind: 'unreadable', problem: 'not-json' },
    })
    expect((await fs.readText(base.path)).text).toBe('not json')

    await fs.remove(base.path)
    expect((await saveDrawing(fs, base, { elements: [rect('r1')], files: {} })).status).toBe(
      'missing',
    )
    expect(await fs.stat(base.path)).toBeNull()

    // A folder took its place.
    await fs.write(`${base.path}/inside.md`, 'x')
    expect((await saveDrawing(fs, base, { elements: [], files: {} })).status).toBe('missing')
  })

  it('keeps both: my version goes to a dated copy beside the drawing', async () => {
    const fs = createMemoryVaultFS()
    const base = await createDrawing(fs, 'drawings/aula')
    const mine: DrawingScene = { elements: [rect('r1')], files: {} }
    const now = new Date(2026, 11, 1, 9, 5)
    const copy = await keepBothDrawings(fs, base, mine, now)
    const again = await keepBothDrawings(fs, base, mine, now)
    expect(copy.path).toBe('drawings/aula/Desenho (conflito 2026-12-01 0905).excalidraw')
    expect(again.path).toBe('drawings/aula/Desenho (conflito 2026-12-01 0905) 2.excalidraw')
    expect(sameScene((await readDrawing(fs, copy.path)).scene, mine)).toBe(true)
    expect(isEmptyScene((await readDrawing(fs, base.path)).scene)).toBe(true)
  })
})
