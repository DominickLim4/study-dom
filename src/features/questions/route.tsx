import { useMemo } from 'react'
import { placeHref, useModuleHost, usePane, type ScreenProps } from '@/kernel'
import { useOpenVault } from '@/session'
import { openDialog } from './dialog-requests'
import type { QuestionsLocation } from './places'
import { bankPlace, topicPlace } from './places'
import { QuestionsScreen } from './QuestionsScreen'
import type { QuestionsServices } from './services'
import { TopicScreen } from './TopicScreen'

// Questões' screen as the shell loads it (on demand, from ./module): the bank, or one topic of it.
// It gives the screens what they need of the app through the module's ports: places and the pane
// (this one or the one beside), the status line, the event log, the device (the practice under way,
// per vault) and the dialogs of the module's provider.

/** The practice under way, per vault, on this device: the key it has had since before. */
const practiceKey = (vaultId: string) => `questions-practice:${vaultId}`

function useQuestionsServices(): QuestionsServices {
  const pane = usePane()
  const host = useModuleHost()
  const vaultId = useOpenVault().info.vaultId
  return useMemo<QuestionsServices>(() => {
    const { announce, local } = host
    const key = practiceKey(vaultId)
    return {
      bankHref: () => placeHref(bankPlace()),
      topicHref: (path) => placeHref(topicPlace(path)),
      openBank: (beside = false) => {
        pane.go(bankPlace(), { beside })
      },
      openTopic: (path, beside = false) => {
        pane.go(topicPlace(path), { beside })
      },
      openFile: (path, beside = false) => {
        pane.go({ name: 'note', path }, { beside })
      },
      openLesson: (course, target, beside = false) => {
        pane.go({ name: 'lesson', course, lesson: target }, { beside })
      },
      recordAnswer: (input) => host.record((log, device) => log.newActivityEvent(input, device)),
      announce: (message, tone = 'positive', action) => {
        announce(message, tone, action === undefined ? undefined : { action })
      },
      practice: {
        load: () => local.get<unknown>(key),
        save: (state) => local.set(key, state),
        clear: () => local.delete(key),
      },
      newQuestion: (topic) => {
        openDialog({ kind: 'question', ...(topic === undefined ? {} : { topic }) })
      },
      newTopic: () => {
        openDialog({ kind: 'topic' })
      },
      importQuestions: (mode, topic) => {
        openDialog({ kind: 'paste', mode, ...(topic === undefined ? {} : { topic }) })
      },
    }
  }, [host, pane, vaultId])
}

/** Questões: the bank, or one topic of it. */
export function QuestionsRoute({ location, headingRef }: ScreenProps<QuestionsLocation>) {
  const services = useQuestionsServices()
  if (location.topic !== null) {
    return (
      <TopicScreen
        key={location.topic}
        path={location.topic}
        headingRef={headingRef}
        services={services}
      />
    )
  }
  return <QuestionsScreen headingRef={headingRef} services={services} />
}
