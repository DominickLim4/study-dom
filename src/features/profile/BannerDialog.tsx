import { Crosshair, ImageUp, Trash2 } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent,
} from 'react'
import {
  BANNER_CENTER,
  isProfileInputError,
  type BannerFocus,
  type BannerImage,
  type ProfileBannerState,
} from '@/session/profile'
import { imageUrl, revokeImageUrl } from '@/session/image-urls'
import { Button, Dialog, DialogContent } from '@/ui'
import { isSettingsUnreadableError } from '@/vault'
import { bannerChoice, focusFromPoint, frameRatio, nudgeFocus } from './banner-model'
import { BannerPicture } from './ProfileBanner'
import { profileStrings } from './strings'

const text = profileStrings.banner
const ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg'

type Change =
  | { kind: 'keep' }
  | { kind: 'remove' }
  | { kind: 'set'; bytes: Uint8Array; fileName: string; url: string }

export interface BannerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  banner: ProfileBannerState
  /** Seeds the pattern shown without an image. */
  seed: string
  announce: (message: string, tone: 'positive' | 'negative') => void
}

/** "Banner do perfil": choose, replace or remove the image and place its focal point. */
export function BannerDialog({ open, onOpenChange, banner, seed, announce }: BannerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.title} className="pf-dialog pf-banner-dialog">
        {open ? (
          <BannerForm
            banner={banner}
            seed={seed}
            announce={announce}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function storedProblem(image: BannerImage): string | null {
  if (image.status === 'problem') return text.storedProblem[image.problem.code]
  if (image.status === 'error') return text.storedProblem.unreadable
  return null
}

function BannerForm({
  banner,
  seed,
  announce,
  onDone,
}: {
  banner: ProfileBannerState
  seed: string
  announce: BannerDialogProps['announce']
  onDone: () => void
}) {
  const id = useId()
  const initialFocus = banner.focus.status === 'ready' ? banner.focus.value : BANNER_CENTER
  const [change, setChange] = useState<Change>({ kind: 'keep' })
  // The point the person placed; until they place one, the stored point (which may arrive after the
  // dialog opened), so an untouched dialog never writes the centre over it.
  const [placed, setFocus] = useState<BannerFocus | null>(null)
  const focus = placed ?? initialFocus
  const [choiceError, setChoiceError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // The preview's URL lives as long as the choice.
  useEffect(
    () => () => {
      if (change.kind === 'set') revokeImageUrl(change.url)
    },
    [change],
  )

  const url =
    change.kind === 'set'
      ? change.url
      : change.kind === 'keep' && banner.image.status === 'ready'
        ? banner.image.url
        : null
  const hasFile =
    change.kind === 'set' ||
    (change.kind === 'keep' &&
      (banner.image.status === 'ready' || banner.image.status === 'problem'))
  const problem = change.kind === 'keep' ? storedProblem(banner.image) : null
  const focusChanged = focus.x !== initialFocus.x || focus.y !== initialFocus.y
  const dirty = change.kind !== 'keep' || (url !== null && focusChanged)

  const choose = (file: File) => {
    file.arrayBuffer().then(
      (buffer) => {
        const bytes = new Uint8Array(buffer)
        const checked = bannerChoice(bytes, file.name)
        if (!checked.ok) {
          setChoiceError(
            checked.problem === 'type'
              ? text.type
              : checked.problem === 'too-large'
                ? text.size
                : text.content,
          )
          return
        }
        setChoiceError(null)
        // Typed by the name's extension, as the vault stores it; the browser's guess is not used.
        // An SVG becomes a data: URL (imageUrl): an object URL is a page of the app's origin.
        const preview = imageUrl(bytes, checked.type)
        setChange({ kind: 'set', bytes, fileName: file.name, url: preview })
        // A new image starts from its own centre, not the old one's point.
        setFocus(BANNER_CENTER)
      },
      () => {
        setChoiceError(text.read)
      },
    )
  }

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!dirty) {
      onDone()
      return
    }
    setBusy(true)
    setFailure(null)
    const write = async () => {
      if (change.kind === 'set') await banner.setBanner(change.bytes, change.fileName, focus)
      else if (change.kind === 'remove') await banner.removeBanner()
      else await banner.setFocus(focus)
    }
    write().then(
      () => {
        announce(text.saved, 'positive')
        onDone()
      },
      (error: unknown) => {
        setBusy(false)
        if (isProfileInputError(error, 'type')) setChoiceError(text.type)
        else if (isProfileInputError(error, 'content')) setChoiceError(text.content)
        else if (isProfileInputError(error, 'too-large')) setChoiceError(text.size)
        else if (isSettingsUnreadableError(error)) setFailure(text.settingsUnreadable)
        else setFailure(text.saveFailed)
      },
    )
  }

  const describedBy = [`${id}-hint`, choiceError === null ? null : `${id}-error`]
    .filter(Boolean)
    .join(' ')

  return (
    <form className="pf-form pf-banner-form" onSubmit={submit} noValidate>
      <p className="pf-quiet pf-banner-intro">{text.intro}</p>

      {url === null ? (
        <BannerPicture
          image={{ status: 'none' }}
          focus={focus}
          seed={seed}
          className="pf-banner-sample"
        />
      ) : (
        <FocusAdjuster url={url} focus={focus} onChange={setFocus} helpId={`${id}-focus-help`} />
      )}

      <div className="pf-banner-actions">
        <Button
          size="sm"
          icon={<ImageUp />}
          aria-describedby={describedBy}
          onClick={() => fileInput.current?.click()}
        >
          {hasFile ? text.replace : text.choose}
        </Button>
        {url === null ? null : (
          <Button
            size="sm"
            variant="ghost"
            icon={<Crosshair />}
            disabled={focus.x === 0.5 && focus.y === 0.5}
            onClick={() => {
              setFocus(BANNER_CENTER)
            }}
          >
            {text.center}
          </Button>
        )}
        {hasFile ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<Trash2 />}
            onClick={() => {
              setChange({ kind: 'remove' })
              setChoiceError(null)
            }}
          >
            {text.remove}
          </Button>
        ) : null}
      </div>
      <p id={`${id}-hint`} className="ui-field-hint">
        {change.kind === 'remove' ? text.removed : url === null ? text.none : text.hint}
      </p>
      {problem === null ? null : <p className="ui-field-error">{problem}</p>}
      {choiceError === null ? null : (
        <p id={`${id}-error`} className="ui-field-error" role="alert">
          {choiceError}
        </p>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        hidden
        data-testid="profile-banner-input"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file !== undefined) choose(file)
        }}
      />

      {url === null ? null : (
        <div className="pf-banner-previews" role="group" aria-labelledby={`${id}-preview`}>
          <p id={`${id}-preview`} className="ui-field-label">
            {text.previewTitle}
          </p>
          <figure className="pf-banner-preview" data-shape="wide">
            <BannerPicture image={{ status: 'none' }} preview={url} focus={focus} seed={seed} />
            <figcaption className="pf-quiet">{text.previewWide}</figcaption>
          </figure>
          <figure className="pf-banner-preview" data-shape="narrow">
            <BannerPicture image={{ status: 'none' }} preview={url} focus={focus} seed={seed} />
            <figcaption className="pf-quiet">{text.previewNarrow}</figcaption>
          </figure>
        </div>
      )}

      {failure === null ? null : (
        <p className="ui-field-error" role="alert">
          {failure}
        </p>
      )}
      <footer className="pf-form-footer">
        <Button type="button" onClick={onDone}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {text.save}
        </Button>
      </footer>
    </form>
  )
}

