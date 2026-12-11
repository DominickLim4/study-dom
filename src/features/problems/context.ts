import { createContext, useContext } from 'react'
import type { ModulePane } from '@/kernel'
import type { AreaLayout, ProblemsRuntime, WorkspaceActions } from './area'

// What Problemas' provider (./provider) gives its screens (./route): the area's code and the
// runtime of the open vault, "Novo problema", the workspaces' registration for the palette's
// commands, and the sizes of the workspace's areas. Apart from the provider so that the screens'
// code, loaded on demand, does not carry the provider's.

export type ProblemsCode = typeof import('./area')

export interface LoadedProblems {
  code: ProblemsCode
  runtime: ProblemsRuntime
}

export interface Problems {
  /** Loads the area's code and makes the runtime of the open vault (once). */
  ensure: () => Promise<LoadedProblems>
  loaded: LoadedProblems | null
  /** Shows the "Novo problema" guide. */
  openNew: () => void
  /** The workspace in `pane` answers running and concluding while that pane has the focus. */
  registerWorkspace: (pane: ModulePane, actions: WorkspaceActions) => () => void
  areas: AreaLayout
}

export const ProblemsContext = createContext<Problems | null>(null)

export function useProblems(): Problems {
  const problems = useContext(ProblemsContext)
  if (problems === null) throw new Error('useProblems needs the ProblemsProvider above it')
  return problems
}
