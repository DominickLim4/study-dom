import { useEffect, useState, type ReactNode } from 'react'
import type { LocalStore } from '@/platform/types'
import { useSessionSnapshot } from '@/session'
import { Spinner } from '@/ui'
import { strings } from '@/app/strings'
import { useNavLayoutSettled } from '@/app/shell/nav-layout'
import { FirstRunScreen } from './FirstRunScreen'
import { SetupFrame } from './SetupFrame'
import { VaultErrorScreen } from './VaultErrorScreen'

/** Opening is usually instant; the indicator shows only when it really takes a while. */
function LoadingScreen() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      setSlow(true)
    }, 500)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  return (
    <SetupFrame>
      <div className="setup setup-loading" aria-busy="true">
        {slow ? (
          <p className="setup-muted">
            <Spinner label={null} /> {strings.loading}
          </p>
        ) : null}
      </div>
    </SetupFrame>
  )
}

/**
 * The open vault's app, once the areas' layout is read: the navigation shows in the chosen order
 * from its first frame (a slow read gives up after a moment, with the default order). Only the
 * first time: once shown, the app stays while the layout is read again (a restored copy or an
 * import in another tab opens the vault anew while it stays ready), with the order it has until
 * the new one is read. A vault that leaves 'ready' and comes back mounts a new Ready, which waits.
 */
function Ready({ children }: { children: ReactNode }) {
  const settled = useNavLayoutSettled()
  const [shown, setShown] = useState(false)
  if (settled && !shown) setShown(true)
  return settled || shown ? children : <LoadingScreen />
}

/** Shows the app only once the vault is open; otherwise the screen for where the session stands. */
export function VaultGate({ local, children }: { local: LocalStore; children: ReactNode }) {
  const { state } = useSessionSnapshot()
  switch (state.status) {
    case 'loading':
      return <LoadingScreen />
    case 'first-run':
      return <FirstRunScreen local={local} />
    case 'error':
      return <VaultErrorScreen problem={state.problem} />
    case 'ready':
      return <Ready>{children}</Ready>
  }
}
