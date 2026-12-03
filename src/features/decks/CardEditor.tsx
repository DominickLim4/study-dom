import { ImagePlus, RefreshCw, Trash2, X } from 'lucide-react'
import {
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type SyntheticEvent,
} from 'react'
import { useOpenVault, useSession } from '@/session'
import { Button, ConfirmDialog, Dialog, DialogContent, Notice, Spinner } from '@/ui'
import type { DeckDetail, IndexedDeckCard } from '@/vault'
import {
  DeckInputError,
  addDeckCard,
  removeDeckCard,
  storeDeckImage,
  updateDeckCard,
  type DeckCardChange,
  type DeckCardContent,
  type DeckCardResult,
} from '@/vault/lazy'
import { CardSide, FlipCard, type Side } from './card-face'
import { cardContent } from './data'
import { PackImage } from './media'
import { hueStyle } from './pack-art'
import type { DecksServices } from './services'
import { decksStrings as text } from './strings'

const IMAGE_TYPES =
  'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg'
const EXTENSION: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
}

type ImageErrorKey = keyof typeof text.editor.imageErrors

/** A file's name with an extension the pack accepts when the file came without one (a paste). */
function nameFor(file: File): string {
  if (/\.[a-z0-9]+$/iu.test(file.name)) return file.name
  return `imagem${EXTENSION[file.type] ?? ''}`
}

/** The image among what was dropped or pasted, if any. */
function imageOf(files: FileList | null | undefined): File | null {
  if (files === null || files === undefined) return null
  for (const file of Array.from(files)) {
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/iu.test(file.name)) {
      return file
    }
  }
  return null
}

interface SideDraft {
  words: string
  image: string | undefined
}

type Message =
  | { kind: 'changed'; current: DeckCardContent }
  | { kind: 'text'; tone: 'negative' | 'warning'; words: string }

function SideField({
  side,
  draft,
  dir,
  storing,
  problem,
  onWords,
  onFile,
  onRemoveImage,
}: {
  side: Side
  draft: SideDraft
  dir: string
  storing: boolean
  problem: string | null
  onWords: (words: string) => void
  onFile: (file: File) => void
  onRemoveImage: () => void
}) {
  const id = useId()
  const picker = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const name = side === 'front' ? text.editor.front : text.editor.back

  const onPaste = (event: ClipboardEvent) => {
    const file = imageOf(event.clipboardData.files)
    if (file === null) return
    event.preventDefault()
    onFile(file)
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    const file = imageOf(event.dataTransfer.files)
    if (file !== null) onFile(file)
  }

  return (
    <fieldset
      className="dk-side-field"
      data-over={over || undefined}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={() => {
        setOver(false)
      }}
      onDrop={onDrop}
    >
      <legend className="dk-side-legend">{name}</legend>
      <div className="ui-field">
        <label htmlFor={`${id}-text`} className="ui-visually-hidden">
          {text.editor.text[side]}
        </label>
        <textarea
          id={`${id}-text`}
          className="ui-input dk-textarea"
          value={draft.words}
          rows={3}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            onWords(event.target.value)
          }}
          onPaste={onPaste}
        />
        <p id={`${id}-hint`} className="ui-field-hint">
          {text.editor.textHint}
        </p>
      </div>
      <div className="dk-image-field" onPaste={onPaste}>
        {draft.image === undefined ? null : (
          <PackImage
            dir={dir}
            media={draft.image}
            alt={text.image.generic[side]}
            className="dk-image-thumb"
          />
        )}
        <div className="dk-image-actions">
          <input
            ref={picker}
            type="file"
            accept={IMAGE_TYPES}
            className="ui-visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file !== undefined) onFile(file)
            }}
          />
          <Button
            size="sm"
            icon={draft.image === undefined ? <ImagePlus /> : <RefreshCw />}
            busy={storing}
            aria-label={`${draft.image === undefined ? text.editor.chooseImage : text.editor.replaceImage} (${name})`}
            onClick={() => {
              picker.current?.click()
            }}
          >
            {draft.image === undefined ? text.editor.chooseImage : text.editor.replaceImage}
          </Button>
          {draft.image === undefined ? null : (
            <Button
              size="sm"
              variant="ghost"
              icon={<X />}
              aria-label={`${text.editor.removeImage} (${name})`}
              onClick={onRemoveImage}
            >
              {text.editor.removeImage}
            </Button>
          )}
        </div>
        {storing ? (
          <p className="ui-field-hint" role="status">
            {text.editor.storing}
          </p>
        ) : problem === null ? (
          <p className="ui-field-hint">{text.editor.dropHint}</p>
        ) : (
          <p className="ui-field-error" role="alert">
            {problem}
          </p>
        )}
      </div>
    </fieldset>
  )
}

