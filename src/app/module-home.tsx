import { useMemo } from 'react'
import type { HomeExtraBlock } from '@/features/home'
import { loadHomeBlock, useModules } from '@/kernel'
import { ModulePiece } from './module-piece'
import { strings } from './strings'

// The blocks the installed modules add to Início. Each block's content arrives on demand (the
// block's `load`) when Início shows it, as a module's piece does (see ./module-piece).

/** The blocks the installed modules declare, each with its content loading by itself. */
export function useModuleHomeBlocks(): readonly HomeExtraBlock[] {
  const { home } = useModules()
  return useMemo(
    () =>
      home.map((entry) => {
        const load = () => loadHomeBlock(entry).then(({ Block }) => Block)
        // Hiding the module's area from the navigation takes its blocks away; a module with no
        // area keeps them.
        const area = entry.module.nav === undefined ? null : entry.module.id
        const from = entry.module.label
        return {
          id: entry.block.id,
          label: entry.block.label,
          description:
            area === null
              ? strings.moduleParts.blockFrom(from)
              : strings.moduleParts.blockFromArea(from),
          order: entry.block.order,
          area,
          content: <ModulePiece load={load} failed={strings.moduleParts.blockFailed} />,
        }
      }),
    [home],
  )
}
