import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Button, SegmentedControl, type SegmentedOption } from '@/ui'
import { Switch } from '@/ui/Switch'
import {
  DEFAULT_READING,
  MEASURES,
  MOTIONS,
  SPACINGS,
  TEXT_SCALES,
  sameReadingPrefs,
  type ReadingPrefs,
} from './reading'
import { readingStrings } from './reading-strings'
import './reading-settings.css'

const text = readingStrings

export interface ReadingControls {
  prefs: ReadingPrefs
  /** Whether the operating system asks for reduced motion right now. */
  systemReduced: boolean
  /** Saves on this device, then applies; resolves to whether it was saved. */
  onChange: (patch: Partial<ReadingPrefs>) => Promise<boolean>
  /** "Ver atalhos" and its dialog, from the app (which knows the commands). */
  shortcuts: ReactNode
}

/** A choice with its name above it and one line under it that says what it does. */
function Choice({
  name,
  description,
  children,
}: {
  name: string
  description: ReactNode
  children: (descriptionId: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className="reading-choice">
      <p className="reading-choice-name" aria-hidden="true">
        {name}
      </p>
      {children(id)}
      <p id={id} className="reading-choice-text">
        {description}
      </p>
    </div>
  )
}

function options<T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
): SegmentedOption<T>[] {
  return values.map((value) => ({ value, label: labels[value] }))
}

/** Configurações › Acessibilidade › Leitura e visão. */
export function ReadingSettings({ prefs, systemReduced, onChange, shortcuts }: ReadingControls) {
  const [failed, setFailed] = useState(false)
  const [restored, setRestored] = useState(false)
  const change = (patch: Partial<ReadingPrefs>, after?: () => void) => {
    setRestored(false)
    void onChange(patch).then((saved) => {
      setFailed(!saved)
      after?.()
    })
  }
  const step = TEXT_SCALES.indexOf(prefs.textScale)
  const atDefaults = sameReadingPrefs(prefs, DEFAULT_READING)

  return (
    <div className="reading-settings">
      <Choice name={text.textSize} description={text.textSizeText}>
        {(describedBy) => (
          <div className="reading-size" role="group" aria-label={text.textSize}>
            <Button
              variant="secondary"
              icon={<Minus />}
              aria-describedby={describedBy}
              disabled={step <= 0}
              onClick={() => {
                const smaller = TEXT_SCALES[step - 1]
                if (smaller !== undefined) change({ textScale: smaller })
              }}
            >
              {text.smaller}
            </Button>
            <output className="reading-size-value ui-num" aria-live="polite">
              {text.textSizeValue(prefs.textScale)}
            </output>
            <Button
              variant="secondary"
              icon={<Plus />}
              aria-describedby={describedBy}
              disabled={step >= TEXT_SCALES.length - 1}
              onClick={() => {
                const larger = TEXT_SCALES[step + 1]
                if (larger !== undefined) change({ textScale: larger })
              }}
            >
              {text.larger}
            </Button>
          </div>
        )}
      </Choice>

      <Choice name={text.spacing} description={text.spacingText}>
        {(describedBy) => (
          <SegmentedControl
            label={text.spacing}
            describedBy={describedBy}
            value={prefs.spacing}
            options={options(SPACINGS, text.spacingOptions)}
            onValueChange={(spacing) => {
              change({ spacing })
            }}
          />
        )}
      </Choice>

      <Choice name={text.measure} description={text.measureText}>
        {(describedBy) => (
          <SegmentedControl
            label={text.measure}
            describedBy={describedBy}
            value={prefs.measure}
            options={options(MEASURES, text.measureOptions)}
            onValueChange={(measure) => {
              change({ measure })
            }}
          />
        )}
      </Choice>

      <Choice
        name={text.motion}
        description={
          prefs.motion === 'system'
            ? `${text.motionText} ${text.motionNow(systemReduced)}`
            : text.motionText
        }
      >
        {(describedBy) => (
          <SegmentedControl
            label={text.motion}
            describedBy={describedBy}
            value={prefs.motion}
            options={options(MOTIONS, text.motionOptions)}
            onValueChange={(motion) => {
              change({ motion })
            }}
          />
        )}
      </Choice>

      <div className="reading-switches">
        <Switch
          checked={prefs.contrast}
          onCheckedChange={(contrast) => {
            change({ contrast })
          }}
          label={text.contrast}
          description={text.contrastText}
        />
        <Switch
          checked={prefs.largeTargets}
          onCheckedChange={(largeTargets) => {
            change({ largeTargets })
          }}
          label={text.targets}
          description={text.targetsText}
        />
        <Switch
          checked={prefs.celebrations}
          onCheckedChange={(celebrations) => {
            change({ celebrations })
          }}
          label={text.celebrations}
          description={text.celebrationsText}
        />
      </div>

      <Choice name={text.shortcuts} description={text.shortcutsText}>
        {() => shortcuts}
      </Choice>

      <div className="reading-foot">
        <Button
          variant="ghost"
          icon={<RotateCcw />}
          disabled={atDefaults}
          onClick={() => {
            change(DEFAULT_READING, () => {
              setRestored(true)
            })
          }}
        >
          {text.reset}
        </Button>
        <p className="reading-status" role="status">
          {failed ? null : restored ? text.resetDone : null}
        </p>
      </div>
      {failed ? (
        <p className="reading-error" role="alert">
          {text.saveFailed}
        </p>
      ) : null}
    </div>
  )
}
