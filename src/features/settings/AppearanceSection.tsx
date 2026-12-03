import { Check } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { useId, type ReactNode } from 'react'
import {
  SegmentedControl,
  THEMES,
  themeInfo,
  themesOf,
  type ColorScheme,
  type SegmentedOption,
  type ThemeId,
  type ThemeInfo,
} from '@/ui'
import { NoteFacesSetting, type NoteFacesControls } from './NoteFacesSetting'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

export type ThemeChoice = 'system' | ThemeId

/** How the app's areas are reached on this device. */
export type NavigationChoice = 'sidebar' | 'menubar'

/** The theme setting as the app stores it: the choice, and the light and dark pair. */
export interface ThemeSettingValue {
  choice: ThemeChoice
  light: ThemeId
  dark: ThemeId
}

export interface AppearanceControls {
  setting: ThemeSettingValue
  /** The theme on screen now. */
  shown: ThemeId
  /** What the operating system prefers right now. */
  systemDark: boolean
  /** Picks a theme (which also becomes the light or dark half of the pair) or 'system'. */
  onChoose: (choice: ThemeChoice) => void
  onChange: (setting: ThemeSettingValue) => void
  /** The default faces of notes on this device. */
  faces: NoteFacesControls
  /** Sidebar or menu bar, on this device. */
  navigation: { value: NavigationChoice; onChange: (choice: NavigationChoice) => void }
}

const text = settingsStrings.appearance
/** The hues each sample shows in a row: the theme's whole colour set, not just its accent. */
const HUES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const

/** A small window drawn with the theme's own tokens: frame, sheet, text, accent and a button. */
function Sample({ theme }: { theme: ThemeId }) {
  return (
    <span className="theme-sample" data-theme={theme} aria-hidden="true">
      <span className="theme-sample-frame">
        <span className="theme-sample-nav" />
        <span className="theme-sample-nav" data-active="" />
        <span className="theme-sample-nav" />
      </span>
      <span className="theme-sample-sheet">
        <span className="theme-sample-greeting">{text.sampleGreeting}</span>
        <span className="theme-sample-line">{text.sampleLine}</span>
        <span className="theme-sample-marks">
          {[3, 6, 4, 8, 5].map((height, index) => (
            <span key={index} style={{ height: `${String(height * 2)}px` }} />
          ))}
        </span>
        <span className="theme-sample-foot">
          <span className="theme-sample-button">{text.sampleButton}</span>
          <span className="theme-sample-hues">
            {HUES.map((hue) => (
              <span key={hue} style={{ background: `var(--${hue})` }} />
            ))}
          </span>
        </span>
      </span>
    </span>
  )
}

function ThemeOption({
  value,
  name,
  description,
  children,
}: {
  value: string
  name: string
  description: string
  children: ReactNode
}) {
  const nameId = useId()
  const descriptionId = useId()
  return (
    <RadioGroup.Item
      value={value}
      className="theme-option"
      aria-labelledby={nameId}
      aria-describedby={descriptionId}
    >
      {children}
      <span className="theme-option-text">
        <span className="theme-option-name" id={nameId}>
          {name}
        </span>
        <span className="theme-option-description" id={descriptionId}>
          {description}
        </span>
      </span>
      <RadioGroup.Indicator className="theme-option-check">
        <Check aria-hidden="true" />
      </RadioGroup.Indicator>
    </RadioGroup.Item>
  )
}

/** A sketch of each way of moving around: the frame, the sheet, and where the areas sit. */
function NavigationSketch({ choice }: { choice: NavigationChoice }) {
  return (
    <span className="nav-sketch" data-choice={choice} aria-hidden="true">
      <span className="nav-sketch-bar">
        <span />
        <span data-active="" />
        <span />
        <span />
      </span>
      <span className="nav-sketch-sheet" />
    </span>
  )
}

