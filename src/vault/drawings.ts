import {
  VaultFsError,
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { createWithUniqueName, isInMetaDir, splitExtension } from './names'
import { basename, dirname, normalizePath } from './paths'
import { strings } from './strings'

// Drawings are files in Excalidraw's own JSON format (`.excalidraw`), so any Excalidraw opens
// them. This module reads and checks them without the editor: it knows the shape of the file, not
// how to draw it. Every file read is untrusted input; reading never writes, and an unreadable file
// is reported as such, never replaced by an empty drawing.

export const DRAWINGS_DIR = 'drawings'
/** The name a new drawing gets ('Desenho', 'Desenho 2'…); the user sees it in the file tree. */
export const UNTITLED_DRAWING = 'Desenho'
export const DRAWING_EXTENSION = '.excalidraw'
/** The newest version of the format this app reads and writes. */
export const DRAWING_FORMAT_VERSION = 2
/** Larger files are not read at all: the screen says so and offers nothing that writes. */
export const MAX_DRAWING_BYTES = 50 * 1024 * 1024
/** From this size the screen warns that every save rewrites the whole file (pasted images). */
export const LARGE_DRAWING_BYTES = 5 * 1024 * 1024

/** An element as Excalidraw writes it: an id, a type and whatever else its version has. */
export interface DrawingElement {
  readonly id: string
  readonly type: string
  readonly isDeleted?: boolean
  readonly fileId?: string | null
  readonly [field: string]: unknown
}

/** An image pasted into a drawing, kept inside the file as a data URL. */
export interface DrawingFileData {
  readonly id: string
  readonly mimeType: string
  readonly dataURL: string
  readonly [field: string]: unknown
}

/** What a drawing holds: its elements, in order, and the images they show. No view state. */
export interface DrawingScene {
  readonly elements: readonly DrawingElement[]
  readonly files: Readonly<Record<string, DrawingFileData>>
}

/** A drawing as read from the vault (or as last written there). */
export interface DrawingFile {
  path: VaultPath
  stat: Stat
  scene: DrawingScene
  /**
   * The whole JSON object of the file, kept so a save writes back what this app does not edit
   * (the view settings in `appState`, `source`, fields of other versions) as it found them.
   */
  document: Readonly<Record<string, unknown>>
}

/**
 * Why a file is not a drawing this app can open:
 * - too-large: over MAX_DRAWING_BYTES;
 * - not-json: not JSON text;
 * - not-drawing: JSON, but not an Excalidraw scene (`type` is not "excalidraw");
 * - newer-version: a version of the format newer than this app knows;
 * - invalid: the scene's elements or images are not in the expected shape.
 */
export type DrawingProblem = 'too-large' | 'not-json' | 'not-drawing' | 'newer-version' | 'invalid'

export class DrawingFormatError extends Error {
  readonly problem: DrawingProblem

  constructor(problem: DrawingProblem, detail?: string) {
    super(detail === undefined ? problem : `${problem}: ${detail}`)
    this.name = 'DrawingFormatError'
    this.problem = problem
  }
}

export function isDrawingFormatError(error: unknown): error is DrawingFormatError {
  return error instanceof DrawingFormatError
}

export function isDrawingPath(path: VaultPath): boolean {
  return path.toLowerCase().endsWith(DRAWING_EXTENSION)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkElements(value: unknown): DrawingElement[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new DrawingFormatError('invalid', 'elements is not a list')
  const elements = value as unknown[]
  for (const [at, element] of elements.entries()) {
    if (
      !isRecord(element) ||
      typeof element['id'] !== 'string' ||
      typeof element['type'] !== 'string'
    ) {
      throw new DrawingFormatError('invalid', `element ${String(at)} has no id or type`)
    }
  }
  return elements as DrawingElement[]
}

function checkFiles(value: unknown): Record<string, DrawingFileData> {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) throw new DrawingFormatError('invalid', 'files is not an object')
  for (const [id, file] of Object.entries(value)) {
    if (
      !isRecord(file) ||
      typeof file['mimeType'] !== 'string' ||
      typeof file['dataURL'] !== 'string'
    ) {
      throw new DrawingFormatError('invalid', `file ${id} has no type or data`)
    }
  }
  return value as Record<string, DrawingFileData>
}

/** Reads the text of a `.excalidraw` file. Throws DrawingFormatError when it is not one. */
export function parseDrawing(text: string): Pick<DrawingFile, 'scene' | 'document'> {
  if (text.length > MAX_DRAWING_BYTES) throw new DrawingFormatError('too-large')
  let parsed: unknown
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  } catch {
    throw new DrawingFormatError('not-json')
  }
  if (!isRecord(parsed) || parsed['type'] !== 'excalidraw') {
    throw new DrawingFormatError('not-drawing')
  }
  const version = parsed['version']
  if (version !== undefined) {
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw new DrawingFormatError('invalid', 'version is not a whole number')
    }
    if (version > DRAWING_FORMAT_VERSION) throw new DrawingFormatError('newer-version')
  }
  const appState = parsed['appState']
  if (appState !== undefined && appState !== null && !isRecord(appState)) {
    throw new DrawingFormatError('invalid', 'appState is not an object')
  }
  const elements = checkElements(parsed['elements'])
  const files = checkFiles(parsed['files'])
  return { scene: { elements, files }, document: parsed }
}

