import { loadFace, type FaceId } from '@/ui/faces'
import { NO_THEME_FACES, type ThemeFaces } from './theme'

// The faces on <html>, from two places: the device's choice for notes (Aparência › Fontes das
// notas) and the active created theme, which may set the interface's face and override the
// titles' and the text's. faces.css reads the attributes; each face in use is fetched (once).
// A note that picks its own faces sets the same attributes on its root, which wins inside it.

let device: { title: FaceId; text: FaceId } | null = null
let theme: ThemeFaces = NO_THEME_FACES

function write(): void {
  const root = document.documentElement
  const title = theme.titles ?? device?.title ?? null
  const text = theme.text ?? device?.text ?? null
  if (title === null) delete root.dataset['titleFace']
  else root.dataset['titleFace'] = title
  if (text === null) delete root.dataset['textFace']
  else root.dataset['textFace'] = text
  if (theme.interface === null || theme.interface === 'jost') delete root.dataset['uiFace']
  else root.dataset['uiFace'] = theme.interface
  for (const face of [title, text, theme.interface]) if (face !== null) void loadFace(face)
}

/** The device's default faces for notes and the greeting. */
export function setDeviceFaces(faces: { title: FaceId; text: FaceId }): void {
  device = faces
  write()
}

/** The active theme's faces (none for a built-in theme). */
export function setThemeFaces(faces: ThemeFaces): void {
  theme = faces
  write()
}
