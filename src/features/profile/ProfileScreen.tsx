import { Flame, Pencil, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type Ref } from 'react'
import type { HistoryItem, ProfileSummary, ProfileTotals } from '@/vault'
import { useProfile, useProfileHistory, useProfileStats } from '@/session/profile'
import { Button, Meter, Panel, Spinner } from '@/ui'
import { ActivityGrid } from './ActivityGrid'
import { Avatar } from './Avatar'
import { Badges } from './Badges'
import { EditProfileDialog } from './EditProfileDialog'
import { History } from './History'
import { newlyUnlocked, readSeen, seenOf } from './model'
import { Points } from './Points'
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

const n = (value: number) => value.toLocaleString('pt-BR')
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

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="pf-tile">
      <dt className="pf-tile-label">{label}</dt>
      <dd className="pf-tile-value">{value}</dd>
      {detail === undefined ? null : <dd className="pf-tile-detail">{detail}</dd>}
    </div>
  )
}

function Numbers({ totals, longest }: { totals: ProfileTotals; longest: number }) {
  const solved = totals.solvedByDifficulty
  return (
    <dl className="pf-tiles">
      <Tile
        label={text.numbers.focus}
        value={n(totals.focusSessions)}
        detail={text.numbers.focusHours(totals.focusMinutes)}
      />
      <Tile
        label={text.numbers.reviews}
        value={n(totals.reviews)}
        detail={text.numbers.reviewsSplit(
          Math.max(0, totals.cardReviews - totals.packReviews),
          totals.packReviews,
          totals.problemReviews,
        )}
      />
      <Tile
        label={text.numbers.solved}
        value={n(totals.problemsSolved)}
        detail={text.numbers.solvedSplit(solved.easy, solved.medium, solved.hard, solved.unknown)}
      />
      <Tile
        label={text.numbers.lessons}
        value={n(totals.lessonsDone)}
        detail={text.numbers.courses(totals.coursesDone)}
      />
      <Tile label={text.numbers.notes} value={n(totals.notesStudied)} />
      <Tile label={text.numbers.posts} value={n(totals.postsPublished)} />
      <Tile label={text.numbers.packs} value={n(totals.packs)} />
      <Tile label={text.numbers.studyDays} value={n(totals.studyDays)} />
      <Tile label={text.numbers.longest} value={text.days(longest)} />
    </dl>
  )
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
  const [editing, setEditing] = useState(false)
  const summary = stats.status === 'ready' ? stats.value : null
  const reveal = useReveal(summary, services.revealed)

  const name = profile.identity.status === 'ready' ? profile.identity.value.name : ''
  const bio = profile.identity.status === 'ready' ? profile.identity.value.bio : ''
  const level = summary?.level ?? null

  return (
    <div className="pf">
      <header className="pf-head">
        <Avatar image={profile.avatar} name={name} size="lg" className="pf-head-avatar" />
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
            <div className="pf-level">
              <span className="pf-level-badge">
                <Sparkles aria-hidden="true" />
                {text.level(level.level)}
              </span>
              <div className="pf-level-way">
                <Meter
                  label={text.levelMeter}
                  value={level.into}
                  max={level.span}
                  valueText={text.levelProgress(level.into, level.span, level.level + 1)}
                />
                <p className="pf-level-text">
                  {text.levelProgress(level.into, level.span, level.level + 1)}
                </p>
              </div>
            </div>
          )}
        </div>
        <div className="pf-head-side">
          <Button
            icon={<Pencil />}
            collapsible
            onClick={() => {
              setEditing(true)
            }}
          >
            {text.edit}
          </Button>
          {summary === null ? null : (
            <dl className="pf-head-facts">
              <div>
                <dt>{text.totalPoints}</dt>
                <dd>{n(summary.level.points)}</dd>
              </div>
              <div>
                <dt>{text.streak}</dt>
                <dd>
                  <Flame aria-hidden="true" data-on={summary.streak.current > 0 || undefined} />
                  {text.days(summary.streak.current)}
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
          <Panel title={text.numbers.title} className="pf-panel">
            <Numbers totals={summary.totals} longest={summary.streak.longest} />
          </Panel>
          <Panel title={text.grid.title} className="pf-panel">
            <ActivityGrid grid={summary.grid} />
          </Panel>
          <Panel
            title={text.badges.title}
            className="pf-panel"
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
            <Panel title={text.history.title} className="pf-panel pf-history-panel">
              <History
                history={history}
                today={summary.today}
                itemHref={services.itemHref}
                openItem={services.openItem}
              />
            </Panel>
            <Panel title={text.points.title} className="pf-panel pf-points-panel">
              <Points byRule={summary.pointsByRule} version={summary.rulesVersion} />
            </Panel>
          </div>
        </>
      )}

      <EditProfileDialog
        open={editing}
        onOpenChange={setEditing}
        profile={profile}
        announce={services.announce}
      />
    </div>
  )
}
