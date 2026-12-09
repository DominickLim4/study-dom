import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { useState } from 'react'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultPath } from '@/platform/types'
import { SessionProvider, createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache, createVault, whenIdle } from '@/vault'
import type { VaultIndexHandle } from '@/vault'
import type { TrashCourseOutcome } from '@/features/courses/services'
import { beginCourseWork } from '@/features/courses/work'
import { TrashCourseDialog } from './TrashCourseDialog'

// "Mover curso para a lixeira" in a real browser: the confirmation names the course and what goes
// with it, refuses while a course is being written on this page or when a lesson's text could not
// be saved (nothing moves, the dialog stays), and, once the course moved, hands the keyboard to
// the screen instead of to the button that went with it.

const DIR: VaultPath = 'courses/grafos'

let root: Root | undefined
let session: Session | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
})

async function mount(trash: (dir: VaultPath, title: string) => Promise<TrashCourseOutcome>) {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs)
  await fs.write(
    `${DIR}/course.md`,
    '---\ntype: course\nid: c-grafos\ntitle: Grafos\n---\n- [[01]]\n- [[02]]\n- [[03]]\n',
  )
  for (const name of ['01', '02']) {
    await fs.write(
      `${DIR}/${name}.md`,
      `---\ntype: lesson\nid: l-${name}\ncourse: c-grafos\n---\nTexto.\n`,
    )
  }
  await fs.write(`${DIR}/assets/a.png`, Uint8Array.of(0x89, 0x50))
  await fs.write(`${DIR}/assets/b.jpg`, Uint8Array.of(0xff, 0xd8))
  const made: { index: VaultIndexHandle | null } = { index: null }
  session = createSession(platform, {
    save: () => undefined,
    createIndex: (open) => {
      made.index = createIndex(open.fs, open.info.vaultId, createMemoryIndexCache())
      return made.index
    },
  })
  await session.open()
  if (made.index === null) throw new Error('no index')
  await whenIdle(made.index)
  const moved = vi.fn()

  function Harness() {
    const [asked, setAsked] = useState<VaultPath | null>(null)
    return (
      <>
        <h1 tabIndex={-1}>Cursos</h1>
        <button
          type="button"
          onClick={() => {
            setAsked(DIR)
          }}
        >
          Pedir
        </button>
        <TrashCourseDialog
          dir={asked}
          onOpenChange={(open) => {
            if (!open) setAsked(null)
          }}
          trash={trash}
          onClosed={(done) => {
            if (!done) {
              document.querySelector<HTMLElement>('button')?.focus()
              return
            }
            moved()
            document.querySelector<HTMLElement>('h1')?.focus()
          }}
        />
      </>
    )
  }
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  const current = session
  root.render(
    <SessionProvider session={current} storage={platform.storage}>
      <Harness />
    </SessionProvider>,
  )
  await page.getByRole('button', { name: 'Pedir' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Mover “Grafos” para a lixeira?' })
  await expect.element(dialog).toBeVisible()
  return { dialog, moved }
}

describe('moving a course to the trash', () => {
  it('names the course and what goes with it, and says it comes back from the trash', async () => {
    const trash = vi.fn(() => Promise.resolve<TrashCourseOutcome>({ ok: true }))
    const { dialog, moved } = await mount(trash)

    await expect
      .element(dialog)
      .toMatchTextContent(
        /com 2 aulas e 2 imagens da pasta\. Ele fica na Lixeira, em Notas › Lixeira/u,
      )
    await expect
      .element(dialog)
      .toMatchTextContent(/progresso, as revisões dos cartões e as marcas/u)
    await expect.element(page.getByRole('button', { name: 'Cancelar' })).toHaveFocus()

    await page.getByRole('button', { name: 'Mover para a lixeira' }).click()

    expect(trash).toHaveBeenCalledWith(DIR, 'Grafos')
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.element(page.getByRole('heading', { name: 'Cursos' })).toHaveFocus()
    expect(moved).toHaveBeenCalledOnce()
  })

  it('refuses while a course is being written on this page, and moves nothing', async () => {
    const trash = vi.fn(() => Promise.resolve<TrashCourseOutcome>({ ok: true }))
    const { dialog } = await mount(trash)
    const end = beginCourseWork()
    try {
      await page.getByRole('button', { name: 'Mover para a lixeira' }).click()
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/sendo importado ou criado agora/u)
      expect(trash).not.toHaveBeenCalled()
      await expect.element(dialog).toBeVisible()
    } finally {
      end()
    }
    await page.getByRole('button', { name: 'Mover para a lixeira' }).click()
    expect(trash).toHaveBeenCalledOnce()
  })

  it('says why when a lesson could not be saved, and stays open with the course whole', async () => {
    const trash = vi.fn(() => Promise.resolve<TrashCourseOutcome>({ ok: false, reason: 'unsaved' }))
    const { dialog, moved } = await mount(trash)

    await page.getByRole('button', { name: 'Mover para a lixeira' }).click()

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/texto que não pôde ser salvo.*nada foi movido/u)
    await expect.element(dialog).toBeVisible()
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(moved).not.toHaveBeenCalled()
    await expect.element(page.getByRole('button', { name: 'Pedir' })).toHaveFocus()
  })
})
