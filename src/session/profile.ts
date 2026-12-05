import { useCallback, useEffect, useMemo, useState } from 'react'
import type { HistoryEntry, HistoryPage, ProfileSummary, VaultIndex } from '@/vault'
import {
  affectsAvatar,
  readAvatar,
  readProfile,
  removeAvatar,
  setAvatar,
  writeProfile,
  type AvatarProblem,
  type ProfileIdentity,
} from '@/vault/profile/identity'
import {
  affectsBanner,
  affectsBannerFocus,
  readBanner,
  readBannerFocus,
  removeBanner,
  setBanner,
  writeBannerFocus,
  type BannerFocus,
  type BannerProblem,
} from '@/vault/profile/banner'
import { SETTINGS_PATH } from '@/vault/settings'
import { useIndexData, useOpenVault, useVaultIndex, type Measured } from './react'

// The profile of the open vault for its screen: the numbers (computed in the index worker, never
// here), the history a page at a time, and the identity (name, bio, avatar) read and written in
// the vault. Imported as '@/session/profile' from code loaded on demand only, so none of it is in
// the first load.
//
// The index does not report every change to the log: pass the app's log version (bumped whenever
// this device writes an event) so the numbers are read again after each one.

export {
  PROFILE_LIMITS,
  ProfileInputError,
  cleanProfileBio,
  cleanProfileName,
  isProfileInputError,
} from '@/vault/profile/identity'
export { BANNER_CENTER, bannerFocusOf, type BannerFocus } from '@/vault/profile/banner'
export { BADGES, MORNING_HOURS, NIGHT_HOURS } from '@/vault/profile/badges'
export { POINTS_RULES_V1, levelOf, levelThreshold } from '@/vault/profile/points'
export { GRID_WEEKS, GRID_WEEK_START, HISTORY_PAGE } from '@/vault/profile/summary'

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const CLOCK_CHECK_MS = 60_000

/** A number that changes when the local date does (the grid and the streak end today). */
function useDateTick(): number {
  const [date, setDate] = useState(() => new Date().toDateString())
  useEffect(() => {
    const timer = setInterval(() => {
      setDate(new Date().toDateString())
    }, CLOCK_CHECK_MS)
    return () => {
      clearInterval(timer)
    }
  }, [])
  return useMemo(() => Date.parse(date), [date])
}

/**
 * Totals, points and level, badges, the activity grid and the per-day series. Read again when the
 * index reports a change, when `logVersion` changes, and when the date changes.
 */
export function useProfileStats(logVersion = 0): Measured<ProfileSummary> {
  const day = useDateTick()
  const read = useMemo(
    () => (index: VaultIndex) => index.profile(new Date().toISOString(), timeZone()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logVersion, day],
  )
  return useIndexData(read)
}

export interface ProfileHistory {
  status: 'loading' | 'ready' | 'error'
  /** Newest first; a day split across pages is joined. */
  days: { date: string; entries: HistoryEntry[] }[]
  total: number
  /** More (older) entries can be read with loadMore. */
  more: boolean
  /** Reading a further page. */
  loadingMore: boolean
  loadMore: () => void
  detail?: string
}

function joinDays(pages: readonly HistoryPage[]): ProfileHistory['days'] {
  const days: ProfileHistory['days'] = []
  for (const page of pages) {
    for (const day of page.days) {
      const last = days[days.length - 1]
      if (last?.date === day.date) last.entries = [...last.entries, ...day.entries]
      else days.push({ date: day.date, entries: [...day.entries] })
    }
  }
  return days
}

/**
 * The history, newest first, `pageSize` entries at a time (`loadMore` reads the next page). Starts
 * over from the newest when the index reports a change or `logVersion` changes.
 */
