import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import type { SettingsExtraRow } from '@/features/settings'
import { loadSettingsRow, useModules, type ModuleSettingsRow } from '@/kernel'
import { Button, Spinner } from '@/ui'
import { strings } from './strings'
import './module-settings.css'

// The rows the installed modules add to Configurações. Each row's control arrives on demand (the
// row's `load`) when its section shows: until then the panel shows a spinner, and if the load
// fails, a sentence and "Tentar de novo", which loads it again.

type Loaded = { entry: ModuleSettingsRow; Row: ComponentType } | null

function ModuleSettingsControl({ entry }: { entry: ModuleSettingsRow }) {
  const [loaded, setLoaded] = useState<Loaded>(null)
  const [failed, setFailed] = useState<ModuleSettingsRow | null>(null)
  const [attempt, setAttempt] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    loadSettingsRow(entry).then(
      ({ Row }) => {
        if (current) setLoaded({ entry, Row })
      },
      () => {
        if (current) setFailed(entry)
      },
    )
    return () => {
      current = false
    }
  }, [entry, attempt])

  const retry = useCallback(() => {
    // "Tentar de novo" goes away while the control loads: the keyboard stays in the row (Tab goes
    // on to the control) instead of falling back to the start of the page.
    if (box.current?.contains(document.activeElement) === true) box.current.focus()
    setFailed(null)
    setAttempt((value) => value + 1)
  }, [])

  const Row = loaded?.entry === entry ? loaded.Row : null
  let content
  if (Row !== null) content = <Row />
  else if (failed === entry) {
    content = (
      <>
        <p role="alert">{strings.moduleSettings.loadFailed}</p>
        <Button size="sm" onClick={retry}>
          {strings.moduleSettings.retry}
        </Button>
      </>
    )
  } else content = <Spinner size={16} />
  return (
    <div ref={box} tabIndex={-1} className="module-setting">
      {content}
    </div>
  )
}

/** The rows the installed modules declare, each with its control loading by itself. */
export function useModuleSettingsRows(): readonly SettingsExtraRow[] {
  const { settings } = useModules()
  return useMemo(
    () =>
      settings.map((entry) => ({
        key: `${entry.module.id}:${entry.row.id}`,
        section: entry.row.section,
        order: entry.row.order,
        title: entry.row.title,
        text: entry.row.text,
        content: <ModuleSettingsControl entry={entry} />,
      })),
    [settings],
  )
}
