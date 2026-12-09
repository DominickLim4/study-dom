import { FILE_GROUPS, type BuildManifest, type GroupStatus, type StatusReply } from './protocol'

// Cache naming and bookkeeping. One cache per build, named after the folder the worker serves and
// the build: a build's cache holds only that build's files (checked against their hashes), so a
// page never gets files of two builds mixed under one name. Caches belong to the whole site, not to
// a folder, so the folder is in the name: a worker of another folder of the same site (the app's
// worker before it moved to app/, still running in some browsers) never takes these for its own,
// and this one never takes its. Caches of other names are never touched.

const CACHE_PREFIX = 'study-dom-app:'

/** The start of the names of the caches of the worker that serves `scope`. */
function prefixFor(scope: string): string {
  return `${CACHE_PREFIX}${new URL(scope).pathname}:`
}

export function cacheName(scope: string, build: string): string {
  return `${prefixFor(scope)}${build}`
}

/** The build a cache belongs to, or null for a cache that is not this worker's. */
export function buildOfCache(name: string, scope: string): string | null {
  const prefix = prefixFor(scope)
  if (!name.startsWith(prefix)) return null
  const build = name.slice(prefix.length)
  return /^[0-9a-f]{8,64}$/u.test(build) ? build : null
}

/** The worker's caches that belong to other builds. */
export function otherBuildCaches(names: readonly string[], scope: string, build: string): string[] {
  return names.filter((name) => {
    const owner = buildOfCache(name, scope)
    return owner !== null && owner !== build
  })
}

/** The files the worker stores when it installs: what the first screen needs. */
export function shellPaths(manifest: BuildManifest): string[] {
  return manifest.files.filter((file) => file.group === 'shell').map((file) => file.path)
}

/** Where this build stands in the cache: per group, and what is still missing. */
export function cacheStatus(
  manifest: BuildManifest,
  cached: ReadonlySet<string>,
  otherBuilds: number,
): StatusReply {
  const groups = new Map<string, GroupStatus>(
    FILE_GROUPS.map((group) => [
      group,
      { group, files: 0, bytes: 0, cachedFiles: 0, cachedBytes: 0 },
    ]),
  )
  const missing: { path: string; size: number }[] = []
  for (const file of manifest.files) {
    const status = groups.get(file.group)
    if (status === undefined) continue
    status.files += 1
    status.bytes += file.size
    if (cached.has(file.path)) {
      status.cachedFiles += 1
      status.cachedBytes += file.size
    } else {
      missing.push({ path: file.path, size: file.size })
    }
  }
  return {
    type: 'status',
    version: manifest.version,
    build: manifest.build,
    groups: [...groups.values()].filter((status) => status.files > 0),
    missing,
    otherBuilds,
  }
}

/** Paths of a build's cache that "clear the app's cache" removes: everything but the shell. */
export function clearablePaths(manifest: BuildManifest, cached: Iterable<string>): string[] {
  const shell = new Set(shellPaths(manifest))
  return [...cached].filter((path) => !shell.has(path))
}

export function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
