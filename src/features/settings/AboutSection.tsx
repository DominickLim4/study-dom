import { AppUpdateStatus, type AppUpdateControls } from './AppUpdateStatus'
import { UpdateStatus, type OfflineControls } from './OfflineRows'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

const text = settingsStrings.about

export function AboutSection({
  offline,
  appUpdates = null,
}: {
  offline: OfflineControls
  /** The installed app's updates (on the computer); null where the service worker updates it. */
  appUpdates?: AppUpdateControls | null
}) {
  return (
    <>
      <SettingRow title={text.versionTitle} text={text.versionText}>
        <p className="settings-figure ui-num">{__APP_VERSION__}</p>
        {appUpdates === null ? (
          <UpdateStatus controls={offline} />
        ) : (
          <AppUpdateStatus controls={appUpdates} />
        )}
      </SettingRow>
      <SettingRow title={text.privacyTitle} text={text.privacyText}>
        <ul className="settings-list">
          {text.privacy.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </SettingRow>
    </>
  )
}
