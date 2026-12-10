import { server } from 'vitest/browser'

// Keys for tests that walk the controls with Tab. WebKit on macOS, as Safari does there, moves Tab
// between text fields only (unless the system's keyboard navigation is on) and Option+Tab through
// every control; everywhere else Tab goes through every control. A click does not focus a button
// there either: a test that wants the keyboard on a button focuses it.
const optionTabs = server.browser === 'webkit' && server.platform === 'darwin'

/** userEvent.keyboard text that moves the focus to the next control. */
export const TAB = optionTabs ? '{Alt>}{Tab}{/Alt}' : '{Tab}'

/** userEvent.keyboard text that moves the focus to the previous control. */
export const SHIFT_TAB = optionTabs ? '{Alt>}{Shift>}{Tab}{/Shift}{/Alt}' : '{Shift>}{Tab}{/Shift}'
