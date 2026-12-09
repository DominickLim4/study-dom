import { FilePlus2, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSessionDraft } from '@/session'
import { Button, SegmentedControl } from '@/ui'
import { Field, GuideDialog, GuideHeading, GuideStep, GuideSteps } from '@/ui/Guide'
import { ReorderList } from '@/ui/ReorderList'
import { createPlannedFolder, planCourse, plannedFolder, type CoursePlan } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import { courseRequestKey } from '@/features/courses/import/drafts'
import { ImportFlowView } from '@/features/courses/import/ImportPackageDialog'
import { beginCourseWork } from '@/features/courses/work'
import { AiCourse } from './AiCourse'
import {
  courseCategoryError,
  courseTitleError,
  emptyCourseDraft,
  hasOutlineProblems,
  isCourseDraftDirty,
  moved,
  newCourseOf,
  outlineProblems,
  type CourseDraft,
  type CourseWay,
  type ModuleRow,
  type WrittenCourse,
} from './model'

const text = coursesStrings.guide
const flowText = coursesStrings.flow

export interface CourseGuideProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  services: CoursesServices
  /** Opens the course made; at `place.lesson` and in write mode when given. */
  onOpenCourse: (dir: VaultPath, place?: { lesson?: string; write?: boolean }) => void
}

type Setter = (next: CourseDraft | ((previous: CourseDraft) => CourseDraft)) => void

/**
 * "Novo curso": first the way (write it, generate it with an assistant, import a package), each
 * explained in one line; then that way's steps, one at a time. Writing ends with a preview of the
 * folder and files, which are then written exactly as shown.
 */
export function CourseGuide({ open, onOpenChange, services, onOpenCourse }: CourseGuideProps) {
  const vault = useOpenVault()
  const draft = useSessionDraft<CourseDraft>(`course-guide:${vault.info.vaultId}`, emptyCourseDraft)
  const { clear } = draft
  // An import done by the assistant's or the package's way: the guide shows its report, and the
  // draft goes when the guide closes.
  const finished = useRef(false)
  const [done, setDone] = useState(false)
  const finish = useCallback(() => {
    finished.current = true
    setDone(true)
  }, [])
  const close = useCallback(() => {
    if (finished.current) {
      finished.current = false
      setDone(false)
      clear()
    }
    onOpenChange(false)
  }, [clear, onOpenChange])
  return (
    <GuideDialog
      open={open}
      title={flowText.newCourse}
      dirty={!done && isCourseDraftDirty(draft.value)}
      onClose={(discard) => {
        if (discard) {
          clear()
          services.local.delete(courseRequestKey(services.vaultId)).catch(() => undefined)
        }
        close()
      }}
    >
      {open ? (
        <CourseGuideFlow
          draft={draft.value}
          setDraft={draft.set}
          services={services}
          onOpenCourse={onOpenCourse}
          clear={clear}
          finish={finish}
          close={close}
        />
      ) : null}
    </GuideDialog>
  )
}

function CourseGuideFlow({
  draft,
  setDraft,
  services,
  onOpenCourse,
  clear,
  finish,
  close,
}: {
  draft: CourseDraft
  setDraft: Setter
  services: CoursesServices
  /** Opens the course made; at `place.lesson` and in write mode when given. */
  onOpenCourse: (dir: VaultPath, place?: { lesson?: string; write?: boolean }) => void
  clear: () => void
  /** An import finished: the draft goes when the guide closes. */
  finish: () => void
  close: () => void
}) {
  const go = (step: number) => {
    setDraft((previous) => ({ ...previous, step }))
  }
  const toStart = () => {
    go(0)
  }
  const to = (next: number) => () => {
    go(next)
  }

  if (draft.step === 0 || draft.way === null) {
    return (
      <>
        <GuideSteps names={stepsOf(draft.way)} current={0} />
        <WayStep
          way={draft.way}
          onChoose={(way) => {
            setDraft((previous) => ({ ...previous, way }))
          }}
          onNext={() => {
            go(1)
          }}
        />
      </>
    )
  }

  if (draft.way === 'ai') {
    return (
      <AiCourse
        services={services}
        stepNames={text.aiSteps}
        onBackToStart={toStart}
        onFinished={finish}
        onOpenCourse={onOpenCourse}
        onClose={close}
      />
    )
  }

  if (draft.way === 'import') {
    return (
      <>
        <GuideSteps names={text.importSteps} current={1} />
        <div className="ui-guide-step">
          <GuideHeading stepKey="import" title={text.importStep} intro={text.importIntro} />
          <div className="ui-guide-step-body">
            <ImportFlowView
              services={services}
              onOpenCourse={onOpenCourse}
              onClose={close}
              onBack={toStart}
              onImported={finish}
            />
          </div>
        </div>
      </>
    )
  }

  const course = draft.course
  const setCourse = (patch: Partial<WrittenCourse>) => {
    setDraft((previous) => ({ ...previous, course: { ...previous.course, ...patch } }))
  }
  return (
    <>
      <GuideSteps names={text.writeSteps} current={draft.step} />
      {draft.step === 1 ? (
        <AboutStep course={course} setCourse={setCourse} onBack={toStart} onNext={to(2)} />
      ) : draft.step === 2 ? (
        <LessonsStep draft={draft} setDraft={setDraft} onBack={to(1)} onNext={to(3)} />
      ) : (
        <ReviewStep
          course={course}
          onBack={to(2)}
          onCreated={(dir, first) => {
            clear()
            close()
            // Written by hand: the course opens to be written, at its first lesson.
            onOpenCourse(dir, { write: true, ...(first === null ? {} : { lesson: first }) })
            services.announce(text.created(course.title.trim()))
          }}
        />
      )}
    </>
  )
}

