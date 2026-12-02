import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import type { MusicItem } from '@/vault'
import {
  PLAYER_ALLOW,
  PLAYER_ORIGINS,
  PLAYER_REFERRER_POLICY,
  commandMessage,
  embedUrl,
  handshakeMessage,
  readPlayerMessage,
  type PlayerCommand,
  type PlayerEvent,
} from './embed'
import { musicStrings } from './strings'

/**
 * The frame runs the provider's page in its own origin. The sandbox keeps what the players need
 * (their scripts and storage in their own origin, popups to open the service, sign-in storage on
 * a click) and takes away what they do not: navigating the app's window, downloads, forms on it.
 */
const SANDBOX =
  'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-storage-access-by-user-activation'

/** How often, and how many times, YouTube is told the page listens before it answers. */
const HANDSHAKE_EVERY_MS = 250
const HANDSHAKE_TRIES = 40

export interface PlayerHandle {
  /** Posts a command to the player; false when the player has not said it is ready. */
  send: (command: PlayerCommand) => boolean
}

export interface PlayerFrameProps {
  item: MusicItem
  /** The app's origin, for YouTube's `origin` parameter. */
  appOrigin: string
  onEvent: (event: PlayerEvent) => void
  handleRef: Ref<PlayerHandle | null>
}

/**
 * One provider's embedded player for one item. Messages are taken only from this frame's window
 * and the provider's origin, and only in the shapes embed.ts reads; commands are posted to that
 * origin only. Mount it with a key per item: a new item is a new frame.
 */
export function PlayerFrame({ item, appOrigin, onEvent, handleRef }: PlayerFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const latest = useRef(onEvent)
  useEffect(() => {
    latest.current = onEvent
  }, [onEvent])
  const { provider } = item
  // The address depends only on the source: renaming the item leaves the same string, and React
  // does not touch an attribute whose value did not change, so the player is not reloaded.
  const src = embedUrl(item, appOrigin)
  const origin = PLAYER_ORIGINS[provider]

  useImperativeHandle(
    handleRef,
    () => ({
      send(command) {
        const target = frame.current?.contentWindow
        if (!ready.current || target == null) return false
        target.postMessage(commandMessage(provider, command), origin)
        return true
      },
    }),
    [origin, provider],
  )

  useEffect(() => {
    ready.current = false
    let tries = 0
    let timer: ReturnType<typeof setInterval> | undefined
    const handshake = handshakeMessage(provider)
    const say = () => {
      const target = frame.current?.contentWindow
      if (ready.current || tries >= HANDSHAKE_TRIES || target == null) {
        clearInterval(timer)
        return
      }
      tries++
      target.postMessage(handshake, origin)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return
      const read = readPlayerMessage(provider, event.data)
      if (read === null) return
      if (read.type === 'ready') {
        if (ready.current) return
        ready.current = true
        clearInterval(timer)
      }
      latest.current(read)
    }
    // After each load of the frame (a reload included) the player has to be greeted again.
    const onLoad = () => {
      if (handshake === null) return
      tries = 0
      clearInterval(timer)
      timer = setInterval(say, HANDSHAKE_EVERY_MS)
      say()
    }
    window.addEventListener('message', onMessage)
    const element = frame.current
    element?.addEventListener('load', onLoad)
    // A greeting sent before the player's page is in the frame is dropped by the browser (the
    // target origin does not match yet), so starting now is harmless and saves a round.
    onLoad()
    return () => {
      clearInterval(timer)
      window.removeEventListener('message', onMessage)
      element?.removeEventListener('load', onLoad)
    }
  }, [origin, provider, src])

  return (
    <iframe
      ref={frame}
      className="music-frame"
      data-provider={provider}
      title={musicStrings.dock.frameTitle(item.name, provider)}
      src={src}
      allow={PLAYER_ALLOW[provider]}
      allowFullScreen
      referrerPolicy={PLAYER_REFERRER_POLICY}
      sandbox={SANDBOX}
    />
  )
}
