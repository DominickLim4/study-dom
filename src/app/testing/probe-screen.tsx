import { useEffect, useState } from 'react'
import { go, useModuleHost, usePane, type ScreenProps } from '@/kernel'
import type { ProbeLocation } from './probe-module'
import { useProbeCount } from './probe-provider'

// The probe's screen, loaded on demand as a module's screen is: it shows its place and uses each
// port a module's screen has (its pane and the one beside, the room beside it, where a place is
// shown, a course and a section of it, a note at a line, the status line, the offline notice, the device, the notes'
// Markdown reader and the built-in theme), and the count its provider holds. On an item it draws
// the pane's header.

/** The probe's key on the device: a module keeps its own keys ('<id>-…'). */
const DEVICE_KEY = 'sonda-nota'

/** The note the probe opens beside itself. */
const NOTE = 'sonda/Nota.md'

/** The note the probe opens at the line of its second task. */
const TASKS_NOTE = 'sonda/Tarefas.md'

/** The course the probe goes to, whole or at a section of its outline. */
const COURSE = 'courses/Python'

/** Where a place is, as the screen says it. */
function where(pane: string | null, own: string): string {
  if (pane === null) return 'em nenhum painel'
  return pane === own ? 'neste painel' : 'em outro painel'
}

export function ProbeScreen({ location, headingRef, paneChrome }: ScreenProps<ProbeLocation>) {
  const pane = usePane()
  const host = useModuleHost()
  const { announce, OfflineHint, local, markdown, builtInTheme } = host
  const [read, setRead] = useState<string | null>(null)
  const count = useProbeCount()
  const [kept, setKept] = useState<string | null>(null)
  const [saved, setSaved] = useState(0)
  const [answer, setAnswer] = useState<string | null>(null)
  const self = {
    name: 'module',
    module: 'sonda',
    path: location.item === null ? [] : ['item', location.item],
  } as const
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
      <header className="probe-head">
        <h1 ref={headingRef} tabIndex={-1} data-tour="probe-heading">
          Sonda
        </h1>
        {paneChrome === undefined || paneChrome === null ? null : (
          <span className="probe-chrome">{paneChrome}</span>
        )}
      </header>
      <p>
        {location.item === null
          ? `Nenhum item, aba ${location.tab}`
          : `Item ${location.item}, aba ${location.tab}`}
      </p>
      {count === null ? null : <p>{`Contagem ${String(count)}`}</p>}
      {kept === null ? null : <p>{`No aparelho: ${kept}`}</p>}
      <p>{`Tema embutido: ${builtInTheme()}`}</p>
      <p>{pane.room ? 'Cabe um painel ao lado' : 'Não cabe um painel ao lado'}</p>
      {answer === null ? null : <p>{answer}</p>}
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
          pane.go({ name: 'module', module: 'sonda', path: ['item', 'A'] }, { beside: true })
        }}
      >
        Abrir o item A ao lado
      </button>
      <button
        type="button"
        onClick={() => {
          pane.go({ name: 'course', course: COURSE })
        }}
      >
        Ir ao curso
      </button>
      <button
        type="button"
        onClick={() => {
          pane.go({ name: 'course', course: COURSE, module: 'Funções' }, { beside: true })
        }}
      >
        Abrir a seção do curso ao lado
      </button>
      <button
        type="button"
        onClick={() => {
          pane.go({ name: 'note', path: NOTE }, { beside: true, stay: true })
        }}
      >
        Abrir a nota ao lado e ficar
      </button>
      <button
        type="button"
        onClick={() => {
          pane.go({ name: 'note', path: TASKS_NOTE, line: 1 })
        }}
      >
        Abrir a nota na linha 1
      </button>
      <button
        type="button"
        onClick={() => {
          go({ name: 'note', path: TASKS_NOTE, line: 1 })
        }}
      >
        Ir à nota na linha 1
      </button>
      <button
        type="button"
        onClick={() => {
          setAnswer(`A nota está ${where(pane.shownIn({ name: 'note', path: NOTE }), pane.id)}`)
        }}
      >
        Onde está a nota
      </button>
      <button
        type="button"
        onClick={() => {
          setAnswer(`Este lugar está ${where(pane.shownIn(self), pane.id)}`)
        }}
      >
        Onde está este lugar
      </button>
      <button
        type="button"
        onClick={() => {
          setAnswer(pane.focusOther(self) ? 'Outro painel em foco' : 'Nenhum outro painel o mostra')
        }}
      >
        Mostrar no outro painel
      </button>
      <button
        type="button"
        onClick={() => {
          setAnswer(pane.focused() ? 'Este painel tem o foco' : 'Este painel não tem o foco')
        }}
      >
        Tem o foco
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
      <button
        type="button"
        onClick={() => {
          void host.record((log, device) => log.newStudiedEvent({ note: 'sonda-estudada' }, device))
        }}
      >
        Registrar na sonda
      </button>
    </div>
  )
}
