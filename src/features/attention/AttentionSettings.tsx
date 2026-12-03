import { useId, useState } from 'react'
import { Switch } from '@/ui/Switch'
import { ATTENTION_MINUTES, clampAttentionMinutes, type AttentionPrefs } from './prefs'
import { attentionStrings } from './strings'
import './attention.css'

const text = attentionStrings.settings

export interface AttentionSettingsProps {
  prefs: AttentionPrefs
  /** Saves on this device, then applies; resolves to whether it was saved. */
  onChange: (patch: Partial<AttentionPrefs>) => Promise<boolean>
}

/** Minutes, typed and kept when the field is left or Enter is pressed. */
function MinutesField({
  label,
  value,
  disabled,
  onCommit,
}: {
  label: string
  value: number
  disabled: boolean
  onCommit: (minutes: number) => void
}) {
  const id = useId()
  // Keyed by the saved value where it is used: a new value starts a new draft.
  const [draft, setDraft] = useState(String(value))
  const commit = () => {
    const minutes = clampAttentionMinutes(Number(draft), value)
    setDraft(String(minutes))
    if (minutes !== value) onCommit(minutes)
  }
  return (
    <div className="att-minutes">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="ui-input"
        type="number"
        inputMode="numeric"
        min={ATTENTION_MINUTES.min}
        max={ATTENTION_MINUTES.max}
        value={draft}
        disabled={disabled}
        onChange={(event) => {
          setDraft(event.target.value)
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
      />
      <span className="att-quiet" aria-hidden="true">
        {text.minutesUnit}
      </span>
    </div>
  )
}

/** Configurações › Acessibilidade › Apoio à atenção: the button, and each part of the mode. */
export function AttentionSettings({ prefs, onChange }: AttentionSettingsProps) {
  const partsId = useId()
  const [failed, setFailed] = useState(false)
  const change = (patch: Partial<AttentionPrefs>) => {
    void onChange(patch).then((saved) => {
      setFailed(!saved)
    })
  }
  return (
    <div className="att-settings">
      <Switch
        checked={prefs.shown}
        onCheckedChange={(shown) => {
          change({ shown })
        }}
        label={text.shown}
        description={prefs.shown ? text.shownOn : text.shownOff}
      />
      {failed ? (
        <p className="att-settings-error" role="alert">
          {text.saveFailed}
        </p>
      ) : null}
      <fieldset className="att-settings-parts" aria-describedby={`${partsId}-hint`}>
        <legend>{text.partsTitle}</legend>
        <p id={`${partsId}-hint`} className="att-quiet">
          {text.partsHint}
        </p>
        <Switch
          checked={prefs.lean}
          onCheckedChange={(lean) => {
            change({ lean })
          }}
          label={text.lean}
          description={text.leanText}
        />
        <Switch
          checked={prefs.time}
          onCheckedChange={(time) => {
            change({ time })
          }}
          label={text.time}
          description={text.timeText}
        />
        <Switch
          checked={prefs.step}
          onCheckedChange={(step) => {
            change({ step })
          }}
          label={text.step}
          description={text.stepText}
        />
        <Switch
          checked={prefs.resume}
          onCheckedChange={(resume) => {
            change({ resume })
          }}
          label={text.resume}
          description={text.resumeText}
        />
        <MinutesField
          key={`resume-${String(prefs.resumeMinutes)}`}
          label={text.resumeMinutes}
          value={prefs.resumeMinutes}
          disabled={!prefs.resume}
          onCommit={(resumeMinutes) => {
            change({ resumeMinutes })
          }}
        />
        <Switch
          checked={prefs.nudge}
          onCheckedChange={(nudge) => {
            change({ nudge })
          }}
          label={text.nudge}
          description={text.nudgeText}
        />
        <MinutesField
          key={`nudge-${String(prefs.nudgeMinutes)}`}
          label={text.nudgeMinutes}
          value={prefs.nudgeMinutes}
          disabled={!prefs.nudge}
          onCommit={(nudgeMinutes) => {
            change({ nudgeMinutes })
          }}
        />
      </fieldset>
    </div>
  )
}
