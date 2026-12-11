import type { FindingPlace } from '@/features/health'
import type { RevealTarget } from '@/features/notes'
import { routeForFile, routeOfPlace, type Route } from './router'

// Where each finding of Saúde dos dados opens. Types only from the features: this stays out of
// their code until the screen loads.

/** The screen a finding opens, and where in a note it points (null: the note's top). */
export function placeOf(place: FindingPlace): { route: Route; reveal: RevealTarget | null } {
  const { finding, source } = place
  switch (finding.kind) {
    case 'broken-link':
      return {
        route: { name: 'note', path: finding.path },
        reveal: { kind: 'link', target: finding.target, occurrence: finding.occurrence },
      }
    case 'broken-card':
      return {
        route: { name: 'note', path: finding.path },
        reveal: { kind: 'card', line: finding.line },
      }
    case 'duplicate-card': {
      const at = source ?? finding.sources[0]
      if (at === undefined) return { route: { name: 'notes', resume: true }, reveal: null }
      return { route: { name: 'note', path: at.path }, reveal: { kind: 'card', line: at.line } }
    }
    case 'problem':
      return {
        route: routeOfPlace({ name: 'item', path: `${finding.dir}/problem.md` }),
        reveal: null,
      }
    case 'track-item':
      // Its map: what the area keeping tracks/ shows of the roadmap's note.
      return { route: routeOfPlace({ name: 'item', path: finding.path }), reveal: null }
    case 'orphan':
    case 'reading':
      return { route: { name: 'note', path: finding.path }, reveal: null }
    case 'empty-file':
      return { route: routeForFile(finding.path), reveal: null }
  }
}

/** The note a link names, as the editor would create it: without a ".md" the link may carry. */
export function linkTarget(target: string): string {
  return target.trim().replace(/\.md$/iu, '')
}