function NavigationPicker({ controls }: { controls: AppearanceControls['navigation'] }) {
  const options: { value: NavigationChoice; name: string; description: string }[] = [
    {
      value: 'sidebar',
      name: text.navigation.sidebar,
      description: text.navigation.sidebarDescription,
    },
    {
      value: 'menubar',
      name: text.navigation.menubar,
      description: text.navigation.menubarDescription,
    },
  ]
  return (
    <RadioGroup.Root
      className="theme-picker nav-picker"
      aria-label={text.navigation.label}
      value={controls.value}
      onValueChange={(next) => {
        const choice = options.find((option) => option.value === next)?.value
        if (choice !== undefined) controls.onChange(choice)
      }}
    >
      {options.map((option) => (
        <ThemeOption
          key={option.value}
          value={option.value}
          name={option.name}
          description={option.description}
        >
          <NavigationSketch choice={option.value} />
        </ThemeOption>
      ))}
    </RadioGroup.Root>
  )
}

function pairOptions(scheme: ColorScheme): SegmentedOption<ThemeId>[] {
  return themesOf(scheme).map((theme: ThemeInfo) => ({
    value: theme.id,
    label: theme.name,
    icon: <span className="theme-swatch" data-theme={theme.id} aria-hidden="true" />,
  }))
}

export function AppearanceSection({ controls }: { controls: AppearanceControls }) {
  const { setting } = controls
  const groupLabel = (scheme: ColorScheme) =>
    scheme === 'light' ? text.lightGroup : text.darkGroup
  return (
    <>
      <SettingRow title={text.themeTitle} text={text.themeText}>
        <RadioGroup.Root
          className="theme-picker"
          aria-label={text.themeLabel}
          value={setting.choice}
          onValueChange={(next) => {
            const choice = next === 'system' ? 'system' : THEMES.find((t) => t.id === next)?.id
            if (choice !== undefined) controls.onChoose(choice)
          }}
        >
          <ThemeOption value="system" name={text.system} description={text.systemDescription}>
            <span className="theme-sample-pair">
              <Sample theme={setting.light} />
              <Sample theme={setting.dark} />
            </span>
          </ThemeOption>
          {(['light', 'dark'] as const).map((scheme) => (
            <div key={scheme} className="theme-picker-group" role="presentation">
              <p className="theme-picker-label" aria-hidden="true">
                {groupLabel(scheme)}
              </p>
              {themesOf(scheme).map((theme) => (
                <ThemeOption
                  key={theme.id}
                  value={theme.id}
                  name={theme.name}
                  description={theme.description}
                >
                  <Sample theme={theme.id} />
                </ThemeOption>
              ))}
            </div>
          ))}
        </RadioGroup.Root>
        {setting.choice === 'system' ? (
          <p className="settings-muted">
            {text.systemNow(controls.systemDark, themeInfo(controls.shown).name)}
          </p>
        ) : null}
      </SettingRow>
      <SettingRow title={text.pairTitle} text={text.pairText}>
        <div className="theme-pair">
          <div className="theme-pair-row">
            <p className="theme-pair-label">{text.pairLight}</p>
            <SegmentedControl
              label={text.pairLight}
              value={setting.light}
              options={pairOptions('light')}
              onValueChange={(light) => {
                controls.onChange({ ...setting, light })
              }}
            />
          </div>
          <div className="theme-pair-row">
            <p className="theme-pair-label">{text.pairDark}</p>
            <SegmentedControl
              label={text.pairDark}
              value={setting.dark}
              options={pairOptions('dark')}
              onValueChange={(dark) => {
                controls.onChange({ ...setting, dark })
              }}
            />
          </div>
        </div>
      </SettingRow>
      <SettingRow title={text.navigation.rowTitle} text={text.navigation.rowText}>
        <NavigationPicker controls={controls.navigation} />
      </SettingRow>
      <SettingRow title={text.faces.rowTitle} text={text.faces.rowText}>
        <NoteFacesSetting controls={controls.faces} />
      </SettingRow>
    </>
  )
}