export interface CardEditorProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deck: DeckDetail
  /** The card to edit; null to add one. */
  card: IndexedDeckCard | null
  services: DecksServices
  /** After a write: the screen reads the pack again. */
  onWritten: () => void
}

/**
 * Adding or editing one card: each side with text, an image or both (chosen, dropped or pasted;
 * stored in the pack's media/ folder as soon as it is given), a live preview that turns over, and
 * a save that writes only that card's block and refuses when the card changed elsewhere.
 */
export function CardEditor(props: CardEditorProps) {
  const { open, onOpenChange, card } = props
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={card === null ? text.editor.newTitle : text.editor.editTitle}
        className="dk-editor-dialog"
      >
        {/* A new form for each card: nothing typed for one card lingers into the next. */}
        <EditorForm key={card?.id ?? 'new'} {...props} />
      </DialogContent>
    </Dialog>
  )
}

function EditorForm({ deck, card, services, onOpenChange, onWritten }: CardEditorProps) {
  const vault = useOpenVault()
  const session = useSession()
  const initial = card === null ? null : cardContent(card)
  const [front, setFront] = useState<SideDraft>({
    words: initial?.front ?? '',
    image: initial?.frontImage,
  })
  const [back, setBack] = useState<SideDraft>({
    words: initial?.back ?? '',
    image: initial?.backImage,
  })
  const [expect, setExpect] = useState<DeckCardContent | null>(initial)
  const [storing, setStoring] = useState<Side | null>(null)
  const [imageProblem, setImageProblem] = useState<Record<Side, string | null>>({
    front: null,
    back: null,
  })
  const [message, setMessage] = useState<Message | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Side>('front')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const firstField = useRef<HTMLDivElement>(null)

  const setSide = (side: Side, next: (draft: SideDraft) => SideDraft) => {
    if (side === 'front') setFront(next)
    else setBack(next)
  }

  const store = (side: Side, file: File) => {
    setStoring(side)
    setImageProblem((now) => ({ ...now, [side]: null }))
    file
      .arrayBuffer()
      .then((buffer) => storeDeckImage(vault.fs, deck.dir, new Uint8Array(buffer), nameFor(file)))
      .then(
        ({ ref }) => {
          setStoring(null)
          setSide(side, (draft) => ({ ...draft, image: ref }))
          setPreview(side)
        },
        (error: unknown) => {
          setStoring(null)
          const code: ImageErrorKey =
            error instanceof DeckInputError && error.code in text.editor.imageErrors
              ? (error.code as ImageErrorKey)
              : 'failed'
          setImageProblem((now) => ({ ...now, [side]: text.editor.imageErrors[code] }))
        },
      )
  }

  const content = (): DeckCardContent => {
    const next: DeckCardContent = { front: front.words.trim(), back: back.words.trim() }
    if (front.image !== undefined) next.frontImage = front.image
    if (back.image !== undefined) next.backImage = back.image
    return next
  }

  const outcome = (result: DeckCardResult, done: string, again: boolean) => {
    switch (result.kind) {
      case 'saved':
        services.announce(done, 'positive')
        onWritten()
        if (again) {
          setFront({ words: '', image: undefined })
          setBack({ words: '', image: undefined })
          setPreview('front')
          firstField.current?.querySelector('textarea')?.focus()
        } else {
          onOpenChange(false)
        }
        return
      case 'card-changed':
        setMessage({ kind: 'changed', current: result.current })
        return
      case 'missing-card':
        setMessage({ kind: 'text', tone: 'negative', words: text.editor.missingCard })
        return
      case 'missing-file':
        setMessage({ kind: 'text', tone: 'negative', words: text.editor.missingFile })
        return
    }
  }

  const failure = (error: unknown) => {
    const words =
      error instanceof DeckInputError
        ? error.code === 'block'
          ? text.editor.block
          : error.code === 'card'
            ? text.editor.sideEmpty
            : text.editor.failed
        : text.editor.failed
    setMessage({ kind: 'text', tone: 'negative', words })
  }

  /** The pack's deck.md may be open in the editor: what it holds goes to the file first. */
  const settled = async (): Promise<boolean> => {
    if (await session.flushPending(deck.path)) return true
    setMessage({ kind: 'text', tone: 'warning', words: text.editor.unsaved })
    return false
  }

  const save = async (again: boolean) => {
    const next = content()
    if (
      (next.front === '' && next.frontImage === undefined) ||
      (next.back === '' && next.backImage === undefined)
    ) {
      setMessage({ kind: 'text', tone: 'negative', words: text.editor.sideEmpty })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      if (!(await settled())) return
      if (card === null || expect === null) {
        outcome(await addDeckCard(vault.fs, deck.path, next), text.editor.added, again)
        return
      }
      const change: DeckCardChange = {}
      if (next.front !== expect.front) change.front = next.front
      if (next.back !== expect.back) change.back = next.back
      if (next.frontImage !== expect.frontImage) change.frontImage = next.frontImage ?? null
      if (next.backImage !== expect.backImage) change.backImage = next.backImage ?? null
      outcome(
        await updateDeckCard(vault.fs, deck.path, card.id, change, expect),
        text.editor.saved,
        false,
      )
    } catch (error) {
      failure(error)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (card === null || expect === null) return
    setBusy(true)
    setMessage(null)
    try {
      if (!(await settled())) return
      const result = await removeDeckCard(vault.fs, deck.path, card.id, expect)
      setConfirmRemove(false)
      outcome(result, text.editor.removed, false)
    } catch (error) {
      setConfirmRemove(false)
      failure(error)
    } finally {
      setBusy(false)
    }
  }

  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (!busy) void save(false)
  }

  const hue = hueStyle(deck)
  return (
    <form className="dk-editor" onSubmit={onSubmit}>
      <div className="dk-editor-fields" ref={firstField}>
        {(['front', 'back'] as const).map((side) => (
          <SideField
            key={side}
            side={side}
            dir={deck.dir}
            draft={side === 'front' ? front : back}
            storing={storing === side}
            problem={imageProblem[side]}
            onWords={(words) => {
              setSide(side, (draft) => ({ ...draft, words }))
              setPreview(side)
            }}
            onFile={(file) => {
              store(side, file)
            }}
            onRemoveImage={() => {
              setSide(side, (draft) => ({ ...draft, image: undefined }))
              setImageProblem((now) => ({ ...now, [side]: null }))
            }}
          />
        ))}
      </div>
      <section className="dk-editor-preview" aria-label={text.editor.preview}>
        <div className="dk-editor-preview-head">
          <h3 className="dk-section-title">{text.editor.preview}</h3>
          <Button
            size="sm"
            variant="ghost"
            icon={<RefreshCw />}
            onClick={() => {
              setPreview((side) => (side === 'front' ? 'back' : 'front'))
            }}
          >
            {preview === 'front' ? text.editor.showBack : text.editor.showFront}
          </Button>
        </div>
        <FlipCard
          flipped={preview === 'back'}
          hue={hue}
          className="dk-flip-preview"
          label={{ front: text.study.front, back: text.study.back }}
          front={<CardSide dir={deck.dir} side="front" words={front.words} image={front.image} />}
          back={<CardSide dir={deck.dir} side="back" words={back.words} image={back.image} />}
        />
      </section>
      {message === null ? null : message.kind === 'changed' ? (
        <Notice
          tone="warning"
          role="alert"
          action={
            <Button
              size="sm"
              onClick={() => {
                const current = message.current
                setFront({ words: current.front, image: current.frontImage })
                setBack({ words: current.back, image: current.backImage })
                setExpect(current)
                setMessage(null)
              }}
            >
              {text.editor.useCurrent}
            </Button>
          }
        >
          {text.editor.changed}
        </Notice>
      ) : (
        <Notice tone={message.tone} role="alert">
          {message.words}
        </Notice>
      )}
      <footer className="dk-editor-footer">
        {card === null ? null : (
          <Button
            variant="danger"
            icon={<Trash2 />}
            disabled={busy}
            onClick={() => {
              setConfirmRemove(true)
            }}
          >
            {text.editor.remove}
          </Button>
        )}
        <span className="dk-editor-spacer" />
        {busy ? <Spinner size={14} label={null} /> : null}
        {card === null ? (
          <Button
            disabled={busy || storing !== null}
            onClick={() => {
              if (!busy) void save(true)
            }}
          >
            {text.editor.addAnother}
          </Button>
        ) : null}
        <Button type="submit" variant="primary" disabled={busy || storing !== null}>
          {card === null ? text.editor.add : text.editor.save}
        </Button>
      </footer>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={text.editor.removeTitle}
        description={text.editor.removeText}
        confirmLabel={text.editor.remove}
        busy={busy}
        onConfirm={() => {
          void remove()
        }}
      />
    </form>
  )
}