export function useProfileHistory(logVersion = 0, pageSize = 50): ProfileHistory {
  const index = useVaultIndex()
  const [state, setState] = useState<{
    key: unknown
    pages: HistoryPage[]
    status: ProfileHistory['status']
    loadingMore: boolean
    detail?: string
  } | null>(null)
  const [generation, setGeneration] = useState(0)
  const key = useMemo(
    () => ({ index, logVersion, pageSize, generation }),
    [index, logVersion, pageSize, generation],
  )

  useEffect(() => {
    if (index === null) return
    let current = true
    index.profileHistory(null, pageSize, timeZone()).then(
      (page) => {
        if (current) setState({ key, pages: [page], status: 'ready', loadingMore: false })
      },
      (error: unknown) => {
        if (current) {
          setState({ key, pages: [], status: 'error', loadingMore: false, detail: String(error) })
        }
      },
    )
    const stop = index.subscribe((event) => {
      if (event.changed.length > 0) setGeneration((value) => value + 1)
    })
    return () => {
      current = false
      stop()
    }
  }, [index, key, pageSize])

  const mine = state?.key === key ? state : null
  const last = mine?.pages[mine.pages.length - 1]
  const loadMore = useCallback(() => {
    if (index === null || mine === null || mine.loadingMore || last?.next == null) return
    const cursor = last.next
    setState({ ...mine, loadingMore: true })
    index.profileHistory(cursor, pageSize, timeZone()).then(
      (page) => {
        setState((before) =>
          before?.key === key
            ? { ...before, pages: [...before.pages, page], loadingMore: false }
            : before,
        )
      },
      (error: unknown) => {
        setState((before) =>
          before?.key === key ? { ...before, loadingMore: false, detail: String(error) } : before,
        )
      },
    )
  }, [index, mine, last, key, pageSize])

  const result: ProfileHistory = {
    status: mine?.status ?? 'loading',
    days: joinDays(mine?.pages ?? []),
    total: last?.total ?? 0,
    more: last?.next != null,
    loadingMore: mine?.loadingMore ?? false,
    loadMore,
  }
  if (mine?.detail !== undefined) result.detail = mine.detail
  return result
}

/** The avatar ready for an <img>: an object URL of its checked bytes, none, or its problem. */
export type AvatarImage =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'ready'; url: string; type: string }
  | { status: 'problem'; problem: AvatarProblem }
  | { status: 'error' }

export interface ProfileIdentityState {
  identity: Measured<ProfileIdentity>
  avatar: AvatarImage
  /** Writes the name and/or bio; ProfileInputError for a value over the limits. */
  save: (patch: Partial<ProfileIdentity>) => Promise<ProfileIdentity>
  /** Sets or replaces the avatar; ProfileInputError for a file that is not an allowed image. */
  setAvatar: (bytes: Uint8Array, fileName: string) => Promise<void>
  removeAvatar: () => Promise<void>
}

/**
 * The name, bio and avatar of the open vault, read again when their files change (on this device
 * or synced from another). The avatar is handed over as an object URL for an <img> element, never
 * as markup, so an SVG avatar runs no script; the URL is revoked when it changes or the screen
 * leaves.
 */
export function useProfile(): ProfileIdentityState {
  const vault = useOpenVault()
  const [identity, setIdentity] = useState<Measured<ProfileIdentity>>({ status: 'loading' })
  const [avatar, setAvatarImage] = useState<AvatarImage>({ status: 'loading' })
  const [versions, setVersions] = useState({ identity: 0, avatar: 0 })

  useEffect(
    () =>
      vault.fs.watch((paths) => {
        const settings = paths.some((path) => path === '' || path === SETTINGS_PATH)
        const image = affectsAvatar(paths)
        if (settings || image) {
          setVersions((before) => ({
            identity: before.identity + (settings ? 1 : 0),
            avatar: before.avatar + (image ? 1 : 0),
          }))
        }
      }),
    [vault],
  )

  useEffect(() => {
    let current = true
    readProfile(vault.fs).then(
      (value) => {
        if (current) setIdentity({ status: 'ready', value })
      },
      (error: unknown) => {
        if (current) setIdentity({ status: 'error', detail: String(error) })
      },
    )
    return () => {
      current = false
    }
  }, [vault, versions.identity])

  useEffect(() => {
    let current = true
    let url: string | null = null
    readAvatar(vault.fs).then(
      (read) => {
        if (!current) return
        if (read === null) setAvatarImage({ status: 'none' })
        else if ('problem' in read) setAvatarImage({ status: 'problem', problem: read.problem })
        else {
          // A copy into a fresh buffer: Blob wants an ArrayBuffer, not a view of a shared one.
          const bytes = new Uint8Array(read.file.bytes)
          url = URL.createObjectURL(new Blob([bytes], { type: read.file.type }))
          setAvatarImage({ status: 'ready', url, type: read.file.type })
        }
      },
      () => {
        if (current) setAvatarImage({ status: 'error' })
      },
    )
    return () => {
      current = false
      if (url !== null) URL.revokeObjectURL(url)
    }
  }, [vault, versions.avatar])

  const save = useCallback(
    async (patch: Partial<ProfileIdentity>) => {
      const value = await writeProfile(vault.fs, patch)
      setIdentity({ status: 'ready', value })
      return value
    },
    [vault],
  )
  const set = useCallback(
    async (bytes: Uint8Array, fileName: string) => {
      await setAvatar(vault.fs, bytes, fileName)
      setVersions((before) => ({ ...before, avatar: before.avatar + 1 }))
    },
    [vault],
  )
  const remove = useCallback(async () => {
    await removeAvatar(vault.fs)
    setVersions((before) => ({ ...before, avatar: before.avatar + 1 }))
  }, [vault])

  return { identity, avatar, save, setAvatar: set, removeAvatar: remove }
}

