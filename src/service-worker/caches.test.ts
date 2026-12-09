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

const SCOPE = 'https://user.github.io/study-dom/app/'
const OWN = 'study-dom-app:/study-dom/app/:'

describe('cache names', () => {
  it('names a cache after the folder the worker serves and its build, and reads the build back', () => {
    expect(cacheName(SCOPE, '0123456789abcdef')).toBe(`${OWN}0123456789abcdef`)
    expect(buildOfCache(`${OWN}0123456789abcdef`, SCOPE)).toBe('0123456789abcdef')
  })

  it("never claims a cache that is not the worker's", () => {
    for (const name of ['study-dom', OWN, `${OWN}XYZ`, 'other-cache', '']) {
      expect(buildOfCache(name, SCOPE)).toBeNull()
    }
  })

  it('never claims the caches of a worker of another folder of the same site', () => {
    // The app before it moved to app/ (v0.26.0 and earlier) and a copy under another folder.
    for (const name of [
      'study-dom-app-0123456789abcdef',
      'study-dom-app:/study-dom/:0123456789abcdef',
      'study-dom-app:/study-dom/app/other/:0123456789abcdef',
    ]) {
      expect(buildOfCache(name, SCOPE)).toBeNull()
    }
  })

  it('gives names the worker of v0.26.0 and earlier never takes for its own', () => {
    // That worker, still running in browsers, deletes every cache this pattern matches but its own.
    const released = /^study-dom-app-[0-9a-f]{8,64}$/u
    expect(released.test(cacheName(SCOPE, '0123456789abcdef'))).toBe(false)
    expect(released.test(cacheName('https://user.github.io/', '0123456789abcdef'))).toBe(false)
  })

  it("lists only the worker's caches of other builds", () => {
    const names = [
      `${OWN}0123456789abcdef`,
      `${OWN}fedcba9876543210`,
      'some-secret-cache',
      `${OWN}nothex`,
      'study-dom-app-fedcba9876543210',
    ]
    expect(otherBuildCaches(names, SCOPE, '0123456789abcdef')).toEqual([`${OWN}fedcba9876543210`])
    expect(otherBuildCaches(names, SCOPE, 'ffffffffffffffff')).toEqual([
      `${OWN}0123456789abcdef`,
      `${OWN}fedcba9876543210`,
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
