import { Copy, LogIn, LogOut } from 'lucide-react'
import { useId, useState } from 'react'
import { Button, Notice } from '@/ui'
import type { MusicProvider } from '@/vault'
import type { LoginOutcome } from './accounts/accounts'
import { isLocalhostName } from './accounts/providers'
import { useMusicAccounts, type MusicAccountsController } from './MusicAccountsContext'
import { useMusic } from './MusicContext'
import { musicStrings } from './strings'
import './music.css'

const text = musicStrings.accounts

/** Configurações › Música › Contas: per provider, the Client ID, the link, and how to set it up. */
export function MusicAccountSettings() {
  const controller = useMusicAccounts()
  const music = useMusic()
  if (controller === null) return null
  return (
    <div className="music-setting">
      <OutcomeNotice controller={controller} />
      {music.enabled ? null : <p className="music-muted">{text.playerOff}</p>}
      <ProviderAccount controller={controller} provider="spotify" />
      <ProviderAccount controller={controller} provider="youtube" />
    </div>
  )
}

function outcomeText(outcome: LoginOutcome): string {
  switch (outcome.kind) {
    case 'linked':
      return text.linked(outcome.provider)
    case 'disconnected':
      return text.revoke(outcome.provider)
    case 'discarded':
      return text.discarded
    case 'state':
      return text.state[outcome.reason]
    case 'failed':
      return text.errors[outcome.code]
  }
}

function OutcomeNotice({ controller }: { controller: MusicAccountsController }) {
  const { outcome } = controller.snapshot
  if (outcome === null) return null
  const good = outcome.kind === 'linked' || outcome.kind === 'disconnected'
  const title = outcome.provider === null ? undefined : musicStrings.providerName(outcome.provider)
  return (
    <div className="music-account-outcome">
      <Notice
        tone={good ? 'positive' : 'negative'}
        role={good ? 'status' : 'alert'}
        title={title}
        action={
          <Button size="sm" variant="ghost" onClick={controller.accounts.dismissOutcome}>
            {text.dismiss}
          </Button>
        }
      >
        {outcomeText(outcome)}
      </Notice>
    </div>
  )
}

function ProviderAccount({
  controller,
  provider,
}: {
  controller: MusicAccountsController
  provider: MusicProvider
}) {
  const music = useMusic()
  const id = useId()
  const view = controller.snapshot.accounts[provider]
  const [busy, setBusy] = useState(false)
  const connect = async () => {
    setBusy(true)
    const result = await controller.accounts.connect(provider)
    // On success the page is leaving: stay busy until it does.
    if (result !== 'left') setBusy(false)
  }
  const disconnect = async () => {
    setBusy(true)
    await controller.accounts.disconnect(provider)
    setBusy(false)
  }
  const linked = view.status === 'linked'
  const ended = view.status === 'ended'
  return (
    <section className="music-account" aria-labelledby={`${id}-title`}>
      <header className="music-account-head">
        <h3 id={`${id}-title`} className="music-account-title">
          {text.title(provider)}
        </h3>
        <span className="music-account-status" data-status={view.status}>
          {text.status[view.status]}
        </span>
      </header>
      {provider === 'youtube' && linked ? <p className="music-muted">{text.youtubeLasts}</p> : null}
      {ended ? <p className="music-muted">{text.youtubeEnded}</p> : null}
      {view.problem === null ? null : (
        <p className="music-error">
          {view.problem === 'rate-limited' && view.retryAfter !== null
            ? text.retryIn(view.retryAfter)
            : text.errors[view.problem]}
        </p>
      )}
      <ClientIdField controller={controller} provider={provider} />
      <div className="music-actions">
        {linked ? (
          <Button
            size="sm"
            variant="danger"
            icon={<LogOut aria-hidden="true" />}
            busy={busy}
            onClick={() => void disconnect()}
          >
            {text.disconnect}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="primary"
            icon={<LogIn aria-hidden="true" />}
            busy={busy || view.status === 'linking'}
            disabled={!music.enabled || view.clientId === null}
            aria-describedby={view.clientId === null ? `${id}-needs-id` : undefined}
            onClick={() => void connect()}
          >
            {ended ? text.reconnect : text.connect(provider)}
          </Button>
        )}
        {ended ? (
          <Button size="sm" variant="ghost" busy={busy} onClick={() => void disconnect()}>
            {text.disconnect}
          </Button>
        ) : null}
      </div>
      {view.clientId === null ? (
        <p id={`${id}-needs-id`} className="music-muted">
          {text.clientIdMissing}
        </p>
      ) : null}
      <HowTo controller={controller} provider={provider} />
    </section>
  )
}

