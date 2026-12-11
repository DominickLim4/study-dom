import { useEffect, useState } from 'react'
import { useModuleHost, usePane, type ScreenProps } from '@/kernel'
import type { ProbeLocation } from './probe-module'
import { useProbeCount } from './probe-provider'

// The probe's screen, loaded on demand as a module's screen is: it shows its place and uses each
// port a module's screen has (its pane and the one beside, the status line, the offline notice, the
// device, the notes' Markdown reader and the built-in theme), and the count its provider holds.

/** The probe's key on the device: a module keeps its own keys ('<id>-…'). */
const DEVICE_KEY = 'sonda-nota'

export function ProbeScreen({ location, headingRef }: ScreenProps<ProbeLocation>) {
  const pane = usePane()
  const { announce, OfflineHint, local, markdown, builtInTheme } = useModuleHost()
  const [read, setRead] = useState<string | null>(null)
  const count = useProbeCount()
  const [kept, setKept] = useState<string | null>(null)
  const [saved, setSaved] = useState(0)
  useEffect(() => {
    let current = true
    void local.get<string>(DEVICE_KEY).then((value) => {
      if (current) setKept(value ?? null)
    })
    return () => {
      current = false
    }
  }, [local, saved])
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
      {kept === null ? null : <p>{`No aparelho: ${kept}`}</p>}
      <p>{`Tema embutido: ${builtInTheme()}`}</p>
      {read === null ? null : <p>{`Markdown lido: ${read}`}</p>}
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
          pane.go({ name: 'module', module: 'sonda', path: ['item', 'C'] }, { beside: true })
        }}
      >
        Abrir o item C ao lado
      </button>
      <button
        type="button"
        onClick={() => {
          void local.set(DEVICE_KEY, 'guardado').then(() => {
            setSaved((value) => value + 1)
          })
        }}
      >
        Guardar no aparelho
      </button>
      <button
        type="button"
        onClick={() => {
          void markdown().then((parse) => {
            const doc = parse('# Olá\n\nUm *texto*.')
            setRead((doc.content ?? []).map((node) => node.type ?? '?').join(', '))
          })
        }}
      >
        Ler Markdown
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
