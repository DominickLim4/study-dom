import { Flame, Pencil } from 'lucide-react'
import { useEffect, useRef, useState, type Ref } from 'react'
import type { HistoryItem, ProfileSummary } from '@/vault'
import {
  BANNER_CENTER,
  useProfile,
  useProfileBanner,
  useProfileHistory,
  useProfileStats,
} from '@/session/profile'
import { Button, Panel, Spinner } from '@/ui'
import { ActivityGrid } from './ActivityGrid'
import { Avatar } from './Avatar'
import { Badges } from './Badges'
import { BannerDialog } from './BannerDialog'
import { CountUp } from './CountUp'
import { EditProfileDialog } from './EditProfileDialog'
import { Goals } from './Goals'
import { History } from './History'
import { LevelRing } from './LevelRing'
import { newlyUnlocked, pointsToNext, readSeen, seenOf, streakHint } from './model'
import { Numbers } from './Numbers'
import { Points } from './Points'
import { PointsGuide } from './PointsGuide'
import { ProfileBanner } from './ProfileBanner'
import { Progress } from './Progress'
import { profileStrings as text } from './strings'
import './profile.css'

export interface ProfileServices {
  /** The app's log version: the numbers are read again when it changes. */
  logVersion: number
  /** Where a history entry's item opens; null when it has no place to open. */
  itemHref: (item: HistoryItem) => string | null
  openItem: (item: HistoryItem, beside: boolean) => void
  announce: (message: string, tone: 'positive' | 'negative') => void
  /** The badges seen on this screen last time, on this device (for the reveal). */
  revealed: { read: () => Promise<unknown>; write: (value: unknown) => Promise<void> }
}

export interface ProfileScreenProps {
  headingRef: Ref<HTMLHeadingElement>
  services: ProfileServices
}

/** Entries of the history read at a time. */
const HISTORY_PAGE_SIZE = 25

/** The badges unlocked since this screen was last open on this device; remembered as seen now. */
function useReveal(summary: ProfileSummary | null, store: ProfileServices['revealed']) {
  const [reveal, setReveal] = useState<ReadonlySet<string>>(new Set())
  const queue = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    if (summary === null) return
    // No "still mounted" check: a second run (a remount) must not lose what the first one found.
    queue.current = queue.current.then(async () => {
      const read = await store.read().then(
        (value) => ({ value }),
        () => null,
      )
      if (read === null) return
      const seen = readSeen(read.value)
      const fresh = newlyUnlocked(seen, summary.badges)
      if (fresh.length > 0) {
        setReveal((before) => new Set([...before, ...fresh.map((badge) => badge.id)]))
      }
      try {
        await store.write(seenOf(summary))
      } catch {
        // Not remembered: they are revealed again next time.
      }
    })
  }, [store, summary])
  return reveal
}

/**
 * The profile: who (avatar, name, bio), how far (level and the way to the next, points, streak),
 * the numbers, the year of study, the badges, where the points came from and the history. A work
 * screen of tonal panels; everything is derived from the log and the index, nothing typed in.
 */
