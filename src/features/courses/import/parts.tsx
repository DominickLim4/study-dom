import { Copy } from 'lucide-react'
import { useId, useRef } from 'react'
import { Button } from '@/ui'
import { coursesStrings } from '@/features/courses/strings'

const text = coursesStrings.flow

/** "Passo 2 de 4: Pedido", with the steps as a quiet list (the current one marked). */
export function Steps({ names, current }: { names: readonly string[]; current: number }) {
  return (
    <ol
      className="crs-steps"
      aria-label={text.step(current + 1, names.length, names[current] ?? '')}
    >
      {names.map((name, index) => (
        <li
          key={name}
          aria-current={index === current ? 'step' : undefined}
          data-done={index < current || undefined}
        >
          <span className="crs-step-number" aria-hidden="true">
            {index + 1}
          </span>
          {name}
        </li>
      ))}
    </ol>
  )
}

/** The request to paste into an assistant, read-only, with "Copiar". */
export function RequestText({
  request,
  announce,
}: {
  request: string
  announce: (message: string, tone?: 'positive' | 'negative') => void
}) {
  const id = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const copy = () => {
    const select = () => {
      area.current?.focus()
      area.current?.select()
    }
    if (typeof navigator.clipboard === 'undefined') {
      select()
      announce(text.copyFailed, 'negative')
      return
    }
    navigator.clipboard.writeText(request).then(
      () => {
        announce(text.copied, 'positive')
      },
      () => {
        select()
        announce(text.copyFailed, 'negative')
      },
    )
  }
  return (
    <div className="crs-field">
      <div className="crs-field-line">
        <label htmlFor={`${id}-request`}>{text.request}</label>
        <Button size="sm" variant="primary" icon={<Copy />} onClick={copy}>
          {text.copy}
        </Button>
      </div>
      <p className="crs-field-hint">{text.requestHint}</p>
      <textarea
        ref={area}
        id={`${id}-request`}
        className="crs-input crs-code-area"
        readOnly
        rows={10}
        value={request}
        spellCheck={false}
      />
    </div>
  )
}

/** Where the reply (or a package's text) is pasted. */
export function PasteField({
  label,
  hint,
  value,
  onChange,
  autoFocus = false,
}: {
  label: string
  hint: string
  value: string
  onChange: (value: string) => void
  autoFocus?: boolean
}) {
  const id = useId()
  return (
    <div className="crs-field">
      <label htmlFor={`${id}-paste`}>{label}</label>
      <p id={`${id}-hint`} className="crs-field-hint">
        {hint} {text.draftKept}
      </p>
      <textarea
        id={`${id}-paste`}
        className="crs-input crs-code-area"
        rows={8}
        value={value}
        spellCheck={false}
        autoFocus={autoFocus}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    </div>
  )
}
