import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import type { QuestionsServices } from '@/features/questions'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, Spinner } from '@/ui'
import { registerCommands } from './commands/registry'
import { useEventsHost } from './events-host'
import { OfflineHint } from './offline/OfflineContext'
import { usePaneActions } from './panes/pane-actions'
import { usePaneScope, usePanes } from './panes/panes-host'
import { navigate, routeHref, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Questões for the whole app: the feature loads on first use; its dialogs (Nova questão, Novo
// tema, Importar questões…, Gerar com IA) are the app's, so the "Novo" menu and the palette open
// them from anywhere. The practice under way is kept on the device, per vault.

export type QuestionsModule = typeof import('@/features/questions')

let modulePromise: Promise<QuestionsModule> | null = null

export function loadQuestionsModule(): Promise<QuestionsModule> {
  modulePromise ??= import('@/features/questions').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

type Dialog =
  | { kind: 'question'; topic?: VaultPath }
  | { kind: 'topic' }
  | { kind: 'paste'; mode: 'paste' | 'generate'; topic?: VaultPath }

interface QuestionsHost {
  ensure: () => Promise<QuestionsModule>
  loaded: QuestionsModule | null
  local: LocalStore
  open: (dialog: Dialog) => void
}

const QuestionsHostContext = createContext<QuestionsHost | null>(null)

/** The practice under way, per vault, on this device. */
const practiceKey = (vaultId: string) => `questions-practice:${vaultId}`

export function QuestionsHostProvider({
  local,
  children,
}: {
  local: LocalStore
  children: ReactNode
}) {
  const announce = useAnnounce()
  const vault = useOpenVault()
  const [loaded, setLoaded] = useState<QuestionsModule | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)

  const ensure = useCallback(() => {
    const promise = loadQuestionsModule()
    promise.then(setLoaded, () => undefined)
    return promise
  }, [])

  const open = useCallback(
    (next: Dialog) => {
      ensure().then(
        () => {
          setDialog(next)
        },
        () => {
          announce(strings.questions.loadFailed, 'negative')
        },
      )
    },
    [announce, ensure],
  )

  const host = useMemo<QuestionsHost>(
    () => ({ ensure, loaded, local, open }),
    [ensure, loaded, local, open],
  )

  const close = () => {
    setDialog(null)
  }
  const done = (path: VaultPath, message: string) => {
    announce(message, 'positive', {
      action: {
        label: strings.questions.openTopic,
        run: () => {
          navigate({ name: 'questions', topic: path })
        },
      },
    })
  }

  return (
    <QuestionsHostContext value={host}>
      {children}
      {loaded === null ? null : (
        <>
          <loaded.QuestionDialog
            key={`question-${vault.info.vaultId}`}
            mode={
              dialog?.kind === 'question'
                ? { kind: 'new', ...(dialog.topic === undefined ? {} : { topic: dialog.topic }) }
                : null
            }
            onClose={close}
            onSaved={done}
          />
          <loaded.TopicDialog
            key={`topic-${vault.info.vaultId}`}
            open={dialog?.kind === 'topic'}
            onClose={close}
            onCreated={(path, message) => {
              announce(message, 'positive')
              navigate({ name: 'questions', topic: path })
            }}
          />
          <loaded.PasteDialog
            key={`paste-${vault.info.vaultId}`}
            request={
              dialog?.kind === 'paste'
                ? {
                    mode: dialog.mode,
                    ...(dialog.topic === undefined ? {} : { topic: dialog.topic }),
                  }
                : null
            }
            onClose={close}
            onWritten={done}
          />
        </>
      )}
    </QuestionsHostContext>
  )
}

export function useQuestionsHost(): QuestionsHost {
  const host = useContext(QuestionsHostContext)
  if (host === null) throw new Error('useQuestionsHost needs a QuestionsHostProvider above it')
  return host
}

/** The own topic a route shows, for "Nova questão" from it; undefined elsewhere. */
function topicOf(route: Route | undefined): VaultPath | undefined {
  if (route?.name !== 'questions' || route.topic === undefined) return undefined
  return route.topic.startsWith('questions/') ? route.topic : undefined
}

/** The palette's commands of Questões; in the shell. */
export function useQuestionsCommands(): void {
  const { open } = useQuestionsHost()
  const panes = usePanes()
  useEffect(() => {
    const focused = () => {
      const layout = panes.store.getSnapshot()
      return layout.panes.find((pane) => pane.id === layout.focused)?.route
    }
    const group = strings.commands.groups.questions
    return registerCommands([
      {
        id: 'nav.questions',
        title: strings.commands.goQuestions,
        group: strings.commands.groups.navigation,
        keywords: ['questoes', 'questões', 'banco', 'quiz', 'simulado', 'concurso', 'praticar'],
        run: () => {
          navigate({ name: 'questions' })
        },
      },
      {
        id: 'questions.new',
        title: strings.commands.newQuestion,
        group,
        keywords: ['questão', 'questao', 'pergunta', 'quiz', 'certo', 'errado', 'nova'],
        run: () => {
          const topic = topicOf(focused())
          open({ kind: 'question', ...(topic === undefined ? {} : { topic }) })
        },
      },
      {
        id: 'questions.newTopic',
        title: strings.commands.newQuestionTopic,
        group,
        keywords: ['tema', 'questões', 'questoes', 'novo', 'matéria', 'arquivo'],
        run: () => {
          open({ kind: 'topic' })
        },
      },
      {
        id: 'questions.import',
        title: strings.commands.importQuestions,
        group,
        keywords: ['importar', 'colar', 'questões', 'quiz', 'blocos'],
        run: () => {
          const topic = topicOf(focused())
          open({ kind: 'paste', mode: 'paste', ...(topic === undefined ? {} : { topic }) })
        },
      },
      {
        id: 'questions.generate',
        title: strings.commands.generateQuestions,
        group,
        keywords: ['ia', 'gerar', 'pedido', 'prompt', 'questões'],
        run: () => {
          const topic = topicOf(focused())
          open({ kind: 'paste', mode: 'generate', ...(topic === undefined ? {} : { topic }) })
        },
      },
    ])
  }, [open, panes.store])
}

function useQuestionsServices(): QuestionsServices {
  const pane = usePaneScope()
  const panes = usePaneActions()
  const events = useEventsHost()
  const announce = useAnnounce()
  const vault = useOpenVault()
  const { local, open } = useQuestionsHost()
  const vaultId = vault.info.vaultId
  return useMemo<QuestionsServices>(() => {
    const go = (route: Route, beside = false) => {
      if (beside) void panes.openBeside(route)
      else pane.navigate(route)
    }
    const key = practiceKey(vaultId)
    return {
      bankHref: () => routeHref({ name: 'questions' }),
      topicHref: (path) => routeHref({ name: 'questions', topic: path }),
      openBank: (beside) => {
        go({ name: 'questions' }, beside)
      },
      openTopic: (path, beside) => {
        go({ name: 'questions', topic: path }, beside)
      },
      openFile: (path, beside) => {
        go({ name: 'note', path }, beside)
      },
      openLesson: (course, target, beside) => {
        go({ name: 'course', dir: course, lesson: target }, beside)
      },
      recordAnswer: (input) => events.record((log, device) => log.newActivityEvent(input, device)),
      announce: (message, tone = 'positive', action) => {
        announce(message, tone, action === undefined ? undefined : { action })
      },
      practice: {
        load: () => local.get<unknown>(key),
        save: (state) => local.set(key, state),
        clear: () => local.delete(key),
      },
      newQuestion: (topic) => {
        open({ kind: 'question', ...(topic === undefined ? {} : { topic }) })
      },
      newTopic: () => {
        open({ kind: 'topic' })
      },
      importQuestions: (mode, topic) => {
        open({ kind: 'paste', mode, ...(topic === undefined ? {} : { topic }) })
      },
    }
  }, [announce, events, local, open, pane, panes, vaultId])
}

function useQuestionsLoaded() {
  const { ensure, loaded } = useQuestionsHost()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { module: loaded, failed, retry }
}

/** Questões: the bank, or one topic of it. */
export function QuestionsRoute({
  topic,
  headingRef,
}: {
  topic: VaultPath | undefined
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { module, failed, retry } = useQuestionsLoaded()
  const services = useQuestionsServices()
  if (module === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.nav.questions}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.questions.loadFailed}</p>
              <OfflineHint onOnline={retry} />
              <Button size="sm" onClick={retry}>
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.questions.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  if (topic !== undefined) {
    const { TopicScreen } = module
    return <TopicScreen key={topic} path={topic} headingRef={headingRef} services={services} />
  }
  const { QuestionsScreen } = module
  return <QuestionsScreen headingRef={headingRef} services={services} />
}
