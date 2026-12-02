import { describe, expect, it } from 'vitest'
import { NO_UPDATE, nextUpdateState, type UpdateEvent, type UpdateState } from './update'

function run(events: UpdateEvent[], from: UpdateState = NO_UPDATE): UpdateState {
  return events.reduce(nextUpdateState, from)
}

describe('the update flow', () => {
  it('offers a new version and waits: nothing happens until the person accepts', () => {
    expect(run([{ type: 'found', how: 'activate' }])).toEqual({
      status: 'available',
      how: 'activate',
    })
    // Without accepting, saving and reloading never start.
    expect(run([{ type: 'found', how: 'activate' }, { type: 'go' }])).toEqual({
      status: 'available',
      how: 'activate',
    })
  })

  it('accepting saves first, then reloads', () => {
    expect(run([{ type: 'found', how: 'activate' }, { type: 'accept' }])).toEqual({
      status: 'applying',
      how: 'activate',
    })
    expect(run([{ type: 'found', how: 'activate' }, { type: 'accept' }, { type: 'go' }])).toEqual({
      status: 'reloading',
    })
  })

  it('stops, and says where, when text could not be saved; accepting again retries', () => {
    const here = run([
      { type: 'found', how: 'activate' },
      { type: 'accept' },
      { type: 'unsaved', where: 'here' },
    ])
    expect(here).toEqual({ status: 'blocked', how: 'activate', where: 'here' })
    const elsewhere = run([
      { type: 'found', how: 'activate' },
      { type: 'accept' },
      { type: 'unsaved', where: 'elsewhere' },
    ])
    expect(elsewhere).toEqual({ status: 'blocked', how: 'activate', where: 'elsewhere' })
    expect(nextUpdateState(here, { type: 'accept' })).toEqual({
      status: 'applying',
      how: 'activate',
    })
  })

  it('a waiting worker outranks a page that only needs a reload', () => {
    expect(
      run([
        { type: 'found', how: 'reload' },
        { type: 'found', how: 'activate' },
      ]),
    ).toMatchObject({
      how: 'activate',
    })
    expect(
      run([
        { type: 'found', how: 'activate' },
        { type: 'found', how: 'reload' },
      ]),
    ).toMatchObject({
      how: 'activate',
    })
  })

  it('forgets a version that went away, unless it is being applied', () => {
    expect(run([{ type: 'found', how: 'activate' }, { type: 'lost' }])).toEqual(NO_UPDATE)
    expect(run([{ type: 'found', how: 'activate' }, { type: 'accept' }, { type: 'lost' }])).toEqual(
      {
        status: 'applying',
        how: 'activate',
      },
    )
  })

  it('a takeover from another tab saves and reloads this one, and may be blocked by its text', () => {
    expect(run([{ type: 'taken-over' }])).toEqual({ status: 'applying', how: 'reload' })
    expect(run([{ type: 'taken-over' }, { type: 'unsaved', where: 'here' }])).toEqual({
      status: 'blocked',
      how: 'reload',
      where: 'here',
    })
    // The tab that accepted is taken over too, and saves again what was typed since.
    expect(
      run([
        { type: 'found', how: 'activate' },
        { type: 'accept' },
        { type: 'go' },
        { type: 'taken-over' },
      ]),
    ).toEqual({ status: 'applying', how: 'reload' })
  })

  it('ignores events that do not apply', () => {
    expect(run([{ type: 'accept' }])).toEqual(NO_UPDATE)
    expect(run([{ type: 'unsaved', where: 'here' }])).toEqual(NO_UPDATE)
    expect(run([{ type: 'lost' }])).toEqual(NO_UPDATE)
    const reloading: UpdateState = { status: 'reloading' }
    expect(nextUpdateState(reloading, { type: 'found', how: 'activate' })).toBe(reloading)
    expect(nextUpdateState(reloading, { type: 'accept' })).toBe(reloading)
  })
})
