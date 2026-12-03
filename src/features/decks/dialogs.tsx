import { ChevronRight, ImagePlus, X } from 'lucide-react'
import { useId, useRef, useState, type SyntheticEvent, type ReactNode } from 'react'
import { isVaultFsError, type VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { useDeckLibrary } from '@/session/decks'
import { Button, Dialog, DialogContent } from '@/ui'
import {
  DECK_COLORS,
  DECK_LIMITS,
  createFolder,
  folderName,
  joinPath,
  type DeckColor,
  type IndexedDeck,
} from '@/vault'
import { DeckInputError, createDeck, moveDeck, storeDeckImage, updateDeckInfo } from '@/vault/lazy'
import { allCategories, categoryText, namesOf, packHue, parseCategoryPath } from './data'
import { PackImage } from './media'
import { COLOR_NAMES, decksStrings as text } from './strings'

const d = text.dialogs

/** The words for what a pack writer refused. */
function problemOf(error: unknown): string {
  if (isVaultFsError(error, 'exists')) return d.exists
  if (isVaultFsError(error, 'invalid-path')) return d.invalidName
  if (error instanceof DeckInputError) {
    switch (error.code) {
      case 'title':
        return d.titleMissing
      case 'description':
        return d.tooLong
      case 'place':
        return d.insidePack
      default:
        return d.failed
    }
  }
  return d.failed
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string | null
  children: ReactNode
}) {
  return (
    <div className="ui-field">
      <label htmlFor={id} className="ui-field-label">
        {label}
      </label>
      {children}
      {error === null || error === undefined ? null : (
        <p id={`${id}-error`} className="ui-field-error" role="alert">
          {error}
        </p>
      )}
      {hint === undefined ? null : (
        <p id={`${id}-hint`} className="ui-field-hint">
          {hint}
        </p>
      )}
    </div>
  )
}

