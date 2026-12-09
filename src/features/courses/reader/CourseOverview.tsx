import { CircleAlert, CircleCheck, Circle, CircleDashed, Folder, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, Meter, Notice } from '@/ui'
import {
  formatCourseCategory,
  headingKey,
  hueFor,
  splitFrontmatter,
  type IndexedCourse,
  type Opened,
} from '@/vault'
import { courseKey, courseStep } from '@/features/courses/list/organize'
import { coursesStrings } from '@/features/courses/strings'
import { buildOutline, type OutlineLesson } from './outline'

const text = coursesStrings

export interface CourseOverviewProps {
  course: IndexedCourse
  /** A module of the outline to show (scrolled to and marked), by its heading. */
  module?: string
  headingRef?: Ref<HTMLHeadingElement>
  lessonHref: (target: string) => string
  categoryHref: (category: string) => string
  onOpenLesson: (target: string, beside: boolean) => void
  onOpenCategory: (category: string) => void
  onGenerate: (target: string) => void
  /** What this device remembers of opening the course (the lesson last open). */
  opened?: Opened | undefined
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/**
 * The paragraphs of a course's presentation: its body before the outline, as plain text (the
 * content is someone else's, so nothing of it becomes markup here; the note shows it in full).
 * Lessons listed before the first module are the outline's, not the presentation's.
 */
export function presentation(body: string): string[] {
  const lines: string[] = []
  for (const line of body.split('\n')) {
    if (/^ {0,3}##\s/u.test(line)) break
    lines.push(/^\s*[-*+]\s+\[\[/u.test(line) ? '' : line)
  }
  return lines
    .join('\n')
    .split(/\n\s*\n/u)
    .map((paragraph) =>
      paragraph
        .replace(/^ {0,3}#+\s+/gmu, '')
        .replace(/\s*\n\s*/gu, ' ')
        .trim(),
    )
    .filter((paragraph) => paragraph !== '')
    .slice(0, 6)
}

function usePresentation(path: VaultPath): string[] | null {
  const vault = useOpenVault()
  const [state, setState] = useState<{ path: VaultPath; text: string[] } | null>(null)
  useEffect(() => {
    let alive = true
    const read = () => {
      vault.fs.readText(path).then(
        ({ text: file }) => {
          if (alive) setState({ path, text: presentation(splitFrontmatter(file).body) })
        },
        () => {
          if (alive) setState({ path, text: [] })
        },
      )
    }
    read()
    const stop = vault.fs.watch((paths) => {
      if (paths.some((changed) => changed === '' || path.startsWith(changed))) read()
    })
    return () => {
      alive = false
      stop()
    }
  }, [path, vault])
  return state !== null && state.path === path ? state.text : null
}

/**
 * A course's presentation, in the reading column: its name and facts, then where to go on (the
 * step in words, the progress and "Continuar de onde parou", the screen's one main action), what
 * it is about, and the whole outline by module, each with how much of it is done. Its actions
 * (Escrever, categoria, lixeira) are in the screen's "⋯".
 */
export function CourseOverview({
  course,
  module,
  headingRef,
  lessonHref,
  categoryHref,
  onOpenLesson,
  onOpenCategory,
  onGenerate,
  opened,
}: CourseOverviewProps) {
  const intro = usePresentation(course.path)
  const category = course.category === undefined ? null : formatCourseCategory(course.category)
  const next = courseStep(course, opened)
  const hue = { '--crs-hue': `var(--${hueFor(courseKey(course.dir))})` } as CSSProperties
  const facts = [
    course.level === undefined ? null : text.level(course.level),
    course.language === undefined ? null : (text.language[course.language] ?? course.language),
  ].filter((fact): fact is string => fact !== null)
  const outline = buildOutline(course, { current: null })
  const started = course.lessons.some((lesson) => lesson.done)

  // A module asked for (from a roadmap's link): its heading, also when it has no lessons yet.
  const wanted =
    module === undefined
      ? -1
      : course.modules.findIndex((name) => headingKey(name) === headingKey(module))
  const target = useRef<HTMLElement>(null)
  useEffect(() => {
    if (wanted !== -1) target.current?.scrollIntoView({ block: 'start' })
  }, [wanted])

  const groups = [
    ...(outline.loose.length === 0
      ? []
      : [{ index: -1, title: text.course.noModule, lessons: outline.loose }]),
    ...outline.modules.map((group) => ({
      index: group.index,
      title: group.title,
      lessons: group.lessons,
    })),
  ]

  return (
    <div className="crs-overview" style={hue}>
      <header className="crs-read-head">
        <h1 ref={headingRef} tabIndex={-1} className="crs-read-title">
          {course.title}
        </h1>
        {category === null && facts.length === 0 ? null : (
          <p className="crs-read-meta">
            {category === null ? null : (
              <a
                className="crs-read-category"
                href={categoryHref(category)}
                onClick={(event) => {
                  event.preventDefault()
                  onOpenCategory(category)
                }}
              >
                <Folder aria-hidden="true" />
                {category.split('/').join(' › ')}
              </a>
            )}
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </p>
        )}
        {course.origin === undefined ? null : (
          <p className="crs-quiet crs-course-origin">
            {text.origin(course.origin.at)}. {text.originHint}
          </p>
        )}
      </header>

      {course.issues.length > 0 ? (
        <Notice tone="warning" title={text.course.issues}>
          <ul className="crs-issues">
            {course.issues.map((issue, index) => (
              <li key={index}>
                {issue.field}: {issue.message}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <section className="crs-overview-progress" aria-label={text.progressLabel(course.title)}>
        {course.total === 0 ? (
          <p className="crs-quiet">{text.noLessons}</p>
        ) : next === null ? (
          <p className="crs-overview-done">
            <CircleCheck aria-hidden="true" />
            {text.allDone}
          </p>
        ) : (
          <p className="crs-overview-next-title">
            {next.path === null ? text.step.pending : next.first ? text.step.first : text.step.next}
            : <strong>{next.title}</strong>
            {next.module === undefined ? null : <>, {text.step.module(next.module)}</>}
          </p>
        )}
        <div className="crs-overview-next">
          <div className="crs-overview-meter">
            <Meter
              label={text.progressLabel(course.title)}
              value={course.done}
              max={course.total}
              valueText={text.progress(course.done, course.total)}
            />
            <span className="crs-row-count">{text.progress(course.done, course.total)}</span>
          </div>
          {next === null ? null : next.path === null ? (
            <Button
              variant="primary"
              icon={<Sparkles />}
              onClick={() => {
                onGenerate(next.target)
              }}
            >
              {text.generateNext}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={(event) => {
                onOpenLesson(next.target, withModifier(event))
              }}
            >
              {started ? text.reader.continue : text.reader.start}
            </Button>
          )}
        </div>
      </section>

      {intro === null || intro.length === 0 ? null : (
        <div className="crs-overview-intro">
          {intro.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      )}

      <section className="crs-outline" aria-labelledby="crs-outline-title">
        <h2 id="crs-outline-title" className="crs-outline-title">
          {text.course.outline}
        </h2>
        {course.lessons.length === 0 && course.modules.length === 0 ? (
          <p className="crs-quiet">{text.noLessons}</p>
        ) : null}
        {groups.map((group) => (
          <section
            key={group.index}
            ref={wanted !== -1 && group.index === wanted ? target : undefined}
            className="crs-module"
            data-target={wanted !== -1 && group.index === wanted ? '' : undefined}
            aria-label={group.title}
          >
            <div className="crs-module-head">
              <h3 className="crs-module-title">{group.title}</h3>
              {group.lessons.length === 0 ? null : (
                <ModuleProgress lessons={group.lessons} title={group.title} />
              )}
            </div>
            {group.lessons.length === 0 ? (
              <p className="crs-quiet">{text.course.moduleEmpty}</p>
            ) : (
              <ol className="crs-lessons">
                {group.lessons.map((item) => (
                  <LessonRow
                    key={item.lesson.target}
                    item={item}
                    isNext={next?.target === item.lesson.target}
                    href={lessonHref(item.lesson.target)}
                    onOpen={onOpenLesson}
                    onGenerate={() => {
                      onGenerate(item.lesson.target)
                    }}
                  />
                ))}
              </ol>
            )}
          </section>
        ))}
      </section>
    </div>
  )
}

/** "2 de 3" and a thin bar beside a module's name: how much of it is done. */
function ModuleProgress({ lessons, title }: { lessons: OutlineLesson[]; title: string }) {
  const done = lessons.filter((item) => item.lesson.done).length
  const ratio = done / lessons.length
  return (
    <div className="crs-module-progress">
      <span className="crs-module-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${String(ratio)})` }} />
      </span>
      <span className="crs-row-count" aria-hidden="true">
        {done}/{lessons.length}
      </span>
      <span className="ui-visually-hidden">{text.moduleProgress(title, done, lessons.length)}</span>
    </div>
  )
}

function LessonRow({
  item,
  isNext,
  href,
  onOpen,
  onGenerate,
}: {
  item: OutlineLesson
  isNext: boolean
  href: string
  onOpen: (target: string, beside: boolean) => void
  onGenerate: () => void
}) {
  const { lesson, number, pending } = item
  const Mark = pending ? CircleDashed : lesson.done ? CircleCheck : Circle
  const details = [
    lesson.activities.length === 0 ? null : text.course.activities(lesson.activities.length),
    lesson.brokenActivities === 0 ? null : text.course.brokenActivities(lesson.brokenActivities),
  ].filter((detail): detail is string => detail !== null)
  return (
    <li
      className="crs-lesson"
      data-done={lesson.done || undefined}
      data-pending={pending || undefined}
      data-next={isNext || undefined}
    >
      <Mark
        className="crs-lesson-mark"
        aria-label={lesson.done ? text.course.done : undefined}
        aria-hidden={lesson.done ? undefined : true}
      />
      <span className="crs-lesson-number" aria-hidden="true">
        {text.course.lessonNumber(number)}
      </span>
      <a
        className="crs-lesson-title"
        href={href}
        onClick={(event) => {
          event.preventDefault()
          onOpen(lesson.target, withModifier(event))
        }}
      >
        {lesson.title}
        {pending ? <span className="crs-lesson-pending">{text.course.pending}</span> : null}
        {lesson.issues.length > 0 ? (
          <CircleAlert className="crs-row-alert" aria-label={text.broken} />
        ) : null}
      </a>
      <span className="crs-lesson-details">{details.join(' · ')}</span>
      {pending ? (
        <Button size="sm" variant="ghost" icon={<Sparkles />} onClick={onGenerate}>
          {text.course.generate}
        </Button>
      ) : null}
    </li>
  )
}
