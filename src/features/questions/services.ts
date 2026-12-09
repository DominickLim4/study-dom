import type { VaultPath } from '@/platform/types'
import type { ActivityInput, RecordResult } from '@/vault'

/** What Questões needs from the app; navigation stays in the pane the screens are shown in. */
export interface QuestionsServices {
  bankHref: () => string
  topicHref: (path: VaultPath) => string
  /** `beside`: in the pane beside this one. */
  openBank: (beside?: boolean) => void
  openTopic: (path: VaultPath, beside?: boolean) => void
  /** Opens a topic's file, or a lesson's, in the notes editor. */
  openFile: (path: VaultPath, beside?: boolean) => void
  /** Opens a lesson in its course. */
  openLesson: (course: VaultPath, target: string, beside?: boolean) => void
  /** Records one answer as an `activity` event, through the device's outbox. */
  recordAnswer: (input: ActivityInput) => Promise<RecordResult>
  announce: (
    message: string,
    tone?: 'positive' | 'negative',
    action?: { label: string; run: () => void },
  ) => void
  /** The practice under way on this device for this vault: kept so leaving resumes it. */
  practice: {
    load: () => Promise<unknown>
    save: (state: unknown) => Promise<void>
    clear: () => Promise<void>
  }
  /** The app's dialogs, so the "Novo" menu and the palette open the same ones. */
  newQuestion: (topic?: VaultPath) => void
  newTopic: () => void
  importQuestions: (mode: 'paste' | 'generate', topic?: VaultPath) => void
}
