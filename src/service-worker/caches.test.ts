import { describe, expect, it } from 'vitest'
import {
  buildOfCache,
  cacheName,
  cacheStatus,
  clearablePaths,
  otherBuildCaches,
  shellPaths,
  toHex,
} from './caches'
import type { BuildManifest } from './protocol'

const manifest: BuildManifest = {
  version: '1.2.3',
  build: '0123456789abcdef',
  entry: 'assets/index-a.js',
  files: [
    { path: 'index.html', sha256: 'a', size: 100, group: 'shell' },
    { path: 'assets/index-a.js', sha256: 'b', size: 1000, group: 'shell' },
    { path: 'assets/notes-n.js', sha256: 'c', size: 5000, group: 'notes' },
    { path: 'assets/pyodide.wasm', sha256: 'd', size: 9000, group: 'python' },
    { path: 'assets/python.zip', sha256: 'e', size: 3000, group: 'python' },
  ],
}

describe('cache names', () => {
  it('names a cache after its build and reads the build back', () => {
    expect(cacheName('0123456789abcdef')).toBe('study-dom-app-0123456789abcdef')
    expect(buildOfCache('study-dom-app-0123456789abcdef')).toBe('0123456789abcdef')
  })

  it("never claims a cache that is not the worker's", () => {
    for (const name of ['study-dom', 'study-dom-app-', 'study-dom-app-XYZ', 'other-cache', '']) {
      expect(buildOfCache(name)).toBeNull()
    }
  })

  it("lists only the worker's caches of other builds", () => {
    const names = [
      'study-dom-app-0123456789abcdef',
      'study-dom-app-fedcba9876543210',
      'some-secret-cache',
      'study-dom-app-nothex',
    ]
    expect(otherBuildCaches(names, '0123456789abcdef')).toEqual(['study-dom-app-fedcba9876543210'])
    expect(otherBuildCaches(names, 'ffffffffffffffff')).toEqual([
      'study-dom-app-0123456789abcdef',
      'study-dom-app-fedcba9876543210',
    ])
  })
})

describe('what is cached of a build', () => {
  it('stores the shell when the worker installs', () => {
    expect(shellPaths(manifest)).toEqual(['index.html', 'assets/index-a.js'])
  })

  it('counts each part, cached and missing', () => {
    const status = cacheStatus(
      manifest,
      new Set(['index.html', 'assets/index-a.js', 'assets/pyodide.wasm']),
      2,
    )
    expect(status.version).toBe('1.2.3')
    expect(status.otherBuilds).toBe(2)
    expect(status.groups).toEqual([
      { group: 'shell', files: 2, bytes: 1100, cachedFiles: 2, cachedBytes: 1100 },
      { group: 'notes', files: 1, bytes: 5000, cachedFiles: 0, cachedBytes: 0 },
      { group: 'python', files: 2, bytes: 12000, cachedFiles: 1, cachedBytes: 9000 },
    ])
    expect(status.missing).toEqual([
      { path: 'assets/notes-n.js', size: 5000 },
      { path: 'assets/python.zip', size: 3000 },
    ])
  })

  it('clearing keeps the shell (the app must still open offline) and drops the rest', () => {
    expect(
      clearablePaths(manifest, ['index.html', 'assets/notes-n.js', 'assets/stale-old.js']),
    ).toEqual(['assets/notes-n.js', 'assets/stale-old.js'])
  })

  it('writes hashes as lowercase hex', () => {
    expect(toHex(new Uint8Array([0, 15, 16, 255]).buffer)).toBe('000f10ff')
  })
})
