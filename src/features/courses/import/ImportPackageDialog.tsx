import { ArrowLeft, Download } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, Dialog, DialogContent, SegmentedControl } from '@/ui'
import type { PackageInput } from '@/vault/lazy'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import { packageTextKey, readText, useDeviceDraft } from './drafts'
import { courseOf, textInput } from './flow'
import { PackageStatus, useCheckAsTyped, useImportFlow } from './PackageCheck'
import { PasteField } from './parts'

const text = coursesStrings.flow

export interface ImportPackageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  services: CoursesServices
  onOpenCourse: (dir: VaultPath) => void
}

/**
 * "Importar pacote": a .zip file or pasted text with courses and problems, checked before
 * anything is written, imported without overwriting anything, and reported.
 */
export function ImportPackageDialog({
  open,
  onOpenChange,
  services,
  onOpenCourse,
}: ImportPackageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.importPackage} className="crs-dialog">
        {open ? (
          <ImportFlowView
            services={services}
            onOpenCourse={onOpenCourse}
            onClose={() => {
              onOpenChange(false)
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

/** The import itself, for the dialog and for the "Novo curso" guide (with `onBack`). */
export function ImportFlowView({
  services,
  onOpenCourse,
  onClose,
  onBack,
  onImported,
}: {
  services: CoursesServices
  onOpenCourse: (dir: VaultPath) => void
  onClose: () => void
  /** In a guide: "Voltar" to the step before, until something is imported. */
  onBack?: () => void
  /** Told once the package is in the vault. */
  onImported?: () => void
}) {
  const id = useId()
  const [source, setSource] = useState<'text' | 'zip'>('text')
  const draft = useDeviceDraft(services.local, packageTextKey(services.vaultId), '', readText)
  const [file, setFile] = useState<{ name: string; input: PackageInput } | null>(null)
  const [fileFailed, setFileFailed] = useState(false)
  const pasted = draft.value ?? ''
  const { flow, state } = useImportFlow()
  const textual = useMemo(() => textInput(pasted), [pasted])
  useCheckAsTyped(flow, source === 'text' ? textual : (file?.input ?? null))

  const imported = useRef<'text' | 'zip' | null>(null)
  useEffect(() => {
    imported.current = state.phase === 'imported' ? source : null
  })
  const { clear } = draft
  useEffect(
    () => () => {
      if (imported.current === 'text') clear()
    },
    [clear],
  )

  const done = state.phase === 'imported'
  const course = done ? courseOf(state.groups) : null
  const told = useRef(false)
  useEffect(() => {
    if (!done || told.current) return
    told.current = true
    onImported?.()
  }, [done, onImported])

  return (
    <div className="crs-flow">
      {done ? null : (
        <>
          <SegmentedControl
            label={text.source}
            value={source}
            options={[
              { value: 'text', label: text.sourceText },
              { value: 'zip', label: text.sourceFile },
            ]}
            onValueChange={setSource}
          />
          {source === 'text' ? (
            <PasteField
              label={text.packageText}
              hint={text.packageTextHint}
              value={pasted}
              onChange={draft.set}
            />
          ) : (
            <div className="crs-field">
              <label htmlFor={`${id}-file`}>{text.chooseFile}</label>
              <input
                id={`${id}-file`}
                className="crs-file"
                type="file"
                accept=".zip,application/zip"
                onChange={(event) => {
                  const chosen = event.target.files?.[0]
                  setFileFailed(false)
                  if (chosen === undefined) {
                    setFile(null)
                    return
                  }
                  chosen.arrayBuffer().then(
                    (buffer) => {
                      setFile({
                        name: chosen.name,
                        input: { kind: 'zip', bytes: new Uint8Array(buffer) },
                      })
                    },
                    () => {
                      setFile(null)
                      setFileFailed(true)
                    },
                  )
                }}
              />
              {file === null ? null : (
                <p className="crs-field-hint">{text.fileChosen(file.name)}</p>
              )}
              {fileFailed ? <p className="crs-field-error">{text.fileUnreadable}</p> : null}
            </div>
          )}
        </>
      )}
      <PackageStatus state={state} />
      <footer className="crs-flow-footer">
        {onBack === undefined || done ? null : (
          <Button variant="ghost" icon={<ArrowLeft />} onClick={onBack} className="crs-flow-back">
            {text.back}
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          {text.close}
        </Button>
        {done ? (
          course === null ? null : (
            <Button
              variant="primary"
              onClick={() => {
                onClose()
                onOpenCourse(course)
              }}
            >
              {text.openCourse}
            </Button>
          )
        ) : (
          <Button
            variant="primary"
            icon={<Download />}
            busy={state.phase === 'importing'}
            disabled={state.phase !== 'ready' || state.nothingNew}
            onClick={() => {
              void flow.run()
            }}
          >
            {text.import}
          </Button>
        )}
      </footer>
    </div>
  )
}
