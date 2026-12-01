// Liveness by silence, not by elapsed time: a peer is dead when it has said nothing for `limitMs`
// of time during which this side was itself running. If this thread is starved (a busy page, a
// slow machine), a late check counts for at most one extra tick, so slowness here is not taken
// for silence there.

const TICK_MS = 1000

export interface SilenceWatch {
  /** The peer spoke: the silence starts over. */
  heard(): void
  stop(): void
}

export function watchSilence(limitMs: number, onSilent: () => void): SilenceWatch {
  let silence = 0
  let last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    silence += Math.min(now - last, 2 * TICK_MS)
    last = now
    if (silence >= limitMs) {
      clearInterval(timer)
      onSilent()
    }
  }, TICK_MS)
  return {
    heard() {
      silence = 0
      last = performance.now()
    },
    stop() {
      clearInterval(timer)
    },
  }
}
