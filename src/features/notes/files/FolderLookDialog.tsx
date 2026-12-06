import { Folder, RotateCcw, Search } from 'lucide-react'
import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { Button, Dialog, DialogContent, Spinner } from '@/ui'
import { HUES, type FolderAppearance, type FolderAppearancePatch, type Hue } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import type { Outcome } from './actions'
import { hueColor, loadIconCatalog, loadedIconCatalog } from './folder-icons'
import type { CatalogIcon } from './icon-catalog'
import { searchIcons } from './icon-search'
import './folder-look.css'

const text = notesStrings.files.look

/** The default icon, offered first: choosing it takes the folder back to the plain folder. */
const DEFAULT_ICON = ''

type Catalog = NonNullable<ReturnType<typeof loadedIconCatalog>>

export interface FolderLookDialogProps {
  /** The folder's shown name. */
  name: string
  appearance: FolderAppearance | undefined
  onSave: (patch: FolderAppearancePatch) => Promise<Outcome>
  onClose: () => void
}

/**
 * The picker of a folder's icon and colour: a searchable set of the app's icons (Portuguese words)
 * and the theme's seven hues, with a preview. A listbox of icons in groups, one tab stop, arrows
 * in two dimensions; the colours are a radio group. Saving writes the folder's own file.
 */
