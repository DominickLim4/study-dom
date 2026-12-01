import { useLayoutEffect } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { registerCommands } from './registry'
import { useGlobalShortcuts } from './useShortcuts'

let root: Root | undefined
let unregister: (() => void) | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  unregister?.()
  unregister = undefined
  document.body.replaceChildren()
})

function Shortcuts() {
  useGlobalShortcuts(false)
  return <p>shell</p>
}

/** Presses the key in the same commit that puts the screen on the page, before the browser paints it. */
function PressOnCommit() {
  useLayoutEffect(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true }),
    )
  }, [])
  return null
}

describe('global shortcuts', () => {
  it('handles a key pressed as soon as the screen is on the page', () => {
    let runs = 0
    unregister = registerCommands([
      {
        id: 'test.toggle',
        title: 'Toggle',
        shortcut: 'Mod+B',
        run: () => {
          runs += 1
        },
      },
    ])
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    flushSync(() => {
      root?.render(
        <>
          <Shortcuts />
          <PressOnCommit />
        </>,
      )
    })

    expect(runs).toBe(1)
  })
})
