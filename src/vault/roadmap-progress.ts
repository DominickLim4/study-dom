import { compareEvents, type LogEvent, type RoadmapMark } from './log/events'

// Progress of a roadmap, block by block. A block with vault items takes its state from them, by
// the rules tracks already have (a problem solved, a lesson done, a course with every lesson done,
// a note marked as studied); a block without items is marked by hand, and those marks live in the
// append-only log (`roadmap-node` events), never in the file. Pure; page code may import it.

/** A block's state: done, being studied, skipped, or none yet. */
export type RoadmapNodeStatus = RoadmapMark | null

/** The state of one vault item, as the index gives it (IndexedTrackItem.status). */
export type RoadmapItemState = 'done' | 'open' | 'none'

export interface RoadmapNodeProgress {
  key: string
  status: RoadmapNodeStatus
  /**
   * Where the state comes from: 'items' (the block's items with a state), 'mark' (a mark by hand),
   * 'none' (no item with a state and no mark).
   */
  source: 'items' | 'mark' | 'none'
  /** The block's items with a state, and how many of them are done. */
  done: number
  total: number
}

export interface RoadmapProgress {
  /** In the order given. */
  nodes: RoadmapNodeProgress[]
  done: number
  doing: number
  skipped: number
  /** The blocks that count: every block but the skipped ones. */
  total: number
  /** done / total; 0 for no block. */
  ratio: number
  /** The first block, in the order given, neither done nor skipped; null when none is left. */
  next: string | null
}

/**
 * The state of each block and of the whole roadmap. `nodes` in reading order (as readRoadmap gives
 * them), each with the states of its items; `marks` the hand marks of this roadmap (see
 * roadmapMarks).
 *
 * The rules: 'skip' marked by hand always wins. A block with items that have a state is done when
 * all of them are, being studied when some are (or when marked 'doing'), otherwise nothing; a
 * 'done' mark does not apply to it (its items say when it is done). A block without such items
 * takes its mark.
 */
export function roadmapProgress(
  nodes: readonly { key: string; items: readonly RoadmapItemState[] }[],
  marks: ReadonlyMap<string, RoadmapMark>,
): RoadmapProgress {
  const progress: RoadmapProgress = {
    nodes: [],
    done: 0,
    doing: 0,
    skipped: 0,
    total: 0,
    ratio: 0,
    next: null,
  }
  for (const node of nodes) {
    const counted = node.items.filter((state) => state !== 'none')
    const done = counted.filter((state) => state === 'done').length
    const mark = marks.get(node.key)
    let status: RoadmapNodeStatus
    let source: RoadmapNodeProgress['source']
    if (mark === 'skip') {
      status = 'skip'
      source = 'mark'
    } else if (counted.length > 0) {
      status = done === counted.length ? 'done' : done > 0 || mark === 'doing' ? 'doing' : null
      source = 'items'
    } else {
      status = mark ?? null
      source = mark === undefined ? 'none' : 'mark'
    }
    progress.nodes.push({ key: node.key, status, source, done, total: counted.length })
    if (status === 'skip') progress.skipped++
    else {
      progress.total++
      if (status === 'done') progress.done++
      else {
        if (status === 'doing') progress.doing++
        progress.next ??= node.key
      }
    }
  }
  progress.ratio = progress.total === 0 ? 0 : progress.done / progress.total
  return progress
}

/**
 * The hand marks of every roadmap in the log, by track id and then by block key: the last
 * `roadmap-node` event of each block counts (by time, then id), and a null status takes the mark
 * away. Other events are ignored.
 */
export function roadmapMarks(events: readonly LogEvent[]): Map<string, Map<string, RoadmapMark>> {
  const last = new Map<string, Extract<LogEvent, { type: 'roadmap-node' }>>()
  for (const event of events) {
    if (event.type !== 'roadmap-node') continue
    const key = `${event.track}\n${event.node}`
    const previous = last.get(key)
    if (previous === undefined || compareEvents(previous, event) < 0) last.set(key, event)
  }
  const marks = new Map<string, Map<string, RoadmapMark>>()
  for (const event of last.values()) {
    if (event.status === null) continue
    const track = marks.get(event.track) ?? new Map<string, RoadmapMark>()
    track.set(event.node, event.status)
    marks.set(event.track, track)
  }
  return marks
}
