import { RUN_LIMITS, type WorkerMessage } from './protocol'

// Shared by the sandbox workers. References are taken when the worker starts, before any solution
// code runs, so a solution that replaces globals does not change how results are sent.

const postToFrame = globalThis.postMessage.bind(globalThis) as (message: WorkerMessage) => void
const clock = performance.now.bind(performance)

export function send(message: WorkerMessage): void {
  postToFrame(message)
}

export function now(): number {
  return clock()
}

/**
 * Errors the solution leaves behind (a throw in a timer, an unhandled rejection) are not reported
 * to the frame: they would read as a crash of the runner.
 */
export function swallowStrayErrors(): void {
  globalThis.addEventListener('error', (event) => {
    event.preventDefault()
  })
  globalThis.addEventListener('unhandledrejection', (event) => {
    event.preventDefault()
  })
}

/** Output of one run, cut per case and for the whole run. */
export class OutputBuffer {
  private caseText = ''
  private caseCut = false
  private runLength = 0

  startCase(): void {
    this.caseText = ''
    this.caseCut = false
  }

  write(text: string): void {
    if (this.caseCut || text === '') return
    const room = Math.min(
      RUN_LIMITS.maxOutputPerCase - this.caseText.length,
      RUN_LIMITS.maxOutputPerRun - this.runLength,
    )
    const kept = text.length <= room ? text : text.slice(0, Math.max(0, room))
    this.caseText += kept
    this.runLength += kept.length
    if (kept.length < text.length) this.caseCut = true
  }

  take(): { output: string; outputTruncated: boolean } {
    return { output: this.caseText, outputTruncated: this.caseCut }
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}
