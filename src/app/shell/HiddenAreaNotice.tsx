import { useRef } from 'react'
import type { Route } from '@/app/router'
import { strings } from '@/app/strings'
import { destinationLabel, hiddenAreaOf } from './nav-model'
import { useAreaActions, useNavLayout } from './nav-layout'

/**
 * A link can open an area hidden from the navigation: its screen shows as always, with one quiet
 * line on top that says so and offers to show it again. After "Mostrar" the line goes and the
 * keyboard stays in the pane.
 */
export function HiddenAreaNotice({ route }: { route: Route }) {
  const layout = useNavLayout()
  const { show } = useAreaActions()
  const line = useRef<HTMLParagraphElement>(null)
  const area = hiddenAreaOf(layout, route)
  if (area === null) return null
  const name = destinationLabel(area)
  return (
    <p ref={line} className="app-hidden-area">
      <span>{strings.nav.hiddenHere(name)}</span>{' '}
      <button
        type="button"
        className="app-hidden-area-action"
        aria-label={`${strings.nav.showAgain} ${name}`}
        onClick={() => {
          line.current?.closest<HTMLElement>('.app-pane')?.focus()
          show(area)
        }}
      >
        {strings.nav.showAgain}
      </button>
    </p>
  )
}