/** The banner ready for an <img>: an object URL of its checked bytes, none, or its problem. */
export type BannerImage =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'ready'; url: string; type: string }
  | { status: 'problem'; problem: BannerProblem }
  | { status: 'error' }

export interface ProfileBannerState {
  image: BannerImage
  /** The point of the image the screen keeps in view when cropping it. */
  focus: Measured<BannerFocus>
  /**
   * Sets or replaces the banner and its focal point (the centre when not given). ProfileInputError
   * (`type`, `content`, `too-large`, `focus`) for a file that is not an allowed image, before
   * anything is written.
   */
  setBanner: (bytes: Uint8Array, fileName: string, focus?: BannerFocus) => Promise<void>
  /** ProfileInputError `focus` for a point outside 0…1. */
  setFocus: (focus: BannerFocus) => Promise<void>
  removeBanner: () => Promise<void>
}

/**
 * The profile's banner of the open vault, read again when its files or the settings change (on
 * this device or synced from another). Like the avatar, it is handed over as an object URL for an
 * <img> element, never as markup, so an SVG banner runs no script; the URL is revoked when it
 * changes or the screen leaves. A broken or oversized file is a `problem`, never an exception.
 */
export function useProfileBanner(): ProfileBannerState {
  const vault = useOpenVault()
  const [image, setImage] = useState<BannerImage>({ status: 'loading' })
  const [focus, setFocusState] = useState<Measured<BannerFocus>>({ status: 'loading' })
  const [versions, setVersions] = useState({ image: 0, focus: 0 })

  useEffect(
    () =>
      vault.fs.watch((paths) => {
        const image = affectsBanner(paths)
        const focus = affectsBannerFocus(paths)
        if (image || focus) {
          setVersions((before) => ({
            image: before.image + (image ? 1 : 0),
            focus: before.focus + (focus ? 1 : 0),
          }))
        }
      }),
    [vault],
  )

  useEffect(() => {
    let current = true
    let url: string | null = null
    readBanner(vault.fs).then(
      (read) => {
        if (!current) return
        if (read === null) setImage({ status: 'none' })
        else if ('problem' in read) setImage({ status: 'problem', problem: read.problem })
        else {
          // A copy into a fresh buffer: Blob wants an ArrayBuffer, not a view of a shared one.
          const bytes = new Uint8Array(read.file.bytes)
          url = URL.createObjectURL(new Blob([bytes], { type: read.file.type }))
          setImage({ status: 'ready', url, type: read.file.type })
        }
      },
      () => {
        if (current) setImage({ status: 'error' })
      },
    )
    return () => {
      current = false
      if (url !== null) URL.revokeObjectURL(url)
    }
  }, [vault, versions.image])

  useEffect(() => {
    let current = true
    readBannerFocus(vault.fs).then(
      (value) => {
        if (current) setFocusState({ status: 'ready', value })
      },
      (error: unknown) => {
        if (current) setFocusState({ status: 'error', detail: String(error) })
      },
    )
    return () => {
      current = false
    }
  }, [vault, versions.focus])

  const set = useCallback(
    async (bytes: Uint8Array, fileName: string, at?: BannerFocus) => {
      await setBanner(vault.fs, bytes, fileName, at)
      setVersions((before) => ({ image: before.image + 1, focus: before.focus + 1 }))
    },
    [vault],
  )
  const setFocus = useCallback(
    async (at: BannerFocus) => {
      const value = await writeBannerFocus(vault.fs, at)
      setFocusState({ status: 'ready', value })
    },
    [vault],
  )
  const remove = useCallback(async () => {
    await removeBanner(vault.fs)
    setVersions((before) => ({ image: before.image + 1, focus: before.focus + 1 }))
  }, [vault])

  return { image, focus, setBanner: set, setFocus, removeBanner: remove }
}