/**
 * The whole image with its focal point on it: drag the point (or anywhere on the image), or move
 * it with the arrow keys. A two-way slider for assistive technology, its value said in words.
 */
function FocusAdjuster({
  url,
  focus,
  onChange,
  helpId,
}: {
  url: string
  focus: BannerFocus
  onChange: (focus: BannerFocus) => void
  helpId: string
}) {
  const frame = useRef<HTMLDivElement>(null)
  const handle = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(() => frameRatio(0, 0))
  const [broken, setBroken] = useState(false)
  const dragging = useRef(false)

  const place = (event: PointerEvent<HTMLDivElement>) => {
    const box = frame.current?.getBoundingClientRect()
    if (box === undefined) return
    onChange(focusFromPoint(box, event.clientX, event.clientY))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nudgeFocus(focus, event.key, event.shiftKey)
    if (next === null) return
    event.preventDefault()
    onChange(next)
  }

  return (
    <div className="pf-focus">
      <p className="ui-field-label">{text.focusTitle}</p>
      <p id={helpId} className="ui-field-hint">
        {text.focusHelp}
      </p>
      <div className="pf-focus-stage">
        <div
          ref={frame}
          className="pf-focus-frame"
          style={{ '--pf-ratio': String(ratio) } as CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            dragging.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
            place(event)
            handle.current?.focus({ preventScroll: true })
          }}
          onPointerMove={(event) => {
            if (dragging.current) place(event)
          }}
          onPointerUp={() => {
            dragging.current = false
          }}
          onPointerCancel={() => {
            dragging.current = false
          }}
        >
          {broken ? (
            <p className="pf-focus-broken" role="alert">
              {text.broken}
            </p>
          ) : (
            <img
              src={url}
              alt=""
              draggable={false}
              onLoad={(event) => {
                const image = event.currentTarget
                setRatio(frameRatio(image.naturalWidth, image.naturalHeight))
              }}
              onError={() => {
                setBroken(true)
              }}
            />
          )}
          <div
            className="pf-focus-layer"
            style={{ transform: `translate(${String(focus.x * 100)}%, ${String(focus.y * 100)}%)` }}
          >
            <div
              ref={handle}
              className="pf-focus-handle"
              role="slider"
              tabIndex={0}
              aria-label={text.focusLabel}
              aria-describedby={helpId}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(focus.x * 100)}
              aria-valuetext={text.focusValue(focus.x, focus.y)}
              onKeyDown={onKeyDown}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
