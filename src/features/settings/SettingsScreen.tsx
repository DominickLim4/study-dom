import { Fragment, type ReactNode, type Ref } from 'react'
import { SETTINGS_SECTIONS, type SettingsSection } from './sections'
import { AboutSection } from './AboutSection'
import { AppearanceSection, type AppearanceControls } from './AppearanceSection'
import { DataSection } from './DataSection'
import type { AppUpdateControls } from './AppUpdateStatus'
import { NO_OFFLINE, type OfflineControls } from './OfflineRows'
import { ReviewSection } from './ReviewSection'
import { orderedRows, type OrderedRow, type SettingsExtraRow } from './rows'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'
import './settings.css'

export interface SettingsScreenProps {
  section: SettingsSection
  sectionHref: (section: SettingsSection) => string
  appearance: AppearanceControls
  /** Offline use and updates; without it the settings say they are unavailable. */
  offline?: OfflineControls
  /** Sobre: the installed app's updates (on the computer); without them, the web's. */
  appUpdates?: AppUpdateControls | null
  /**
   * Acessibilidade: the attention mode's settings, from the attention feature, and Leitura e
   * visão's choices on this device.
   */
  accessibility?: { attention: ReactNode; reading?: ReactNode; guides?: ReactNode }
  /** Revisão: the device's choices for studying, from the courses feature ("Antes de ler"). */
  study?: { pretest: ReactNode }
  /** Música: the player's switch, the linked accounts and the saved list, from the music feature. */
  music?: { player: ReactNode; accounts?: ReactNode; library: ReactNode }
  /** The screen's h1, so the shell can move focus to it after navigating. */
  headingRef?: Ref<HTMLHeadingElement>
  /** Dados: the address of Saúde dos dados (the vault's housekeeping screen). */
  healthHref?: string
  /**
   * Rows from outside this feature (the modules'), each placed by its order among the section's
   * own rows (at 10, 20, 30…); in Aparência, Dados and Sobre, after the section's own part.
   */
  extraRows?: readonly SettingsExtraRow[]
}

const NO_EXTRA_ROWS: readonly SettingsExtraRow[] = []

/** One view per area, each with its own name as the h1; the tabs are links to the other areas. */
export function SettingsScreen({
  section,
  sectionHref,
  appearance,
  offline = NO_OFFLINE,
  appUpdates = null,
  music,
  accessibility,
  study,
  headingRef,
  healthHref,
  extraRows = NO_EXTRA_ROWS,
}: SettingsScreenProps) {
  const extra: OrderedRow[] = extraRows
    .filter((row) => row.section === section)
    .map((row) => ({
      key: row.key,
      order: row.order,
      node: (
        <SettingRow title={row.title} text={row.text}>
          {row.content}
        </SettingRow>
      ),
    }))

  /** The section's own rows, at 10, 20, 30…; absent pieces leave their row out. */
  const own: OrderedRow[] = []
  /** Sections drawn by one component of their own, before any extra row. */
  let whole: ReactNode = null
  switch (section) {
    case 'aparencia':
      whole = <AppearanceSection controls={appearance} />
      break
    case 'acessibilidade':
      if (accessibility === undefined) break
      own.push({
        key: 'attention',
        order: 10,
        node: (
          <SettingRow
            title={settingsStrings.accessibility.attentionTitle}
            text={settingsStrings.accessibility.attentionText}
          >
            {accessibility.attention}
          </SettingRow>
        ),
      })
      if (accessibility.reading !== undefined) {
        own.push({
          key: 'reading',
          order: 20,
          node: (
            <SettingRow
              title={settingsStrings.accessibility.readingTitle}
              text={settingsStrings.accessibility.readingText}
            >
              {accessibility.reading}
            </SettingRow>
          ),
        })
      }
      if (accessibility.guides !== undefined) {
        own.push({
          key: 'guides',
          order: 30,
          node: (
            <SettingRow
              title={settingsStrings.accessibility.guidesTitle}
              text={settingsStrings.accessibility.guidesText}
            >
              {accessibility.guides}
            </SettingRow>
          ),
        })
      }
      break
    case 'revisao':
      own.push({ key: 'review', order: 10, node: <ReviewSection /> })
      if (study !== undefined) {
        own.push({
          key: 'pretest',
          order: 20,
          node: (
            <SettingRow title={settingsStrings.lessons.title} text={settingsStrings.lessons.text}>
              {study.pretest}
            </SettingRow>
          ),
        })
      }
      break
    case 'musica':
      if (music === undefined) break
      own.push(
        {
          key: 'player',
          order: 10,
          node: (
            <SettingRow
              title={settingsStrings.music.playerTitle}
              text={settingsStrings.music.playerText}
            >
              {music.player}
            </SettingRow>
          ),
        },
        {
          key: 'library',
          order: 20,
          node: (
            <SettingRow
              title={settingsStrings.music.libraryTitle}
              text={settingsStrings.music.libraryText}
            >
              {music.library}
            </SettingRow>
          ),
        },
      )
      if (music.accounts !== undefined) {
        own.push({
          key: 'accounts',
          order: 30,
          node: (
            <SettingRow
              title={settingsStrings.music.accountsTitle}
              text={settingsStrings.music.accountsText}
            >
              {music.accounts}
            </SettingRow>
          ),
        })
      }
      break
    case 'dados':
      whole = (
        <DataSection offline={offline} {...(healthHref === undefined ? {} : { healthHref })} />
      )
      break
    case 'sobre':
      whole = <AboutSection offline={offline} appUpdates={appUpdates} />
      break
  }

  return (
    <div className="settings">
      <nav
        className="settings-tabs"
        aria-label={settingsStrings.sectionsLabel}
        data-tour="settings-tabs"
      >
        {SETTINGS_SECTIONS.map((candidate) => (
          <a
            key={candidate}
            href={sectionHref(candidate)}
            className="settings-tab"
            data-tour={`settings-tab-${candidate}`}
            aria-current={candidate === section ? 'page' : undefined}
          >
            {settingsStrings.sections[candidate]}
          </a>
        ))}
      </nav>
      <header className="settings-title-row">
        <h1 ref={headingRef} tabIndex={-1} className="settings-title">
          {settingsStrings.sections[section]}
        </h1>
        <p className="settings-lead">{settingsStrings.leads[section]}</p>
      </header>
      {whole}
      {orderedRows(own, extra).map((row) => (
        <Fragment key={row.key}>{row.node}</Fragment>
      ))}
    </div>
  )
}
