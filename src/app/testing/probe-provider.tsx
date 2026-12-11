import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { registerModuleCommands, type AnyModule, type ModuleProvider } from '@/kernel'
import type { ProbeNotes } from './probe-notes'

// The probe's provider: a count its screen shows, its declared command "Contar na sonda" adds to
// (through the store the provider feeds) and "Zerar a sonda", which it registers while the count
// is above zero, sets back.

const ProbeCount = createContext<number | null>(null)

/** The count of the probe's provider; null outside it. */
export function useProbeCount(): number | null {
  return useContext(ProbeCount)
}

export interface ProbeCounter {
  provider: ModuleProvider
  /** Whether the provider is mounted: "Contar na sonda" is offered only then. */
  mounted(): boolean
  /** Adds one to the mounted provider's count; nothing without one. */
  add(): void
}

/**
 * A probe's provider and the store its declared command reaches it by; `probe` is its module. With
 * `notes`, the provider feeds the notes the probe types while it is mounted.
 */
export function createProbeCounter(probe: () => AnyModule, notes?: ProbeNotes): ProbeCounter {
  const store: { add: (() => void) | null } = { add: null }

  function ProbeProvider({ children }: { children: ReactNode }) {
    const [count, setCount] = useState(0)
    useEffect(() => notes?.attach(), [])
    useEffect(() => {
      store.add = () => {
        setCount((current) => current + 1)
      }
      return () => {
        store.add = null
      }
    }, [])
    const counted = count > 0
    useEffect(() => {
      if (!counted) return undefined
      return registerModuleCommands(probe(), [
        {
          id: 'sonda.zerar',
          title: 'Zerar a sonda',
          keywords: ['sonda', 'zerar'],
          run: () => {
            setCount(0)
          },
        },
      ])
    }, [counted])
    return <ProbeCount value={count}>{children}</ProbeCount>
  }

  return {
    provider: { Provider: ProbeProvider },
    mounted: () => store.add !== null,
    add: () => store.add?.(),
  }
}
