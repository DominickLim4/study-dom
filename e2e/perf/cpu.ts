import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CDPSession } from '@playwright/test'
import { RESULTS_DIR } from './probes'

// CPU profiles of the page's main thread through the DevTools protocol (Chromium), saved as
// .cpuprofile (open in DevTools › Performance) with a summary of where the time went.

interface ProfileNode {
  id: number
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number }
  children?: number[]
}

interface Profile {
  nodes: ProfileNode[]
  samples: number[]
  timeDeltas: number[]
  startTime: number
  endTime: number
}

export interface ProfileSummary {
  totalMs: number
  /** Time spent in each function itself, the biggest first. */
  self: { fn: string; ms: number }[]
  /** Time spent in each function and what it called (counted once per sample), the biggest first. */
  total: { fn: string; ms: number }[]
}

function label(node: ProfileNode): string {
  const { functionName, url, lineNumber } = node.callFrame
  const file = url === '' ? '' : (url.split('/').pop() ?? '')
  return `${functionName === '' ? '(anonymous)' : functionName} ${file}:${String(lineNumber + 1)}`
}

export function summarizeProfile(profile: Profile, top = 30): ProfileSummary {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]))
  const parent = new Map<number, number>()
  for (const node of profile.nodes)
    for (const child of node.children ?? []) parent.set(child, node.id)
  const self = new Map<string, number>()
  const total = new Map<string, number>()
  profile.samples.forEach((id, index) => {
    const ms = (profile.timeDeltas[index + 1] ?? profile.timeDeltas[index] ?? 0) / 1000
    const node = byId.get(id)
    if (node === undefined) return
    const name = label(node)
    self.set(name, (self.get(name) ?? 0) + ms)
    const seen = new Set<string>()
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const current = byId.get(at)
      if (current === undefined) break
      const key = label(current)
      if (seen.has(key)) continue
      seen.add(key)
      total.set(key, (total.get(key) ?? 0) + ms)
    }
  })
  const list = (map: Map<string, number>) =>
    [...map]
      .map(([fn, ms]) => ({ fn, ms: Math.round(ms) }))
      .filter((item) => !item.fn.startsWith('(root)') && !item.fn.startsWith('(program)'))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, top)
  return {
    totalMs: Math.round((profile.endTime - profile.startTime) / 1000),
    self: list(self),
    total: list(total),
  }
}

/** Profiles `action` and saves test-results/perf/<name>.cpuprofile; returns the summary. */
export async function profile(
  cdp: CDPSession,
  name: string,
  action: () => Promise<void>,
): Promise<ProfileSummary> {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await cdp.send('Profiler.start')
  await action()
  const { profile: result } = (await cdp.send('Profiler.stop')) as unknown as { profile: Profile }
  writeFileSync(join(RESULTS_DIR, `${name}.cpuprofile`), JSON.stringify(result))
  return summarizeProfile(result)
}
