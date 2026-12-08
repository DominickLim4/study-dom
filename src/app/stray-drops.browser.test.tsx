import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { ReorderList } from '@/ui/ReorderList'
import { TooltipProvider } from '@/ui/Tooltip'
import {
  mountEditor,
  testContext,
  unmountEditor,
} from '@/features/notes/editor/testing/mount-editor'
import { keepStrayDropsInPage } from './stray-drops'

// In the installed app a link or a file dropped where no part of the page takes it would make the
// window load it, and the app's page (with any text not saved yet) would be gone. The guard keeps
// such a drop in the page and leaves every drop the page's own drop zones take to them.

let stop: (() => void) | undefined
let root: Root | undefined

beforeEach(() => {
  stop = keepStrayDropsInPage(window)
})

afterEach(() => {
  stop?.()
  stop = undefined
  root?.unmount()
  root = undefined
  unmountEditor()
  document.body.replaceChildren()
})

function linkData(): DataTransfer {
  const data = new DataTransfer()
  data.setData('text/uri-list', 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC')
  data.setData('text/plain', 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC')
  return data
}

function fileData(type = 'text/plain'): DataTransfer {
  const data = new DataTransfer()
  data.items.add(new File(['x'], type === 'image/png' ? 'foto.png' : 'nota.txt', { type }))
  return data
}

/** Dispatches a drag event at the middle of `target`; returns whether nothing cancelled it. */
function drag(type: string, target: Element, data: DataTransfer, clientY?: number): boolean {
  const box = target.getBoundingClientRect()
  return target.dispatchEvent(
    new DragEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: box.left + Math.min(40, box.width / 2),
      clientY: clientY ?? box.top + box.height / 2,
      dataTransfer: data,
    }),
  )
}

function place(element: HTMLElement): HTMLElement {
  element.style.width = '300px'
  element.style.height = '80px'
  document.body.append(element)
  return element
}

describe('a drop no part of the page takes', () => {
  it('keeps a link dropped on the page from loading in the window', () => {
    const plain = place(document.createElement('div'))
    expect(drag('dragover', plain, linkData())).toBe(false)
    expect(drag('drop', plain, linkData())).toBe(false)
  })

  it('keeps a file dropped on the page, or on a text field, from loading in the window', () => {
    const plain = place(document.createElement('div'))
    const field = place(document.createElement('textarea'))
    for (const target of [plain, field]) {
      expect(drag('dragover', target, fileData())).toBe(false)
      expect(drag('drop', target, fileData())).toBe(false)
    }
  })

  it('leaves text dragged into a text field to the field', () => {
    const field = place(document.createElement('textarea'))
    const data = new DataTransfer()
    data.setData('text/plain', 'um trecho')
    expect(drag('dragover', field, data)).toBe(true)
    expect(drag('drop', field, data)).toBe(true)
  })

  it('stops guarding once stopped', () => {
    stop?.()
    stop = undefined
    const plain = place(document.createElement('div'))
    expect(drag('drop', plain, linkData())).toBe(true)
  })
})

function Topics({ initial }: { initial: string[] }) {
  const [items, setItems] = useState(initial)
  return (
    <ReorderList
      label="Tópicos"
      items={items}
      itemKey={(item) => item}
      itemName={(item) => item}
      renderItem={(item) => <span className="topic">{item}</span>}
      onMove={(from, to) => {
        setItems((current) => {
          const next = [...current]
          const [moved] = next.splice(from, 1)
          if (moved !== undefined) next.splice(to, 0, moved)
          return next
        })
      }}
    />
  )
}

describe('the drop zones of the page, with the guard on', () => {
  it('reorders a list by drag', async () => {
    const container = place(document.createElement('div'))
    container.style.height = 'auto'
    root = createRoot(container)
    root.render(
      <TooltipProvider>
        <Topics initial={['Grafos', 'Ilhas', 'Pilhas']} />
      </TooltipProvider>,
    )
    const handle = page.getByRole('button', { name: /^Pilhas, \d de \d: mover/u })
    await expect.element(handle).toBeVisible()
    const data = new DataTransfer()
    const element = handle.element()
    drag('dragstart', element, data, element.getBoundingClientRect().top + 4)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const first = container.querySelector('.topic')?.closest('li') ?? container
    const top = first.getBoundingClientRect().top + 2
    drag('dragover', first, data, top)
    drag('drop', first, data, top)

    await expect
      .poll(() => [...container.querySelectorAll('.topic')].map((topic) => topic.textContent))
      .toEqual(['Pilhas', 'Grafos', 'Ilhas'])
  })

  it('takes an image dropped into a note as an attachment', async () => {
    const added: File[] = []
    const { editor } = await mountEditor(
      createMemoryVaultFS(),
      'Um parágrafo.\n',
      testContext({
        addAttachment: (file) => {
          added.push(file)
          return Promise.resolve('attachments/foto.png')
        },
      }),
    )
    const paragraph = editor.view.dom.querySelector('p') ?? editor.view.dom

    expect(drag('drop', paragraph, fileData('image/png'))).toBe(false)

    await expect.poll(() => added.map((file) => file.name)).toEqual(['foto.png'])
  })
})
