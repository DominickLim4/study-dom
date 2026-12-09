import { Check } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { useId, useRef, type ReactNode } from 'react'
import { THEMES, themesOf, type ColorScheme, type ThemeFamily, type ThemeInfo } from '@/ui'
import { NoteFacesSetting, type NoteFacesControls } from './NoteFacesSetting'
import { SettingRow } from './SettingRow'
import { settingsStrings } from './strings'

/**
 * A theme as the app names it: a built-in theme's id, or a created theme's key ('custom-…');
 * 'system' follows the operating system.
 */
export type ThemeChoice = string

/** How the app's areas are reached on this device. */
export type NavigationChoice = 'sidebar' | 'menubar'

/** The theme setting as the app stores it: the choice, and the light and dark pair. */
export interface ThemeSettingValue {
  choice: ThemeChoice
  light: ThemeChoice
  dark: ThemeChoice
}

/** A created theme, as the picker lists it (its colours are on the page under its key). */
export interface CustomThemeOption {
  key: string
  name: string
  scheme: ColorScheme
}

export interface AppearanceControls {
  setting: ThemeSettingValue
  /** The theme on screen now. */
  shown: ThemeChoice
  /** What the operating system prefers right now. */
  systemDark: boolean
  /**
   * Picks a theme (which also becomes the light or dark half of the pair) or 'system'. `pointer`:
   * picked with the pointer, so the change may fade in; from the keyboard it is immediate.
   */
  onChoose: (choice: ThemeChoice, pointer: boolean) => void
  onChange: (setting: ThemeSettingValue) => void
  /** The themes created in the vault, listed with the built-in ones. */
  custom: readonly CustomThemeOption[]
  /** Creating, editing, duplicating and removing themes: loaded apart, from the app. */
  creator?: ReactNode
  /** The default faces of notes on this device. */
  faces: NoteFacesControls
  /** Sidebar or menu bar, on this device. */
  navigation: { value: NavigationChoice; onChange: (choice: NavigationChoice) => void }
  /** The areas' order, groups and which show (kept in the vault): from the app. */
  areas?: ReactNode
}

const text = settingsStrings.appearance
/** The hues each sample shows in a row: the theme's whole colour set, not just its accent. */
const HUES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const

