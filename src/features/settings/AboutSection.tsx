import { useSession } from '@/session'
import { offlineSettingsStrings } from './offline-strings'
import { UpdateStatus, type OfflineControls } from './OfflineRows'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

const text = settingsStrings.about

export function AboutSection({ offline }: { offline: OfflineControls }) {
  // The computer's app has no service worker: a new version comes as a new installer.
  const onComputer = useSession().vaultFolders() !== null
  return (
    <>
      <SettingRow title={text.versionTitle} text={text.versionText}>
        <p className="settings-figure ui-num">{__APP_VERSION__}</p>
        {onComputer ? (
          <p className="settings-muted">{offlineSettingsStrings.update.computer}</p>
        ) : (
          <UpdateStatus controls={offline} />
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
