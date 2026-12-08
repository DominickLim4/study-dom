import type { VaultFS, VaultPath, WriteOptions } from '@/platform/types'
import { COURSES_DIR, isCoursePath } from '@/vault/course-format'
import { isInMetaDir } from '@/vault/names'
import { normalizePath, pathKey } from '@/vault/paths'
import { isTrackPath } from '@/vault/tracks'

// The rules of the second writer (docs/architecture.md, "Servidor MCP"), enforced under every
// tool rather than trusted to each of them: the server reads; it creates files only in tracks/
// and inside a course folder; the only file it ever writes over is a course's course.md, and only
// over the exact version it read (to link a lesson); it never renames or removes, never writes in
// .studydom/ (log, settings) and does not watch the folder (each call reads it afresh).

/** A write the second writer's rules do not allow: a fault of the server, never of the input. */
export class SecondWriterRefusal extends Error {
  constructor(what: string) {
    super(`the MCP server may not ${what}`)
    this.name = 'SecondWriterRefusal'
  }
}

function isInCourseFolder(path: VaultPath): boolean {
  const parts = path.split('/')
  return parts.length >= 3 && pathKey(parts[0] ?? '') === COURSES_DIR
}

function check(input: VaultPath, options: WriteOptions | undefined): void {
  let path: VaultPath
  try {
    path = normalizePath(input)
  } catch {
    throw new SecondWriterRefusal(`write "${input}"`)
  }
  if (isInMetaDir(path)) throw new SecondWriterRefusal(`write in .studydom/ ("${path}")`)
  const expected = options?.ifUnchanged
  if (expected === null) {
    if (isTrackPath(path) || isInCourseFolder(path)) return
    throw new SecondWriterRefusal(`create "${path}"`)
  }
  if (expected !== undefined && isCoursePath(path)) return
  throw new SecondWriterRefusal(`write over "${path}"`)
}

export function secondWriter(fs: VaultFS): VaultFS {
  return {
    list: (dir, opts) => fs.list(dir, opts),
    stat: (path) => fs.stat(path),
    readText: (path) => fs.readText(path),
    readBytes: (path) => fs.readBytes(path),
    write: async (path, data, opts) => {
      check(path, opts)
      return fs.write(path, data, opts)
    },
    rename: (from, to) => Promise.reject(new SecondWriterRefusal(`move "${from}" to "${to}"`)),
    remove: (path) => Promise.reject(new SecondWriterRefusal(`remove "${path}"`)),
    watch: () => () => undefined,
  }
}
