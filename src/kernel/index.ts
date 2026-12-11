// The kernel: what the shell and the modules share without knowing each other. The command
// registry, the module contract and the module registry, and the ports the shell implements
// (places and navigation; the status line, the event log, the offline notice and the pane).
export {
  getCommands,
  isAvailable,
  noteRanFromKeyboard,
  ranFromKeyboardWithin,
  registerCommands,
  runCommand,
  subscribeCommands,
  useCommands,
  type Command,
} from './commands'
export {
  defineModule,
  moduleSlug,
  NAV_GROUP_IDS,
  SETTINGS_SECTION_IDS,
  type AnyModule,
  type CommandContext,
  type CommandSpec,
  type CreateEntry,
  type ModuleDefinition,
  type ModuleIcon,
  type ModuleLocation,
  type ModuleMenu,
  type ModuleMenuContext,
  type ModuleRoute,
  type NavGroupId,
  type ScreenProps,
  type SettingsRowSpec,
  type SettingsSectionId,
  type TourStep,
} from './module'
export {
  createModuleRegistry,
  getModules,
  installModules,
  loadModuleMenu,
  loadModuleRoute,
  loadSettingsRow,
  subscribeModules,
  useModules,
  type ModuleCommand,
  type ModuleRegistry,
  type ModuleSettingsRow,
  type ReservedNames,
} from './registry'
export {
  focusedPlace,
  go,
  installNavigation,
  placeHref,
  type Navigation,
  type Place,
} from './places'
export {
  ModuleHostProvider,
  ModulePaneProvider,
  useModuleHost,
  usePane,
  type Announce,
  type AnnouncementExtras,
  type AnnouncementTone,
  type EventLogApi,
  type ModuleHost,
  type ModulePane,
} from './host'
