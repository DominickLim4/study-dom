// The focus timer: its controller over the vault's session model, and the top bar's control.
// Loaded after the first screen: the session model reaches the event schemas (and the problems
// module behind them), which stay out of the first load.
export {
  FOCUS_DEFAULT_MIN,
  FOCUS_PRESETS_MIN,
  clampMinutes,
  clockText,
  createFocusController,
  suggestedBreakMinutes,
  type FocusController,
  type FocusControllerOptions,
  type FocusNotice,
  type FocusState,
} from './controller'
export { FocusTimer, noticeText, type FocusTimerProps, type FocusTopic } from './FocusTimer'
export { focusStrings } from './strings'
