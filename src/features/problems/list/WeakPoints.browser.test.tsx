import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Measured } from '@/session'
import { TooltipProvider } from '@/ui'
import { newAttemptEvent } from '@/vault/log/events'
import { patternReport, type PatternProblem, type PatternReport } from '@/vault'
import { WeakPoints } from './WeakPoints'

// The "Pontos fracos" panel over reports the test builds with the real patternReport.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const NOW = new Date('2026-12-06T15:00:00.000Z')

const problem = (slug: string, patterns: string[]): PatternProblem => ({
  path: `problems/${slug}/problem.md`,
  dir: `problems/${slug}`,
  title: slug,
  id: `P-${slug}`,
  patterns,
})

let clock = Date.UTC(2026, 11, 1, 12)
const attempt = (slug: string, passed: number, minutes = 10) =>
  newAttemptEvent(
    {
      problem: `P-${slug}`,
      solution: 'a.py',
      lang: 'py',
      passed,
      total: 1,
      durationMs: minutes * 60_000,
    },
    'web-test',
    new Date((clock += 60_000)),
  )

function report(): PatternReport {
  return patternReport(
    [
      problem('soma', ['Hash map']),
      problem('pares', ['Hash map']),
      problem('janela', ['Janela deslizante']),
      problem('ponteiros', ['Dois ponteiros']),
    ],
    [attempt('soma', 1), attempt('pares', 0), attempt('janela', 1), attempt('ponteiros', 1)],
    NOW,
    { timeZone: 'UTC' },
  )
}

interface Calls {
  patterns: (string | null)[]
  practice: string[]
}

function render(data: Measured<PatternReport>, pattern: string | null = null): Calls {
  const calls: Calls = { patterns: [], practice: [] }
  root ??= createRoot(document.body.appendChild(document.createElement('div')))
  root.render(
    <TooltipProvider>
      <WeakPoints
        data={data}
        pattern={pattern}
        onPattern={(value) => calls.patterns.push(value)}
        onPractice={(dir) => calls.practice.push(dir)}
      />
    </TooltipProvider>,
  )
  return calls
}

describe('weak points', () => {
  it('lists the patterns weakest first, each with its numbers in words', async () => {
    render({ status: 'ready', value: report() })
    const list = page.getByRole('list', { name: 'Padrões, do mais fraco ao mais forte' })
    await expect.element(list).toBeVisible()
    const names = [...document.querySelectorAll('.prob-weak-name')].map((item) => item.textContent)
    expect(names).toEqual(['Hash map', 'Dois ponteiros', 'Janela deslizante'])
    await expect
      .element(page.getByRole('meter', { name: 'Resolvidos em Hash map' }))
      .toHaveAttribute('aria-valuetext', '1 de 2 resolvidos')
    await expect
      .element(page.getByText('1 de 2 de primeira · mediana 10 min · praticado há 5 dias'))
      .toBeVisible()
  })

  it('a pattern name applies the filter, and again takes it off', async () => {
    const calls = render({ status: 'ready', value: report() }, 'hash map')
    const name = page.getByRole('button', { name: 'Hash map' })
    await expect.element(name).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(name)
    await userEvent.click(page.getByRole('button', { name: 'Dois ponteiros' }))
    expect(calls.patterns).toEqual([null, 'Dois ponteiros'])
  })

  it('"Praticar" opens the problem picked for the weakest pattern, and names it', async () => {
    const calls = render({ status: 'ready', value: report() })
    await expect
      .element(page.getByText('Para praticar: pares de Hash map · tentado e ainda não resolvido'))
      .toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Praticar' }))
    expect(calls.practice).toEqual(['problems/pares'])
  })

  it('says honestly that there is too little to compare, and does not rank', async () => {
    const few = patternReport(
      [problem('soma', ['Hash map']), problem('pares', ['Hash map'])],
      [attempt('soma', 1)],
      NOW,
      { timeZone: 'UTC' },
    )
    render({ status: 'ready', value: few })
    await expect
      .element(
        page.getByText('Ainda é pouco para comparar: tente 3 problemas com padrão. Até agora, 1.'),
      )
      .toBeVisible()
    expect(document.querySelector('.prob-weak-rows')).toBeNull()
    // There is still a problem to start with.
    await expect.element(page.getByRole('button', { name: 'Praticar' })).toBeVisible()
  })

  it('without patterns, says how to get them', async () => {
    render({
      status: 'ready',
      value: patternReport([problem('soma', [])], [], NOW, { timeZone: 'UTC' }),
    })
    await expect.element(page.getByText(/Dê um padrão aos problemas/u)).toBeVisible()
    expect(document.querySelector('.prob-weak-rows')).toBeNull()
  })
})
