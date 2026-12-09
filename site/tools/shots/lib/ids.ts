// Deterministic ids for the demo vault: the same seed and time give the same ULID on every run, so
// links between files (a lesson's course, an event's card) never change between captures.

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A small seeded generator (mulberry32): same seed, same sequence. */
export function rng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function hash(text: string): number {
  let h = 2_166_136_261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16_777_619)
  }
  return h >>> 0
}

/** A ULID for `time` whose random part comes from `key`: stable for the same key and time. */
export function ulidAt(time: number, key: string): string {
  let timePart = ''
  let rest = Math.floor(time)
  for (let i = 0; i < 10; i++) {
    timePart = CROCKFORD[rest % 32] + timePart
    rest = Math.floor(rest / 32)
  }
  const next = rng(hash(key))
  let randomPart = ''
  for (let i = 0; i < 16; i++) randomPart += CROCKFORD[Math.floor(next() * 32)]
  return timePart + randomPart
}

/** A stable ULID for a file's `id`, dated at a fixed past moment (2026-09-01). */
export function fileId(key: string): string {
  return ulidAt(Date.UTC(2026, 8, 1), `file:${key}`)
}
