// The attention mode: its settings, the strip at the top of the work area (time bar and next step),
// the banner on coming back and the gentle reminder. Loaded apart from the first page, once the
// mode's button is shown or Configurações › Acessibilidade opens. Its preferences (prefs.ts) are
// read before the first render and imported on their own.
export { AttentionSettings, type AttentionSettingsProps } from './AttentionSettings'
export { AttentionStrip, findTask, taskChoices, type AttentionStripProps } from './AttentionStrip'
export {
  GentleNudge,
  NextStepRow,
  ResumeBanner,
  TimeBar,
  TimeWords,
  timeBarView,
  type FocusClock,
  type NextStepRowProps,
  type OpenSince,
  type ResumeBannerProps,
  type TaskChoices,
  type TaskOption,
} from './AttentionWork'
export {
  adoptBacklinks,
  enterLean,
  leaveLean,
  parseLeanMemory,
  type LeanLayout,
  type LeanMemory,
} from './lean'
export { makeStep, parseStep, stepKey, type Step, type StepSource } from './steps'
export { usePresence, type PresenceOptions } from './use-presence'
export { attentionStrings } from './strings'
