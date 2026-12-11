import { ClipboardCheck, ClipboardList } from 'lucide-react'
import { defineModule, go, type AnyModule } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { normalizePath } from '@/vault'
import { openDialog } from './dialog-requests'
import { questionsLabels as text } from './labels'
import { BANK, QUESTIONS_ID, TOPIC_SEGMENT, bankPlace, type QuestionsLocation } from './places'
import { QuestionsProvider } from './provider'

// Questões (the bank of questions by topic) as the app sees it before its screen is loaded: where it
// lives in the address bar, its commands, its place in the navigation, in "Novo" and in the menu
// bar, its guide, and the provider that shows its dialogs from anywhere. The screen comes on demand
// from ./route. This file stays light: it never imports ./index, the screens, the dialogs or their
// texts.

export { QUESTIONS_ID, type QuestionsLocation } from './places'

/** A note of the vault from the decoded segments below '/questions/tema'; null for anything else. */
function topicPath(path: readonly string[]): VaultPath | null {
  if (path.length === 0) return null
  try {
    const joined = normalizePath(path.join('/'))
    return joined !== '' && /\.md$/iu.test(joined) ? joined : null
  } catch {
    return null
  }
}

/**
 * The topic on screen, for the dialogs that write into one: only a file of questions/ (a lesson's
 * questions are written in the lesson).
 */
function ownTopic(here: QuestionsLocation | null): { topic?: VaultPath } {
  const topic = here?.topic ?? null
  return topic?.startsWith('questions/') === true ? { topic } : {}
}

export const questionsModule: AnyModule = defineModule<QuestionsLocation>({
  id: QUESTIONS_ID,
  label: text.name,
  route: {
    location: {
      parse: (path) => {
        if (path[0] !== TOPIC_SEGMENT) return BANK
        const topic = topicPath(path.slice(1))
        return topic === null ? BANK : { topic }
      },
      format: (location) => ({
        path: location.topic === null ? [] : [TOPIC_SEGMENT, ...location.topic.split('/')],
        query: '',
      }),
      // As before it became a module, it keeps out of the palette's recent places.
      recentKey: () => null,
      // The bank, not one topic's page.
      startsTour: (location) => location.topic === null,
    },
    load: () => import('./route').then((loaded) => ({ Screen: loaded.QuestionsRoute })),
    texts: { loading: text.loading, loadFailed: text.loadFailed },
  },
  provider: { Provider: QuestionsProvider },
  nav: { group: 'practice', order: 20, icon: ClipboardCheck },
  menu: () => import('./menu'),
  commands: [
    {
      id: 'nav.questions',
      title: text.goQuestions,
      group: 'navigation',
      area: true,
      keywords: ['questoes', 'questões', 'banco', 'quiz', 'simulado', 'concurso', 'praticar'],
      run: () => {
        go(bankPlace())
      },
    },
    {
      id: 'questions.new',
      title: text.newQuestion,
      area: true,
      keywords: ['questão', 'questao', 'pergunta', 'quiz', 'certo', 'errado', 'nova'],
      run: (context) => {
        openDialog({ kind: 'question', ...ownTopic(context.here()) })
      },
    },
    {
      id: 'questions.newTopic',
      title: text.newQuestionTopic,
      area: true,
      keywords: ['tema', 'questões', 'questoes', 'novo', 'matéria', 'arquivo'],
      run: () => {
        openDialog({ kind: 'topic' })
      },
    },
    {
      id: 'questions.import',
      title: text.importQuestions,
      area: true,
      keywords: ['importar', 'colar', 'questões', 'quiz', 'blocos'],
      run: (context) => {
        openDialog({ kind: 'paste', mode: 'paste', ...ownTopic(context.here()) })
      },
    },
    {
      id: 'questions.generate',
      title: text.generateQuestions,
      area: true,
      keywords: ['ia', 'gerar', 'pedido', 'prompt', 'questões'],
      run: (context) => {
        openDialog({ kind: 'paste', mode: 'generate', ...ownTopic(context.here()) })
      },
    },
  ],
  create: [
    { command: 'questions.new', label: text.newItem, section: 1, order: 20 },
    {
      command: 'questions.newTopic',
      label: text.newTopicItem,
      section: 1,
      order: 30,
      icon: ClipboardList,
    },
  ],
  // Its guide keeps the id 'questions': the guides a device has seen stay seen.
  tour: {
    steps: [
      { ...text.tour.topics, target: 'questions-tree' },
      { ...text.tour.practice, target: 'questions-practice' },
      { ...text.tour.write, target: 'questions-more', optional: true },
      { ...text.tour.answer, target: null },
    ],
  },
  folders: ['questions'],
})
