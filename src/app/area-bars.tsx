import { ArrowLeft } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { NoteAccessoryProps } from '@/features/notes'
import { usePanes } from './panes/panes-host'
import { routeHref, routeOfPlace, type Route } from './router'
import { strings } from './strings'
import './area-bars.css'

// The way back from a note that belongs to an area with screens of its own: a course's course.md
// to the course, a problem's statement to its workspace. (A lesson has its course's bar, and a
// track's note its track's.)

function AreaBar({ label, route, action }: { label: string; route: Route; action: string }) {
  const panes = usePanes()
  const href = routeHref(route)
  // Shown already in another pane (a statement beside its workspace): go there instead.
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
    const shown = panes.store.getSnapshot().panes.find((pane) => routeHref(pane.route) === href)
    if (shown === undefined) return
    event.preventDefault()
    panes.focus(shown.id)
  }
  return (
    <nav className="area-bar" aria-label={label}>
      <span className="area-bar-kind">{label}</span>
      <a className="area-bar-link" href={href} onClick={onClick}>
        <ArrowLeft aria-hidden="true" />
        {action}
      </a>
    </nav>
  )
}

function dirOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

/** On a course's course.md: back to the course. */
export function CourseFileBar({ path, placement }: NoteAccessoryProps) {
  if (placement !== 'top') return null
  return (
    <AreaBar
      label={strings.areaBars.course}
      route={{ name: 'course', dir: dirOf(path) }}
      action={strings.areaBars.openCourse}
    />
  )
}

/** On a problem's statement: to the problem's workspace (what Problemas shows of the statement). */
export function ProblemFileBar({ path, placement }: NoteAccessoryProps) {
  if (placement !== 'top') return null
  return (
    <AreaBar
      label={strings.areaBars.problem}
      route={routeOfPlace({ name: 'item', path })}
      action={strings.areaBars.openProblem}
    />
  )
}
