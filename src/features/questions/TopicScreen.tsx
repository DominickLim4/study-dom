import { ArrowLeft, Check, FilePen, FileUp, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useState, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, useSession } from '@/session'
import {
  Button,
  EmptyState,
  InlineMarkdown,
  MenuItem,
  MenuSeparator,
  MoreMenu,
  Spinner,
} from '@/ui'
import { affectsQuestions, isTrueFalse, type QuestionState, type VaultIndex } from '@/vault'
import { removeQuestion, undoRemoveQuestion } from '@/vault/lazy'
import { readTopic, type TopicQuestion } from './data'
import { QuestionDialog, type QuestionDialogMode } from './dialogs'
import { pickQuestions } from './plan'
import { Practice } from './Practice'
import { startPractice, type PracticeState } from './session'
import type { QuestionsServices } from './services'
import { letter, questionsStrings } from './strings'
import { percentRight } from './tree'
import './questions.css'

const text = questionsStrings
const tt = questionsStrings.topic

export interface TopicScreenProps {
  path: VaultPath
  headingRef?: Ref<HTMLHeadingElement> | undefined
  services: QuestionsServices
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

const STATE_TEXT: Record<QuestionState, string> = {
  new: tt.stateNew,
  right: tt.stateRight,
  wrong: tt.stateWrong,
}

/** One topic: its questions as they are in the file, how each was last answered, and their actions. */
export function TopicScreen({ path, headingRef, services }: TopicScreenProps) {
  const vault = useOpenVault()
  const session = useSession()
  const read = useCallback(
    async (index: VaultIndex) => {
      const [bank, file] = await Promise.all([index.questions(), readTopic(vault.fs, path)])
      return { topic: bank.topics.find((topic) => topic.path === path) ?? null, file }
    },
    [path, vault.fs],
  )
  const data = useIndexData(read, affectsQuestions)
  const [dialog, setDialog] = useState<QuestionDialogMode | null>(null)
  const [running, setRunning] = useState<PracticeState | null>(null)

  if (running !== null) {
    return (
      <div className="qz-screen" data-view="practice">
        <Practice
          key={running.startedAt}
          initial={running}
          services={services}
          headingRef={headingRef}
          onExit={() => {
            setRunning(null)
          }}
        />
      </div>
    )
  }

  const back = (
    <a
      className="qz-back"
      href={services.bankHref()}
      onClick={(event) => {
        event.preventDefault()
        services.openBank(withModifier(event))
      }}
    >
      <ArrowLeft aria-hidden="true" />
      {tt.back}
    </a>
  )

  if (data.status !== 'ready') {
    return (
      <div className="qz-screen">
        <div className="qz-bank">
          {back}
          <h1 ref={headingRef} tabIndex={-1} className="qz-title">
            {path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')}
          </h1>
          {data.status === 'loading' ? (
            <p className="qz-state" role="status">
              <Spinner size={14} label={null} />
              {text.loading}
            </p>
          ) : (
            <p className="qz-state" role="alert">
              {tt.loadError}
            </p>
          )}
        </div>
      </div>
    )
  }

  const { topic, file } = data.value
  if (topic === null || file === null) {
    return (
      <div className="qz-screen">
        <div className="qz-bank">
          {back}
          <h1 ref={headingRef} tabIndex={-1} className="qz-title">
            {path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')}
          </h1>
          <p className="qz-state">{tt.missing}</p>
        </div>
      </div>
    )
  }

  const own = topic.source === 'own'
  const states = new Map(topic.questions.map((question) => [question.id, question]))
  const percent = percentRight(topic)

  const practise = () => {
    const items = pickQuestions(
      [topic],
      { topics: [topic.path], mix: false, amount: 'all', which: 'all' },
      Math.random,
    )
    if (items.length > 0) setRunning(startPractice(items, 'now', new Date()))
  }

  const trash = async (question: TopicQuestion) => {
    try {
      await session.flushPending(path)
      const result = await removeQuestion(vault.fs, path, question.id, question.content)
      if (result.kind !== 'saved') {
        services.announce(result.kind === 'question-changed' ? tt.changed : tt.gone, 'negative')
        return
      }
      services.announce(tt.trashed, 'positive', {
        label: tt.undo,
        run: () => {
          undoRemoveQuestion(vault.fs, path, result.undo).then(
            (outcome) => {
              if (outcome === 'missing-file') services.announce(tt.missing, 'negative')
              else services.announce(tt.restored, 'positive')
            },
            () => {
              services.announce(tt.failed, 'negative')
            },
          )
        },
      })
    } catch {
      services.announce(tt.failed, 'negative')
    }
  }

  return (
    <div className="qz-screen">
      <div className="qz-bank qz-topic">
        {back}
        <header className="qz-head">
          <div className="qz-heading">
            <h1 ref={headingRef} tabIndex={-1} className="qz-title">
              {topic.title}
            </h1>
            <p className="qz-quiet qz-topic-meta">
              {[...topic.groups].join(' › ')}
              {topic.groups.length > 0 ? <span aria-hidden="true"> · </span> : null}
              {text.stats.total(topic.total)}
              <span aria-hidden="true"> · </span>
              {text.stats.answered(topic.answered)}
              <span aria-hidden="true"> · </span>
              {text.stats.percentLabel(percent)}
            </p>
          </div>
          <div className="qz-head-actions">
            <Button variant="primary" disabled={topic.total === 0} onClick={practise}>
              {tt.practiceThis}
            </Button>
            <MoreMenu label={tt.more(topic.title)}>
              {own ? (
                <>
                  <MenuItem
                    icon={<Plus aria-hidden="true" />}
                    onSelect={() => {
                      setDialog({ kind: 'new', topic: path })
                    }}
                  >
                    {text.newQuestion}
                  </MenuItem>
                  <MenuItem
                    icon={<FileUp aria-hidden="true" />}
                    onSelect={() => {
                      services.importQuestions('paste', path)
                    }}
                  >
                    {text.importQuestions}
                  </MenuItem>
                  <MenuItem
                    icon={<Sparkles aria-hidden="true" />}
                    onSelect={() => {
                      services.importQuestions('generate', path)
                    }}
                  >
                    {text.generate}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    icon={<FilePen aria-hidden="true" />}
                    onSelect={() => {
                      services.openFile(path)
                    }}
                  >
                    {tt.editFile}
                  </MenuItem>
                </>
              ) : topic.course === undefined ? (
                <MenuItem
                  icon={<FilePen aria-hidden="true" />}
                  onSelect={() => {
                    services.openFile(path)
                  }}
                >
                  {tt.openLesson}
                </MenuItem>
              ) : (
                <MenuItem
                  icon={<FilePen aria-hidden="true" />}
                  onSelect={() => {
                    const course = topic.course
                    if (course !== undefined) services.openLesson(course.dir, course.target)
                  }}
                >
                  {tt.openLesson}
                </MenuItem>
              )}
            </MoreMenu>
          </div>
        </header>

        {own ? null : <p className="qz-resume">{tt.fromLesson}</p>}
        {file.broken.length > 0 ? (
          <p className="qz-quiet">{text.stats.broken(file.broken.length)}</p>
        ) : null}

        {file.questions.length === 0 ? (
          <EmptyState
            action={
              own ? (
                <Button
                  onClick={() => {
                    setDialog({ kind: 'new', topic: path })
                  }}
                >
                  {text.newQuestion}
                </Button>
              ) : undefined
            }
          >
            {tt.empty}
          </EmptyState>
        ) : (
          <ol className="qz-topic-list">
            {file.questions.map((question, index) => {
              const state = states.get(question.id)?.state ?? 'new'
              const truefalse = isTrueFalse(question.content.options)
              return (
                <li key={question.id} className="qz-topic-item">
                  <div className="qz-topic-item-head">
                    <span className="qz-topic-number">{index + 1}</span>
                    <p className="qz-topic-question">
                      <InlineMarkdown text={question.content.question} />
                    </p>
                    {own ? (
                      <MoreMenu label={tt.questionMenu(index + 1)}>
                        <MenuItem
                          icon={<Pencil aria-hidden="true" />}
                          onSelect={() => {
                            setDialog({ kind: 'edit', path, question })
                          }}
                        >
                          {tt.edit}
                        </MenuItem>
                        <MenuItem
                          icon={<Trash2 aria-hidden="true" />}
                          tone="danger"
                          onSelect={() => {
                            void trash(question)
                          }}
                        >
                          {tt.trash}
                        </MenuItem>
                      </MoreMenu>
                    ) : null}
                  </div>
                  <ul className="qz-topic-options" data-kind={truefalse ? 'truefalse' : 'choice'}>
                    {question.content.options.map((option, at) => {
                      const right = question.content.answer.includes(at)
                      return (
                        <li key={at} className="qz-topic-option" data-right={right || undefined}>
                          {truefalse ? null : (
                            <span className="qz-option-letter" aria-hidden="true">
                              {letter(at)}
                            </span>
                          )}
                          <span>
                            <InlineMarkdown text={option} />
                          </span>
                          {right ? (
                            <>
                              <Check className="qz-topic-right" aria-hidden="true" />
                              <span className="ui-visually-hidden">
                                {questionsStrings.form.certo}
                              </span>
                            </>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                  {question.content.explanation === undefined ? null : (
                    <p className="qz-explanation">
                      <InlineMarkdown text={question.content.explanation} />
                    </p>
                  )}
                  <p className="qz-topic-state" data-state={state}>
                    {STATE_TEXT[state]}
                  </p>
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <QuestionDialog
        mode={dialog}
        onClose={() => {
          setDialog(null)
        }}
        onSaved={(_, message) => {
          services.announce(message, 'positive')
        }}
      />
    </div>
  )
}
