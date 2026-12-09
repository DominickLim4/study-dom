// The update flow as a pure state machine. A new version never switches on its own: it waits for
// the person to accept, then every open tab saves its edits, and only then does it take over.

/**
 * How the new version takes over: `activate` when a new worker is installed and waiting (it
 * takes over, and every tab reloads); `reload` when the worker already running is of another
 * build than this page (this page only has to reload).
 */
export type UpdateHow = 'activate' | 'reload'

export type UpdateState =
  | { status: 'none' }
  | { status: 'available'; how: UpdateHow }
  /** Saving the edits of every tab before switching. */
  | { status: 'applying'; how: UpdateHow }
  /** Text could not be saved (here or in another tab): nothing switched. */
  | { status: 'blocked'; how: UpdateHow; where: 'here' | 'elsewhere' }
  | { status: 'reloading' }

export type UpdateEvent =
  /** A new version was found. */
  | { type: 'found'; how: UpdateHow }
  /** The waiting version went away (replaced by a newer one still installing, or failed). */
  | { type: 'lost' }
  | { type: 'accept' }
  /** Saving the edits failed here, or in another tab. */
  | { type: 'unsaved'; where: 'here' | 'elsewhere' }
  /** Everything is saved: the page reloads into the new version. */
  | { type: 'go' }
  /** Another tab accepted and the new version took over this page: it saves and reloads too. */
  | { type: 'taken-over' }

export const NO_UPDATE: UpdateState = { status: 'none' }

/** `activate` wins over `reload`: a waiting worker has to take over before any reload helps. */
function stronger(a: UpdateHow, b: UpdateHow): UpdateHow {
  return a === 'activate' || b === 'activate' ? 'activate' : 'reload'
}

export function nextUpdateState(state: UpdateState, event: UpdateEvent): UpdateState {
  switch (event.type) {
    case 'found':
      switch (state.status) {
        case 'none':
          return { status: 'available', how: event.how }
        case 'available':
        case 'blocked':
          return { ...state, how: stronger(state.how, event.how) }
        case 'applying':
        case 'reloading':
          return state
      }
      break
    case 'lost':
      return state.status === 'available' || state.status === 'blocked' ? NO_UPDATE : state
    case 'accept':
      return state.status === 'available' || state.status === 'blocked'
        ? { status: 'applying', how: state.how }
        : state
    case 'unsaved':
      return state.status === 'applying'
        ? { status: 'blocked', how: state.how, where: event.where }
        : state
    case 'go':
      return state.status === 'applying' ? { status: 'reloading' } : state
    case 'taken-over':
      // The new version already answers this page's requests: all that is left is to save and
      // reload (again, if this tab accepted: the person may have typed since).
      return { status: 'applying', how: 'reload' }
  }
}
