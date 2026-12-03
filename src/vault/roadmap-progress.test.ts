import { describe, expect, it } from 'vitest'
import {
  InvalidEventError,
  checkEvent,
  newRoadmapNodeEvent,
  newStudiedEvent,
  type LogEvent,
} from './log/events'
import { roadmapMarks, roadmapProgress } from './roadmap-progress'

const DEVICE = 'mac-a1'
const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 10, minute))

describe('roadmapProgress', () => {
  it('takes every block of a roadmap from its mark: its items are only references', () => {
    const progress = roadmapProgress(
      [
        { key: 'all', items: ['done', 'done'] },
        { key: 'marked-done', items: ['open'] },
        { key: 'doing', items: ['done', 'open'] },
        { key: 'skipped', items: ['done'] },
        { key: 'hand-done', items: [] },
        { key: 'untouched', items: ['none'] },
      ],
      new Map([
        ['marked-done', 'done'],
        ['doing', 'doing'],
        ['skipped', 'skip'],
        ['hand-done', 'done'],
      ] as const),
    )
    expect(progress.nodes.map((node) => [node.key, node.status, node.source])).toEqual([
      // Every item done does not make the block done, and none done does not stop a 'done' mark.
      ['all', null, 'none'],
      ['marked-done', 'done', 'mark'],
      ['doing', 'doing', 'mark'],
      ['skipped', 'skip', 'mark'],
      ['hand-done', 'done', 'mark'],
      ['untouched', null, 'none'],
    ])
    // The items are still counted, as information.
    expect(progress.nodes[0]).toMatchObject({ done: 2, total: 2 })
    expect(progress.nodes[2]).toMatchObject({ done: 1, total: 2 })
    expect(progress).toMatchObject({ done: 2, doing: 1, skipped: 1, total: 5, next: 'all' })
    expect(roadmapProgress([{ key: 'a', items: ['done'] }], new Map(), 'marks').nodes[0]).toEqual(
      roadmapProgress([{ key: 'a', items: ['done'] }], new Map()).nodes[0],
    )
  })

  it("derives an old track's blocks with items from them and takes marks for the others", () => {
    const progress = roadmapProgress(
      [
        { key: 'all', items: ['done', 'done', 'none'] },
        { key: 'some', items: ['done', 'open'] },
        { key: 'none-yet', items: ['open'] },
        { key: 'doing-mark', items: ['open'] },
        { key: 'done-mark', items: ['open'] },
        { key: 'skipped', items: ['done'] },
        { key: 'hand-done', items: [] },
        { key: 'hand-doing', items: ['none'] },
        { key: 'untouched', items: [] },
      ],
      new Map([
        ['doing-mark', 'doing'],
        ['done-mark', 'done'],
        ['skipped', 'skip'],
        ['hand-done', 'done'],
        ['hand-doing', 'doing'],
      ] as const),
      'items',
    )
    expect(progress.nodes.map((node) => [node.key, node.status, node.source])).toEqual([
      ['all', 'done', 'items'],
      ['some', 'doing', 'items'],
      ['none-yet', null, 'items'],
      ['doing-mark', 'doing', 'items'],
      ['done-mark', null, 'items'],
      ['skipped', 'skip', 'mark'],
      ['hand-done', 'done', 'mark'],
      ['hand-doing', 'doing', 'mark'],
      ['untouched', null, 'none'],
    ])
    expect(progress.nodes[0]).toMatchObject({ done: 2, total: 2 })
    expect(progress.nodes[1]).toMatchObject({ done: 1, total: 2 })
    expect(progress).toMatchObject({ done: 2, doing: 3, skipped: 1, total: 8, next: 'some' })
    expect(progress.ratio).toBe(2 / 8)
  })

  it('counts nothing for no block, and no next block when all are done or skipped', () => {
    expect(roadmapProgress([], new Map())).toMatchObject({ total: 0, ratio: 0, next: null })
    const finished = roadmapProgress(
      [
        { key: 'a', items: ['done'] },
        { key: 'b', items: [] },
      ],
      new Map([['b', 'skip']] as const),
      'items',
    )
    expect(finished).toMatchObject({ done: 1, skipped: 1, total: 1, ratio: 1, next: null })
  })
})

describe('roadmapMarks', () => {
  it('keeps the last mark of each block by time and id, and null takes it away', () => {
    const mark = (
      minute: number,
      node: string,
      status: 'done' | 'doing' | 'skip' | null,
      track = 'T1',
    ) => newRoadmapNodeEvent({ track, node, status }, DEVICE, at(minute))
    const events: LogEvent[] = [
      mark(5, 'a', 'done'),
      mark(1, 'a', 'doing'),
      mark(2, 'b', 'skip'),
      mark(3, 'b', null),
      mark(4, 'c', 'doing'),
      mark(4, 'c', 'done', 'T2'),
      newStudiedEvent({ note: 'N1' }, DEVICE, at(6)),
    ]
    const marks = roadmapMarks(events)
    expect([...(marks.get('T1') ?? [])]).toEqual([
      ['a', 'done'],
      ['c', 'doing'],
    ])
    expect([...(marks.get('T2') ?? [])]).toEqual([['c', 'done']])
    expect(roadmapMarks([])).toEqual(new Map())
  })
})

describe('the roadmap-node event', () => {
  it('is checked like every event of the log', () => {
    const event = newRoadmapNodeEvent({ track: 'T1', node: 'tipos-2', status: null }, DEVICE, at(0))
    expect(event).toMatchObject({ v: 1, type: 'roadmap-node', track: 'T1', node: 'tipos-2' })
    expect(checkEvent(JSON.parse(JSON.stringify(event)))).toEqual(event)
    expect(() =>
      newRoadmapNodeEvent({ track: 'T1', node: 'não é chave', status: 'done' }, DEVICE, at(0)),
    ).toThrow(InvalidEventError)
    expect(() =>
      newRoadmapNodeEvent({ track: '', node: 'a', status: 'done' }, DEVICE, at(0)),
    ).toThrow(InvalidEventError)
    expect(() =>
      newRoadmapNodeEvent({ track: 'T1', node: 'a', status: 'feito' as 'done' }, DEVICE, at(0)),
    ).toThrow(InvalidEventError)
  })
})