/**
 * Reads a drawing. Never writes. Throws VaultFsError as reading does, and DrawingFormatError for
 * a file that is not a drawing this app can open (a file over the size limit is not even read).
 */
export async function readDrawing(fs: VaultFS, path: VaultPath): Promise<DrawingFile> {
  const normalized = normalizePath(path)
  const known = await fs.stat(normalized)
  if (known !== null && known.size > MAX_DRAWING_BYTES) throw new DrawingFormatError('too-large')
  const { text, stat } = await fs.readText(normalized)
  return { path: normalized, stat, ...parseDrawing(text) }
}

// ---- what counts as a change ----------------------------------------------------------------

/**
 * Fields Excalidraw changes without the drawing changing: the counters it bumps on every touch
 * (`version`, `versionNonce`), the time of the last touch (`updated`) and the fractional `index`
 * (the order of the list already says it, and Excalidraw may rewrite it when it loads a file).
 */
const VOLATILE_FIELDS = new Set(['version', 'versionNonce', 'updated', 'index'])

/** JSON with keys in a fixed order and `undefined` left out, so equal values read equal. */
function stable(value: unknown, skip: ReadonlySet<string> | null): string {
  if (value === null || typeof value !== 'object') {
    return value === undefined ? 'null' : JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${(value as unknown[]).map((item) => stable(item, null)).join(',')}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined && !(skip?.has(key) ?? false))
    .sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(record[key], null)}`).join(',')}}`
}

/** The elements that are drawn (Excalidraw keeps deleted ones, marked, for undo and sync). */
function liveElements(scene: DrawingScene): DrawingElement[] {
  return scene.elements.filter((element) => element.isDeleted !== true)
}

/** The images that live elements show; images left behind by deleted elements are not kept. */
function liveFiles(
  elements: readonly DrawingElement[],
  files: DrawingScene['files'],
): Record<string, DrawingFileData> {
  const used: Record<string, DrawingFileData> = {}
  for (const element of elements) {
    const id = element.fileId
    if (typeof id !== 'string') continue
    const file = files[id]
    if (file !== undefined) used[id] = file
  }
  return used
}

/**
 * What a drawing is, as one comparable string: its live elements in order, each without the
 * fields Excalidraw changes on its own (see VOLATILE_FIELDS), with keys in a fixed order; and the
 * images they show, by id, type and size. Selection, scroll, zoom, the tool in use and every other
 * part of the view are not part of a scene, so they never count. An image is compared by its id
 * (Excalidraw names an image after a hash of its bytes) and its length, not byte by byte.
 */
export function sceneKey(scene: DrawingScene): string {
  const elements = liveElements(scene)
  const files = liveFiles(elements, scene.files)
  const images = Object.keys(files)
    .sort()
    .map((id) => {
      const file = files[id]
      return file === undefined ? id : `${id}|${file.mimeType}|${String(file.dataURL.length)}`
    })
  return `${elements.map((element) => stable(element, VOLATILE_FIELDS)).join('\n')}\n#${images.join('\n')}`
}

/** True when two scenes draw the same thing (see sceneKey). */
export function sameScene(a: DrawingScene, b: DrawingScene): boolean {
  return a === b || sceneKey(a) === sceneKey(b)
}

/** True when the scene has nothing drawn. */
export function isEmptyScene(scene: DrawingScene): boolean {
  return liveElements(scene).length === 0
}

// ---- writing --------------------------------------------------------------------------------

const DEFAULT_APP_STATE = { gridSize: 20, viewBackgroundColor: '#ffffff' } as const
const SOURCE = 'study-dom'

/**
 * The text of a `.excalidraw` file for `scene`, in Excalidraw's own layout (two-space JSON).
 * Deleted elements and unused images are left out, as Excalidraw does when it saves a file. The
 * rest of `document` (the view settings, the source, fields this app does not know) is written
 * back as it was; a new drawing gets Excalidraw's defaults.
 */
