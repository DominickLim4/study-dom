import { Check, Plus } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react'
import { useCustomThemes, type CustomThemesState } from '@/session/custom-themes'
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  FACE_MOODS,
  MenuItem,
  MoreMenu,
  Notice,
  SegmentedControl,
  Spinner,
  THEMES,
  faceFamily,
  faceFor,
  faceInfo,
  facesFor,
  loadFace,
  themesOf,
  type ColorScheme,
  type FaceId,
  type FaceRole,
} from '@/ui'
import { contrast } from '@/ui/color'
import {
  contrastSummary,
  deriveTheme,
  paletteFailures,
  themeCss,
  type Adjustment,
  type DerivedTheme,
} from '@/ui/palette'
import { CUSTOM_THEME_LIMITS, isCustomThemeError, type CustomTheme, type FontRole } from '@/vault'
import { Sample } from './AppearanceSection'
import { creatorStrings as text } from './theme-creator-strings'
import {
  ACCENT_SWATCHES,
  FACE_PAIRINGS,
  PAPER_SWATCHES,
  swatchAcross,
  type FacePairing,
} from './theme-swatches'
import './theme-creator.css'

// "Seus temas", in Configurações › Aparência: the themes created in the vault (use, edit,
// duplicate, delete) and the dialog that creates or edits one, with a live preview. Every colour
// is derived (src/ui/palette.ts) to reach WCAG AA on every pair; when a colour asked for cannot,
// the dialog says why, shows the one used instead, and that is what gets saved.

/** A created theme as the page names it (theme.ts in src/app makes the same key). */
const keyOf = (id: string) => `custom-${id}`
/** The key the preview's colours are written under; never a stored theme's. */
const PREVIEW_KEY = 'custom-preview'

type Faces = Record<FontRole, FaceId | null>

interface Draft {
  name: string
  scheme: ColorScheme
  paper: string
  accent: string
  fonts: Faces
}

const ROLE_OF: Record<FontRole, FaceRole> = {
  interface: 'interface',
  titles: 'title',
  text: 'text',
}

function facesOf(fonts: CustomTheme['fonts']): Faces {
  return {
    interface: faceFor('interface', fonts.interface),
    titles: faceFor('title', fonts.titles),
    text: faceFor('text', fonts.text),
  }
}

const NO_FACES: Faces = { interface: null, titles: null, text: null }

/** A draft from a built-in theme (its sheet and accent) or a created one. */
function draftFrom(source: string, themes: readonly CustomTheme[], name = ''): Draft {
  const created = themes.find((theme) => keyOf(theme.id) === source)
  if (created !== undefined) {
    return {
      name,
      scheme: created.scheme,
      paper: created.paper,
      accent: created.accent,
      fonts: facesOf(created.fonts),
    }
  }
  const info = THEMES.find((theme) => theme.id === source) ?? THEMES[0]
  if (info === undefined) throw new Error('no built-in theme')
  return { name, scheme: info.scheme, paper: info.sheet, accent: info.accent, fonts: NO_FACES }
}

/** Dark or light ink for a mark drawn on `hex`, whichever reads better. */
function inkOn(hex: string): 'dark' | 'light' {
  return contrast(hex, '#1f201d') >= contrast(hex, '#ffffff') ? 'dark' : 'light'
}

const HEX_TYPED = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu

/** '#rrggbb' from what was typed ('4a7c59', '#4A7C59', '#abc'); null when it is not a colour. */
function hexFrom(typed: string): string | null {
  const value = typed.trim()
  if (!HEX_TYPED.test(value)) return null
  const digits = value.replace('#', '').toLowerCase()
  return digits.length === 3 ? `#${digits.replace(/./gu, (digit) => digit + digit)}` : `#${digits}`
}

// ---- a colour: suggestions, a picker and its code --------------------------------------------

