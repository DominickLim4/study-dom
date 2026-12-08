import { beforeEach, describe, expect, it, vi } from 'vitest'

// The installed app's window over a stand-in for the shell: what the page hears from it and what
// it answers.

const shell = vi.hoisted(() => {
  const state: {
    calls: { command: string; args: unknown }[]
    channel: { onmessage: (message: unknown) => void } | null
    separator: string
    location: unknown
  } = { calls: [], channel: null, separator: '/', location: 'installed' }
  return state
})

vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    onmessage: (message: unknown) => void = () => undefined
    constructor() {
      shell.channel = this
    }
  },
  invoke: (command: string, args: unknown) => {
    shell.calls.push({ command, args })
    if (command === 'app_location') return Promise.resolve(shell.location)
    return Promise.resolve(null)
  },
}))
vi.mock('@tauri-apps/api/path', () => ({ sep: () => shell.separator }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ startDragging: () => Promise.resolve() }),
}))

const { createTauriShell, currentSystem } = await import('./shell')

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const send = (message: unknown) => {
  shell.channel?.onmessage(message)
}
const answers = () =>
  shell.calls.filter((call) => call.command === 'shell_quit_answer').map((call) => call.args)

beforeEach(() => {
  shell.calls = []
  shell.channel = null
  shell.location = 'installed'
})

describe('the window of the app on a Mac', () => {
  it('knows the system by its path separator', () => {
    shell.separator = '/'
    expect(currentSystem()).toBe('macos')
    shell.separator = '\\'
    expect(currentSystem()).toBe('windows')
  })

  it('listens to the shell and passes on the menu commands', () => {
    const desktop = createTauriShell('macos')
    expect(shell.calls.map((call) => call.command)).toEqual(['shell_listen'])
    const chosen: string[] = []
    const stop = desktop.onMenuCommand((command) => chosen.push(command))
    send({ kind: 'menu', command: 'palette' })
    send({ kind: 'menu', command: 'format-disk' })
    send({ kind: 'nonsense' })
    stop()
    send({ kind: 'menu', command: 'settings' })
    expect(chosen).toEqual(['palette'])
  })

  it('says at once that it is saving, before the save ends', async () => {
    const desktop = createTauriShell('macos')
    desktop.onQuit(() => new Promise<boolean>(() => undefined))
    send({ kind: 'quit' })
    await settle()
    const commands = shell.calls.map((call) => call.command)
    expect(commands).toContain('shell_quit_saving')
    expect(commands).not.toContain('shell_quit_answer')
  })

  it('opens a web address in the browser through the shell', () => {
    const desktop = createTauriShell('macos')
    desktop.openInBrowser('https://accounts.spotify.com/authorize?client_id=x')
    expect(shell.calls.at(-1)).toEqual({
      command: 'open_in_browser',
      args: { url: 'https://accounts.spotify.com/authorize?client_id=x' },
    })
  })

  it('answers a request to quit with what saving answered', async () => {
    const desktop = createTauriShell('macos')
    desktop.onQuit(() => Promise.resolve(true))
    send({ kind: 'quit' })
    await settle()
    const stop = desktop.onQuit(() => Promise.resolve(false))
    send({ kind: 'quit' })
    await settle()
    desktop.onQuit(() => Promise.reject(new Error('the disk is full')))
    send({ kind: 'quit' })
    await settle()
    expect(answers()).toEqual([{ quit: true }, { quit: false }, { quit: false }])
    stop()
  })

  it('lets the app quit when nothing asks to save first', async () => {
    createTauriShell('macos')
    send({ kind: 'quit' })
    await settle()
    expect(answers()).toEqual([{ quit: true }])
  })

  it('tells when the window enters and leaves full screen', () => {
    const desktop = createTauriShell('macos')
    const seen: boolean[] = []
    desktop.onFullScreen((full) => seen.push(full))
    send({ kind: 'full-screen', value: true })
    send({ kind: 'full-screen', value: false })
    expect(seen).toEqual([true, false])
  })

  it('keeps room for the window buttons in the top bar and asks where it runs from', async () => {
    const desktop = createTauriShell('macos')
    expect(desktop.titleBar?.buttonsWidth).toBeGreaterThan(60)
    shell.location = 'translocated'
    expect(await desktop.location()).toBe('translocated')
    shell.location = 'somewhere'
    await expect(desktop.location()).rejects.toThrow()
  })
})

describe('the window of the app on Windows', () => {
  it('leaves the title bar, menus and quitting to the system, as before', async () => {
    const desktop = createTauriShell('windows')
    expect(desktop.titleBar).toBeNull()
    expect(await desktop.location()).toBe('installed')
    desktop.setBackground('#121311')
    expect(shell.calls).toEqual([])
  })
})
