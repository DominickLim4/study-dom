// Próximo passo as plain data: the one thing being done now, typed on the spot or taken from a
// task of the vault, optionally broken into small parts of which only the current one shows. Kept
// on the device, per vault; the vault only changes when a task is ticked through the tasks' own
// path.

/** Where a step came from: typed, or a task line (enough to find it again in the index). */
export type StepSource =
  { kind: 'typed' } | { kind: 'task'; path: string; line: number; raw: string; title: string }

export interface Step {
  text: string
  source: StepSource
  /** When it became the step (ISO), for "há quanto tempo". */
  since: string
  /** Small parts, in order; empty when it is not broken down. */
  parts: string[]
  /** The part being done, an index of `parts`. */
  at: number
}

export const STEP_LIMITS = { text: 200, parts: 20 } as const

const clean = (text: string) => text.replace(/\s+/gu, ' ').trim().slice(0, STEP_LIMITS.text)

/** A new step, or null for text with nothing in it. */
export function makeStep(text: string, source: StepSource, now: Date): Step | null {
  const cleaned = clean(text)
  if (cleaned === '') return null
  return { text: cleaned, source, since: now.toISOString(), parts: [], at: 0 }
}

/** The parts written one per line; blank lines dropped. An empty list undoes the breaking. */
export function partsFrom(lines: string): string[] {
  return lines
    .split('\n')
    .map(clean)
    .filter((line) => line !== '')
    .slice(0, STEP_LIMITS.parts)
}

export function breakStep(step: Step, parts: readonly string[]): Step {
  return { ...step, parts: [...parts], at: 0 }
}

/** The part on screen, with its place ("2 de 5"), or null when the step is not broken down. */
export function currentPart(step: Step): { text: string; number: number; of: number } | null {
  const text = step.parts[step.at]
  if (text === undefined) return null
  return { text, number: step.at + 1, of: step.parts.length }
}

export type DoneResult =
  /** The next part is now the current one. */
  | { kind: 'next-part'; step: Step }
  /** The whole step is done: tick its task when it came from one, then ask for the next. */
  | { kind: 'finished'; task: Extract<StepSource, { kind: 'task' }> | null }

/** "Feito": the next part, or the end of the step. */
export function finishPart(step: Step): DoneResult {
  if (step.at + 1 < step.parts.length)
    return { kind: 'next-part', step: { ...step, at: step.at + 1 } }
  return { kind: 'finished', task: step.source.kind === 'task' ? step.source : null }
}

/** The parts' text for editing, one per line. */
export function partsText(step: Step): string {
  return step.parts.join('\n')
}

function isSource(value: unknown): value is StepSource {
  if (typeof value !== 'object' || value === null) return false
  const source = value as Record<string, unknown>
  if (source['kind'] === 'typed') return true
  return (
    source['kind'] === 'task' &&
    typeof source['path'] === 'string' &&
    typeof source['line'] === 'number' &&
    Number.isInteger(source['line']) &&
    typeof source['raw'] === 'string' &&
    typeof source['title'] === 'string'
  )
}

/** A step read back from the device, or null when it is not one. */
export function parseStep(value: unknown): Step | null {
  if (typeof value !== 'object' || value === null) return null
  const stored = value as Record<string, unknown>
  const { text, source, since, parts, at } = stored
  if (typeof text !== 'string' || clean(text) === '' || !isSource(source)) return null
  if (typeof since !== 'string' || Number.isNaN(Date.parse(since))) return null
  const list = Array.isArray(parts)
    ? parts
        .filter((part): part is string => typeof part === 'string')
        .map(clean)
        .filter(Boolean)
    : []
  const place =
    typeof at === 'number' && Number.isInteger(at) && at >= 0 && at < list.length ? at : 0
  const kept: StepSource =
    source.kind === 'typed'
      ? { kind: 'typed' }
      : {
          kind: 'task',
          path: source.path,
          line: source.line,
          raw: source.raw,
          title: source.title,
        }
  return {
    text: clean(text),
    source: kept,
    since,
    parts: list.slice(0, STEP_LIMITS.parts),
    at: place,
  }
}

/** The device key of a vault's step. */
export function stepKey(vaultId: string): string {
  return `attention-step:${vaultId}`
}
