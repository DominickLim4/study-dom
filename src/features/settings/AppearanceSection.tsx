import { Monitor, Moon, Sun } from 'lucide-react'
import { SegmentedControl, type SegmentedOption } from '@/ui'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

export type ThemeChoice = 'system' | 'light' | 'dark'

export interface AppearanceControls {
  preference: ThemeChoice
  /** What the operating system prefers right now. */
  systemDark: boolean
  onChange: (preference: ThemeChoice) => void
}

const text = settingsStrings.appearance

const options: readonly SegmentedOption<ThemeChoice>[] = [
  { value: 'system', label: text.system, icon: <Monitor aria-hidden="true" /> },
  { value: 'light', label: text.light, icon: <Sun aria-hidden="true" /> },
  { value: 'dark', label: text.dark, icon: <Moon aria-hidden="true" /> },
]

export function AppearanceSection({ controls }: { controls: AppearanceControls }) {
  return (
    <SettingRow title={text.themeTitle} text={text.themeText}>
      <SegmentedControl
        label={text.themeLabel}
        value={controls.preference}
        options={options}
        onValueChange={controls.onChange}
      />
      {controls.preference === 'system' ? (
        <p className="settings-muted">{text.systemNow(controls.systemDark)}</p>
      ) : null}
    </SettingRow>
  )
}
