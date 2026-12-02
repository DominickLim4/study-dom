import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/ui'
import { OfflineHint } from './offline/OfflineContext'
import { offlineStrings } from './offline/strings'
import { strings } from './strings'
import './error-boundary.css'

/**
 * A part of the app loaded on demand that could not be fetched (no network, and never downloaded):
 * the messages of Chromium, WebKit and Firefox, and of Vite's preloading of stylesheets.
 */
export function isChunkLoadError(error: Error): boolean {
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS|Failed to load module script/iu.test(
    error.message,
  )
}

interface ErrorBoundaryState {
  error: Error | null
}

/** Keeps a failing screen from taking the whole window down; the vault is never touched here. */
export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack)
  }

  override render(): ReactNode {
    const { error } = this.state
    if (error === null) return this.props.children
    if (isChunkLoadError(error)) {
      // A screen whose code never arrived: the browser keeps that failure until the page reloads.
      return (
        <div className="app-crash" role="alert">
          <h1>{offlineStrings.part.title}</h1>
          <p>{offlineStrings.part.body}</p>
          <OfflineHint />
          <Button
            variant="secondary"
            onClick={() => {
              location.reload()
            }}
          >
            {offlineStrings.part.reload}
          </Button>
        </div>
      )
    }
    return (
      <div className="app-crash" role="alert">
        <h1>{strings.crash.title}</h1>
        <p>{strings.crash.body}</p>
        <details>
          <summary>{strings.errors.technical}</summary>
          <pre>
            <code>{`${error.name}: ${error.message}`}</code>
          </pre>
        </details>
        <Button
          variant="secondary"
          onClick={() => {
            location.reload()
          }}
        >
          {strings.errors.reload}
        </Button>
      </div>
    )
  }
}
