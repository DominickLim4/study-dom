import { UpdateStatus, type OfflineControls } from './OfflineRows'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

const text = settingsStrings.about

export function AboutSection({ offline }: { offline: OfflineControls }) {
  return (
    <>
      <SettingRow title={text.versionTitle} text={text.versionText}>
        <p className="settings-figure ui-num">{__APP_VERSION__}</p>
        <UpdateStatus controls={offline} />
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
