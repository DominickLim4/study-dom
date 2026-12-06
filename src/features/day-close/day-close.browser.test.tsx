import { useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { TooltipProvider } from '@/ui'
import type { DayCloseFacts } from '@/vault'
import { CloseDayDialog, type DayCloseData, type DayCloseOutcome } from './CloseDayDialog'

// "Fechar o dia" over facts the test hands in: the day's numbers (zero as zero), the tasks done and
// those for tomorrow, "Como foi?", and what the dialog says when the daily note refuses the text.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

function mount(node: ReactNode): void {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  flushSync(() => {
    root?.render(<TooltipProvider>{node}</TooltipProvider>)
  })
}

const FACTS: DayCloseFacts = {
  focusMinutes: 45,
  reviews: 0,
  problemsTried: 3,
  problemsSolved: 2,
  lessons: 1,
  points: 87,
  tasksDone: ['Revisar BFS'],
  tasksTomorrow: [],
}

interface Calls {
  texts: string[]
  confirmed: string[]
  /** Each open or close the dialog asked for. */
  openChanges: boolean[]
}

function Harness({
  data,
  calls,
  answer = { closed: true },
  initial = '',
}: {
  data: DayCloseData
  calls: Calls
  answer?: DayCloseOutcome
  initial?: string
}) {
  const [text, setText] = useState(initial)
  const [open, setOpen] = useState(true)
  return (
    <CloseDayDialog
      open={open}
      onOpenChange={(next) => {
        calls.openChanges.push(next)
        setOpen(next)
      }}
      dateLabel="Domingo, 6 de dezembro"
      data={data}
      text={text}
      onTextChange={(next) => {
        calls.texts.push(next)
        setText(next)
      }}
      onConfirm={() => {
        calls.confirmed.push(text)
        return Promise.resolve(answer)
      }}
    />
  )
}

const calls = (): Calls => ({ texts: [], confirmed: [], openChanges: [] })

describe('CloseDayDialog', () => {
  it('shows the day, zero as zero, and the tasks, with the text field ready to type', async () => {
    mount(<Harness data={{ status: 'ready', facts: FACTS, closedBefore: false }} calls={calls()} />)
    const dialog = page.getByRole('dialog', { name: 'Fechar o dia' })
    await expect.element(dialog).toBeVisible()
    const facts = dialog.getByRole('definition')
    await expect.element(facts.nth(0)).toHaveTextContent('45 min')
    await expect.element(facts.nth(1)).toHaveTextContent('0')
    await expect.element(facts.nth(2)).toHaveTextContent('3 tentados, 2 resolvidos')
    await expect.element(dialog.getByText('Revisar BFS')).toBeVisible()
    await expect.element(dialog.getByText('Nada marcado para amanhã.')).toBeVisible()
    await expect.element(dialog.getByRole('textbox', { name: 'Como foi?' })).toHaveFocus()
  })

  it('keeps what is typed with the host, and closes the day with it', async () => {
    const seen = calls()
    mount(<Harness data={{ status: 'ready', facts: FACTS, closedBefore: false }} calls={seen} />)
    await userEvent.keyboard('Rendeu bem')
    expect(seen.texts.at(-1)).toBe('Rendeu bem')
    await page.getByRole('button', { name: 'Fechar o dia' }).click()
    await expect.poll(() => seen.openChanges).toEqual([false])
    expect(seen.confirmed).toEqual(['Rendeu bem'])
  })

  it('says why nothing was written and stays open with the text', async () => {
    const seen = calls()
    mount(
      <Harness
        data={{ status: 'ready', facts: FACTS, closedBefore: false }}
        calls={seen}
        initial={'```\naberto'}
        answer={{ closed: false, reason: 'blocked-text' }}
      />,
    )
    await page.getByRole('button', { name: 'Fechar o dia' }).click()
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('O texto deixa um bloco de código ou um comentário aberto.')
    expect(seen.openChanges).toEqual([])
    await expect
      .element(page.getByRole('textbox', { name: 'Como foi?' }))
      .toHaveValue('```\naberto')
  })

  it('tells that the day was closed already, and waits for the numbers before closing', async () => {
    mount(<Harness data={{ status: 'loading' }} calls={calls()} />)
    await expect.element(page.getByRole('button', { name: 'Fechar o dia' })).toBeDisabled()
    root?.render(
      <TooltipProvider>
        <Harness data={{ status: 'ready', facts: FACTS, closedBefore: true }} calls={calls()} />
      </TooltipProvider>,
    )
    await expect.element(page.getByText(/Você já fechou o dia hoje\./u)).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Fechar o dia' })).toBeEnabled()
  })
})