/** The pack's hue among the theme's named hues, or "Automática" (one picked from its id). */
function ColorField({
  value,
  auto,
  onChange,
}: {
  value: DeckColor | null
  /** The hue "Automática" stands for, to show it. */
  auto: DeckColor
  onChange: (color: DeckColor | null) => void
}) {
  const name = useId()
  const options: { value: DeckColor | null; label: string; hue: DeckColor }[] = [
    { value: null, label: d.colorAuto, hue: auto },
    ...DECK_COLORS.map((color) => ({ value: color, label: COLOR_NAMES[color], hue: color })),
  ]
  return (
    <fieldset className="dk-colors">
      <legend className="ui-field-label">{d.color}</legend>
      <div className="dk-colors-row">
        {options.map((option) => (
          <label
            key={option.value ?? 'auto'}
            className="dk-color"
            data-auto={option.value === null || undefined}
            title={option.label}
          >
            <input
              type="radio"
              name={name}
              className="dk-color-input"
              checked={value === option.value}
              onChange={() => {
                onChange(option.value)
              }}
            />
            <span
              className="dk-color-swatch"
              style={{ background: `var(--${option.hue})` }}
              aria-hidden="true"
            />
            <span className="ui-visually-hidden">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** The category path typed, shown as the trail the pack will sit at. */
function PlacePreview({ names, last }: { names: readonly string[]; last: string }) {
  return (
    <p className="dk-place" aria-hidden="true">
      {[text.title, ...names, last === '' ? '…' : last].map((step, index) => (
        <span key={index}>
          {index === 0 ? null : <ChevronRight className="dk-crumbs-sep" />}
          {step}
        </span>
      ))}
    </p>
  )
}

function CategoryInput({
  id,
  value,
  onChange,
}: {
  id: string
  value: string
  onChange: (value: string) => void
}) {
  const { library } = useDeckLibrary()
  const known = library.status === 'ready' ? allCategories(library.value.root) : []
  return (
    <>
      <input
        id={id}
        className="ui-input"
        value={value}
        list={`${id}-known`}
        autoComplete="off"
        placeholder={d.categoryPlaceholder}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
      <datalist id={`${id}-known`}>
        {known.map((entry) => (
          <option key={entry.path} value={categoryText(entry.names)} />
        ))}
      </datalist>
    </>
  )
}

export interface NewDeckDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The category it starts in: 'flashcards' or one below it. */
  category: VaultPath
  onCreated: (dir: VaultPath) => void
}

/** "Novo pacote": a title, the categories it sits in, a description and a hue. */
export function NewDeckDialog({ open, onOpenChange, category, onCreated }: NewDeckDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={d.newDeckTitle} className="dk-dialog">
        <NewDeckForm
          key={category}
          category={category}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />
      </DialogContent>
    </Dialog>
  )
}

function NewDeckForm({ category, onOpenChange, onCreated }: Omit<NewDeckDialogProps, 'open'>) {
  const id = useId()
  const vault = useOpenVault()
  const [title, setTitle] = useState('')
  const [place, setPlace] = useState(() => categoryText(namesOf(category)))
  const [description, setDescription] = useState('')
  const [color, setColor] = useState<DeckColor | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ field: 'title' | 'form'; words: string } | null>(null)
  const names = parseCategoryPath(place)
  const autoHue = packHue({ dir: `flashcards/${title.trim()}` })

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy) return
    if (title.trim() === '') {
      setFailure({ field: 'title', words: d.titleMissing })
      return
    }
    setBusy(true)
    setFailure(null)
    createDeck(vault.fs, {
      title,
      categories: names,
      ...(description.trim() === '' ? {} : { description }),
      // "Automática" is written as the hue it shows, so the pack keeps it.
      color: color ?? autoHue,
    }).then(
      (created) => {
        setBusy(false)
        onOpenChange(false)
        onCreated(created.dir)
      },
      (error: unknown) => {
        setBusy(false)
        const words = problemOf(error)
        setFailure({ field: words === d.titleMissing ? 'title' : 'form', words })
      },
    )
  }

  return (
    <form className="dk-form" onSubmit={submit} noValidate>
      <Field
        id={`${id}-title`}
        label={d.title}
        error={failure?.field === 'title' ? failure.words : null}
      >
        <input
          id={`${id}-title`}
          className="ui-input"
          value={title}
          autoComplete="off"
          maxLength={DECK_LIMITS.maxTitleLength}
          placeholder={d.titlePlaceholder}
          aria-invalid={failure?.field === 'title' || undefined}
          aria-describedby={failure?.field === 'title' ? `${id}-title-error` : undefined}
          onChange={(event) => {
            setTitle(event.target.value)
          }}
        />
      </Field>
      <Field id={`${id}-place`} label={d.category} hint={d.categoryHint}>
        <CategoryInput id={`${id}-place`} value={place} onChange={setPlace} />
      </Field>
      <PlacePreview names={names} last={title.trim()} />
      <Field id={`${id}-description`} label={d.description} hint={d.descriptionHint}>
        <textarea
          id={`${id}-description`}
          className="ui-input dk-textarea"
          rows={2}
          value={description}
          maxLength={DECK_LIMITS.maxDescriptionLength}
          aria-describedby={`${id}-description-hint`}
          onChange={(event) => {
            setDescription(event.target.value)
          }}
        />
      </Field>
      <ColorField value={color} auto={autoHue} onChange={setColor} />
      {failure?.field === 'form' ? (
        <p className="ui-field-error" role="alert">
          {failure.words}
        </p>
      ) : null}
      <footer className="dk-form-footer">
        <Button type="submit" variant="primary" busy={busy}>
          {d.create}
        </Button>
      </footer>
    </form>
  )
}

export interface NewCategoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where it goes: 'flashcards' or a category below it. */
  parent: VaultPath
  onCreated: (path: VaultPath) => void
}

/** "Nova categoria": a folder under the category shown. */
export function NewCategoryDialog({
  open,
  onOpenChange,
  parent,
  onCreated,
}: NewCategoryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={d.newCategoryTitle} className="dk-dialog">
        <NewCategoryForm
          key={parent}
          parent={parent}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />
      </DialogContent>
    </Dialog>
  )
}

