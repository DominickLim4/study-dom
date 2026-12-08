import { ListMusic, Minus, Plus, WifiOff, X } from 'lucide-react'
import { useId } from 'react'
import { Button, IconButton } from '@/ui'
import { musicKey } from '@/vault'
import { AccountPlaylists } from './AccountPlaylists'
import { AddByLink } from './AddByLink'
import { MusicLibraryList } from './MusicLibraryList'
import { useMusic } from './MusicContext'
import { youtubePageUrl } from './embed'
import { PlayerFrame } from './PlayerFrame'
import { musicStrings } from './strings'
import './music.css'

const text = musicStrings.dock

/** The dock's element id, for the top bar's aria-controls. */
export const MUSIC_DOCK_ID = 'music-dock'

/**
 * The player's tile, floating over the panes at the bottom right (a sheet over the bottom of the
 * screen on a phone). The shell mounts it once. Minimized, it is hidden but its frame stays, so
 * Spotify keeps playing; YouTube was paused (or taken down) on the way, since it may not play out
 * of sight. Closed, nothing is loaded. Nothing of the app is ever drawn over the player.
 */
export function MusicDock() {
  const music = useMusic()
  const titleId = useId()
  if (!music.enabled) return null
  const { current, dock, parked } = music
  const showList = current === null || music.listOpen
  const frameShown = current !== null && !parked
  return (
    <section
      id={MUSIC_DOCK_ID}
      className="music-dock"
      data-state={dock}
      data-provider={current?.provider}
      aria-labelledby={titleId}
      hidden={dock !== 'open'}
      onKeyDown={(event) => {
        // Menus opened from the dock are portaled elsewhere; their Escape is theirs.
        if (!event.currentTarget.contains(event.target as Node)) return
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          if (current === null) music.closeDock()
          else music.minimize()
          document.getElementById(`${MUSIC_DOCK_ID}-trigger`)?.focus()
        }
      }}
    >
      <header className="music-dock-head">
        <h2 id={titleId} className="music-dock-title">
          {current?.name ?? text.library}
        </h2>
        {current === null ? null : (
          <IconButton
            label={music.listOpen ? text.hideLibrary : text.showLibrary}
            icon={<ListMusic />}
            aria-expanded={music.listOpen}
            onClick={() => {
              music.setListOpen(!music.listOpen)
              if (!music.listOpen) music.refresh()
            }}
          />
        )}
        {current === null ? null : (
          <IconButton label={text.minimize} icon={<Minus />} onClick={music.minimize} />
        )}
        <IconButton label={text.close} icon={<X />} onClick={music.closeDock} />
      </header>
      {music.online ? null : (
        <p className="music-dock-note" role="status">
          <WifiOff aria-hidden="true" />
          {text.offline}
        </p>
      )}
      {showList ? (
        <div className="music-dock-list">
          {music.adding ? (
            <AddByLink
              andPlay
              onDone={() => {
                music.stopAdding()
              }}
            />
          ) : (
            <>
              <MusicLibraryList canPlay />
              <Button
                size="sm"
                variant="ghost"
                icon={<Plus aria-hidden="true" />}
                onClick={music.startAdding}
              >
                {musicStrings.add.open}
              </Button>
              <AccountPlaylists />
            </>
          )}
        </div>
      ) : null}
      {frameShown && current.provider === 'youtube' && !music.youtubePlays ? (
        <div className="music-dock-refused" role="note">
          <p>{musicStrings.dock.youtubeRefused}</p>
          <a href={youtubePageUrl(current)} target="_blank" rel="noreferrer">
            {musicStrings.dock.openOnYoutube}
          </a>
        </div>
      ) : frameShown ? (
        <div className="music-dock-player" data-provider={current.provider}>
          <PlayerFrame
            key={musicKey(current)}
            item={current}
            appOrigin={music.appOrigin}
            onEvent={music.onPlayerEvent}
            handleRef={music.playerRef}
          />
        </div>
      ) : null}
    </section>
  )
}
