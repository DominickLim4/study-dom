import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/ui'
import { strings } from './strings'
import './error-boundary.css'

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