function stepsOf(way: CourseWay | null): readonly string[] {
  return way === 'ai' ? text.aiSteps : way === 'import' ? text.importSteps : text.writeSteps
}

function WayStep({
  way,
  onChoose,
  onNext,
}: {
  way: CourseWay | null
  onChoose: (way: CourseWay) => void
  onNext: () => void
}) {
  const [tried, setTried] = useState(false)
  const ways: CourseWay[] = ['write', 'ai', 'import']
  return (
    <GuideStep
      stepKey="way"
      title={text.wayStep}
      intro={text.wayIntro}
      nextLabel={text.continue}
      error={tried && way === null ? text.chooseWay : null}
      onNext={() => {
        setTried(true)
        if (way !== null) onNext()
      }}
    >
      <div className="ui-choice-list" role="radiogroup" aria-label={text.way}>
        {ways.map((option) => (
          <label key={option} className="ui-choice">
            <input
              type="radio"
              name="course-way"
              value={option}
              checked={way === option}
              aria-describedby={`course-way-${option}`}
              onChange={() => {
                onChoose(option)
              }}
            />
            <span className="ui-choice-name">{text.ways[option].name}</span>
            <span id={`course-way-${option}`} className="ui-choice-line">
              {text.ways[option].line}
            </span>
          </label>
        ))}
      </div>
    </GuideStep>
  )
}

function AboutStep({
  course,
  setCourse,
  onBack,
  onNext,
}: {
  course: WrittenCourse
  setCourse: (patch: Partial<WrittenCourse>) => void
  onBack: () => void
  onNext: () => void
}) {
  const [tried, setTried] = useState(false)
  const error = courseTitleError(course, text.titleMissing)
  const categoryError = courseCategoryError(course, coursesStrings.category.invalid)
  const shown = tried ? error : null
  const categoryShown = tried ? categoryError : null
  return (
    <GuideStep
      stepKey="about"
      title={text.aboutStep}
      intro={text.aboutIntro}
      onBack={onBack}
      nextLabel={text.continue}
      error={shown ?? categoryShown}
      onNext={() => {
        setTried(true)
        if (error === null && categoryError === null) onNext()
      }}
    >
      <Field label={text.title} hint={text.titleHint} error={shown}>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            value={course.title}
            autoComplete="off"
            onChange={(event) => {
              setCourse({ title: event.target.value })
            }}
          />
        )}
      </Field>
      <div className="ui-field">
        <span className="ui-field-label" aria-hidden="true">
          {text.level}
        </span>
        <SegmentedControl
          label={text.level}
          value={course.level === '' ? 'none' : course.level}
          options={[
            { value: 'none', label: text.noLevel },
            ...flowText.levels.map((level) => ({ value: level, label: level })),
          ]}
          onValueChange={(value) => {
            setCourse({ level: value === 'none' ? '' : value })
          }}
        />
      </div>
      <Field
        label={coursesStrings.category.guideField}
        hint={coursesStrings.category.guideHint}
        error={categoryShown}
        optional
      >
        {(control) => (
          <input
            {...control}
            className="ui-input"
            value={course.category}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setCourse({ category: event.target.value })
            }}
          />
        )}
      </Field>
      <Field label={text.description} hint={text.descriptionHint} optional>
        {(control) => (
          <textarea
            {...control}
            className="ui-input"
            rows={3}
            value={course.description}
            onChange={(event) => {
              setCourse({ description: event.target.value })
            }}
          />
        )}
      </Field>
    </GuideStep>
  )
}

