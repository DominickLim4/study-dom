import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { LocalStore } from '@/platform/types'
import { registerCommands } from './commands/registry'
import { REVIEW_MIX_KEY, createDeviceValue, type DeviceValue } from './device-store'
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

const mixStores = new WeakMap<LocalStore, DeviceValue<boolean>>()

function mixStore(local: LocalStore): DeviceValue<boolean> {
  let store = mixStores.get(local)
  if (store === undefined) {
    store = createDeviceValue(local, REVIEW_MIX_KEY, (stored) => stored === true)
    mixStores.set(local, store)
  }
  return store
}

/**
 * "Misturar assuntos" of Revisão on this device (`review-mix` in platform.local; off by default):
 * undefined until it was read, so the switch never shows a value it does not have.
 */
export function useReviewMix(
  local: LocalStore,
): { on: boolean; onChange: (on: boolean) => void } | undefined {
  const store = mixStore(local)
  const on = useSyncExternalStore(store.subscribe, store.getSnapshot)
  return useMemo(
    () =>
      on === null
        ? undefined
        : {
            on,
            onChange: (next: boolean) => {
              void store.set(next)
            },
          },
    [on, store],
  )
}