function NewCategoryForm({
  parent,
  onOpenChange,
  onCreated,
}: Omit<NewCategoryDialogProps, 'open'>) {
  const id = useId()
  const vault = useOpenVault()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const inside = namesOf(parent)

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy) return
    if (name.trim() === '') {
      setFailure(d.nameMissing)
      return
    }
    const folder = folderName(name)
    if (folder === null) {
      setFailure(d.invalidName)
      return
    }
    const path = joinPath(parent, folder)
    setBusy(true)
    setFailure(null)
    createFolder(vault.fs, path).then(
      () => {
        setBusy(false)
        onOpenChange(false)
        onCreated(path)
      },
      (error: unknown) => {
        setBusy(false)
        setFailure(problemOf(error))
      },
    )
  }

  return (
    <form className="dk-form" onSubmit={submit} noValidate>
      <Field
        id={`${id}-name`}
        label={d.categoryName}
        hint={inside.length === 0 ? d.categoryAtTop : d.categoryInside(inside.join(' › '))}
        error={failure}
      >
        <input
          id={`${id}-name`}
          className="ui-input"
          value={name}
          autoComplete="off"
          placeholder={d.categoryNamePlaceholder}
          aria-invalid={failure !== null || undefined}
          aria-describedby={`${id}-name-hint${failure === null ? '' : ` ${id}-name-error`}`}
          onChange={(event) => {
            setName(event.target.value)
          }}
        />
      </Field>
      <footer className="dk-form-footer">
        <Button type="submit" variant="primary" busy={busy}>
          {d.createCategory}
        </Button>
      </footer>
    </form>
  )
}

export interface DeckInfoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deck: IndexedDeck
  onSaved: () => void
}

/** "Editar informações": title, description, hue and cover, each its own line of deck.md. */
export function DeckInfoDialog({ open, onOpenChange, deck, onSaved }: DeckInfoDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={d.infoTitle} className="dk-dialog">
        {open ? <DeckInfoForm deck={deck} onOpenChange={onOpenChange} onSaved={onSaved} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function DeckInfoForm({ deck, onOpenChange, onSaved }: Omit<DeckInfoDialogProps, 'open'>) {
  const id = useId()
  const vault = useOpenVault()
  const session = useSession()
  const picker = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(deck.title)
  const [description, setDescription] = useState(deck.description ?? '')
  const [color, setColor] = useState<DeckColor | null>(deck.color ?? null)
  const [cover, setCover] = useState<string | null>(deck.cover?.ref ?? null)
  const [storing, setStoring] = useState(false)
  const [coverProblem, setCoverProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const chooseCover = (file: File) => {
    setStoring(true)
    setCoverProblem(null)
    file
      .arrayBuffer()
      .then((buffer) => storeDeckImage(vault.fs, deck.dir, new Uint8Array(buffer), file.name))
      .then(
        ({ ref }) => {
          setStoring(false)
          setCover(ref)
        },
        (error: unknown) => {
          setStoring(false)
          const code = error instanceof DeckInputError ? error.code : 'failed'
          setCoverProblem(
            code in text.editor.imageErrors
              ? text.editor.imageErrors[code as keyof typeof text.editor.imageErrors]
              : text.editor.imageErrors.failed,
          )
        },
      )
  }

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy) return
    if (title.trim() === '') {
      setFailure(d.titleMissing)
      return
    }
    setBusy(true)
    setFailure(null)
    try {
      if (!(await session.flushPending(deck.path))) {
        setFailure(text.editor.unsaved)
        return
      }
      const result = await updateDeckInfo(vault.fs, deck.path, {
        ...(title !== deck.title ? { title } : {}),
        ...(description.trim() !== (deck.description ?? '')
          ? { description: description.trim() === '' ? null : description }
          : {}),
        ...(color !== (deck.color ?? null) ? { color } : {}),
        ...(cover !== (deck.cover?.ref ?? null) ? { cover } : {}),
      })
      if (result.kind === 'saved') {
        onOpenChange(false)
        onSaved()
      } else if (result.kind === 'refused') setFailure(d.refused)
      else setFailure(text.editor.missingFile)
    } catch (error) {
      setFailure(problemOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="dk-form"
      noValidate
      onSubmit={(event) => {
        void submit(event)
      }}
    >
      <Field id={`${id}-title`} label={d.title}>
        <input
          id={`${id}-title`}
          className="ui-input"
          value={title}
          autoComplete="off"
          maxLength={DECK_LIMITS.maxTitleLength}
          onChange={(event) => {
            setTitle(event.target.value)
          }}
        />
      </Field>
      <Field id={`${id}-description`} label={d.description} hint={d.descriptionHint}>
        <textarea
          id={`${id}-description`}
          className="ui-input dk-textarea"
          rows={3}
          value={description}
          maxLength={DECK_LIMITS.maxDescriptionLength}
          aria-describedby={`${id}-description-hint`}
          onChange={(event) => {
            setDescription(event.target.value)
          }}
        />
      </Field>
      <ColorField
        value={color}
        auto={packHue({ ...(deck.id === undefined ? {} : { id: deck.id }), dir: deck.dir })}
        onChange={setColor}
      />
      <div className="ui-field">
        <span className="ui-field-label">{d.cover}</span>
        <div className="dk-cover-field">
          {cover === null ? null : (
            <PackImage
              dir={deck.dir}
              media={cover}
              alt={text.coverAlt(title)}
              className="dk-image-thumb"
            />
          )}
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            className="ui-visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file !== undefined) chooseCover(file)
            }}
          />
          <Button
            size="sm"
            icon={<ImagePlus />}
            busy={storing}
            onClick={() => {
              picker.current?.click()
            }}
          >
            {cover === null ? text.editor.chooseImage : text.editor.replaceImage}
          </Button>
          {cover === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              icon={<X />}
              onClick={() => {
                setCover(null)
              }}
            >
              {d.removeCover}
            </Button>
          )}
        </div>
        {coverProblem === null ? (
          <p className="ui-field-hint">{d.coverHint}</p>
        ) : (
          <p className="ui-field-error" role="alert">
            {coverProblem}
          </p>
        )}
      </div>
      {failure === null ? null : (
        <p className="ui-field-error" role="alert">
          {failure}
        </p>
      )}
      <footer className="dk-form-footer">
        <Button type="submit" variant="primary" busy={busy} disabled={storing}>
          {d.saveInfo}
        </Button>
      </footer>
    </form>
  )
}

