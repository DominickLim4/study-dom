import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Circle,
  Ellipsis,
  FilePen,
  Folder,
  Sparkles,
} from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import {
  Button,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Meter,
  Notice,
  Spinner,
} from '@/ui'
import {
  formatCourseCategory,
  headingKey,
  splitFrontmatter,
  type IndexedCourse,
  type IndexedLesson,
} from '@/vault'
import { CategoryDialog } from './CategoryDialog'
import { courseAt, nextLesson, useCoursesData } from '@/features/courses/data'
import { coursesStrings } from '@/features/courses/strings'

const text = coursesStrings

export interface CourseScreenProps {
  dir: VaultPath
  /** A module of the outline to show (scrolled to and marked), by its heading. */
  module?: string
  headingRef?: Ref<HTMLHeadingElement>
  coursesHref: string
  noteHref: (path: VaultPath) => string
  onBack: () => void
  onOpenLesson: (path: VaultPath, beside: boolean) => void
  onGenerate: (dir: VaultPath, target: string) => void
  categoryHref: (category: string) => string
  onOpenCategory: (category: string) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/**
 * The paragraphs of a course's presentation: its body before the outline, as plain text (the
 * content is someone else's, so nothing of it becomes markup here; the note shows it in full).
 */
export function presentation(body: string): string[] {
  const lines: string[] = []
  for (const line of body.split('\n')) {
    if (/^ {0,3}##\s/u.test(line)) break
    lines.push(line)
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

function usePresentation(path: VaultPath | null): string[] | null {
  const vault = useOpenVault()
  const [state, setState] = useState<{ path: VaultPath; text: string[] } | null>(null)
  useEffect(() => {
    if (path === null) return
    let alive = true
    vault.fs.readText(path).then(
      ({ text: file }) => {
        if (alive) setState({ path, text: presentation(splitFrontmatter(file).body) })
      },
      () => {
        if (alive) setState({ path, text: [] })
      },
    )
    return () => {
      alive = false
    }
  }, [path, vault])
  return state !== null && state.path === path ? state.text : null
}

/** A course: its presentation, progress and the outline by module, with pending lessons. */
export function CourseScreen(props: CourseScreenProps) {
  const { dir, headingRef, coursesHref, onBack } = props
  const { data } = useCoursesData()
  const course = data.status === 'ready' ? courseAt(data.courses, dir) : null
  const intro = usePresentation(course?.path ?? null)
  const folder = dir.slice(dir.indexOf('/') + 1)

  return (
    <div className="crs-course">
      <nav className="crs-back">
        <a
          href={coursesHref}
          onClick={(event) => {
            event.preventDefault()
            onBack()
          }}
        >
          <ArrowLeft aria-hidden="true" />
          {text.course.back}
        </a>
      </nav>
      {course === null ? (
        <>
          <h1 ref={headingRef} tabIndex={-1} className="crs-course-title">
            {folder}
          </h1>
          {data.status === 'ready' ? (
            <Notice tone="warning">{text.course.notFound}</Notice>
          ) : (
            <p className="crs-state" role="status">
              <Spinner size={14} label={null} />
              {text.loading}
            </p>
          )}
        </>
      ) : (
        <CourseBody {...props} course={course} intro={intro} />
      )}
    </div>
  )
}

function CourseBody({
  course,
  module,
  intro,
  headingRef,
  noteHref,
  onOpenLesson,
  onGenerate,
  categoryHref,
  onOpenCategory,
  announce,
}: CourseScreenProps & { course: IndexedCourse; intro: string[] | null }) {
  const [categoryOpen, setCategoryOpen] = useState(false)
  const category = course.category === undefined ? null : formatCourseCategory(course.category)
  const next = nextLesson(course)
  const facts = [
    course.level === undefined ? null : text.level(course.level),
    course.language === undefined ? null : (text.language[course.language] ?? course.language),
  ].filter((fact): fact is string => fact !== null)
  const generated = course.origin !== undefined

  // Lessons grouped by module, in outline order; lessons before the first heading come first.
  const groups: { title: string; lessons: { lesson: IndexedLesson; number: number }[] }[] = []
  course.lessons.forEach((lesson, index) => {
    const title = lesson.module < 0 ? text.course.noModule : (course.modules[lesson.module] ?? '')
    const last = groups[groups.length - 1]
    if (last?.title === title) last.lessons.push({ lesson, number: index + 1 })
    else groups.push({ title, lessons: [{ lesson, number: index + 1 }] })
  })
  // A module asked for (from a roadmap's link): its heading, also when it has no lessons yet.
  const wanted =
    module === undefined
      ? -1
      : course.modules.findIndex((name) => headingKey(name) === headingKey(module))
  const wantedTitle = wanted === -1 ? null : (course.modules[wanted] ?? null)
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (wantedTitle !== null) target.current?.scrollIntoView({ block: 'start' })
  }, [wantedTitle])
  const wantedGroup = groups.findIndex(
    (group) => wantedTitle !== null && group.title === wantedTitle,
  )

  return (
    <>
      <header className="crs-course-head">
        <div className="crs-course-title-row">
          <h1 ref={headingRef} tabIndex={-1} className="crs-course-title">
            {course.title}
          </h1>
          <Menu>
            <MenuTrigger asChild>
              <IconButton label={text.category.menu} icon={<Ellipsis />} />
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem
                icon={<Folder />}
                onSelect={() => {
                  setCategoryOpen(true)
                }}
              >
                {text.category.set}
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
        {category === null ? null : (
          <p className="crs-course-category">
            <Folder aria-hidden="true" />
            <a
              href={categoryHref(category)}
              onClick={(event) => {
                event.preventDefault()
                onOpenCategory(category)
              }}
            >
              {category.split('/').join(' › ')}
            </a>
          </p>
        )}
        {facts.length === 0 ? null : <p className="crs-course-facts">{facts.join(' · ')}</p>}
        {generated ? (
          <p className="crs-quiet crs-course-origin">
            {text.origin(course.origin?.at)}. {text.originHint}
          </p>
        ) : null}
        {categoryOpen ? (
          <CategoryDialog
            open
            onOpenChange={setCategoryOpen}
            dir={course.dir}
            current={course.category}
            announce={announce}
          />
        ) : null}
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

      {intro === null || intro.length === 0 ? null : (
        <div className="crs-course-intro">
          {intro.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      )}

      <div className="crs-course-progress">
        <div className="crs-course-meter">
          <Meter
            label={text.progressLabel(course.title)}
            value={course.done}
            max={course.total}
            valueText={text.progress(course.done, course.total)}
          />
          <span className="crs-row-count">{text.progress(course.done, course.total)}</span>
        </div>
        <div className="crs-course-actions">
          <a
            className="crs-quiet-link"
            href={noteHref(course.path)}
            onClick={(event) => {
              event.preventDefault()
              onOpenLesson(course.path, withModifier(event))
            }}
          >
            <FilePen aria-hidden="true" />
            {text.course.openFile}
          </a>
          {next === null ? null : next.path === null ? (
            <Button
              size="sm"
              icon={<Sparkles />}
              onClick={() => {
                onGenerate(course.dir, next.target)
              }}
            >
              {text.generateNext}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              onClick={(event) => {
                if (next.path !== null) onOpenLesson(next.path, withModifier(event))
              }}
            >
              {text.continue}
            </Button>
          )}
        </div>
      </div>

      <section className="crs-outline" aria-labelledby="crs-outline-title">
        <h2 id="crs-outline-title" className="ui-visually-hidden">
          {text.course.outline}
        </h2>
        {course.lessons.length === 0 ? <p className="crs-quiet">{text.noLessons}</p> : null}
        {wantedTitle !== null && wantedGroup === -1 ? (
          <div ref={target} className="crs-module" data-target="">
            <h3 className="crs-module-title">{wantedTitle}</h3>
            <p className="crs-quiet">{text.course.moduleEmpty}</p>
          </div>
        ) : null}
        {groups.map((group, index) => (
          <div
            key={index}
            ref={index === wantedGroup ? target : undefined}
            className="crs-module"
            data-target={index === wantedGroup ? '' : undefined}
          >
            <h3 className="crs-module-title">{group.title}</h3>
            <ol className="crs-lessons">
              {group.lessons.map(({ lesson, number }) => (
                <LessonRow
                  key={lesson.target}
                  lesson={lesson}
                  number={number}
                  isNext={next?.target === lesson.target}
                  href={lesson.path === null ? null : noteHref(lesson.path)}
                  onOpen={onOpenLesson}
                  onGenerate={() => {
                    onGenerate(course.dir, lesson.target)
                  }}
                />
              ))}
            </ol>
          </div>
        ))}
      </section>
    </>
  )
}

function LessonRow({
  lesson,
  number,
  isNext,
  href,
  onOpen,
  onGenerate,
}: {
  lesson: IndexedLesson
  number: number
  isNext: boolean
  href: string | null
  onOpen: (path: VaultPath, beside: boolean) => void
  onGenerate: () => void
}) {
  const Mark = lesson.done ? CircleCheck : Circle
  const details = [
    lesson.activities.length === 0 ? null : text.course.activities(lesson.activities.length),
    lesson.brokenActivities === 0 ? null : text.course.brokenActivities(lesson.brokenActivities),
  ].filter((detail): detail is string => detail !== null)
  return (
    <li
      className="crs-lesson"
      data-done={lesson.done || undefined}
      data-pending={lesson.path === null || undefined}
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
      {href === null || lesson.path === null ? (
        <span className="crs-lesson-title">
          {lesson.title}
          <span className="crs-lesson-pending">{text.course.pending}</span>
        </span>
      ) : (
        <a
          className="crs-lesson-title"
          href={href}
          onClick={(event) => {
            event.preventDefault()
            if (lesson.path !== null) onOpen(lesson.path, withModifier(event))
          }}
        >
          {lesson.title}
          {lesson.issues.length > 0 ? (
            <CircleAlert className="crs-row-alert" aria-label={text.broken} />
          ) : null}
        </a>
      )}
      <span className="crs-lesson-details">{details.join(' · ')}</span>
      {lesson.path === null ? (
        <Button size="sm" variant="ghost" icon={<Sparkles />} onClick={onGenerate}>
          {text.course.generate}
        </Button>
      ) : null}
    </li>
  )
}
