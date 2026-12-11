import type { ModuleMenu } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { heading, quiet, separator, withMeta, type MenuBarEntry } from '@/ui/menu-bar-entries'
import { DIFFICULTIES, type Difficulty } from '@/vault'
import { facets } from './filters'
import { problemsLabels } from './labels'
import type { ProblemsLocation } from './places'

// Problemas' menu in the menu bar: its topics and its difficulties with their counts (submenus,
// the topics cut with "Ver todos") and the problems tried last. Read in the background from the
// vault's index, again after an attempt (the event log), so this file loads when the bar is shown,
// never with ./module.

const text = problemsLabels.menu

/** The problems the menu lists as recent. */
const RECENT_PROBLEMS = 6

/** What the menu lists: how many problems, their topics and difficulties, the latest tried. */
export interface ProblemsSummary {
  total: number
  topics: { label: string; count: number }[]
  difficulties: { value: Difficulty; count: number }[]
  recent: { dir: VaultPath; title: string }[]
}

export function problemsSummary(problems: Parameters<typeof facets>[0]): ProblemsSummary {
  const counts = new Map<Difficulty, number>()
  for (const problem of problems) {
    if (problem.difficulty !== undefined) {
      counts.set(problem.difficulty, (counts.get(problem.difficulty) ?? 0) + 1)
    }
  }
  const recent = [...problems]
    .sort(
      (a, b) => (b.lastAttemptAt ?? '').localeCompare(a.lastAttemptAt ?? '') || b.mtime - a.mtime,
    )
    .slice(0, RECENT_PROBLEMS)
    .map(({ dir, title }) => ({ dir, title }))
  return {
    total: problems.length,
    topics: facets(problems).topics.map(({ label, count }) => ({ label, count })),
    difficulties: DIFFICULTIES.map((value) => ({ value, count: counts.get(value) ?? 0 })),
    recent,
  }
}

const all: ProblemsLocation = { kind: 'list' }

export const menu: ModuleMenu<ProblemsLocation, ProblemsSummary> = {
  read: async ({ index }) => problemsSummary(await index.problems()),
  log: true,
  entries: (context, problems) => {
    if (problems === null) return [quiet('problems-loading', text.reading)]
    if (problems.total === 0) return [quiet('problems-none', text.none)]
    const byTopic: MenuBarEntry = {
      ...context.item('problems-topics', text.byTopic, all),
      // A submenu: never the place on screen itself.
      current: false,
      children: () =>
        problems.topics.length === 0
          ? [quiet('problems-topics-none', text.noTopics)]
          : context.capped(
              'problems-topics',
              problems.topics.map((topic) =>
                withMeta(
                  context.item(`topic:${topic.label}`, topic.label, {
                    kind: 'list',
                    topic: topic.label,
                  }),
                  topic.count.toLocaleString('pt-BR'),
                  text.countSpoken(topic.label, topic.count),
                ),
              ),
              all,
            ),
    }
    const byDifficulty: MenuBarEntry = {
      ...context.item('problems-difficulty', text.byDifficulty, all),
      current: false,
      children: () =>
        problems.difficulties.map(({ value, count }) =>
          withMeta(
            context.item(`difficulty:${value}`, text.difficulty[value], {
              kind: 'list',
              difficulty: value,
            }),
            count.toLocaleString('pt-BR'),
            text.countSpoken(text.difficulty[value], count),
          ),
        ),
    }
    const entries: MenuBarEntry[] = [byTopic, byDifficulty]
    if (problems.recent.length > 0) {
      entries.push(
        separator('problems-sep'),
        heading('problems-recent', text.recent),
        ...problems.recent.map((problem) =>
          context.item(`problem:${problem.dir}`, problem.title, {
            kind: 'problem',
            dir: problem.dir,
          }),
        ),
      )
    }
    return entries
  },
}
