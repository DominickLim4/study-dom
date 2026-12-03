import { expect } from 'vitest'

/**
 * How work grows with its input, measured the same way on any machine: the processor time spent
 * on an input `factor` times larger divided by the time spent on the base input. Linear work
 * gives about `factor`, quadratic work about `factor` squared, whatever the speed of the machine
 * or the coverage instrumentation, since both affect the two measurements alike. Processor time
 * of this process, not elapsed time, so that other programs (or other test files running at the
 * same time) do not count.
 */
export interface Scaling {
  /** Best processor time of `repeat` runs on the base input, in milliseconds. */
  small: number
  /** Best time of `repeat` runs on the larger input. */
  large: number
  ratio: number
  repeat: number
  smallLength: number
  largeLength: number
}

/** A measurement this short is too coarse to compare; runs are repeated until they reach it. */
const MIN_SAMPLE_MS = 10
// Windows counts processor time in steps of about 15 ms: a fast base input can read 0 ms after a
// few hundred runs there, so the cap leaves room to repeat until the sample is long enough.
const MAX_REPEAT = 4096
const ROUNDS = 2

/** Processor time, in milliseconds, of `repeat` runs. */
function time(run: () => void, repeat: number): number {
  const started = process.cpuUsage()
  for (let index = 0; index < repeat; index++) run()
  const used = process.cpuUsage(started)
  return (used.user + used.system) / 1000
}

export function measureScaling(
  build: (scale: number) => string,
  work: (input: string) => void,
  factor: number,
): Scaling {
  const small = build(1)
  const large = build(factor)
  const runSmall = () => {
    work(small)
  }
  const runLarge = () => {
    work(large)
  }
  // Warm-up: the first runs also compile the code being measured.
  runSmall()
  runLarge()
  let repeat = 1
  while (repeat < MAX_REPEAT && time(runSmall, repeat) < MIN_SAMPLE_MS) repeat *= 2
  // The best of a few interleaved rounds: pauses and garbage collection only ever add time. A
  // first sample may have included compiling, so the count is checked again on the best one.
  let bestSmall: number
  let bestLarge: number
  for (;;) {
    bestSmall = Infinity
    bestLarge = Infinity
    for (let round = 0; round < ROUNDS; round++) {
      bestSmall = Math.min(bestSmall, time(runSmall, repeat))
      bestLarge = Math.min(bestLarge, time(runLarge, repeat))
    }
    if (bestSmall >= MIN_SAMPLE_MS || repeat >= MAX_REPEAT) break
    repeat *= 2
  }
  return {
    small: bestSmall,
    large: bestLarge,
    ratio: bestLarge / bestSmall,
    repeat,
    smallLength: small.length,
    largeLength: large.length,
  }
}

/**
 * Asserts that `work` grows linearly with its input. On an input 8 times larger, linear work
 * costs about 8 times more and quadratic work about 64 times; the bound, 8^1.5 (about 22.6), sits
 * halfway between them on a logarithmic scale, so that neither the extra cost of larger inputs
 * (memory, garbage collection, a busy machine) nor a partly quadratic version can cross it.
 */
export function expectLinear(
  build: (scale: number) => string,
  work: (input: string) => void,
  factor = 8,
): Scaling {
  const scaling = measureScaling(build, work, factor)
  expect(scaling.largeLength / scaling.smallLength).toBeGreaterThan(factor * 0.8)
  expect(scaling.ratio, JSON.stringify(scaling)).toBeLessThan(factor ** 1.5)
  return scaling
}
