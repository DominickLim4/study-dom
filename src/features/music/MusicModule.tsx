import { Music, Pause, Play, WifiOff } from 'lucide-react'
import { Tooltip } from '@/ui'
import { useMusic } from './MusicContext'
import { MUSIC_DOCK_ID } from './MusicDock'
import { musicStrings } from './strings'
import './music.css'

const text = musicStrings.module

/**
 * The music segment of the top bar, in the way of a status-bar module: a note, the loaded item's
 * name, and play/pause where the player takes commands. A click opens or hides the dock. Nothing
 * at all while the player is off on this device.
 */
export function MusicModule({ className }: { className?: string }) {
  const music = useMusic()
  if (!music.enabled) return null
  const { current, player, online } = music
  const name = current?.name ?? null
  const open = music.dock === 'open'
  const playing = player.state === 'playing' || player.state === 'buffering'
  const label = open ? text.closeDock(name) : text.openDock(name)
  const shown = online ? (name ?? text.nothing) : text.offline
  // Play and pause only where the player said it takes commands; a YouTube player taken down on
  // minimize (parked) is started again by opening the dock.
  const control = current !== null && (player.ready || music.parked)
  return (
    <div
      className={['music-module', className].filter(Boolean).join(' ')}
      data-playing={playing || undefined}
      data-offline={online ? undefined : ''}
    >
      <Tooltip content={online ? label : `${label}. ${text.offlineHint}`}>
        <button
          type="button"
          id={`${MUSIC_DOCK_ID}-trigger`}
          className="music-module-trigger"
          aria-label={online ? label : `${label}. ${text.offlineHint}`}
          aria-expanded={open}
          aria-controls={MUSIC_DOCK_ID}
          onClick={music.toggleDock}
        >
          {online ? <Music aria-hidden="true" /> : <WifiOff aria-hidden="true" />}
          <span className="music-module-name ui-mono">{shown}</span>
        </button>
      </Tooltip>
      {control ? (
        <Tooltip content={playing ? text.pause : text.play}>
          <button
            type="button"
            className="music-module-play"
            aria-label={playing ? text.pause : text.play}
            onClick={music.togglePlay}
          >
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </button>
        </Tooltip>
      ) : null}
    </div>
  )
}