function LessonsStep({
  draft,
  setDraft,
  onBack,
  onNext,
}: {
  draft: CourseDraft
  setDraft: Setter
  onBack: () => void
  onNext: () => void
}) {
  const [tried, setTried] = useState(false)
  const focusKey = useRef<string | null>(null)
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const problems = outlineProblems(draft.course)
  const blocked = hasOutlineProblems(problems)

  useEffect(() => {
    const key = focusKey.current
    if (key === null) return
    focusKey.current = null
    inputs.current.get(key)?.focus()
  })

  const register = (key: string) => (element: HTMLInputElement | null) => {
    if (element === null) inputs.current.delete(key)
    else inputs.current.set(key, element)
  }

  const setModules = (update: (modules: ModuleRow[]) => ModuleRow[]) => {
    setDraft((previous) => ({
      ...previous,
      course: { ...previous.course, modules: update(previous.course.modules) },
    }))
  }
  const setModule = (key: string, update: (module: ModuleRow) => ModuleRow) => {
    setModules((modules) => modules.map((module) => (module.key === key ? update(module) : module)))
  }
  const newKey = (prefix: string): string => {
    const key = `${prefix}${String(draft.nextKey)}`
    setDraft((previous) => ({ ...previous, nextKey: previous.nextKey + 1 }))
    return key
  }

  return (
    <GuideStep
      stepKey="lessons"
      title={text.lessonsStep}
      intro={text.lessonsIntro}
      onBack={onBack}
      nextLabel={text.continue}
      error={tried && blocked ? (problems.empty ? text.needLesson : text.fixLessons) : null}
      onNext={() => {
        setTried(true)
        if (!blocked) onNext()
      }}
      extra={
        <Button
          icon={<Plus />}
          onClick={() => {
            const moduleKey = newKey('m')
            const lessonKey = `${moduleKey}-l`
            focusKey.current = moduleKey
            setModules((modules) => [
              ...modules,
              {
                key: moduleKey,
                title: text.module(modules.length + 1),
                lessons: [{ key: lessonKey, title: '' }],
              },
            ])
          }}
        >
          {text.addModule}
        </Button>
      }
    >
      <ReorderList
        label={text.modules}
        className="crs-guide-modules"
        items={draft.course.modules}
        itemKey={(module) => module.key}
        itemName={(module) => module.title.trim() || text.module(1)}
        removeLabel={text.removeModule}
        onMove={(from, to) => {
          setModules((modules) => moved(modules, from, to))
        }}
        {...(draft.course.modules.length > 1
          ? {
              onRemove: (at: number) => {
                setModules((modules) => modules.filter((_, index) => index !== at))
              },
            }
          : {})}
        renderItem={(module, at) => {
          const moduleError = tried && problems.modules.has(module.key) ? text.moduleMissing : null
          return (
            <div className="crs-guide-module">
              <Field label={text.moduleName(at + 1)} error={moduleError}>
                {(control) => (
                  <input
                    {...control}
                    ref={register(module.key)}
                    className="ui-input crs-guide-module-name"
                    value={module.title}
                    autoComplete="off"
                    onChange={(event) => {
                      const title = event.target.value
                      setModule(module.key, (current) => ({ ...current, title }))
                    }}
                  />
                )}
              </Field>
              {module.lessons.length === 0 ? (
                <p className="crs-quiet">{text.noLessonsInModule}</p>
              ) : (
                <ReorderList
                  label={text.lessons(module.title.trim() || text.module(at + 1))}
                  showHint={false}
                  items={module.lessons}
                  itemKey={(lesson) => lesson.key}
                  itemName={(lesson) => lesson.title.trim() || text.lessonUntitled}
                  removeLabel={text.removeLesson}
                  onMove={(from, to) => {
                    setModule(module.key, (current) => ({
                      ...current,
                      lessons: moved(current.lessons, from, to),
                    }))
                  }}
                  onRemove={(index) => {
                    setModule(module.key, (current) => ({
                      ...current,
                      lessons: current.lessons.filter((_, place) => place !== index),
                    }))
                  }}
                  renderItem={(lesson, index) => {
                    const lessonError =
                      tried && problems.lessons.has(lesson.key) ? text.lessonMissing : null
                    return (
                      <div className="crs-guide-lesson">
                        <input
                          ref={register(lesson.key)}
                          className="ui-input"
                          aria-label={text.lessonName(index + 1)}
                          placeholder={text.lessonPlaceholder}
                          value={lesson.title}
                          autoComplete="off"
                          aria-invalid={lessonError !== null || undefined}
                          aria-describedby={
                            lessonError === null ? undefined : `${lesson.key}-error`
                          }
                          onChange={(event) => {
                            const title = event.target.value
                            setModule(module.key, (current) => ({
                              ...current,
                              lessons: current.lessons.map((item) =>
                                item.key === lesson.key ? { ...item, title } : item,
                              ),
                            }))
                          }}
                        />
                        {lessonError === null ? null : (
                          <p id={`${lesson.key}-error`} className="ui-field-error">
                            {lessonError}
                          </p>
                        )}
                      </div>
                    )
                  }}
                />
              )}
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Plus />}
                  onClick={() => {
                    const key = newKey(`${module.key}-l`)
                    focusKey.current = key
                    setModule(module.key, (current) => ({
                      ...current,
                      lessons: [...current.lessons, { key, title: '' }],
                    }))
                  }}
                >
                  {text.addLesson}
                </Button>
              </div>
            </div>
          )
        }}
      />
    </GuideStep>
  )
}

