import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  MusicAccountSettings,
  MusicAccountsProvider,
  MusicDock,
  MusicLibrarySetting,
  MusicModule,
  MusicPlayerSetting,
  MusicProvider,
  musicStrings,
  useMusic,
  useMusicAccounts,
  type MusicAccounts,
} from '@/features/music'
import { MUSIC_PROVIDERS, musicKey } from '@/vault'
import { registerCommands } from './commands/registry'
import { appRedirectUri } from './music-accounts'
import type { MusicEnabledState } from './music-enabled'
import { useOnline } from './offline/OfflineContext'
import { navigate } from './router'
import { useAnnounce } from './shell/Announcer'

// The music player in the app: the device switch, the feature's state, its palette commands, and
// the three places the shell shows it (the top bar module, the dock, Configurações › Música). The
// dock is mounted once by the shell; nothing here depends on the route.

const MusicSwitchContext = createContext<MusicEnabledState | null>(null)

export function MusicHostProvider({
  state,
  accounts,
  youtubePlays = true,
  children,
}: {
  state: MusicEnabledState
  accounts: MusicAccounts
  /** Whether YouTube's player plays in this window (from the platform; not in the Mac app). */
  youtubePlays?: boolean
  children: ReactNode
}) {
  const enabled = useSyncExternalStore(state.subscribe, state.getSnapshot)
  const online = useOnline()
  const announce = useAnnounce()
  const say = useCallback(
    (message: string, tone: 'positive' | 'negative') => {
      announce(message, tone)
    },
    [announce],
  )
  return (
    <MusicSwitchContext value={state}>
      <MusicProvider
        enabled={enabled}
        online={online}
        appOrigin={location.origin}
        youtubePlays={youtubePlays}
        announce={say}
      >
        <MusicAccountsProvider
          accounts={accounts}
          redirectUri={appRedirectUri()}
          origin={location.origin}
        >
          <MusicCommands />
          <AccountCommands />
          {children}
        </MusicAccountsProvider>
      </MusicProvider>
    </MusicSwitchContext>
  )
}

const text = musicStrings.commands

/** "Conectar ao …" for each provider with a Client ID and no link, while the player is on. */
function AccountCommands() {
  const { enabled } = useMusic()
  const controller = useMusicAccounts()
  const announce = useAnnounce()
  const accounts = controller?.accounts ?? null
  const snapshot = controller?.snapshot ?? null
  useEffect(() => {
    if (!enabled || accounts === null || snapshot === null) return undefined
    const connectable = MUSIC_PROVIDERS.filter((provider) => {
      const view = snapshot.accounts[provider]
      return view.clientId !== null && (view.status === 'unlinked' || view.status === 'ended')
    })
    return registerCommands(
      connectable.map((provider) => ({
        id: `music.connect.${provider}`,
        title: musicStrings.accounts.connect(provider),
        group: text.group,
        keywords: ['musica', 'conta', 'login', 'entrar', 'playlists'],
        run: () => {
          void accounts.connect(provider).then((result) => {
            if (result !== 'left') announce(musicStrings.accounts.errors[result], 'negative')
          })
        },
      })),
    )
  }, [accounts, announce, enabled, snapshot])
  return null
}

function MusicCommands() {
  const music = useMusic()
  const { enabled, current, dock, player, library } = music
  const playing = player.state === 'playing' || player.state === 'buffering'
  useEffect(() => {
    if (!enabled) {
      return registerCommands([
        {
          id: 'music.setup',
          title: text.setup,
          group: text.group,
          keywords: ['musica', 'spotify', 'youtube', 'player', 'tocar'],
          run: () => {
            navigate({ name: 'settings', section: 'musica' })
          },
        },
      ])
    }
    return registerCommands([
      {
        id: 'music.open',
        title: text.openPlayer,
        group: text.group,
        keywords: ['musica', 'player', 'spotify', 'youtube'],
        run: music.openDock,
        when: () => dock !== 'open',
      },
      {
        id: 'music.hide',
        title: text.hidePlayer,
        group: text.group,
        keywords: ['musica', 'player', 'minimizar'],
        run: music.toggleDock,
        when: () => dock === 'open' && current !== null,
      },
      {
        id: 'music.close',
        title: text.closePlayer,
        group: text.group,
        keywords: ['musica', 'player', 'parar'],
        run: music.closeDock,
        when: () => dock !== 'closed' || current !== null,
      },
      {
        id: 'music.add',
        title: text.addByLink,
        group: text.group,
        keywords: ['musica', 'link', 'playlist', 'spotify', 'youtube', 'adicionar'],
        run: () => {
          music.startAdding()
          music.focusAddField()
        },
      },
      {
        id: 'music.toggle',
        title: playing ? text.pause : text.resume,
        group: text.group,
        keywords: ['musica', 'tocar', 'pausar', 'play', 'pause'],
        run: music.togglePlay,
        when: () => current !== null && (player.ready || music.parked),
      },
      ...(library.status === 'ready' ? library.items : []).map((item) => ({
        id: `music.play.${musicKey(item)}`,
        title: text.play(item.name),
        group: text.group,
        keywords: ['musica', 'tocar', musicStrings.providerName(item.provider).toLowerCase()],
        run: () => {
          music.play(item)
        },
      })),
    ])
  }, [current, dock, enabled, library, music, player.ready, playing])
  return null
}

/** The module at the end of the top bar; nothing while the player is off on this device. */
export function MusicTopBarSlot() {
  return <MusicModule className="app-module app-module-music" />
}

/** The dock, for the shell to mount once. */
export function MusicDockSlot() {
  return <MusicDock />
}

/** Configurações › Música: the switch, the linked accounts (where they can work) and the saved list. */
export function musicSettingsSlots({ accounts }: { accounts: boolean }): {
  player: ReactNode
  accounts?: ReactNode
  library: ReactNode
} {
  return {
    player: <MusicSwitchSlot />,
    ...(accounts ? { accounts: <MusicAccountSettings /> } : {}),
    library: <MusicLibrarySetting />,
  }
}

function MusicSwitchSlot() {
  const state = useContext(MusicSwitchContext)
  if (state === null) return null
  return <MusicPlayerSetting onEnabledChange={state.setEnabled} />
}
