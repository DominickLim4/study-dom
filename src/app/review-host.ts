import { useEffect } from 'react'
import { registerCommands } from './commands/registry'
import { navigate } from './router'
import { strings } from './strings'

// Revisão loads on first use: the session screen and its state. The queue itself is computed in
// the index worker, so nothing here or there brings the scheduler to the page.

export type ReviewModule = typeof import('@/features/review')

let modulePromise: Promise<ReviewModule> | null = null

export function loadReviewModule(): Promise<ReviewModule> {
  modulePromise ??= import('@/features/review').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

/** The review commands of the palette; registered while a vault is open. */
export function useReviewCommands(): void {
  useEffect(
    () =>
      registerCommands([
        {
          id: 'nav.review',
          title: strings.commands.goReview,
          group: strings.commands.groups.navigation,
          keywords: ['revisao', 'revisar', 'cartoes', 'flashcards', 'review'],
          run: () => {
            navigate({ name: 'review', start: false })
          },
        },
        {
          id: 'review.start',
          title: strings.commands.startReview,
          group: strings.commands.groups.review,
          keywords: ['revisao', 'revisar', 'comecar', 'cartoes', 'sessao', 'review'],
          run: () => {
            navigate({ name: 'review', start: true })
          },
        },
      ]),
    [],
  )
}
