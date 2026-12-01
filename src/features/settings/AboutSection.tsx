import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

const text = settingsStrings.about

export function AboutSection() {
  return (
    <>
      <SettingRow title={text.versionTitle} text={text.versionText}>
        <p className="settings-figure ui-num">{__APP_VERSION__}</p>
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
