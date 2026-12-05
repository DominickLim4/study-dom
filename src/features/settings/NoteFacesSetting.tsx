import { Check } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { useEffect, useId } from 'react'
import { FACES, facesFor, isFaceId, loadFace, type FaceId } from '@/ui'
import { settingsStrings } from './strings'

const text = settingsStrings.appearance.faces

export interface NoteFacesValue {
  title: FaceId
  text: FaceId
}

export interface NoteFacesControls {
  value: NoteFacesValue
  onChange: (value: NoteFacesValue) => void
  /**
   * The active created theme, when it sets faces of its own for titles or text: they win over
   * these while it is in use (each a face's name, or null where the theme leaves this choice).
   */
  override?: { theme: string; title: string | null; text: string | null } | null
}

/** One part's choice: each face drawn as that part reads in it, with its name under it. */
function FacePicker({
  part,
  value,
  onChange,
}: {
  part: 'title' | 'text'
  value: FaceId
  onChange: (face: FaceId) => void
}) {
  const labelId = useId()
  return (
    <div className="face-picker-part">
      <p className="face-picker-label" id={labelId}>
        {part === 'title' ? text.titles : text.body}
      </p>
      <RadioGroup.Root
        className="face-picker"
        aria-labelledby={labelId}
        value={value}
        onValueChange={(next) => {
          if (isFaceId(next)) onChange(next)
        }}
      >
        {facesFor(part).map((face) => (
          <RadioGroup.Item key={face.id} value={face.id} className="face-option">
            {part === 'title' ? (
              <span className="face-sample-title" data-title-face={face.id} aria-hidden="true">
                {text.sampleTitle}
              </span>
            ) : (
              <span className="face-sample-text" data-text-face={face.id} aria-hidden="true">
                {text.sampleText}
              </span>
            )}
            <span className="face-option-name">{face.name}</span>
            <RadioGroup.Indicator className="face-option-check">
              <Check aria-hidden="true" />
            </RadioGroup.Indicator>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  )
}

/** Configurações › Aparência › Fontes das notas: the faces of notes that do not pick their own. */
export function NoteFacesSetting({ controls }: { controls: NoteFacesControls }) {
  const { value, override } = controls
  // Every sample is drawn in its own face.
  useEffect(() => {
    for (const face of FACES) void loadFace(face.id)
  }, [])
  return (
    <div className="face-pickers">
      <FacePicker
        part="title"
        value={value.title}
        onChange={(title) => {
          controls.onChange({ ...value, title })
        }}
      />
      <FacePicker
        part="text"
        value={value.text}
        onChange={(face) => {
          controls.onChange({ ...value, text: face })
        }}
      />
      {override === undefined || override === null ? null : (
        <p className="settings-muted">
          {text.override(override.theme, override.title, override.text)}
        </p>
      )}
    </div>
  )
}
