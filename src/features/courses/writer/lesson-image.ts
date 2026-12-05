import type { VaultPath } from '@/platform/types'
import type { CourseEditor } from '@/session/course-edit'
import { COURSE_MEDIA_LIMITS } from '@/vault'
import { writerStrings } from './strings'

/** What the lesson editor gets back when it stores an image (LessonWriterSlots' storeImage). */
export type LessonImageResult =
  { kind: 'saved'; path: VaultPath; ref: string } | { kind: 'refused'; message: string }

/**
 * Stores `file` in the course's assets/ folder for the lesson at `from`, saying why when refused.
 * A file above the image limit is refused by its size, before its bytes are read into memory.
 */
export async function storeLessonImage(
  editor: Pick<CourseEditor, 'storeImage'>,
  file: File,
  from: VaultPath,
): Promise<LessonImageResult> {
  if (file.size > COURSE_MEDIA_LIMITS.maxImageBytes) {
    return { kind: 'refused', message: writerStrings.imageRefused['too-large'] }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const stored = await editor.storeImage(bytes, file.name, from)
  if (stored.kind === 'refused') {
    return { kind: 'refused', message: writerStrings.imageRefused[stored.reason] }
  }
  return { kind: 'saved', path: stored.path, ref: stored.ref }
}
