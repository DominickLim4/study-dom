import { BookmarkPlus, Check, Play } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/ui'
import { musicKey, MUSIC_PROVIDERS, type MusicProvider } from '@/vault'
import { filterPlaylists, PLAYLIST_CAP } from './accounts/playlists'
import type { AccountPlaylist } from './accounts/schemas'
import { useMusicAccounts, type MusicAccountsController } from './MusicAccountsContext'
import { useMusic } from './MusicContext'
import { musicStrings } from './strings'

const text = musicStrings.accounts

/**
 * "Da sua conta": for each linked provider, the person's playlists, loaded when asked for, with a
 * filter and "Carregar mais". Choosing one plays it in the dock; "Guardar" adds it to Minhas
 * músicas. Nothing shows while the player is off or no account is linked.
 */
export function AccountPlaylists() {
  const controller = useMusicAccounts()
  const music = useMusic()
  if (controller === null || !music.enabled) return null
  const shown = MUSIC_PROVIDERS.filter((provider) => {
    const status = controller.snapshot.accounts[provider].status
    return status === 'linked' || status === 'ended'
  })
  if (shown.length === 0) return null
  return (
    <>
      {shown.map((provider) => (
        <ProviderPlaylists key={provider} controller={controller} provider={provider} />
      ))}
    </>
  )
}

function ProviderPlaylists({
  controller,
  provider,
}: {
  controller: MusicAccountsController
  provider: MusicProvider
}) {
  const id = useId()
  const [filter, setFilter] = useState('')
  const [connecting, setConnecting] = useState(false)
  const view = controller.snapshot.accounts[provider]
  const state = controller.playlists[provider]
  const { list } = state
  const visible = filterPlaylists(list.playlists, filter)

  let body
  if (view.status === 'ended') {
    body = (
      <>
        <p className="music-muted">{text.youtubeEnded}</p>
        <Button
          size="sm"
          variant="primary"
          busy={connecting}
          onClick={() => {
            setConnecting(true)
            void controller.accounts.connect(provider).then((result) => {
              if (result !== 'left') setConnecting(false)
            })
          }}
        >
          {text.reconnect}
        </Button>
      </>
    )
  } else if (!list.loaded) {
    body =
      state.status === 'loading' ? (
        <p className="music-muted" role="status">
          {text.loading}
        </p>
      ) : (
        <Button
          size="sm"
          onClick={() => {
            controller.loadMore(provider)
          }}
        >
          {text.show}
        </Button>
      )
  } else {
    body = (
      <>
        <div className="ui-field music-filter">
          <label htmlFor={`${id}-filter`} className="ui-visually-hidden">
            {text.filter(provider)}
          </label>
          <input
            id={`${id}-filter`}
            name={`music-filter-${provider}`}
            className="ui-input"
            type="search"
            autoComplete="off"
            spellCheck={false}
            placeholder={text.filterPlaceholder}
            value={filter}
            onChange={(event) => {
              setFilter(event.currentTarget.value)
            }}
          />
        </div>
        {list.playlists.length === 0 ? <p className="music-muted">{text.empty}</p> : null}
        {list.playlists.length > 0 && visible.length === 0 ? (
          <p className="music-muted">{text.noMatch}</p>
        ) : null}
        {visible.length > 0 ? (
          <ul className="music-list" aria-label={text.fromAccount(provider)}>
            {visible.map((entry) => (
              <PlaylistRow key={entry.item.id} entry={entry} />
            ))}
          </ul>
        ) : null}
        {list.skipped > 0 ? <p className="music-muted">{text.skipped(list.skipped)}</p> : null}
        {list.capped ? <p className="music-muted">{text.capped(PLAYLIST_CAP)}</p> : null}
        {list.next !== null && state.status !== 'error' ? (
          <Button
            size="sm"
            variant="ghost"
            busy={state.status === 'loading'}
            onClick={() => {
              controller.loadMore(provider)
            }}
          >
            {text.loadMore}
          </Button>
        ) : null}
      </>
    )
  }

  return (
    <section className="music-account-list" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="music-account-list-title">
        {text.fromAccount(provider)}
      </h3>
      {body}
      {state.status === 'error' && view.status === 'linked' ? (
        <div className="music-account-failure">
          <p className="music-error" role="alert">
            {state.code === 'rate-limited' && view.retryAfter !== null
              ? text.retryIn(view.retryAfter)
              : text.errors[state.code]}
          </p>
          <Button
            size="sm"
            onClick={() => {
              controller.loadMore(provider)
            }}
          >
            {text.retry}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

function PlaylistRow({ entry }: { entry: AccountPlaylist }) {
  const music = useMusic()
  const { item } = entry
  const key = musicKey(item)
  const loaded = music.current !== null && musicKey(music.current) === key
  const saved =
    music.library.status === 'ready' && music.library.items.some((other) => musicKey(other) === key)
  const [busy, setBusy] = useState(false)
  const detail = text.detail(entry.owner, entry.count)
  return (
    <li className="music-row" data-loaded={loaded ? '' : undefined}>
      <button
        type="button"
        className="music-row-main"
        aria-label={musicStrings.library.play(item.name)}
        aria-current={loaded ? 'true' : undefined}
        onClick={() => {
          music.play(item)
        }}
      >
        <Play aria-hidden="true" className="music-row-icon" />
        <span className="music-row-text">
          <span className="music-row-name">{item.name}</span>
          {detail === '' ? null : <span className="music-row-detail">{detail}</span>}
        </span>
        {loaded ? <span className="music-row-kind">{musicStrings.library.playing}</span> : null}
      </button>
      {saved ? (
        <span className="music-row-saved">
          <Check aria-hidden="true" />
          {text.saved}
        </span>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          icon={<BookmarkPlus aria-hidden="true" />}
          aria-label={text.saveLabel(item.name)}
          busy={busy}
          onClick={() => {
            setBusy(true)
            void music.change({ op: 'add', item }).then(() => {
              setBusy(false)
            })
          }}
        >
          {text.save}
        </Button>
      )}
    </li>
  )
}