function ClientIdField({
  controller,
  provider,
}: {
  controller: MusicAccountsController
  provider: MusicProvider
}) {
  const id = useId()
  const saved = controller.snapshot.accounts[provider].clientId
  const [value, setValue] = useState(saved ?? '')
  // The device store is read after the first render: show what it holds unless edited since.
  const [seenSaved, setSeenSaved] = useState(saved)
  if (seenSaved !== saved) {
    setSeenSaved(saved)
    if (value.trim() === '' || value.trim() === seenSaved) setValue(saved ?? '')
  }
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const result = await controller.accounts.saveClientId(provider, value)
    setBusy(false)
    if (result === 'saved') setMessage({ text: text.clientIdSaved, bad: false })
    else if (result === 'invalid') setMessage({ text: text.clientIdInvalid(provider), bad: true })
    else setMessage({ text: text.clientIdStorage, bad: true })
  }
  return (
    <form
      className="music-field music-client-id"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label htmlFor={`${id}-input`}>{text.clientId(provider)}</label>
      <div className="music-client-id-row">
        <input
          id={`${id}-input`}
          className="music-input music-mono"
          autoComplete="off"
          spellCheck={false}
          maxLength={128}
          placeholder={text.clientIdPlaceholder(provider)}
          value={value}
          aria-invalid={message?.bad === true || undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setValue(event.currentTarget.value)
            setMessage(null)
          }}
        />
        <Button type="submit" size="sm" busy={busy} disabled={value.trim() === saved}>
          {text.saveClientId}
        </Button>
      </div>
      <p id={`${id}-hint`} className={message?.bad === true ? 'music-error' : 'music-muted'}>
        {message?.text ?? ''}
      </p>
    </form>
  )
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const id = useId()
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="music-copy">
      <span id={`${id}-label`} className="music-copy-label">
        {label}
      </span>
      <div className="music-copy-row">
        <code className="music-copy-value" aria-labelledby={`${id}-label`}>
          {value}
        </code>
        <Button
          size="sm"
          icon={<Copy aria-hidden="true" />}
          aria-label={text.copyLabel(label)}
          onClick={() => void copy()}
        >
          {state === 'copied' ? text.copied : text.copy}
        </Button>
      </div>
      {state === 'failed' ? <p className="music-error">{text.copyFailed}</p> : null}
    </div>
  )
}

function HowTo({
  controller,
  provider,
}: {
  controller: MusicAccountsController
  provider: MusicProvider
}) {
  const steps = provider === 'spotify' ? text.spotifySteps : text.googleSteps
  const { redirectUri, origin } = controller
  const { host, loopback } = (() => {
    try {
      const url = new URL(redirectUri)
      const host = url.hostname
      url.hostname = '127.0.0.1'
      return { host, loopback: url.href }
    } catch {
      return { host: '', loopback: redirectUri }
    }
  })()
  return (
    <details className="music-howto">
      <summary>{text.howTo(provider)}</summary>
      <ol className="music-howto-steps">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {provider === 'youtube' ? <CopyValue label={text.originLabel} value={origin} /> : null}
      <CopyValue label={text.redirectLabel} value={redirectUri} />
      {provider === 'spotify' ? (
        <p className={isLocalhostName(host) ? 'music-error' : 'music-muted'}>
          {isLocalhostName(host) ? text.spotifyOnLocalhost(loopback) : text.spotifyLoopback}
        </p>
      ) : null}
      <p className="music-muted">{text.mismatchHint}</p>
    </details>
  )
}
