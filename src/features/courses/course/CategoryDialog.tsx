import { useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, Dialog, DialogContent } from '@/ui'
import { Field } from '@/ui/Guide'
import { formatCourseCategory, parseCourseCategory, writeCourseCategory } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'

const text = coursesStrings.category

export interface CategoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'courses/<folder>' */
  dir: VaultPath
  /** The category the course has now. */
  current: readonly string[] | undefined
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** The category was written (the dialog then closes). */
  onSaved?: () => void
  /** Where the keyboard goes as it closes (prevent the default to choose); see DialogContent. */
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * "Definir categoria…": one field, written to the course.md's `category` line only (nothing else
 * of the file changes). Empty removes it.
 */
export function CategoryDialog({
  open,
  onOpenChange,
  dir,
  current,
  announce,
  onSaved,
  onCloseAutoFocus,
}: CategoryDialogProps) {
  const vault = useOpenVault()
  const [value, setValue] = useState(() =>
    current === undefined ? '' : formatCourseCategory(current),
  )
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const trimmed = value.trim()
  const names = trimmed === '' ? null : parseCourseCategory(trimmed)
  const error = trimmed !== '' && names === null ? text.invalid : null

  const save = () => {
    setTried(true)
    if (error !== null || busy) return
    setBusy(true)
    writeCourseCategory(vault.fs, dir, names).then(
      (result) => {
        setBusy(false)
        if (result.ok) {
          announce(text.saved(names === null ? null : formatCourseCategory(names)), 'positive')
          onSaved?.()
          onOpenChange(false)
        } else {
          announce(result.reason === 'refused' ? text.refused : text.changed, 'negative')
        }
      },
      () => {
        setBusy(false)
        announce(text.failed, 'negative')
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={text.dialogTitle}
        description={text.dialogText}
        {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
        footer={
          <>
            <Button
              onClick={() => {
                onOpenChange(false)
              }}
            >
              {text.cancel}
            </Button>
            <Button variant="primary" busy={busy} onClick={save}>
              {text.save}
            </Button>
          </>
        }
      >
        <form
          className="crs-category-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <Field label={text.field} hint={text.hint} error={tried ? error : null}>
            {(control) => (
              <input
                {...control}
                className="ui-input"
                value={value}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setValue(event.target.value)
                }}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}