/** A small window drawn with the theme's own tokens: frame, sheet, text, accent and a button. */
export function Sample({ theme }: { theme: ThemeChoice }) {
  return (
    <span className="theme-sample" data-theme={theme} aria-hidden="true">
      <span className="theme-sample-frame">
        <span className="theme-sample-nav" />
        <span className="theme-sample-nav" data-active="" />
        <span className="theme-sample-nav" />
      </span>
      <span className="theme-sample-sheet">
        <span className="theme-sample-greeting">{text.sampleGreeting(new Date())}</span>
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

const FAMILY_ORDER: { scheme: ColorScheme; family: ThemeFamily }[] = [
  { scheme: 'light', family: 'classic' },
  { scheme: 'dark', family: 'classic' },
]

/** The themes one half of the system's pair may be: of its scheme, built-in and created. */
function PairSelect({
  scheme,
  value,
  custom,
  onChange,
}: {
  scheme: ColorScheme
  value: ThemeChoice
  custom: readonly CustomThemeOption[]
  onChange: (value: ThemeChoice) => void
}) {
  const id = useId()
  const mine = custom.filter((theme) => theme.scheme === scheme)
  return (
    <div className="ui-field theme-pair-row">
      <label className="theme-pair-label" htmlFor={id}>
        {scheme === 'light' ? text.pairLight : text.pairDark}
      </label>
      <select
        id={id}
        className="ui-input theme-pair-select"
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      >
        <optgroup label={text.groups.classic}>
          {themesOf(scheme, 'classic').map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.name}
            </option>
          ))}
        </optgroup>
        <optgroup label={text.groups.cozy}>
          {themesOf(scheme, 'cozy').map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.name}
            </option>
          ))}
        </optgroup>
        {mine.length === 0 ? null : (
          <optgroup label={text.groups.mine}>
            {mine.map((theme) => (
              <option key={theme.key} value={theme.key}>
                {theme.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  )
}

function ThemeGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="theme-picker-group" role="presentation">
      <p className="theme-picker-label" aria-hidden="true">
        {label}
      </p>
      {children}
    </div>
  )
}

function builtInOption(theme: ThemeInfo) {
  return (
    <ThemeOption key={theme.id} value={theme.id} name={theme.name} description={theme.description}>
      <Sample theme={theme.id} />
    </ThemeOption>
  )
}

export function AppearanceSection({ controls }: { controls: AppearanceControls }) {
  const { setting, custom } = controls
  // Picked with the pointer (the change fades in) or with the keyboard (it is immediate).
  const pointer = useRef(false)
  const known = (value: string) =>
    value === 'system' ||
    THEMES.some((theme) => theme.id === value) ||
    custom.some((theme) => theme.key === value)
  const shownName =
    THEMES.find((theme) => theme.id === controls.shown)?.name ??
    custom.find((theme) => theme.key === controls.shown)?.name ??
    ''
  const cozy = [...themesOf('light', 'cozy'), ...themesOf('dark', 'cozy')]
  return (
    <>
      <SettingRow title={text.themeTitle} text={text.themeText}>
        <RadioGroup.Root
          className="theme-picker"
          aria-label={text.themeLabel}
          value={setting.choice}
          onPointerDown={() => {
            pointer.current = true
          }}
          onKeyDown={() => {
            pointer.current = false
          }}
          onValueChange={(next) => {
            if (known(next)) controls.onChoose(next, pointer.current)
          }}
        >
          <ThemeOption value="system" name={text.system} description={text.systemDescription}>
            <span className="theme-sample-pair">
              <Sample theme={setting.light} />
              <Sample theme={setting.dark} />
            </span>
          </ThemeOption>
          {FAMILY_ORDER.map(({ scheme, family }) => (
            <ThemeGroup
              key={`${scheme}-${family}`}
              label={scheme === 'light' ? text.lightGroup : text.darkGroup}
            >
              {themesOf(scheme, family).map(builtInOption)}
            </ThemeGroup>
          ))}
          <ThemeGroup label={text.groups.cozy}>{cozy.map(builtInOption)}</ThemeGroup>
          {custom.length === 0 ? null : (
            <ThemeGroup label={text.groups.mine}>
              {custom.map((theme) => (
                <ThemeOption
                  key={theme.key}
                  value={theme.key}
                  name={theme.name}
                  description={text.customDescription(theme.scheme)}
                >
                  <Sample theme={theme.key} />
                </ThemeOption>
              ))}
            </ThemeGroup>
          )}
        </RadioGroup.Root>
        {setting.choice === 'system' ? (
          <p className="settings-muted">{text.systemNow(controls.systemDark, shownName)}</p>
        ) : null}
      </SettingRow>
      {controls.creator === undefined ? null : (
        <SettingRow title={text.creator.rowTitle} text={text.creator.rowText}>
          {controls.creator}
        </SettingRow>
      )}
      <SettingRow title={text.pairTitle} text={text.pairText}>
        <div className="theme-pair">
          {(['light', 'dark'] as const).map((scheme) => (
            <PairSelect
              key={scheme}
              scheme={scheme}
              value={setting[scheme]}
              custom={custom}
              onChange={(value) => {
                controls.onChange({ ...setting, [scheme]: value })
              }}
            />
          ))}
        </div>
      </SettingRow>
      <SettingRow title={text.navigation.rowTitle} text={text.navigation.rowText}>
        <NavigationPicker controls={controls.navigation} />
      </SettingRow>
      {controls.areas === undefined ? null : (
        <SettingRow title={text.areas.rowTitle} text={text.areas.rowText}>
          {controls.areas}
        </SettingRow>
      )}
      <SettingRow title={text.faces.rowTitle} text={text.faces.rowText}>
        <NoteFacesSetting controls={controls.faces} />
      </SettingRow>
    </>
  )
}
