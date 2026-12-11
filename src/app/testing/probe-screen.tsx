import { useModuleHost, usePane, type ScreenProps } from '@/kernel'
import type { ProbeLocation } from './probe-module'
import { useProbeCount } from './probe-provider'

// The probe's screen, loaded on demand as a module's screen is: it shows its place and uses each
// port a module's screen has (its pane, the status line, the offline notice), and the count its
// provider holds.

export function ProbeScreen({ location, headingRef }: ScreenProps<ProbeLocation>) {
  const pane = usePane()
  const { announce, OfflineHint } = useModuleHost()
  const count = useProbeCount()
  return (
    <div className="probe">
      <h1 ref={headingRef} tabIndex={-1} data-tour="probe-heading">
        Sonda
      </h1>
      <p>
        {location.item === null
          ? `Nenhum item, aba ${location.tab}`
          : `Item ${location.item}, aba ${location.tab}`}
      </p>
      {count === null ? null : <p>{`Contagem ${String(count)}`}</p>}
      <OfflineHint />
      <button
        type="button"
        onClick={() => {
          pane.go({ name: 'module', module: 'sonda', path: ['item', 'B'], query: 'aba=detalhe' })
        }}
      >
        Abrir o item B
      </button>
      <button
        type="button"
        onClick={() => {
          announce('A sonda falou.', 'positive')
        }}
      >
        Falar
      </button>
    </div>
  )
}
