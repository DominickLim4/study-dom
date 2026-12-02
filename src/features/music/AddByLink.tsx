import { useId, useState } from 'react'
import { Button } from '@/ui'
import { cleanMusicName, MUSIC_LIMITS, type MusicItem } from '@/vault'
import { MAX_LINK_LENGTH, recognizeLink } from './links'
import { useMusic } from './MusicContext'
import { musicStrings } from './strings'

const text = musicStrings.add

/**
 * Paste a link, see what it was recognized as, name it, save it (and play it, in the dock). Only
 * the recognized provider, kind and id are kept; the pasted text itself is never stored.
 */
export function AddByLink({ andPlay, onDone }: { andPlay: boolean; onDone: () => void }) {
  const music = useMusic()
  const { setAddField } = music
  const id = useId()
  const [link, setLink] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const result = recognizeLink(link)
  const cleanName = cleanMusicName(name)
  const linkProblem =
    result.ok || (link.trim() === '' && !tried) ? null : musicStrings.rejection(result.reason)
  const nameProblem = tried && cleanName === null ? musicStrings.library.errors.invalid : null

  const submit = async () => {
    setTried(true)
    if (!result.ok || cleanName === null) {
      // The first field that needs fixing, as its message says.
      document.getElementById(result.ok ? `${id}-name` : `${id}-link`)?.focus()
      return
    }
    const item: MusicItem = { ...result.source, name: cleanName }
    setBusy(true)
    const ok = await music.change({ op: 'add', item })
    setBusy(false)
    if (!ok) return
    if (andPlay) music.play(item)
    else music.stopAdding()
    onDone()
  }

  return (
    <form
      className="music-add"
      aria-labelledby={`${id}-title`}
      noValidate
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
      <h3 id={`${id}-title`} className="music-add-title">
        {text.title}
      </h3>
      <div className="ui-field">
        <label className="ui-field-label" htmlFor={`${id}-link`}>
          {text.link}
        </label>
        <input
          id={`${id}-link`}
          ref={setAddField}
          name="music-link"
          className="ui-input"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder={text.linkPlaceholder}
          maxLength={MAX_LINK_LENGTH}
          value={link}
          aria-invalid={linkProblem !== null || undefined}
          aria-describedby={`${id}-link-hint`}
          onChange={(event) => {
            setLink(event.currentTarget.value)
          }}
        />
        <p
          id={`${id}-link-hint`}
          className={linkProblem === null ? 'ui-field-hint' : 'ui-field-error'}
          aria-live="polite"
        >
          {result.ok
            ? text.recognized(musicStrings.sourceLabel(result.source))
            : (linkProblem ?? '')}
        </p>
      </div>
      <div className="ui-field">
        <label className="ui-field-label" htmlFor={`${id}-name`}>
          {text.name}
        </label>
        <input
          id={`${id}-name`}
          name="music-name"
          className="ui-input"
          autoComplete="off"
          placeholder={text.namePlaceholder}
          maxLength={MUSIC_LIMITS.name * 2}
          value={name}
          aria-invalid={nameProblem !== null || undefined}
          aria-describedby={nameProblem === null ? undefined : `${id}-name-hint`}
          onChange={(event) => {
            setName(event.currentTarget.value)
          }}
        />
        {nameProblem === null ? null : (
          <p id={`${id}-name-hint`} className="ui-field-error">
            {nameProblem}
          </p>
        )}
      </div>
      <div className="music-actions">
        <Button type="submit" size="sm" variant="primary" busy={busy}>
          {andPlay ? text.saveAndPlay : text.save}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          {text.cancel}
        </Button>
      </div>
    </form>
  )
}
