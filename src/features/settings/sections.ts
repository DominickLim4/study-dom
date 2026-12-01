export const SETTINGS_SECTIONS = ['aparencia', 'dados', 'sobre'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]
