import type { VaultFS, VaultPath } from '@/platform/types'
import {
  composedNoteText,
  readNote,
  saveNoteBody,
  type NoteFile,
  type SaveResult,
  type TextEdit,
} from './notes'
import {
  readRoadmap,
  serializeRoadmap,
  type ReadRoadmapOptions,
  type Roadmap,
  type RoadmapReading,
} from './roadmap-format'
import { planTrackFile, type TrackPlan } from './tracks'

// Roadmaps in the vault: open one (never writing), save an edit by the rules every note follows
// (against the stat read when it was opened; nothing is written over a file that changed), and
// plan a new one, whose preview is the text written (createPlannedTrack writes the plan).

/** A roadmap as opened: the note it was read from (with its stat) and the reading. */
export interface OpenedRoadmap {
  note: NoteFile
  reading: RoadmapReading
  /** The options it was read with; saving reads the file the same way to see what changed. */
  options: ReadRoadmapOptions
}

/** Reads the track at `path` as a roadmap (see readRoadmap). Never writes, an old track included. */
export async function openRoadmap(
  fs: VaultFS,
  path: VaultPath,
  options: ReadRoadmapOptions = {},
): Promise<OpenedRoadmap> {
  const note = await readNote(fs, path)
  return { note, reading: readRoadmap(note.body, options), options }
}

/**
 * The body saveRoadmap writes for `roadmap` over what was opened: the file's own body when the
 * roadmap is unchanged (nothing is written then), else serializeRoadmap's. Throws
 * RoadmapInputError for a roadmap a file cannot hold (see checkRoadmap).
 */
export function roadmapBody(opened: OpenedRoadmap, roadmap: Roadmap): string {
  return serializeRoadmap(roadmap, opened.note.body, opened.options)
}

/** The whole file text saveRoadmap would write: what a preview shows. */
export function roadmapFileText(opened: OpenedRoadmap, roadmap: Roadmap): string {
  return composedNoteText(opened.note, roadmapBody(opened, roadmap))
}

export type RoadmapSaveResult =
  | SaveResult
  /** The roadmap was opened read-only (see RoadmapReading.editable): nothing was written. */
  | { status: 'read-only' }

/**
 * Saves `roadmap` into the note it was opened from, as saveNoteBody does: only if the file is
 * still as it was read (else 'conflict' with what it holds now, or 'missing'), and nothing at all
 * when nothing changed. The first save of an edited old track writes it as a roadmap. `edit`
 * changes the frontmatter on the way (a new title, see TextEdit). Throws RoadmapInputError for a
 * roadmap a file cannot hold.
 */
export async function saveRoadmap(
  fs: VaultFS,
  opened: OpenedRoadmap,
  roadmap: Roadmap,
  edit?: TextEdit,
): Promise<RoadmapSaveResult> {
  if (!opened.reading.editable) return { status: 'read-only' }
  return saveNoteBody(fs, opened.note, roadmapBody(opened, roadmap), edit)
}

/**
 * A new roadmap's file, without writing anything: a track named after `title` (see planTrack)
 * holding `roadmap`. Write it with createPlannedTrack; plannedTrackPath gives its name. Throws
 * VaultFsError('invalid-path') for a title with no usable character and RoadmapInputError for a
 * roadmap a file cannot hold.
 */
export function planRoadmap(input: { title: string; roadmap: Roadmap }, now?: Date): TrackPlan {
  return planTrackFile(input.title, serializeRoadmap(input.roadmap), now)
}

/** A roadmap with nothing in it. */
export function emptyRoadmap(): Roadmap {
  return { description: '', nodes: [], edges: [], extraLines: [] }
}
