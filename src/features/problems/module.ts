import { Braces } from 'lucide-react'
import { defineModule, go, type AnyModule } from '@/kernel'
import { pathKey } from '@/vault'
import { problemsLabels as text } from './labels'
import {
  PROBLEMS_FOLDER,
  PROBLEMS_ID,
  formatProblems,
  listPlace,
  parseProblems,
  problemOfPath,
  statementPath,
  type ProblemsLocation,
} from './places'
import { ProblemsProvider } from './provider'
import { newProblem } from './requests'

// Problemas (one folder of problems/ per problem: its statement, its code, its cases) as the app
// sees it before its screens are loaded: where it lives in the address bar, its commands, its
// place in the navigation, in "Novo", in the opening and in the menu bar, its guide, and the
// provider that keeps a problem's files, shows "Novo problema" and runs the focused workspace's
// tests from the palette. The screens come on demand from ./route. This file stays light: it never
// imports ./index, the screens, the guide, the runtime or CodeMirror.

export { PROBLEMS_ID, type ProblemsLocation } from './places'

export const problemsModule: AnyModule = defineModule<ProblemsLocation>({
  id: PROBLEMS_ID,
  label: text.name,
  route: {
    location: {
      parse: parseProblems,
      format: formatProblems,
      // A problem's statement, asked for as what it is, is its workspace.
      ofPath: problemOfPath,
      // The workspace is about its statement (the focus timer's subject).
      pathOf: (location) => (location.kind === 'problem' ? statementPath(location.dir) : null),
      // A workspace's pane is titled by the problem's folder; the list, by the area.
      title: (location) =>
        location.kind === 'problem' ? location.dir.slice(location.dir.indexOf('/') + 1) : null,
      // One editor for each problem: asked for again, the pane that shows it takes the focus.
      single: (location) => location.kind === 'problem',
      recentKey: (location) =>
        location.kind === 'problem' ? `problem:${pathKey(location.dir)}` : null,
      // The list, filtered or not; never a workspace.
      startsTour: (location) => location.kind === 'list',
    },
    load: () => import('./route').then((loaded) => ({ Screen: loaded.ProblemsRoute })),
    texts: { loading: text.loading, loadFailed: text.loadFailed },
    // The workspace's top strip is the pane's header.
    ownsHeader: (location) => location.kind === 'problem',
  },
  provider: { Provider: ProblemsProvider },
  nav: {
    group: 'practice',
    order: 10,
    icon: Braces,
    opening: { order: 50, text: text.opening },
  },
  menu: () => import('./menu'),
  commands: [
    {
      id: 'nav.problems',
      title: text.goProblems,
      group: 'navigation',
      area: true,
      keywords: ['problemas', 'algoritmos', 'leetcode', 'exercicios', 'problems'],
      run: () => {
        go(listPlace())
      },
    },
    {
      id: 'problems.new',
      title: text.newProblem,
      area: true,
      keywords: ['problema', 'algoritmo', 'leetcode', 'novo', 'criar', 'problem'],
      run: newProblem,
    },
  ],
  create: [{ command: 'problems.new', label: text.newItem, section: 1, order: 10 }],
  // Its guide keeps the id 'problems': the guides a device has seen stay seen.
  tour: {
    steps: [
      { ...text.tour.list, target: 'problems-list' },
      { ...text.tour.create, target: 'problems-new' },
      { ...text.tour.filters, target: 'problems-filters', optional: true },
      { ...text.tour.more, target: 'problems-more', optional: true },
      { ...text.tour.solve, target: null },
    ],
  },
  folders: [PROBLEMS_FOLDER],
})
