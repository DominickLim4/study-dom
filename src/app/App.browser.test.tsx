import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { App } from './App'

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

describe('App in a real browser', () => {
  it('mounts and shows the app name as the main heading', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    root.render(<App />)

    const heading = page.getByRole('main').getByRole('heading', { level: 1, name: 'study-dom' })
    await expect.element(heading).toBeVisible()
  })
})
