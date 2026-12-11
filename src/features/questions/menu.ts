import type { ModuleMenu } from '@/kernel'
import { questionsLabels as text } from './labels'
import { BANK, type QuestionsLocation } from './places'

// Questões' menu in the menu bar: the bank. Loaded when the bar is shown, never with ./module.

export const menu: ModuleMenu<QuestionsLocation> = {
  entries: (context) => [context.item('questions', text.bank, BANK)],
}