export function ProfileScreen({ headingRef, services }: ProfileScreenProps) {
  const profile = useProfile()
  const stats = useProfileStats(services.logVersion)
  const history = useProfileHistory(services.logVersion, HISTORY_PAGE_SIZE)
  const banner = useProfileBanner()
  const [editing, setEditing] = useState(false)
  const [editingBanner, setEditingBanner] = useState(false)
  const summary = stats.status === 'ready' ? stats.value : null
  const reveal = useReveal(summary, services.revealed)

  const name = profile.identity.status === 'ready' ? profile.identity.value.name : ''
  const bio = profile.identity.status === 'ready' ? profile.identity.value.bio : ''
  const level = summary?.level ?? null

  const hint =
    summary === null ? null : streakHint(summary.streak.current, summary.series, summary.today)

  // The pattern without an image is the person's own: seeded by their name.
  const seed = name === '' ? text.title : name

  return (
    <div className="pf">
      <ProfileBanner
        image={banner.image}
        focus={banner.focus.status === 'ready' ? banner.focus.value : BANNER_CENTER}
        seed={seed}
        onEdit={() => {
          setEditingBanner(true)
        }}
      />
      <header className="pf-head pf-enter" data-tour="profile-head">
        <LevelRing level={level}>
          <Avatar image={profile.avatar} name={name} size="lg" className="pf-head-avatar" />
        </LevelRing>
        <div className="pf-head-who">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="pf-name"
            data-unnamed={name === '' || undefined}
          >
            {name === '' ? text.title : name}
          </h1>
          {bio === '' ? (
            name === '' ? (
              <p className="pf-quiet">{text.noName}</p>
            ) : null
          ) : (
            <p className="pf-bio">{bio}</p>
          )}
          {level === null ? null : (
            <p className="pf-level-text">
              {text.toNextLevel(pointsToNext(level), level.level + 1)}
            </p>
          )}
        </div>
        <div className="pf-head-side">
          <Button
            icon={<Pencil />}
            collapsible
            data-tour="profile-edit"
            onClick={() => {
              setEditing(true)
            }}
          >
            {text.edit}
          </Button>
          {summary === null || hint === null ? null : (
            <dl className="pf-head-facts">
              <div>
                <dt>{text.totalPoints}</dt>
                <dd className="pf-fact-value">
                  <CountUp value={summary.level.points} />
                </dd>
                <dd className="pf-fact-hint">{text.pointsHint}</dd>
              </div>
              <div>
                <dt>{text.streak}</dt>
                <dd className="pf-fact-value">
                  <Flame aria-hidden="true" data-on={summary.streak.current > 0 || undefined} />
                  <CountUp value={summary.streak.current} />
                </dd>
                <dd className="pf-fact-hint" data-tone={hint}>
                  {text.streakHint[hint]}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </header>

      {stats.status === 'loading' ? (
        <p className="pf-quiet pf-state" role="status">
          <Spinner size={14} label={null} />
          {text.loading}
        </p>
      ) : null}
      {stats.status === 'error' ? (
        <p className="pf-error" role="alert">
          {text.loadFailed}
        </p>
      ) : null}

      {summary === null ? null : (
        <>
          <div className="pf-columns" data-tour="profile-goals">
            <Panel title={text.goals.title} className="pf-panel pf-goals-panel pf-enter">
              <Goals badges={summary.badges} />
            </Panel>
            <Panel title={text.guide.title} className="pf-panel pf-guide-panel pf-enter">
              <PointsGuide />
            </Panel>
          </div>
          <Panel title={text.numbers.title} className="pf-panel pf-enter">
            <Numbers totals={summary.totals} longest={summary.streak.longest} />
          </Panel>
          <Panel title={text.progress.title} className="pf-panel pf-enter">
            <Progress logVersion={services.logVersion} />
          </Panel>
          <Panel title={text.grid.title} className="pf-panel pf-enter" data-tour="profile-grid">
            <ActivityGrid grid={summary.grid} />
          </Panel>
          <Panel
            title={text.badges.title}
            className="pf-panel pf-enter"
            actions={
              <span className="pf-quiet">
                {text.badges.count(
                  summary.badges.filter((badge) => badge.tier !== null).length,
                  summary.badges.length,
                )}
              </span>
            }
          >
            <Badges badges={summary.badges} today={summary.today} reveal={reveal} />
          </Panel>
          <div className="pf-columns">
            <Panel title={text.history.title} className="pf-panel pf-history-panel pf-enter">
              <History
                history={history}
                today={summary.today}
                itemHref={services.itemHref}
                openItem={services.openItem}
              />
            </Panel>
            <Panel title={text.points.title} className="pf-panel pf-points-panel pf-enter">
              <Points byRule={summary.pointsByRule} />
            </Panel>
          </div>
        </>
      )}

      <BannerDialog
        open={editingBanner}
        onOpenChange={setEditingBanner}
        banner={banner}
        seed={seed}
        announce={services.announce}
      />
      <EditProfileDialog
        open={editing}
        onOpenChange={setEditing}
        profile={profile}
        announce={services.announce}
      />
    </div>
  )
}
