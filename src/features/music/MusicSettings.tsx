import { Plus } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Button } from '@/ui'
import { AccountPlaylists } from './AccountPlaylists'
import { AddByLink } from './AddByLink'
import { MusicLibraryList } from './MusicLibraryList'
import { useMusic } from './MusicContext'
import { musicStrings } from './strings'
import './music.css'

const text = musicStrings.settings

export interface MusicPlayerSettingProps {
  /** Saves the choice on this device; resolves to whether it was saved. */
  onEnabledChange: (enabled: boolean) => Promise<boolean>
}

/** Configurações › Música: the switch, and in plain words what leaves the app when it is on. */
export function MusicPlayerSetting({ onEnabledChange }: MusicPlayerSettingProps) {
  const music = useMusic()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const toggle = async () => {
    const next = !music.enabled
    setBusy(true)
    const saved = await onEnabledChange(next)
    setBusy(false)
    setFailure(saved ? null : next ? text.saveFailed : text.offSaveFailed)
  }
  return (
    <div className="music-setting">
      <div className="music-switch-field">
        <button
          type="button"
          role="switch"
          id={id}
          className="music-switch"
          aria-checked={music.enabled}
          aria-describedby={`${id}-state`}
          disabled={busy}
          onClick={() => void toggle()}
        >
          <span className="music-switch-track" aria-hidden="true">
            <span className="music-switch-thumb" />
          </span>
          <span>{text.toggle}</span>
        </button>
        <p id={`${id}-state`} className="music-switch-state">
          {music.enabled ? text.on : text.off}
        </p>
      </div>
      {failure === null ? null : (
        <p className="music-error" role="alert">
          {failure}
        </p>
      )}
      <section className="music-leaves" aria-labelledby={`${id}-leaves`}>
        <h3 id={`${id}-leaves`} className="music-subtitle">
          {text.whatLeavesTitle}
        </h3>
        <ul className="music-explain">
          {text.whatLeaves.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** Configurações › Música: the saved list, kept in the vault whether the player is on or not. */
export function MusicLibrarySetting() {
  const music = useMusic()
  const [adding, setAdding] = useState(false)
  const { refresh } = music
  // Another device may have changed the list since it was read.
  useEffect(() => {
    refresh()
  }, [refresh])
  return (
    <div className="music-setting">
      {music.enabled ? null : <p className="music-muted">{text.libraryOff}</p>}
      <MusicLibraryList canPlay={music.enabled} />
      {adding ? (
        <AddByLink
          andPlay={false}
          onDone={() => {
            setAdding(false)
          }}
        />
      ) : (
        <Button
          size="sm"
          icon={<Plus aria-hidden="true" />}
          onClick={() => {
            setAdding(true)
          }}
        >
          {musicStrings.add.open}
        </Button>
      )}
      <AccountPlaylists />
    </div>
  )
}