function ReviewStep({
  course,
  onBack,
  onCreated,
}: {
  course: WrittenCourse
  onBack: () => void
  /** The course's folder and its first lesson's outline target (null without lessons). */
  onCreated: (dir: VaultPath, first: string | null) => void
}) {
  const vault = useOpenVault()
  const planned = useMemo<CoursePlan | null>(() => {
    try {
      return planCourse(newCourseOf(course))
    } catch {
      return null
    }
  }, [course])
  const [dir, setDir] = useState<VaultPath | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (planned === null) return
    let alive = true
    plannedFolder(vault.fs, planned.plan).then(
      (next) => {
        if (alive) setDir(next)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [planned, vault])
  const wanted = planned === null ? null : `${planned.plan.parent}/${planned.plan.stem}`
  const modules = newCourseOf(course).modules

  return (
    <GuideStep
      stepKey="review"
      title={text.reviewStep}
      intro={text.reviewIntro}
      onBack={onBack}
      nextLabel={text.create}
      nextIcon={<FilePlus2 />}
      nextBusy={busy}
      nextDisabled={planned === null || dir === null}
      error={planned === null ? text.invalid : failure}
      onNext={() => {
        if (planned === null) return
        setBusy(true)
        setFailure(null)
        const end = beginCourseWork()
        createPlannedFolder(vault.fs, planned.plan)
          .finally(end)
          .then(
            (created) => {
              setBusy(false)
              const first = planned.lessons[0]?.file.replace(/\.md$/iu, '') ?? null
              onCreated(created.dir, first)
            },
            () => {
              setBusy(false)
              setFailure(text.failed)
            },
          )
      }}
    >
      {planned === null ? null : (
        <dl className="crs-guide-review">
          <dt>{text.folder}</dt>
          <dd>
            <code data-testid="course-preview-folder">{dir ?? '…'}</code>
            {dir !== null && dir !== wanted ? (
              <p className="crs-quiet">{text.folderTaken}</p>
            ) : null}
          </dd>
          <dt>{text.outline}</dt>
          <dd>
            <ol className="crs-guide-outline">
              {modules.map((module, index) => (
                <li key={index}>
                  <span className="crs-guide-outline-module">{module.title}</span>
                  <ol>
                    {planned.lessons
                      .filter((lesson) => lesson.module === index)
                      .map((lesson) => (
                        <li key={lesson.file}>
                          {lesson.title} <code className="crs-quiet">{lesson.file}</code>
                        </li>
                      ))}
                  </ol>
                </li>
              ))}
            </ol>
          </dd>
          <dt>{text.files}</dt>
          <dd>
            <ul className="crs-guide-files">
              {planned.plan.files.map((file) => (
                <li key={file.name}>
                  <details>
                    <summary>
                      <code>{file.name}</code>
                    </summary>
                    <pre>{file.text}</pre>
                  </details>
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      )}
    </GuideStep>
  )
}
