import type { ReactNode, Ref } from 'react'
import { SETTINGS_SECTIONS, type SettingsSection } from './sections'
import { AboutSection } from './AboutSection'
import { AppearanceSection, type AppearanceControls } from './AppearanceSection'
import { DataSection } from './DataSection'
import type { AppUpdateControls } from './AppUpdateStatus'
import { NO_OFFLINE, type OfflineControls } from './OfflineRows'
import { ReviewSection } from './ReviewSection'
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
}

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
}: SettingsScreenProps) {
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
      {section === 'aparencia' ? <AppearanceSection controls={appearance} /> : null}
      {section === 'acessibilidade' && accessibility !== undefined ? (
        <>
          <SettingRow
            title={settingsStrings.accessibility.attentionTitle}
            text={settingsStrings.accessibility.attentionText}
          >
            {accessibility.attention}
          </SettingRow>
          {accessibility.reading === undefined ? null : (
            <SettingRow
              title={settingsStrings.accessibility.readingTitle}
              text={settingsStrings.accessibility.readingText}
            >
              {accessibility.reading}
            </SettingRow>
          )}
          {accessibility.guides === undefined ? null : (
            <SettingRow
              title={settingsStrings.accessibility.guidesTitle}
              text={settingsStrings.accessibility.guidesText}
            >
              {accessibility.guides}
            </SettingRow>
          )}
        </>
      ) : null}
      {section === 'revisao' ? (
        <>
          <ReviewSection />
          {study === undefined ? null : (
            <SettingRow title={settingsStrings.lessons.title} text={settingsStrings.lessons.text}>
              {study.pretest}
            </SettingRow>
          )}
        </>
      ) : null}
      {section === 'musica' && music !== undefined ? (
        <>
          <SettingRow
            title={settingsStrings.music.playerTitle}
            text={settingsStrings.music.playerText}
          >
            {music.player}
          </SettingRow>
          <SettingRow
            title={settingsStrings.music.libraryTitle}
            text={settingsStrings.music.libraryText}
          >
            {music.library}
          </SettingRow>
          {music.accounts === undefined ? null : (
            <SettingRow
              title={settingsStrings.music.accountsTitle}
              text={settingsStrings.music.accountsText}
            >
              {music.accounts}
            </SettingRow>
          )}
        </>
      ) : null}
      {section === 'dados' ? (
        <DataSection offline={offline} {...(healthHref === undefined ? {} : { healthHref })} />
      ) : null}
      {section === 'sobre' ? <AboutSection offline={offline} appUpdates={appUpdates} /> : null}
    </div>
  )
}
