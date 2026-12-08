import { Channel, invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { sep } from '@tauri-apps/api/path'
import { z } from 'zod'
import type { AppLocation, DesktopShell, DesktopSystem, ShellMenuCommand } from '@/platform/types'

// The installed app's window and the system around it. On a Mac the page draws the title bar (the
// system's three buttons sit over its top bar), the system's menu bar offers some of the app's
// commands, and quitting asks the page first so nothing typed is lost. On Windows the system draws
// the title bar and none of that applies: the shell sends nothing and these do nothing.

/** The app is built for Windows and macOS only: the path separator tells which this is. */
export function currentSystem(): DesktopSystem {
  return sep() === '\\' ? 'windows' : 'macos'
}

/**
 * Room the three window buttons of macOS take at the left of the top bar: the shell places them
 * 18 px in (src-tauri/src/macos.rs), they span about 54 px (a little more on newer versions of the
 * system), and the bar's own content starts a step after them.
 */
const MAC_WINDOW_BUTTONS_WIDTH = 86

const shellEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('menu'),
    command: z.enum(['settings', 'new-note', 'palette', 'check-update', 'shortcuts']),
  }),
  z.object({ kind: z.literal('quit') }),
  z.object({ kind: z.literal('full-screen'), value: z.boolean() }),
])

export type ShellEvent = z.infer<typeof shellEventSchema>

const locationSchema = z.enum(['installed', 'disk-image', 'translocated'])

/** What inside a title bar keeps its own clicks instead of moving the window. */
const CONTROLS = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menubar"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="option"]',
  '[role="combobox"]',
  '[role="slider"]',
].join(', ')

/** Whether a press at `target` inside the title bar `region` moves the window. */
export function movesWindow(target: EventTarget | null, region: HTMLElement): boolean {
  if (!(target instanceof Element) || !region.contains(target)) return false
  const control = target.closest(CONTROLS)
  return control === null || !region.contains(control)
}

/** The red, green and blue of a CSS color, as the window takes it; null when it is not one. */
export function rgbOf(color: string): [number, number, number] | null {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return null
  context.fillStyle = '#010203'
  context.fillStyle = color
  // A color the canvas does not take leaves the marker in place.
  if (context.fillStyle === '#010203' && color.trim().toLowerCase() !== '#010203') return null
  context.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
  return [red, green, blue]
}

export function createTauriShell(system: DesktopSystem): DesktopShell {
  const menuListeners = new Set<(command: ShellMenuCommand) => void>()
  const fullScreenListeners = new Set<(fullScreen: boolean) => void>()
  let quitHandler: (() => Promise<boolean>) | null = null
  let quitting = false
  let lastBackground = ''

  async function answerQuit(): Promise<void> {
    if (quitting) return
    quitting = true
    let quit = true
    try {
      quit = quitHandler === null ? true : await quitHandler().catch(() => false)
    } finally {
      quitting = false
      await invoke('shell_quit_answer', { quit }).catch(() => undefined)
    }
  }

  function receive(message: unknown): void {
    const parsed = shellEventSchema.safeParse(message)
    if (!parsed.success) return
    const event = parsed.data
    if (event.kind === 'menu') for (const listener of menuListeners) listener(event.command)
    else if (event.kind === 'full-screen') {
      for (const listener of fullScreenListeners) listener(event.value)
    } else {
      // At once, before saving: a save to a slow disk may take longer than the shell waits for a
      // page that does not answer at all.
      void invoke('shell_quit_saving').catch(() => undefined)
      void answerQuit()
    }
  }

  if (system === 'macos') {
    const channel = new Channel<unknown>()
    channel.onmessage = receive
    void invoke('shell_listen', { onEvent: channel }).catch(() => undefined)
  }

  function dragRegion(element: HTMLElement): () => void {
    if (system !== 'macos') return () => undefined
    // A double click acts when the button comes up where it went down, as the system's title bar
    // does: moving away in between cancels it.
    let pressedAt: { x: number; y: number } | null = null
    const down = (event: MouseEvent) => {
      if (event.button !== 0 || !movesWindow(event.target, element)) return
      if (event.detail === 2) {
        pressedAt = { x: event.clientX, y: event.clientY }
        return
      }
      if (event.detail !== 1) return
      event.preventDefault()
      void getCurrentWindow()
        .startDragging()
        .catch(() => undefined)
    }
    const up = (event: MouseEvent) => {
      const at = pressedAt
      pressedAt = null
      if (event.button !== 0 || event.detail !== 2 || at === null) return
      if (at.x !== event.clientX || at.y !== event.clientY) return
      if (!movesWindow(event.target, element)) return
      void invoke('window_title_double_click').catch(() => undefined)
    }
    element.addEventListener('mousedown', down)
    element.addEventListener('mouseup', up)
    return () => {
      element.removeEventListener('mousedown', down)
      element.removeEventListener('mouseup', up)
    }
  }

  return {
    system,
    titleBar: system === 'macos' ? { buttonsWidth: MAC_WINDOW_BUTTONS_WIDTH } : null,
    // Checked on macOS 27 (scripts/macos-probe): from tauri://localhost the player answers 153.
    youtubePlays: system !== 'macos',
    onFullScreen(listener) {
      fullScreenListeners.add(listener)
      return () => {
        fullScreenListeners.delete(listener)
      }
    },
    dragRegion,
    onMenuCommand(listener) {
      menuListeners.add(listener)
      return () => {
        menuListeners.delete(listener)
      }
    },
    onQuit(handler) {
      quitHandler = handler
      return () => {
        if (quitHandler === handler) quitHandler = null
      }
    },
    async location(): Promise<AppLocation> {
      if (system !== 'macos') return 'installed'
      return locationSchema.parse(await invoke('app_location'))
    },
    setBackground(color) {
      if (system !== 'macos') return
      const rgb = rgbOf(color)
      if (rgb === null) return
      const key = rgb.join(',')
      if (key === lastBackground) return
      lastBackground = key
      const [red, green, blue] = rgb
      void invoke('window_background', { red, green, blue }).catch(() => undefined)
    },
    openInBrowser(url) {
      void invoke('open_in_browser', { url }).catch(() => undefined)
    },
  }
}
