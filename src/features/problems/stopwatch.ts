// The attempt's stopwatch: idle until the person first edits or runs, then running; it can be
// paused and resumed. Plain state over an injected clock, so it is tested without waiting.

export type StopwatchState = 'idle' | 'running' | 'paused'

export class Stopwatch {
  private accumulated = 0
  private since: number | null = null
  private started = false
  private readonly listeners = new Set<() => void>()

  constructor(private readonly now: () => number = Date.now) {}

  get state(): StopwatchState {
    if (this.since !== null) return 'running'
    return this.started ? 'paused' : 'idle'
  }

  /** Milliseconds counted so far (time while paused is not counted). */
  elapsed(): number {
    return this.accumulated + (this.since === null ? 0 : Math.max(0, this.now() - this.since))
  }

  /** Starts on first use; does nothing while running or paused (a pause is the person's choice). */
  touch(): void {
    if (this.started) return
    this.resume()
  }

  resume(): void {
    if (this.since !== null) return
    this.started = true
    this.since = this.now()
    this.emit()
  }

  pause(): void {
    if (this.since === null) return
    this.accumulated = this.elapsed()
    this.since = null
    this.emit()
  }

  toggle(): void {
    if (this.state === 'running') this.pause()
    else this.resume()
  }

  /** Back to idle at zero, for the next attempt. */
  reset(): void {
    this.accumulated = 0
    this.since = null
    this.started = false
    this.emit()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

function two(value: number): string {
  return String(value).padStart(2, '0')
}

/** '04:09', or '1:02:03' from an hour on. */
export function formatElapsed(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(seconds)}`
    : `${two(minutes)}:${two(seconds)}`
}
