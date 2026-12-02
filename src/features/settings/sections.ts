export const SETTINGS_SECTIONS = ['aparencia', 'revisao', 'musica', 'dados', 'sobre'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]
