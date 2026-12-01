import type { ReactNode } from 'react'
import { strings } from '@/app/strings'
import './setup.css'

/** The window before a vault is open: the same tinted frame and sheet, without navigation. */
export function SetupFrame({ children }: { children: ReactNode }) {
  return (
    <div className="setup-frame">
      <header className="setup-topbar">
        <span className="app-brand-name">{strings.appName}</span>
      </header>
      <main className="setup-sheet">
        <div className="setup-scroll">{children}</div>
      </main>
    </div>
  )
}