function ColorField({
  label,
  hint,
  value,
  swatches,
  names,
  onChange,
}: {
  label: string
  hint: string
  value: string
  swatches: readonly string[]
  names: readonly string[]
  onChange: (value: string) => void
}) {
  const hintId = useId()
  const errorId = useId()
  // What is typed in the code field, while it is not (yet) a colour; the value otherwise.
  const [typed, setTyped] = useState({ value, text: value })
  // Said once the field is left: not while a code is still being typed.
  const [left, setLeft] = useState(false)
  const shown = typed.value === value ? typed.text : value
  const invalid = left && hexFrom(shown) === null
  return (
    <fieldset className="tc-field">
      <legend className="ui-field-label">{label}</legend>
      <p className="ui-field-hint" id={hintId}>
        {hint}
      </p>
      <RadioGroup.Root
        className="tc-swatches"
        aria-label={text.swatches(label)}
        aria-describedby={hintId}
        orientation="horizontal"
        value={swatches.includes(value) ? value : ''}
        onValueChange={onChange}
      >
        {swatches.map((hex, index) => (
          <RadioGroup.Item
            key={hex}
            value={hex}
            className="tc-swatch"
            aria-label={names[index] ?? hex}
            data-ink={inkOn(hex)}
            style={{ '--tc-swatch': hex } as CSSProperties}
          >
            <RadioGroup.Indicator className="tc-swatch-check">
              <Check aria-hidden="true" />
            </RadioGroup.Indicator>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <div className="tc-custom">
        <label className="tc-picker" data-ink={inkOn(value)}>
          <input
            type="color"
            className="tc-picker-input"
            value={value}
            aria-label={text.pickNamed(label)}
            onChange={(event) => {
              onChange(event.target.value.toLowerCase())
            }}
          />
          <span
            className="tc-picker-chip"
            style={{ '--tc-swatch': value } as CSSProperties}
            aria-hidden="true"
          />
          <span className="tc-picker-text" aria-hidden="true">
            {text.pick}
          </span>
        </label>
        <input
          className="ui-input tc-hex"
          value={shown}
          aria-label={text.hexNamed(label)}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          spellCheck={false}
          autoComplete="off"
          maxLength={7}
          onChange={(event) => {
            setLeft(false)
            const next = event.target.value
            const hex = hexFrom(next)
            if (hex !== null && next.replace('#', '').length === 6) {
              setTyped({ value: hex, text: next })
              onChange(hex)
            } else {
              setTyped({ value, text: next })
            }
          }}
          onBlur={() => {
            setLeft(true)
            const hex = hexFrom(shown)
            if (hex !== null) {
              setTyped({ value: hex, text: hex })
              onChange(hex)
            }
          }}
        />
      </div>
      {invalid ? (
        <p className="ui-field-error" id={errorId}>
          {text.hexInvalid}
        </p>
      ) : null}
    </fieldset>
  )
}

// ---- faces ------------------------------------------------------------------------------------

function FaceSelect({
  role,
  value,
  onChange,
}: {
  role: FontRole
  value: FaceId | null
  onChange: (value: FaceId | null) => void
}) {
  const id = useId()
  const hintId = useId()
  const faces = facesFor(ROLE_OF[role]).filter(
    // Jost is the interface's own: "Padrão" says it already.
    (face) => role !== 'interface' || face.id !== 'jost',
  )
  return (
    <div className="ui-field">
      <label className="ui-field-label" htmlFor={id}>
        {text.roles[role]}
      </label>
      <select
        id={id}
        className="ui-input tc-select"
        value={value ?? ''}
        aria-describedby={hintId}
        style={value === null ? undefined : { fontFamily: faceFamily(value) }}
        onChange={(event) => {
          onChange(faceFor(ROLE_OF[role], event.target.value))
        }}
      >
        <option value="">{role === 'interface' ? text.defaultFace : text.defaultFaceNotes}</option>
        {FACE_MOODS.map((mood) => {
          const ofMood = faces.filter((face) => face.mood === mood)
          if (ofMood.length === 0) return null
          return (
            <optgroup key={mood} label={text.moods[mood]}>
              {ofMood.map((face) => (
                <option key={face.id} value={face.id}>
                  {face.name}
                </option>
              ))}
            </optgroup>
          )
        })}
      </select>
      <p className="ui-field-hint" id={hintId}>
        {text.roleHints[role]}
      </p>
    </div>
  )
}

function pairingFaces(pairing: FacePairing): string {
  const name = (face: FaceId | null) => (face === null ? 'Jost' : faceInfo(face).name)
  const names = [name(pairing.interface), name(pairing.titles), name(pairing.text)]
  return [...new Set(names)].join(', ')
}

function Pairings({ fonts, onChange }: { fonts: Faces; onChange: (fonts: Faces) => void }) {
  // Each pairing is drawn in its own faces (fetched once, when the creator opens).
  useEffect(() => {
    for (const pairing of FACE_PAIRINGS) {
      for (const face of [pairing.interface, pairing.titles]) if (face !== null) void loadFace(face)
    }
  }, [])
  return (
    <div className="tc-pairings" role="group" aria-label={text.pairings}>
      {FACE_PAIRINGS.map((pairing) => {
        const name = text.pairingNames[pairing.id]
        const pressed =
          fonts.interface === pairing.interface &&
          fonts.titles === pairing.titles &&
          fonts.text === pairing.text
        return (
          <button
            key={pairing.id}
            type="button"
            className="tc-pairing"
            aria-pressed={pressed}
            aria-label={text.pairingLabel(name, pairingFaces(pairing))}
            onClick={() => {
              onChange({
                interface: pairing.interface,
                titles: pairing.titles,
                text: pairing.text,
              })
            }}
          >
            <span className="tc-pairing-title" data-title-face={pairing.titles ?? 'jost'}>
              {name}
            </span>
            <span
              className="tc-pairing-faces"
              style={
                pairing.interface === null
                  ? undefined
                  : { fontFamily: faceFamily(pairing.interface) }
              }
            >
              {pairingFaces(pairing)}
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ---- contrast and adjustments -----------------------------------------------------------------

function ContrastReport({ theme }: { theme: DerivedTheme }) {
  const headingId = useId()
  const lines = contrastSummary(theme)
  return (
    <section className="tc-contrast" aria-labelledby={headingId}>
      <h3 className="tc-section-title" id={headingId}>
        {text.contrast}
      </h3>
      <p className="ui-field-hint">{text.contrastHint}</p>
      <ul className="tc-contrast-list">
        {lines.map((line) => (
          <li key={line.id} className="tc-contrast-line">
            <Check className="tc-contrast-check" aria-hidden="true" />
            <span>{text.contrastLines[line.id]}</span>
            <span className="tc-contrast-ratio">{text.contrastValue(line.ratio, line.min)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function adjustmentText(adjustment: Adjustment, scheme: ColorScheme): string {
  if (adjustment.part === 'paper') return text.paperAdjusted[adjustment.reason](adjustment.used)
  return text.accentAdjusted(
    adjustment.before ?? 0,
    adjustment.used,
    adjustment.after ?? 0,
    scheme === 'light',
  )
}

// ---- the preview ------------------------------------------------------------------------------

function Preview({ theme, fonts }: { theme: DerivedTheme; fonts: Faces }) {
  const headingId = useId()
  const css = useMemo(() => themeCss(PREVIEW_KEY, theme), [theme])
  const ui = faceFamily(fonts.interface ?? 'jost')
  return (
    <section className="tc-preview-wrap" aria-labelledby={headingId}>
      <h3 className="tc-section-title" id={headingId}>
        {text.preview}
      </h3>
      <style>{css}</style>
      <div
        className="tc-preview"
        data-theme={PREVIEW_KEY}
        data-scheme={theme.scheme}
        {...(fonts.titles === null ? {} : { 'data-title-face': fonts.titles })}
        {...(fonts.text === null ? {} : { 'data-text-face': fonts.text })}
        style={{ '--tc-ui': ui } as CSSProperties}
        aria-hidden="true"
      >
        <div className="tc-preview-frame">
          {text.previewNav.map((item, index) => (
            <span key={item} className="tc-preview-nav" data-active={index === 2 ? '' : undefined}>
              {item}
            </span>
          ))}
          <span className="tc-preview-timer">
            <span className="tc-preview-timer-label">{text.previewTimerLabel}</span>
            {text.previewTimer}
          </span>
        </div>
        <div className="tc-preview-sheet">
          <p className="tc-preview-greeting">{text.previewGreeting}</p>
          <p className="tc-preview-heading">{text.previewHeading}</p>
          <p className="tc-preview-prose">
            {text.previewText} <span className="tc-preview-link">{text.previewLink}</span>
          </p>
          <span className="tc-preview-tags">
            {text.previewTags.map((tag, index) => (
              <span
                key={tag}
                className="tc-preview-tag"
                data-hue={['green', 'purple', 'orange'][index]}
              >
                {tag}
              </span>
            ))}
          </span>
          <span className="tc-preview-actions">
            <span className="tc-preview-button" data-variant="primary">
              {text.previewPrimary}
            </span>
            <span className="tc-preview-button">{text.previewSecondary}</span>
          </span>
        </div>
      </div>
    </section>
  )
}

// ---- the dialog -------------------------------------------------------------------------------

type EditorMode = { kind: 'create' } | { kind: 'edit'; id: string }

interface EditorRequest {
  mode: EditorMode
  draft: Draft
  /** Where a new theme started from (a theme key), for "Começar de". */
  start: string
}

function errorText(error: unknown): string {
  return isCustomThemeError(error) ? text.errors[error.code] : text.errors.other
}

function ThemeEditor({
  request,
  themes,
  actions,
  onClose,
  onSaved,
  returnFocus,
}: {
  request: EditorRequest
  themes: readonly CustomTheme[]
  actions: CustomThemesState
  onClose: () => void
  onSaved: (theme: CustomTheme, use: boolean) => void
  /** Where the keyboard goes once the dialog is gone. */
  returnFocus: () => void
}) {
  const [draft, setDraft] = useState(request.draft)
  const [start, setStart] = useState(request.start)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  /** True for the rest of the event in which the question was answered. */
  const answered = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [nameMissing, setNameMissing] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const nameId = useId()
  const nameErrorId = useId()
  const startId = useId()
  const startHintId = useId()

  const derived = useMemo(
    () => deriveTheme({ scheme: draft.scheme, paper: draft.paper, accent: draft.accent }),
    [draft.scheme, draft.paper, draft.accent],
  )
  const sound = useMemo(() => paletteFailures(derived).length === 0, [derived])

  useEffect(() => {
    for (const face of Object.values(draft.fonts)) if (face !== null) void loadFace(face)
  }, [draft.fonts])

  const editingId = request.mode.kind === 'edit' ? request.mode.id : null
  const trimmed = draft.name.trim()
  const taken = themes.some(
    (theme) => theme.id !== editingId && theme.name.toLowerCase() === trimmed.toLowerCase(),
  )
  const nameError = taken ? text.nameTaken : nameMissing ? text.nameMissing : null

  const set = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setError(null)
  }

  async function save(use: boolean) {
    if (trimmed === '' || taken) {
      setNameMissing(trimmed === '')
      nameRef.current?.focus()
      return
    }
    // Never stored as asked when it would fail: what is saved is what was derived, and it reads.
    if (!sound) {
      setError(text.errors.invalid)
      return
    }
    const values = {
      scheme: draft.scheme,
      paper: derived.paper,
      accent: derived.accent,
      fonts: draft.fonts,
    }
    setBusy(true)
    setError(null)
    try {
      let saved: CustomTheme | undefined
      if (request.mode.kind === 'create') {
        saved = await actions.add({ name: trimmed, ...values })
      } else {
        const { id } = request.mode
        const before = themes.find((theme) => theme.id === id)
        if (before !== undefined && before.name !== trimmed) await actions.rename(id, trimmed)
        saved = (await actions.update(id, values)).find((theme) => theme.id === id)
      }
      if (saved === undefined) throw new Error('saved theme not found')
      onSaved(saved, use)
      onClose()
    } catch (caught) {
      if (isCustomThemeError(caught, 'duplicate')) {
        setError(text.nameTaken)
        nameRef.current?.focus()
      } else {
        setError(errorText(caught))
      }
    } finally {
      setBusy(false)
    }
  }

  const creating = request.mode.kind === 'create'
  const title = creating ? text.dialogCreate : text.dialogEdit(request.draft.name)
  const changed = JSON.stringify(draft) !== JSON.stringify(request.draft)
  /** Closing without saving: asked first when something was changed. */
  const leave = () => {
    // The Escape that just closed the question reaches this dialog too: it is not a second ask.
    if (busy || answered.current) return
    if (changed) setAsking(true)
    else onClose()
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) leave()
      }}
    >
      <DialogContent
        title={title}
        className="tc-dialog"
        onOpenAutoFocus={(event) => {
          // The name first: what the theme is called, then what it looks like.
          event.preventDefault()
          nameRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus()
        }}
        footer={
          <>
            <Button variant="ghost" onClick={leave} disabled={busy}>
              {text.cancel}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void save(false)
              }}
            >
              {text.save}
            </Button>
            <Button
              variant="primary"
              busy={busy}
              onClick={() => {
                void save(true)
              }}
            >
              {text.saveAndUse}
            </Button>
          </>
        }
      >
        <div className="tc-editor">
          <div className="tc-form">
            <div className="ui-field">
              <label className="ui-field-label" htmlFor={nameId}>
                {text.name}
              </label>
              <input
                ref={nameRef}
                id={nameId}
                className="ui-input"
                value={draft.name}
                placeholder={text.namePlaceholder}
                maxLength={CUSTOM_THEME_LIMITS.nameLength}
                autoComplete="off"
                aria-invalid={nameError !== null}
                aria-describedby={nameError === null ? undefined : nameErrorId}
                onChange={(event) => {
                  setNameMissing(false)
                  set({ name: event.target.value })
                }}
              />
              {nameError === null ? null : (
                <p className="ui-field-error" id={nameErrorId}>
                  {nameError}
                </p>
              )}
            </div>
            {creating ? (
              <div className="ui-field">
                <label className="ui-field-label" htmlFor={startId}>
                  {text.start}
                </label>
                <select
                  id={startId}
                  className="ui-input tc-select"
                  value={start}
                  aria-describedby={startHintId}
                  onChange={(event) => {
                    const source = event.target.value
                    setStart(source)
                    set({ ...draftFrom(source, themes), name: draft.name })
                  }}
                >
                  <optgroup label={text.startClassic}>
                    {[...themesOf('light', 'classic'), ...themesOf('dark', 'classic')].map(
                      (theme) => (
                        <option key={theme.id} value={theme.id}>
                          {theme.name}
                        </option>
                      ),
                    )}
                  </optgroup>
                  <optgroup label={text.startCozy}>
                    {[...themesOf('light', 'cozy'), ...themesOf('dark', 'cozy')].map((theme) => (
                      <option key={theme.id} value={theme.id}>
                        {theme.name}
                      </option>
                    ))}
                  </optgroup>
                  {themes.length === 0 ? null : (
                    <optgroup label={text.startMine}>
                      {themes.map((theme) => (
                        <option key={theme.id} value={keyOf(theme.id)}>
                          {theme.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="ui-field-hint" id={startHintId}>
                  {text.startHint}
                </p>
              </div>
            ) : null}
            <div className="ui-field">
              <span className="ui-field-label" aria-hidden="true">
                {text.schemeLabel}
              </span>
              <SegmentedControl
                label={text.schemeLabel}
                value={draft.scheme}
                options={[
                  { value: 'light', label: text.scheme.light },
                  { value: 'dark', label: text.scheme.dark },
                ]}
                onValueChange={(scheme) => {
                  if (scheme === draft.scheme) return
                  set({
                    scheme,
                    paper: swatchAcross(PAPER_SWATCHES, draft.scheme, draft.paper),
                    accent: swatchAcross(ACCENT_SWATCHES, draft.scheme, draft.accent),
                  })
                }}
              />
            </div>
            <ColorField
              label={text.paper}
              hint={text.paperHint}
              value={draft.paper}
              swatches={PAPER_SWATCHES[draft.scheme]}
              names={text.paperNames[draft.scheme]}
              onChange={(paper) => {
                set({ paper })
              }}
            />
            <ColorField
              label={text.accent}
              hint={text.accentHint}
              value={draft.accent}
              swatches={ACCENT_SWATCHES[draft.scheme]}
              names={text.accentNames}
              onChange={(accent) => {
                set({ accent })
              }}
            />
            {derived.adjustments.map((adjustment) => (
              <Notice
                key={adjustment.part}
                tone="warning"
                title={text.adjustedTitle}
                action={
                  <Button
                    size="sm"
                    onClick={() => {
                      set({ [adjustment.part]: adjustment.used })
                    }}
                  >
                    {text.useAdjusted}
                  </Button>
                }
              >
                <p>{adjustmentText(adjustment, draft.scheme)}</p>
                <p>{text.savesAdjusted}</p>
              </Notice>
            ))}
            <fieldset className="tc-field">
              <legend className="ui-field-label">{text.fonts}</legend>
              <p className="ui-field-hint">{text.fontsHint}</p>
              <Pairings
                fonts={draft.fonts}
                onChange={(fonts) => {
                  set({ fonts })
                }}
              />
              <div className="tc-faces">
                {(['interface', 'titles', 'text'] as const).map((role) => (
                  <FaceSelect
                    key={role}
                    role={role}
                    value={draft.fonts[role]}
                    onChange={(face) => {
                      set({ fonts: { ...draft.fonts, [role]: face } })
                    }}
                  />
                ))}
              </div>
            </fieldset>
          </div>
          <div className="tc-side">
            <Preview theme={derived} fonts={draft.fonts} />
            <ContrastReport theme={derived} />
          </div>
        </div>
        {error === null ? null : (
          <Notice tone="negative" role="alert">
            {error}
          </Notice>
        )}
      </DialogContent>
      <ConfirmDialog
        open={asking}
        onOpenChange={(next) => {
          if (!next) {
            answered.current = true
            setTimeout(() => {
              answered.current = false
            }, 0)
          }
          setAsking(next)
        }}
        title={text.discardTitle}
        description={text.discardText}
        confirmLabel={text.discard}
        cancelLabel={text.keepEditing}
        onConfirm={onClose}
      />
    </Dialog>
  )
}

// ---- the list ---------------------------------------------------------------------------------

export interface ThemeCreatorProps {
  /** The theme on screen (a built-in id or a created theme's key). */
  active: string
  /** Shows a theme just saved, and applies it when `use`. */
  onSaved: (theme: CustomTheme, use: boolean) => void
  /** Applies a created theme; `pointer`: chosen with the pointer, so the change may fade in. */
  onUse: (key: string, pointer: boolean) => void
  announce: (message: string, tone: 'positive' | 'negative') => void
}

export function ThemeCreator({ active, onSaved, onUse, announce }: ThemeCreatorProps) {
  const actions = useCustomThemes()
  const { state } = actions
  const [editor, setEditor] = useState<EditorRequest | null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [removing, setRemoving] = useState<CustomTheme | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  const createRef = useRef<HTMLButtonElement>(null)
  /** What opened the dialog: the keyboard goes back there, or to "Criar tema" when it is gone. */
  const openerRef = useRef<HTMLElement | null>(null)

  if (state.status === 'loading') return <Spinner size={16} label={text.loading} />
  if (state.status === 'error') return <p role="alert">{text.readFailed}</p>
  const { themes, unreadable } = state.value

  const open = (request: EditorRequest) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditorKey((key) => key + 1)
    setEditor(request)
  }
  const create = () => {
    // From the theme on screen: its colours are what the person sees now.
    const start = themes.some((theme) => keyOf(theme.id) === active)
      ? active
      : THEMES.some((theme) => theme.id === active)
        ? active
        : 'light'
    open({ mode: { kind: 'create' }, draft: draftFrom(start, themes), start })
  }

  return (
    <div className="tc">
      {unreadable ? <Notice tone="warning">{text.unreadable}</Notice> : null}
      {themes.length === 0 ? (
        <p className="settings-muted">{text.empty}</p>
      ) : (
        <ul className="tc-list" aria-label={text.listLabel}>
          {themes.map((theme) => {
            const key = keyOf(theme.id)
            const inUse = key === active
            return (
              <li key={theme.id} className="tc-row">
                <Sample theme={key} />
                <span className="tc-row-text">
                  <span className="tc-row-name">{theme.name}</span>
                  <span className="tc-row-meta">
                    {text.scheme[theme.scheme]}
                    {inUse ? ` · ${text.inUse}` : ''}
                  </span>
                </span>
                <span className="tc-row-actions">
                  {inUse ? null : (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={text.useNamed(theme.name)}
                      onClick={(event: MouseEvent) => {
                        onUse(key, event.detail > 0)
                      }}
                    >
                      {text.use}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={text.editNamed(theme.name)}
                    onClick={() => {
                      open({
                        mode: { kind: 'edit', id: theme.id },
                        draft: draftFrom(key, themes, theme.name),
                        start: key,
                      })
                    }}
                  >
                    {text.edit}
                  </Button>
                  <MoreMenu label={text.more(theme.name)}>
                    <MenuItem
                      onSelect={() => {
                        open({
                          mode: { kind: 'create' },
                          draft: draftFrom(key, themes, text.copyName(theme.name)),
                          start: key,
                        })
                      }}
                    >
                      {text.duplicate}
                    </MenuItem>
                    <MenuItem
                      tone="danger"
                      onSelect={() => {
                        setRemoving(theme)
                      }}
                    >
                      {text.remove}
                    </MenuItem>
                  </MoreMenu>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <Button ref={createRef} variant="secondary" icon={<Plus />} onClick={create}>
        {text.create}
      </Button>
      {editor === null ? null : (
        <ThemeEditor
          key={editorKey}
          request={editor}
          themes={themes}
          actions={actions}
          onClose={() => {
            setEditor(null)
          }}
          returnFocus={() => {
            const opener = openerRef.current
            ;(opener?.isConnected === true ? opener : createRef.current)?.focus()
          }}
          onSaved={(saved, use) => {
            onSaved(saved, use)
            announce(use ? text.savedAndUsed(saved.name) : text.saved(saved.name), 'positive')
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => {
          if (!next) setRemoving(null)
        }}
        title={text.removeTitle(removing?.name ?? '')}
        description={text.removeText}
        confirmLabel={text.removeConfirm}
        busy={removeBusy}
        onConfirm={() => {
          if (removing === null) return
          const { id, name } = removing
          setRemoveBusy(true)
          actions.remove(id).then(
            () => {
              setRemoveBusy(false)
              setRemoving(null)
              announce(text.removed(name), 'positive')
              // The row (and its menu, where the keyboard came from) is gone: keep the place.
              setTimeout(() => {
                createRef.current?.focus()
              }, 0)
            },
            () => {
              setRemoveBusy(false)
              setRemoving(null)
              announce(text.errors.removeFailed, 'negative')
            },
          )
        }}
      />
    </div>
  )
}
