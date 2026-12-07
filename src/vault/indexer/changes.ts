import type { IndexEvent, IndexStatus } from './types'

/**
 * Tells, event by event, whether what the index answers may differ from before: the event names
 * changed paths ([''] for anything), or the index turned ready again after a phase this tracker
 * saw. The progress events of a scan name nothing and change no answer (a query waits for the
 * scan to end), so reading the index again for each of them only makes the worker compute and copy
 * the same answer over and over. Keeps the last phase it saw: make one per subscription.
 */
export function trackIndexChanges(): (event: IndexEvent) => boolean {
  let phase: IndexStatus['phase'] | null = null
  return (event) => {
    const turnedReady = event.status.phase === 'ready' && phase !== null && phase !== 'ready'
    phase = event.status.phase
    return event.changed.length > 0 || turnedReady
  }
}