export interface MoveDeckDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deck: IndexedDeck
  onMoved: (dir: VaultPath, names: string[]) => void
}

/** "Mover para outra categoria": a category path typed or picked; the cards keep their progress. */
export function MoveDeckDialog({ open, onOpenChange, deck, onMoved }: MoveDeckDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={d.moveTitle} className="dk-dialog">
        {open ? <MoveDeckForm deck={deck} onOpenChange={onOpenChange} onMoved={onMoved} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function MoveDeckForm({ deck, onOpenChange, onMoved }: Omit<MoveDeckDialogProps, 'open'>) {
  const id = useId()
  const vault = useOpenVault()
  const session = useSession()
  const [place, setPlace] = useState(() => categoryText(deck.categories))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const names = parseCategoryPath(place)

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setFailure(null)
    try {
      if (!(await session.flushPending(deck.path))) {
        setFailure(text.editor.unsaved)
        return
      }
      const moved = await moveDeck(vault.fs, deck.dir, { categories: names })
      onOpenChange(false)
      onMoved(moved.dir, names)
    } catch (error) {
      setFailure(problemOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="dk-form"
      noValidate
      onSubmit={(event) => {
        void submit(event)
      }}
    >
      <Field id={`${id}-place`} label={d.moveTo} hint={d.categoryHint} error={failure}>
        <CategoryInput id={`${id}-place`} value={place} onChange={setPlace} />
      </Field>
      <PlacePreview names={names} last={deck.title} />
      <p className="dk-quiet">{d.moveHint}</p>
      <footer className="dk-form-footer">
        <Button type="submit" variant="primary" busy={busy}>
          {d.moveAction}
        </Button>
      </footer>
    </form>
  )
}
