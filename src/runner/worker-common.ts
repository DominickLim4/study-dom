import { RUN_LIMITS, type WorkerMessage } from './protocol'
import type { OutputChunk } from './types'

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

/** Output of one run, cut per case (or per script) and for the whole run, kept by stream. */
export class OutputBuffer {
  private chunks: OutputChunk[] = []
  private caseLength = 0
  private caseCut = false
  private runLength = 0

  constructor(
    private readonly perCase: number = RUN_LIMITS.maxOutputPerCase,
    private readonly perRun: number = RUN_LIMITS.maxOutputPerRun,
  ) {}

  startCase(): void {
    this.chunks = []
    this.caseLength = 0
    this.caseCut = false
  }

  write(text: string, stream: OutputChunk['stream'] = 'stdout'): void {
    if (this.caseCut || text === '') return
    const room = Math.min(this.perCase - this.caseLength, this.perRun - this.runLength)
    const kept = text.length <= room ? text : text.slice(0, Math.max(0, room))
    if (kept.length < text.length) this.caseCut = true
    if (kept === '') return
    const last = this.chunks.at(-1)
    if (last?.stream === stream) {
      last.text += kept
    } else if (this.chunks.length < RUN_LIMITS.maxOutputChunks) {
      this.chunks.push({ stream, text: kept })
    } else {
      this.caseCut = true
      return
    }
    this.caseLength += kept.length
    this.runLength += kept.length
  }

  /** The output as one text, streams mixed in order (a case's output). */
  take(): { output: string; outputTruncated: boolean } {
    return {
      output: this.chunks.map((chunk) => chunk.text).join(''),
      outputTruncated: this.caseCut,
    }
  }

  /** The output by stream, in order (a script's output). */
  takeChunks(): { output: OutputChunk[]; outputTruncated: boolean } {
    return { output: this.chunks.map((chunk) => ({ ...chunk })), outputTruncated: this.caseCut }
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}
