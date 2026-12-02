import { useEffect, useState, type ReactNode } from 'react'
import type { LocalStore } from '@/platform/types'
import { useSessionSnapshot } from '@/session'
import { Spinner } from '@/ui'
import { strings } from '@/app/strings'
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
      return children
  }
}
