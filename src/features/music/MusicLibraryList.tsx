import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Play, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/ui'
import { musicKey, MUSIC_LIMITS, type MusicItem } from '@/vault'
import { useMusic } from './MusicContext'
import { musicStrings } from './strings'

const text = musicStrings.library

export interface MusicLibraryListProps {
  /** Rows play their item when clicked (the dock, or Settings with the player on). */
  canPlay: boolean
}

/** The saved list: play, rename in place, move up or down, remove. */
export function MusicLibraryList({ canPlay }: MusicLibraryListProps) {
  const music = useMusic()
  const { library } = music
  if (library.status === 'loading') {
    return (
      <p className="music-muted" role="status">
        {text.loading}
      </p>
    )
  }
  if (library.status === 'error') {
    return (
      <p className="music-error" role="alert">
        {text.readFailed}
      </p>
    )
  }
  return (
    <div className="music-library">
      {library.unreadable ? (
        <p className="music-error" role="alert">
          {text.unreadable}
        </p>
      ) : null}
      {library.items.length === 0 ? <p className="music-muted">{text.empty}</p> : null}
      {library.items.length > 0 ? (
        <ul className="music-list" aria-label={musicStrings.dock.library}>
          {library.items.map((item, index) => (
            <MusicRow
              key={musicKey(item)}
              item={item}
              index={index}
              count={library.items.length}
              canPlay={canPlay}
              loaded={music.current !== null && musicKey(music.current) === musicKey(item)}
            />
          ))}
        </ul>
      ) : null}
      {library.skipped > 0 ? <p className="music-muted">{text.skipped(library.skipped)}</p> : null}
    </div>
  )
}

function MusicRow({
  item,
  index,
  count,
  canPlay,
  loaded,
}: {
  item: MusicItem
  index: number
  count: number
  canPlay: boolean
  loaded: boolean
}) {
  const music = useMusic()
  const [renaming, setRenaming] = useState(false)
  const actionsRef = useRef<HTMLButtonElement>(null)
  const key = musicKey(item)
  const label = musicStrings.sourceLabel(item)

  if (renaming) {
    return (
      <li className="music-row" data-renaming="">
        <RenameField
          item={item}
          onDone={() => {
            setRenaming(false)
            actionsRef.current?.focus()
          }}
        />
      </li>
    )
  }
  return (
    <li className="music-row" data-loaded={loaded ? '' : undefined}>
      {canPlay ? (
        <button
          type="button"
          className="music-row-main"
          aria-label={text.play(item.name)}
          aria-current={loaded ? 'true' : undefined}
          onClick={() => {
            music.play(item)
          }}
        >
          <Play aria-hidden="true" className="music-row-icon" />
          <span className="music-row-name">{item.name}</span>
          <span className="music-row-kind">{loaded ? text.playing : label}</span>
        </button>
      ) : (
        <span className="music-row-main">
          <span className="music-row-name">{item.name}</span>
          <span className="music-row-kind">{label}</span>
        </span>
      )}
      <Menu>
        <MenuTrigger asChild>
          <IconButton
            ref={actionsRef}
            label={text.actions(item.name)}
            icon={<MoreHorizontal />}
            tooltip={false}
          />
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem
            icon={<Pencil aria-hidden="true" />}
            onSelect={() => {
              setRenaming(true)
            }}
          >
            {text.rename}
          </MenuItem>
          <MenuItem
            icon={<ArrowUp aria-hidden="true" />}
            disabled={index === 0}
            onSelect={() => {
              void music.change({ op: 'move', key, to: index - 1 })
            }}
          >
            {text.moveUp}
          </MenuItem>
          <MenuItem
            icon={<ArrowDown aria-hidden="true" />}
            disabled={index === count - 1}
            onSelect={() => {
              void music.change({ op: 'move', key, to: index + 1 })
            }}
          >
            {text.moveDown}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 aria-hidden="true" />}
            tone="danger"
            onSelect={() => {
              void music.change({ op: 'remove', key })
            }}
          >
            {text.remove}
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  )
}

function RenameField({ item, onDone }: { item: MusicItem; onDone: () => void }) {
  const music = useMusic()
  const id = useId()
  const [name, setName] = useState(item.name)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (name.trim() === item.name) {
      onDone()
      return
    }
    setBusy(true)
    const ok = await music.change({ op: 'rename', key: musicKey(item), name })
    setBusy(false)
    if (ok) onDone()
  }
  return (
    <form
      className="music-rename"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onDone()
        }
      }}
    >
      <label htmlFor={id} className="music-visually-hidden">
        {text.renameLabel(item.name)}
      </label>
      <input
        id={id}
        className="music-input"
        value={name}
        maxLength={MUSIC_LIMITS.name * 2}
        autoFocus
        onChange={(event) => {
          setName(event.currentTarget.value)
        }}
      />
      <Button type="submit" size="sm" variant="primary" busy={busy}>
        {text.save}
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>
        {text.cancel}
      </Button>
    </form>
  )
}
