import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { TooltipProvider } from '@/ui'
import { TAB } from '@/ui/testing/keys'
import type { StudyStep } from './plan'
import { advance, startStudy, type StudyState } from './session'
import { StudyScreen } from './StudyScreen'
import { StudyStrip } from './StudyStrip'

// The strip and the screen of Estudar agora over a session the test drives: the steps with the
// current one marked, what a screen reader hears, and the session done by keyboard.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const NOW = Date.parse('2026-12-06T18:00:00.000Z')
const steps: StudyStep[] = [
  { kind: 'review', due: 2, fresh: 1 },
  {
    kind: 'problem',
    dir: 'problems/ilhas',
    path: 'problems/ilhas/problem.md',
    title: 'Ilhas',
    reason: 'untried',
  },
  { kind: 'empty', of: 'lesson', reason: 'no-course' },
]

function mount(node: ReactNode): void {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  flushSync(() => {
    root?.render(<TooltipProvider>{node}</TooltipProvider>)
  })
}

describe('StudyStrip', () => {
  it('marks the current step, says it, and leaves an empty step out', async () => {
    const calls: string[] = []
    const state = startStudy(steps, NOW, { reviewsBefore: 0, focusId: null })
    mount(
      <StudyStrip
        state={state}
        complete={false}
        status="3 min de 10 min"
        completeMessage={null}
        away={false}
        onNext={() => calls.push('next')}
        onBack={() => calls.push('back')}
        onEnd={() => calls.push('end')}
      />,
    )
    const strip = page.getByRole('region', { name: 'Sessão de estudo' })
    await expect.element(strip).toBeVisible()
    const items = strip.getByRole('listitem')
    expect(items.elements()).toHaveLength(2)
    await expect.element(items.nth(0)).toHaveAttribute('aria-current', 'step')
    await expect.element(strip.getByRole('status')).toHaveTextContent('Etapa 1 de 2: Revisões.')
    // Not over yet: the step can be skipped, by keyboard as by pointer.
    await userEvent.keyboard(TAB)
    await expect.element(strip.getByRole('button', { name: 'Pular etapa' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(TAB)
    await expect.element(strip.getByRole('button', { name: 'Encerrar estudo' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(calls).toEqual(['next', 'end'])
  })

  it('offers the next step once the work is over, and says what closed it', async () => {
    const state = advance(
      startStudy(steps, NOW, { reviewsBefore: 0, focusId: null }),
      NOW + 1,
      'done',
    )
    mount(
      <StudyStrip
        state={state}
        complete
        status="Tentativa concluída."
        completeMessage="Tentativa concluída."
        away
        onNext={() => undefined}
        onBack={() => undefined}
        onEnd={() => undefined}
      />,
    )
    const strip = page.getByRole('region', { name: 'Sessão de estudo' })
    await expect.element(strip.getByRole('status')).toHaveTextContent('Tentativa concluída.')
    // The last step with something to do: the action ends the session.
    await expect.element(strip.getByRole('button', { name: 'Terminar' })).toBeVisible()
    await expect.element(strip.getByRole('button', { name: 'Voltar à etapa' })).toBeVisible()
    await expect.element(strip.getByRole('listitem').nth(1)).toHaveAttribute('aria-current', 'step')
  })
})

describe('StudyScreen', () => {
  const props = {
    plan: { status: 'ready' as const, steps },
    focusRunning: false,
    starting: false,
    onRetry: () => undefined,
    onGoToStep: () => undefined,
    onEnd: () => undefined,
    onDismiss: () => undefined,
    onAgain: () => undefined,
  }

  it('says the plan in a sentence, lists every step and starts by keyboard', async () => {
    let started = 0
    mount(
      <StudyScreen
        {...props}
        state={null}
        onStart={() => {
          started++
        }}
      />,
    )
    await expect
      .element(page.getByText('3 revisões e o problema Ilhas, nesta ordem.'))
      .toBeVisible()
    const list = page.getByRole('list', { name: 'Etapas' })
    expect(list.getByRole('listitem').elements()).toHaveLength(3)
    await expect
      .element(list.getByRole('listitem').nth(2))
      .toMatchTextContent(/Sem nada para fazer/)
    const start = page.getByRole('button', { name: 'Começar' })
    ;(start.element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')
    expect(started).toBe(1)
  })

  it('sums up a session that ended', async () => {
    let state: StudyState = startStudy(steps, NOW, { reviewsBefore: 0, focusId: null })
    state = advance(state, NOW + 8 * 60_000, 'done', { reviews: 3 })
    state = advance(state, NOW + 20 * 60_000, 'skipped')
    mount(<StudyScreen {...props} state={state} onStart={() => undefined} />)
    await expect
      .element(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' }))
      .toBeVisible()
    await expect.element(page.getByText('20 min de estudo, 1 etapa feita de 2.')).toBeVisible()
    await expect.element(page.getByText('3 revisões feitas.')).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Voltar ao Início' })).toHaveFocus()
  })
})
