import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { useOpenVault } from '@/session'
import {
  REVIEW_LIMITS,
  isSettingsUnreadableError,
  readReviewSettings,
  writeReviewSettings,
  type ReviewSettings,
} from '@/vault'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

const text = settingsStrings.review

type Field = 'newPerDay' | 'desiredRetention'

/** What the field shows for a stored value: retention as a whole percentage. */
function shown(field: Field, settings: ReviewSettings): string {
  return field === 'newPerDay'
    ? String(settings.newPerDay)
    : String(Math.round(settings.desiredRetention * 100))
}

/** The stored value for what was typed; null when it is not a whole number within bounds. */
function parsed(field: Field, typed: string): number | null {
  if (!/^\d+$/.test(typed.trim())) return null
  const value = Number(typed.trim())
  if (field === 'newPerDay') {
    const { min, max } = REVIEW_LIMITS.newPerDay
    return value >= min && value <= max ? value : null
  }
  const { min, max } = REVIEW_LIMITS.desiredRetention
  const ratio = value / 100
  return ratio >= min - 1e-9 && ratio <= max + 1e-9 ? ratio : null
}

/**
 * Revisão: new cards a day and the desired retention, kept in the vault (every device uses them).
 * A value is saved when the field is left or Enter is pressed.
 */
export function ReviewSection() {
  const vault = useOpenVault()
  const [settings, setSettings] = useState<ReviewSettings | null>(null)
  const [failed, setFailed] = useState<'unreadable' | 'other' | null>(null)

  useEffect(() => {
    let alive = true
    void readReviewSettings(vault.fs).then((read) => {
      if (alive) setSettings(read)
    })
    return () => {
      alive = false
    }
  }, [vault])

  const save = async (patch: Partial<ReviewSettings>) => {
    try {
      setSettings(await writeReviewSettings(vault.fs, patch))
      setFailed(null)
    } catch (error) {
      setFailed(isSettingsUnreadableError(error) ? 'unreadable' : 'other')
    }
  }

  if (settings === null) {
    return (
      <SettingRow title={text.title} text={text.text}>
        <p className="settings-muted" role="status">
          {text.loading}
        </p>
      </SettingRow>
    )
  }
  return (
    <SettingRow title={text.title} text={text.text}>
      <NumberField
        field="newPerDay"
        label={text.newPerDay}
        hint={text.newPerDayHint}
        settings={settings}
        onSave={save}
      />
      <NumberField
        field="desiredRetention"
        label={text.retention}
        hint={text.retentionHint}
        suffix="%"
        settings={settings}
        onSave={save}
      />
      {failed === null ? null : (
        <p className="settings-error" role="alert">
          {failed === 'unreadable' ? text.settingsUnreadable : text.saveFailed}
        </p>
      )}
    </SettingRow>
  )
}

function NumberField({
  field,
  label,
  hint,
  suffix,
  settings,
  onSave,
}: {
  field: Field
  label: string
  hint: string
  suffix?: string
  settings: ReviewSettings
  onSave: (patch: Partial<ReviewSettings>) => Promise<void>
}) {
  const id = useId()
  const stored = shown(field, settings)
  const [typed, setTyped] = useState<{ base: string; value: string } | null>(null)
  // What is typed lasts until the stored value changes under it.
  const value = typed !== null && typed.base === stored ? typed.value : stored
  const invalid = parsed(field, value) === null

  const commit = () => {
    const next = parsed(field, value)
    if (next === null || value.trim() === stored) return
    void onSave({ [field]: next })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit()
  }
  const range =
    field === 'newPerDay'
      ? [REVIEW_LIMITS.newPerDay.min, REVIEW_LIMITS.newPerDay.max]
      : [REVIEW_LIMITS.desiredRetention.min * 100, REVIEW_LIMITS.desiredRetention.max * 100]
  return (
    <div className="settings-field">
      <label htmlFor={id}>{label}</label>
      <span className="settings-input-row">
        <input
          id={id}
          className="settings-input"
          type="number"
          inputMode="numeric"
          min={range[0]}
          max={range[1]}
          step={1}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setTyped({ base: stored, value: event.currentTarget.value })
          }}
          onBlur={commit}
          onKeyDown={onKeyDown}
        />
        {suffix === undefined ? null : <span aria-hidden="true">{suffix}</span>}
      </span>
      <p id={`${id}-hint`} className={invalid ? 'settings-error' : 'settings-muted'}>
        {invalid ? text.outOfRange(range[0] ?? 0, range[1] ?? 0) : hint}
      </p>
    </div>
  )
}