export function serializeDrawing(
  scene: DrawingScene,
  document: Readonly<Record<string, unknown>> | null = null,
): string {
  const elements = liveElements(scene)
  const rest = { ...document }
  delete rest['type']
  delete rest['version']
  delete rest['source']
  delete rest['elements']
  delete rest['appState']
  delete rest['files']
  const source = document?.['source']
  const appState = document?.['appState']
  return `${JSON.stringify(
    {
      type: 'excalidraw',
      version: DRAWING_FORMAT_VERSION,
      source: typeof source === 'string' ? source : SOURCE,
      elements,
      appState: isRecord(appState) ? appState : DEFAULT_APP_STATE,
      files: liveFiles(elements, scene.files),
      ...rest,
    },
    null,
    2,
  )}\n`
}

const EMPTY_SCENE: DrawingScene = { elements: [], files: {} }

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

/**
 * Creates an empty drawing in `dir` named after `title` ('Desenho', 'Desenho 2'…). Returns it as
 * read back. Throws VaultFsError('invalid-path') for a folder inside `.studydom`.
 */
export async function createDrawing(
  fs: VaultFS,
  dir: VaultPath = DRAWINGS_DIR,
  title: string = UNTITLED_DRAWING,
): Promise<DrawingFile> {
  const folder = normalizePath(dir)
  if (isInMetaDir(folder)) {
    throw new VaultFsError('invalid-path', folder, { detail: 'drawings do not go in .studydom' })
  }
  const text = serializeDrawing(EMPTY_SCENE)
  const { scene, document } = parseDrawing(text)
  return createWithUniqueName(fs, folder, { stem: title, ext: DRAWING_EXTENSION }, async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, stat, scene, document }
  })
}

/**
 * Writes `scene` as a new file beside the drawing: 'Nome (conflito AAAA-MM-DD HHmm).excalidraw'
 * in local time, numbered if taken. The original is not touched and need not exist any more.
 */
export async function keepBothDrawings(
  fs: VaultFS,
  drawing: Pick<DrawingFile, 'path' | 'document'>,
  scene: DrawingScene,
  now: Date = new Date(),
): Promise<DrawingFile> {
  const text = serializeDrawing(scene, drawing.document)
  const parsed = parseDrawing(text)
  const { stem, ext } = splitExtension(basename(drawing.path))
  const date = `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const label = ` (${strings.conflict} ${date} ${pad(now.getHours())}${pad(now.getMinutes())})`
  return createWithUniqueName(fs, dirname(drawing.path), { stem, label, ext }, async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, stat, ...parsed }
  })
}

/** What the file held when a save found it changed: a drawing, or something unreadable. */
export type DrawingOnDisk =
  | { kind: 'drawing'; file: DrawingFile }
  | { kind: 'unreadable'; path: VaultPath; stat: Stat; problem: DrawingProblem }

export type SaveDrawingResult =
  | { status: 'saved'; file: DrawingFile }
  /** The file changed since `base` was read and holds something else; nothing was written. */
  | { status: 'conflict'; current: DrawingOnDisk }
  /** The file is gone (deleted, moved, or something else took its place). */
  | { status: 'missing' }

/** Reads what is at `path` now, for a conflict; null when nothing is there. */
export async function readCurrentDrawing(
  fs: VaultFS,
  path: VaultPath,
): Promise<DrawingOnDisk | null> {
  try {
    return { kind: 'drawing', file: await readDrawing(fs, path) }
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    if (!isDrawingFormatError(error)) throw error
    const stat = await fs.stat(path)
    if (stat === null) return null
    return { kind: 'unreadable', path, stat, problem: error.problem }
  }
}

/**
 * Writes `scene` over the drawing only if the file is still as `base` was read (ifUnchanged). The
 * caller decides first whether there is anything to save. When the file changed meanwhile it is
 * read again: holding this very scene it counts as saved, otherwise it is a conflict and nothing
 * is written.
 */
export async function saveDrawing(
  fs: VaultFS,
  base: DrawingFile,
  scene: DrawingScene,
): Promise<SaveDrawingResult> {
  const text = serializeDrawing(scene, base.document)
  let stat: Stat
  try {
    stat = await fs.write(base.path, text, { ifUnchanged: base.stat })
  } catch (error) {
    // 'exists': a folder took the path, or a file took the place of a parent folder.
    if (isVaultFsError(error, 'exists')) return { status: 'missing' }
    if (!isVaultFsError(error, 'changed')) throw error
    const current = await readCurrentDrawing(fs, base.path)
    if (current === null) return { status: 'missing' }
    if (current.kind === 'drawing' && sameScene(current.file.scene, scene)) {
      return { status: 'saved', file: current.file }
    }
    return { status: 'conflict', current }
  }
  return { status: 'saved', file: { path: base.path, stat, ...parseDrawing(text) } }
}
