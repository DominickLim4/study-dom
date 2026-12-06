import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { TooltipProvider } from '@/ui'
import type { HealthFinding, HealthReport } from '@/vault'
import { HealthScreen, SHOWN_AT_FIRST, type BrokenLink, type FindingPlace } from './HealthScreen'

// Saúde dos dados over a report the test hands in: the sentence that sums it up, a section per
// kind with its count, each finding a link to where it is, "Criar a nota" for a broken link, and
// the calm state of a vault with nothing to tidy.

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

const broken: BrokenLink = {
  kind: 'broken-link',
  path: 'notes/Grafos.md',
  title: 'Grafos',
  target: 'Árvores',
  embed: false,
  line: 2,
  occurrence: 0,
  context: 'veja [[Árvores]]',
}

const report: HealthReport = {
  total: 4,
  groups: [
    {
      kind: 'broken-link',
      count: 2,
      findings: [
        broken,
        { ...broken, target: 'mapa.png', embed: true, line: 5, occurrence: 0, context: '' },
      ],
    },
    {
      kind: 'orphan',
      count: 1,
      findings: [{ kind: 'orphan', path: 'notes/Solta.md', title: 'Solta' }],
    },
    {
      kind: 'reading',
      count: 1,
      findings: [
        {
          kind: 'reading',
          path: 'reading/Palestra.md',
          title: 'Palestra',
          issues: [{ field: 'url', message: 'not an http(s) link' }],
        },
      ],
    },
  ],
}

interface Calls {
  opened: FindingPlace[]
  created: BrokenLink[]
}

function screen(data: Parameters<typeof HealthScreen>[0]['data'], calls: Calls) {
  return (
    <HealthScreen
      data={data}
      onRetry={() => undefined}
      placeHref={(place) => `#/note/${'path' in place.finding ? place.finding.path : ''}`}
      onOpen={(place) => calls.opened.push(place)}
      onCreateNote={(finding) => calls.created.push(finding)}
    />
  )
}

describe('HealthScreen', () => {
  it('sums the report up, then a section per kind with its count and what it lists', async () => {
    mount(screen({ status: 'ready', report }, { opened: [], created: [] }))
    await expect
      .element(page.getByRole('heading', { level: 1, name: 'Saúde dos dados' }))
      .toBeVisible()
    await expect
      .element(
        page.getByText(
          '4 coisas para arrumar: 2 links quebrados, 1 nota solta e 1 leitura com problema.',
        ),
      )
      .toBeVisible()
    const sections = page.getByRole('heading', { level: 2 }).elements()
    expect(sections.map((heading) => heading.textContent)).toEqual([
      'Links quebrados2',
      'Notas soltas1',
      'Leituras com problema1',
    ])
    await expect
      .element(page.getByRole('region', { name: /Notas soltas/ }))
      .toHaveAccessibleDescription(/Diário, blog, roadmaps/)
    await expect.element(page.getByText('o link não é http nem https e foi ignorado')).toBeVisible()
  })

  it('opens a finding where it is, and offers "Criar a nota" only for a link to a note', async () => {
    const calls: Calls = { opened: [], created: [] }
    mount(screen({ status: 'ready', report }, calls))
    const links = page.getByRole('region', { name: /Links quebrados/ })
    await expect.element(links.getByText('Linha 3')).toBeVisible()
    await expect.element(links.getByText('Procura “Árvores”')).toBeVisible()
    await expect.element(links.getByText('Mostra “mapa.png”')).toBeVisible()
    const create = page.getByRole('button', { name: 'Criar a nota “Árvores”, citada em Grafos' })
    // An embedded image is not a note to create.
    expect(page.getByRole('button', { name: /^Criar a nota/ }).elements()).toHaveLength(1)
    await create.click()
    expect(calls.created).toEqual([broken])
    const place = links.getByRole('link', { name: 'Grafos' }).first()
    await expect.element(place).toHaveAttribute('href', '#/note/notes/Grafos.md')
    await place.click()
    expect(calls.opened).toEqual([{ finding: broken }])
  })

  it('shows the first findings of a long section and the rest on request', async () => {
    const many: HealthFinding[] = Array.from({ length: SHOWN_AT_FIRST + 3 }, (_, at) => ({
      kind: 'orphan',
      path: `notes/n${String(at)}.md`,
      title: `Nota ${String(at)}`,
    }))
    mount(
      screen(
        {
          status: 'ready',
          report: {
            total: many.length,
            groups: [{ kind: 'orphan', count: many.length, findings: many }],
          },
        },
        { opened: [], created: [] },
      ),
    )
    expect(page.getByRole('listitem').elements()).toHaveLength(SHOWN_AT_FIRST)
    await page
      .getByRole('button', { name: `Mostrar todos (${String(SHOWN_AT_FIRST + 3)})` })
      .click()
    expect(page.getByRole('listitem').elements()).toHaveLength(SHOWN_AT_FIRST + 3)
  })

  it('says it calmly when there is nothing to tidy', async () => {
    mount(
      screen({ status: 'ready', report: { total: 0, groups: [] } }, { opened: [], created: [] }),
    )
    await expect.element(page.getByText('Tudo em ordem.')).toBeVisible()
    expect(page.getByRole('heading', { level: 2 }).elements()).toHaveLength(0)
  })

  it('says it is reading while the report is made', async () => {
    mount(screen({ status: 'loading' }, { opened: [], created: [] }))
    await expect.element(page.getByRole('status')).toHaveTextContent('Conferindo seus dados…')
  })

  it('offers to try again when the report could not be made', async () => {
    mount(screen({ status: 'error' }, { opened: [], created: [] }))
    const alert = page
      .getByRole('alert')
      .filter({ hasText: 'Não foi possível conferir seus dados.' })
    await expect.element(alert).toBeVisible()
    await expect.element(alert.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
  })
})
