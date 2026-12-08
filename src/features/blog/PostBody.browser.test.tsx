import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it } from 'vitest'
import '@/ui'
import type { HNode } from './html'
import { PostBody } from './PostBody'
import './blog.css'

// A post's lists in the app, under the app's reset (which takes every list's markers away): bullets
// and numbers come back, nested bullets change shape, and a task list keeps only its boxes.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const li = (text: string, ...rest: HNode[]): HNode => ({
  tag: 'li',
  attrs: {},
  children: [{ tag: 'p', attrs: {}, children: [text] }, ...rest],
})

const nodes: HNode[] = [
  {
    tag: 'ul',
    attrs: { class: 'bullets' },
    children: [
      li('um', { tag: 'ul', attrs: { class: 'inner' }, children: [li('dentro')] }),
      li('dois'),
    ],
  },
  { tag: 'ol', attrs: { class: 'numbers' }, children: [li('primeiro'), li('segundo')] },
  {
    tag: 'ul',
    attrs: { class: 'tasks' },
    children: [
      {
        tag: 'li',
        attrs: { class: 'task' },
        children: [{ tag: 'span', attrs: {}, children: ['☐'] }],
      },
    ],
  },
]

function marker(selector: string): string {
  const element = document.querySelector(selector)
  if (element === null) throw new Error(`no ${selector}`)
  return getComputedStyle(element).listStyleType
}

describe('PostBody lists', () => {
  it('shows bullets and numbers, a second shape when nested, and no marker on tasks', () => {
    const host = document.createElement('div')
    host.className = 'bl'
    document.body.append(host)
    root = createRoot(host)
    flushSync(() => {
      root?.render(<PostBody nodes={nodes} />)
    })
    expect(marker('.bl-post-body ul.bullets')).toBe('disc')
    expect(marker('.bl-post-body ul.inner')).toBe('circle')
    expect(marker('.bl-post-body ol.numbers')).toBe('decimal')
    expect(marker('.bl-post-body ul.tasks')).toBe('none')
  })
})
