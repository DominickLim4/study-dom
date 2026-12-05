import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { createVault } from '@/vault'
import { createNotesRuntime, type NotesRuntime } from '@/features/notes/workspace/runtime'
import { NoteWriter } from './NoteWriter'

// The writer of a note in a page of its own (a lesson on its course's screen): its fixed toolbar
// follows the ARIA toolbar pattern (one tab stop, arrows, Home/End, Escape back to the text,
// Alt+F10 from the text), and text typed just before the writer goes (another lesson, another
// mode, the pane closing) is on disk afterwards (L7).

const PATH: VaultPath = 'courses/c/01-aula.md'
const FILE = '---\ntype: lesson\ntitle: "Aula"\n---\nTexto da aula.\n'

let root: Root | undefined
let runtime: NotesRuntime | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  runtime?.dispose()
  runtime = undefined
  document.body.replaceChildren()
})

async function mount(): Promise<{ fs: VaultFS; host: HTMLElement; unmount: () => void }> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  const vault = await createVault(fs)
  await fs.write(PATH, FILE)
  runtime = createNotesRuntime({
    vaultId: vault.info.vaultId,
    fs,
    local: platform.local,
    recovery: null,
    index: () => null,
    subscribeIndex: () => () => undefined,
    registerPendingWrite: () => () => undefined,
  })
  const host = document.createElement('div')
  host.style.width = '900px'
  document.body.append(host)
  root = createRoot(host)
  const current = runtime
  root.render(
    <NoteWriter
      runtime={current}
      path={PATH}
      title="Aula"
      apple={false}
      open={() => undefined}
      announce={() => undefined}
    />,
  )
  return {
    fs,
    host,
    unmount: () => {
      root?.unmount()
      root = undefined
    },
  }
}

function textbox(host: HTMLElement): HTMLElement {
  const element = host.querySelector<HTMLElement>('[role="textbox"]')
  if (element === null) throw new Error('no editor')
  return element
}

function tabStops(host: HTMLElement): HTMLElement[] {
  return Array.from(host.querySelectorAll<HTMLElement>('[role="toolbar"] [data-tool]')).filter(
    (control) => control.tabIndex === 0,
  )
}

describe('the writer’s toolbar', () => {
  it('is one tab stop, moved by arrows and Home/End, left with Escape and reached with Alt+F10', async () => {
    const { host } = await mount()
    await vi.waitFor(() => {
      expect(host.querySelector('[role="toolbar"] [data-tool="bold"]')).not.toBeNull()
    })
    const toolbar = host.querySelector<HTMLElement>('[role="toolbar"]')
    expect(toolbar?.getAttribute('aria-label')).toBe('Formatação do texto')
    expect(tabStops(host)).toHaveLength(1)

    textbox(host).focus()
    await userEvent.keyboard('{Alt>}{F10}{/Alt}')
    const first = tabStops(host)[0]
    expect(document.activeElement).toBe(first)
    expect(first?.dataset['tool']).toBe('level')

    await userEvent.keyboard('{ArrowRight}')
    expect((document.activeElement as HTMLElement).dataset['tool']).toBe('bold')
    expect(tabStops(host).map((control) => control.dataset['tool'])).toEqual(['bold'])
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    // Wraps around from the first control to the last one.
    const last = Array.from(host.querySelectorAll<HTMLElement>('[role="toolbar"] [data-tool]'))
      .filter((control) => !(control as HTMLButtonElement).disabled)
      .at(-1)
    expect(document.activeElement).toBe(last)
    await userEvent.keyboard('{Home}')
    expect((document.activeElement as HTMLElement).dataset['tool']).toBe('level')
    await userEvent.keyboard('{End}')
    expect(document.activeElement).toBe(last)

    await userEvent.keyboard('{Escape}')
    expect(document.activeElement).toBe(textbox(host))
    // Back by Tab order: still one stop, the control used last.
    expect(tabStops(host)).toHaveLength(1)
  })

  it('formats the selection and keeps it in the text', async () => {
    const { host, fs } = await mount()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-tool="bold"]')).not.toBeNull()
    })
    const editor = textbox(host)
    await userEvent.tripleClick(editor.querySelector('p') ?? editor)
    host.querySelector<HTMLButtonElement>('[data-tool="bold"]')?.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-tool="bold"]')?.getAttribute('aria-pressed')).toBe('true')
    })
    await vi.waitFor(async () => {
      expect((await fs.readText(PATH)).text).toContain('**Texto da aula.**')
    })
  })
})

describe('text typed just before the writer goes (L7)', () => {
  it('is saved when the writer is unmounted at once, as on changing lesson or mode', async () => {
    const { host, fs, unmount } = await mount()
    await vi.waitFor(() => {
      expect(host.querySelector('[role="textbox"]')).not.toBeNull()
    })
    await userEvent.click(textbox(host))
    await userEvent.keyboard('{End} Recém-digitado.')
    // Gone before the save delay ran out.
    unmount()
    await vi.waitFor(async () => {
      expect((await fs.readText(PATH)).text).toContain('Texto da aula. Recém-digitado.')
    })
  })
})