export function FolderLookDialog({ name, appearance, onSave, onClose }: FolderLookDialogProps) {
  const [catalog, setCatalog] = useState<Catalog | null>(() => loadedIconCatalog())
  const [failed, setFailed] = useState(false)
  const [icon, setIcon] = useState(appearance?.icon ?? DEFAULT_ICON)
  const [color, setColor] = useState<Hue | null>(appearance?.color ?? null)
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [saving, setSaving] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const ids = useId()

  useEffect(() => {
    if (catalog !== null) return
    let alive = true
    loadIconCatalog().then(
      (loaded) => {
        if (alive) setCatalog(loaded)
      },
      () => {
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [catalog])

  const found = useMemo(
    () => (catalog === null ? [] : searchIcons(catalog.ICON_CATALOG, deferred)),
    [catalog, deferred],
  )
  const searching = deferred.trim() !== ''
  /** What the grid shows: by group when browsing, one list of matches when searching. */
  const groups = useMemo(() => {
    if (catalog === null) return []
    if (searching) return [{ label: null, icons: found }]
    return catalog.ICON_GROUPS.map((label, at) => ({
      label,
      icons: found.filter((entry) => entry.group === at),
    })).filter((group) => group.icons.length > 0)
  }, [catalog, found, searching])
  /** Every option in order, the default folder first when browsing. */
  const order = useMemo(
    () => [
      ...(searching ? [] : [DEFAULT_ICON]),
      ...groups.flatMap((g) => g.icons.map((i) => i.name)),
    ],
    [groups, searching],
  )
  const focusTarget = order.includes(active ?? '\u0000')
    ? active
    : order.includes(icon)
      ? icon
      : (order[0] ?? null)

  const chosen = catalog?.ICON_CATALOG.find((entry) => entry.name === icon) ?? null
  const PreviewIcon = chosen?.icon ?? Folder
  const swatch = (hue: Hue | null): CSSProperties =>
    hue === null ? {} : ({ '--look-hue': hueColor(hue) } as CSSProperties)

  const optionId = (value: string) => `${ids}-icon-${value === '' ? 'default' : value}`

  const focusOption = (value: string) => {
    setActive(value)
    requestAnimationFrame(() => {
      document.getElementById(optionId(value))?.focus()
    })
  }

  /** Columns of the grid as laid out now, for Up and Down. */
  const columns = (): number => {
    const element = grid.current?.querySelector<HTMLElement>('[role="option"]')
    const width = grid.current?.clientWidth ?? 0
    const cell = element?.offsetWidth ?? 0
    return cell === 0 ? 1 : Math.max(1, Math.round(width / (cell + 4)))
  }

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = focusTarget === null ? -1 : order.indexOf(focusTarget)
    if (current === -1) return
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns(),
      ArrowUp: -columns(),
    }
    let next: number | null = null
    if (event.key in step) next = current + (step[event.key] ?? 0)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = order.length - 1
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setIcon(order[current] ?? DEFAULT_ICON)
      return
    }
    if (next === null) return
    event.preventDefault()
    const value = order[Math.max(0, Math.min(order.length - 1, next))]
    if (value !== undefined) focusOption(value)
  }

  const save = (patch: FolderAppearancePatch) => {
    setSaving(true)
    onSave(patch).then(
      (outcome) => {
        setSaving(false)
        if (outcome.ok) onClose()
      },
      () => {
        setSaving(false)
      },
    )
  }

  const option = (value: string, Icon: CatalogIcon['icon'] | null, label: string) => (
    <div
      key={value === '' ? 'default' : value}
      id={optionId(value)}
      role="option"
      className="look-option"
      aria-selected={icon === value}
      aria-label={label}
      title={label}
      tabIndex={focusTarget === value ? 0 : -1}
      onClick={() => {
        setIcon(value)
        setActive(value)
      }}
      onFocus={() => {
        setActive(value)
      }}
    >
      {Icon === null ? <Folder aria-hidden="true" /> : <Icon aria-hidden="true" />}
    </div>
  )

  /** Each icon's name: its first Portuguese word, or its first two when another shares it. */
  const labels = useMemo(() => {
    const map = new Map<string, string>()
    if (catalog === null) return map
    const firsts = new Map<string, number>()
    for (const entry of catalog.ICON_CATALOG) {
      const first = entry.words.split(' ')[0] ?? entry.name
      firsts.set(first, (firsts.get(first) ?? 0) + 1)
    }
    for (const entry of catalog.ICON_CATALOG) {
      const words = entry.words.split(' ')
      const first = words[0] ?? entry.name
      const label = (firsts.get(first) ?? 0) > 1 ? words.slice(0, 2).join(' ') : first
      map.set(entry.name, label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1))
    }
    return map
  }, [catalog])
  const labelOf = (entry: CatalogIcon) => labels.get(entry.name) ?? entry.name

  let body
  if (failed) {
    body = <p className="look-state">{notesStrings.files.status.failed(text.loading)}</p>
  } else if (catalog === null) {
    body = (
      <p className="look-state" role="status">
        <Spinner size={16} label={text.loading} />
        {text.loading}
      </p>
    )
  } else if (order.length === 0) {
    body = (
      <p className="look-state" role="status">
        {text.none(deferred.trim())}
      </p>
    )
  } else {
    body = (
      <div
        ref={grid}
        className="look-grid"
        role="listbox"
        aria-label={text.icons}
        aria-describedby={`${ids}-count`}
        onKeyDown={onGridKey}
      >
        {searching ? null : (
          <div role="group" aria-label={text.defaultIcon} className="look-group">
            {option(DEFAULT_ICON, null, text.defaultIcon)}
          </div>
        )}
        {groups.map((group, at) => (
          <div
            key={group.label ?? 'found'}
            role="group"
            className="look-group"
            {...(group.label === null
              ? { 'aria-label': text.icons }
              : { 'aria-labelledby': `${ids}-group-${String(at)}` })}
          >
            {group.label === null ? null : (
              <div id={`${ids}-group-${String(at)}`} className="look-group-label">
                {group.label}
              </div>
            )}
            {group.icons.map((entry) => option(entry.name, entry.icon, labelOf(entry)))}
          </div>
        ))}
      </div>
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        title={text.title(name)}
        description={text.description}
        className="look"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
        }}
        footer={
          <>
            <Button
              variant="ghost"
              icon={<RotateCcw aria-hidden="true" />}
              disabled={saving}
              className="look-reset"
              onClick={() => {
                save({ icon: null, color: null })
              }}
            >
              {text.reset}
            </Button>
            <Button variant="secondary" disabled={saving} onClick={onClose}>
              {text.cancel}
            </Button>
            <Button
              variant="primary"
              busy={saving}
              onClick={() => {
                // Only what the person changed: a change to the other field made meanwhile on
                // another device stays. Nothing changed: nothing is written.
                const patch: FolderAppearancePatch = {}
                const chosenIcon = icon === DEFAULT_ICON ? null : icon
                if (chosenIcon !== (appearance?.icon ?? null)) patch.icon = chosenIcon
                if (color !== (appearance?.color ?? null)) patch.color = color
                if (Object.keys(patch).length === 0) onClose()
                else save(patch)
              }}
            >
              {text.save}
            </Button>
          </>
        }
      >
        <div className="look-top">
          <div
            className="look-preview"
            aria-hidden="true"
            style={swatch(color)}
            data-hue={color ?? undefined}
          >
            <span className="look-preview-tile">
              <PreviewIcon key={icon} />
            </span>
            <span className="look-preview-name">{name}</span>
          </div>
          <fieldset className="look-colors">
            <legend className="look-label">{text.color}</legend>
            <div className="look-swatches" role="radiogroup" aria-label={text.color}>
              {[null, ...HUES].map((hue) => {
                const label = hue === null ? text.defaultColor : text.hues[hue]
                const checked = color === hue
                return (
                  <button
                    key={hue ?? 'default'}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    aria-label={label}
                    title={label}
                    className="look-swatch"
                    data-default={hue === null || undefined}
                    style={swatch(hue)}
                    tabIndex={checked ? 0 : -1}
                    onClick={() => {
                      setColor(hue)
                    }}
                    onKeyDown={(event) => {
                      const all = [null, ...HUES]
                      const at = all.indexOf(hue)
                      const delta =
                        event.key === 'ArrowRight' || event.key === 'ArrowDown'
                          ? 1
                          : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                            ? -1
                            : 0
                      if (delta === 0) return
                      event.preventDefault()
                      const next = all[(at + delta + all.length) % all.length] ?? null
                      setColor(next)
                      const buttons =
                        event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('button')
                      buttons?.[(at + delta + all.length) % all.length]?.focus()
                    }}
                  />
                )
              })}
            </div>
          </fieldset>
        </div>
        <label className="look-search">
          <Search aria-hidden="true" />
          <span className="ui-visually-hidden">{text.search}</span>
          <input
            type="search"
            name="busca-icone"
            value={query}
            placeholder={text.searchHint}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && focusTarget !== null) {
                event.preventDefault()
                focusOption(focusTarget)
              }
            }}
          />
          <span id={`${ids}-count`} className="look-count" aria-live="polite">
            {catalog === null ? '' : text.found(found.length)}
          </span>
        </label>
        <div className="look-scroll" style={swatch(color)}>
          {body}
        </div>
      </DialogContent>
    </Dialog>
  )
}
