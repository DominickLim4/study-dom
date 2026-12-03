import {
  Award,
  BookOpen,
  Braces,
  CalendarCheck,
  CheckCheck,
  Flame,
  Footprints,
  GalleryVerticalEnd,
  GraduationCap,
  Hourglass,
  Layers,
  Moon,
  Mountain,
  Newspaper,
  NotebookPen,
  Repeat,
  Sunrise,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import type { CSSProperties } from 'react'
import type { BadgeState, BadgeTier } from '@/vault'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui'
import { lastUnlock, longDate, sortBadges, tiersReached } from './model'
import { TIER_NAMES, profileStrings as text } from './strings'

const ICONS: Readonly<Record<string, LucideIcon>> = {
  'primeiros-passos': Footprints,
  sequencia: Flame,
  'dias-de-estudo': CalendarCheck,
  'horas-de-foco': Timer,
  maratona: Hourglass,
  revisoes: Repeat,
  flashcards: GalleryVerticalEnd,
  pacotes: Layers,
  problemas: Braces,
  'problemas-dificeis': Mountain,
  aulas: BookOpen,
  cursos: GraduationCap,
  acertos: CheckCheck,
  'notas-estudadas': NotebookPen,
  blog: Newspaper,
  madrugador: Sunrise,
  coruja: Moon,
}

/** The outline of each tier: a disc, a hexagon, a twelve-point rosette, and a shield for "único". */
const SHAPES: Readonly<Record<BadgeTier, string>> = {
  bronze: 'M28 3a25 25 0 1 1 0 50a25 25 0 1 1 0-50z',
  prata: 'M28 2l22.5 13v26L28 54L5.5 41V15z',
  ouro: rosette(),
  unico: 'M28 2l22 8v17c0 13-9 22-22 27C15 49 6 40 6 27V10z',
}

function rosette(): string {
  const points: string[] = []
  for (let index = 0; index < 24; index++) {
    const angle = (Math.PI * 2 * index) / 24 - Math.PI / 2
    const radius = index % 2 === 0 ? 26 : 22.5
    points.push(
      `${(28 + radius * Math.cos(angle)).toFixed(2)} ${(28 + radius * Math.sin(angle)).toFixed(2)}`,
    )
  }
  return `M${points.join('L')}z`
}

/** The medal: the tier's shape in the tier's hue with the badge's sign; muted while locked. */
export function Medal({ badge, size = 56 }: { badge: BadgeState; size?: number }) {
  const Icon = ICONS[badge.id] ?? Award
  const locked = badge.tier === null
  const shape = badge.tier ?? badge.tiers[0]?.tier ?? 'unico'
  return (
    <span
      className="pf-medal"
      data-tier={locked ? undefined : badge.tier}
      data-locked={locked || undefined}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 56 56" className="pf-medal-shape">
        <path d={SHAPES[shape]} />
      </svg>
      <Icon className="pf-medal-icon" />
    </span>
  )
}

function shortDate(iso: string, year: number): string {
  return longDate(iso.slice(0, 10), year)
}

function BadgeDetail({ badge, year }: { badge: BadgeState; year: number }) {
  return (
    <div className="pf-badge-detail">
      <div className="pf-badge-detail-head">
        <Medal badge={badge} size={44} />
        <div>
          <p className="pf-badge-detail-name">{badge.name}</p>
          <p className="pf-quiet">{badge.description}</p>
        </div>
      </div>
      <ol className="pf-badge-tiers">
        {badge.tiers.map((tier) => (
          <li key={tier.tier} data-done={tier.unlockedAt !== null || undefined}>
            <span className="pf-tier-dot" data-tier={tier.tier} aria-hidden="true" />
            <span>{text.badges.tierLine(tier.tier, tier.threshold, badge.unit)}</span>
            <span className="pf-quiet">
              {tier.unlockedAt !== null
                ? text.badges.tierDone(shortDate(tier.unlockedAt, year))
                : text.badges.tierMissing(
                    Math.max(0, tier.threshold - badge.progress.value),
                    badge.unit,
                  )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/**
 * The showcase: a medal per badge, unlocked ones in their tier's hue with the date, locked ones
 * muted with how far along they are. Newest unlocks first, then the closest to unlocking. A badge
 * opens a small panel with every tier and its threshold. `reveal` lists the badges unlocked since
 * the profile was last opened on this device: they play a short reveal once.
 */
export function Badges({
  badges,
  today,
  reveal,
}: {
  badges: readonly BadgeState[]
  today: string
  reveal: ReadonlySet<string>
}) {
  const year = Number(today.slice(0, 4))
  const sorted = sortBadges(badges)
  return (
    <ul className="pf-badges">
      {sorted.map((badge, index) => {
        const locked = badge.tier === null
        const last = lastUnlock(badge)
        const complete = tiersReached(badge) === badge.tiers.length
        const state = locked
          ? text.badges.progress(badge.progress.value, badge.progress.target, badge.unit)
          : `${badge.tier === 'unico' ? '' : `${capital(TIER_NAMES[badge.tier ?? 'unico'])} · `}${text.badges.unlockedOn(shortDate(last ?? '', year))}`
        const ratio =
          badge.progress.target <= 0 ? 0 : Math.min(1, badge.progress.value / badge.progress.target)
        return (
          <li
            key={badge.id}
            className="pf-badge"
            data-locked={locked || undefined}
            data-reveal={reveal.has(badge.id) || undefined}
            style={{ '--pf-order': index } as CSSProperties}
          >
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="pf-badge-button"
                  aria-label={text.badges.open(
                    badge.name,
                    [
                      text.badges.tierState(badge.tier),
                      state,
                      ...(!locked && !complete
                        ? [
                            text.badges.progress(
                              badge.progress.value,
                              badge.progress.target,
                              badge.unit,
                            ),
                          ]
                        : []),
                    ].join('; '),
                  )}
                >
                  <Medal badge={badge} />
                  <span className="pf-badge-name">{badge.name}</span>
                  <span className="pf-badge-state">{state}</span>
                  {locked || !complete ? (
                    <span className="pf-badge-bar" aria-hidden="true">
                      <span
                        className="pf-badge-bar-fill"
                        style={{ transform: `scaleX(${String(ratio)})` }}
                      />
                    </span>
                  ) : null}
                  {!locked && !complete ? (
                    <span className="pf-badge-next">
                      {text.badges.progress(
                        badge.progress.value,
                        badge.progress.target,
                        badge.unit,
                      )}
                    </span>
                  ) : null}
                  <span className="pf-badge-pips" aria-hidden="true">
                    {badge.tiers.length > 1
                      ? badge.tiers.map((tier) => (
                          <span
                            key={tier.tier}
                            className="pf-tier-dot"
                            data-tier={tier.tier}
                            data-off={tier.unlockedAt === null || undefined}
                          />
                        ))
                      : null}
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent label={badge.name} align="center" className="pf-badge-popover">
                <BadgeDetail badge={badge} year={year} />
              </PopoverContent>
            </Popover>
          </li>
        )
      })}
    </ul>
  )
}

function capital(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
