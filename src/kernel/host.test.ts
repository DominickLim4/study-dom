import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  ModuleHostProvider,
  ModulePaneProvider,
  useModuleHost,
  usePane,
  type ModuleHost,
  type ModulePane,
} from './host'

const host: ModuleHost = {
  announce: () => undefined,
  record: () => Promise.resolve({ status: 'written', path: 'log/a.jsonl' }),
  OfflineHint: () => null,
  local: {
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  },
  markdown: () => Promise.resolve(() => ({ type: 'doc' })),
  builtInTheme: () => 'light',
}
const pane: ModulePane = {
  id: 'p1',
  room: false,
  focused: () => true,
  go: () => undefined,
  shownIn: () => null,
  focusOther: () => false,
}

function ShowsPorts() {
  const shown = useModuleHost()
  const { id } = usePane()
  return createElement('p', null, `${id} ${String(shown === host)}`)
}

describe('the ports a module’s screen uses', () => {
  it('give what the shell provides', () => {
    const html = renderToString(
      createElement(ModuleHostProvider, {
        host,
        children: createElement(ModulePaneProvider, { pane, children: createElement(ShowsPorts) }),
      }),
    )

    expect(html).toBe('<p>p1 true</p>')
  })

  it('say what is missing when the shell provides nothing', () => {
    expect(() => renderToString(createElement(ShowsPorts))).toThrow(/ModuleHostProvider/)
    expect(() =>
      renderToString(
        createElement(ModuleHostProvider, { host, children: createElement(ShowsPorts) }),
      ),
    ).toThrow(/usePane needs a pane/)
  })
})
