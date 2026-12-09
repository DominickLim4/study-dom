import { useRef, type ReactNode } from 'react'
import { useDesktopTitleBar } from '@/app/desktop-shell/DesktopShellHost'
import { BrandMark } from '@/app/shell/BrandMark'
import { strings } from '@/app/strings'
import './setup.css'

/** The window before a vault is open: the same tinted frame and sheet, without navigation. */
export function SetupFrame({ children }: { children: ReactNode }) {
  const topBar = useRef<HTMLElement>(null)
  const titleBar = useDesktopTitleBar([topBar])
  return (
    <div className="setup-frame" {...titleBar}>
      <header className="setup-topbar" ref={topBar}>
        <BrandMark />
        <span className="app-brand-name">{strings.appName}</span>
      </header>
      <main className="setup-sheet">
        <div className="setup-scroll">{children}</div>
      </main>
    </div>
  )
}
