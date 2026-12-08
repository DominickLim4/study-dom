import { beforeEach, describe, expect, it, vi } from 'vitest'

// The installed app's updates over a stand-in for the updater plugin: what the page asks of it.

interface FakeUpdate {
  version: string
  closed: boolean
  installs: unknown[][]
  fail: Error | null
}

const plugin = vi.hoisted(() => {
  const state: {
    answer: { version: string } | null | Error | string
    checks: unknown[]
    made: FakeUpdate[]
    failInstall: Error | null
    shellCalls: string[]
  } = { answer: null, checks: [], made: [], failInstall: null, shellCalls: [] }
  return state
})

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: (options: unknown) => {
    plugin.checks.push(options)
    const answer = plugin.answer
    if (answer instanceof Error) return Promise.reject(answer)
    // The plugin itself rejects with its error's text, not an Error.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    if (typeof answer === 'string') return Promise.reject(answer)
    if (answer === null) return Promise.resolve(null)
    const update: FakeUpdate = {
      version: answer.version,
      closed: false,
      installs: [],
      fail: plugin.failInstall,
    }
    plugin.made.push(update)
    return Promise.resolve({
      version: update.version,
      downloadAndInstall: (...args: unknown[]) => {
        update.installs.push(args)
        return update.fail === null ? Promise.resolve() : Promise.reject(update.fail)
      },
      close: () => {
        update.closed = true
        return Promise.resolve()
      },
    })
  },
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string) => {
    plugin.shellCalls.push(command)
    return Promise.resolve(null)
  },
}))

const { createTauriAppUpdates } = await import('./app-updates')

beforeEach(() => {
  plugin.answer = null
  plugin.checks = []
  plugin.made = []
  plugin.failInstall = null
  plugin.shellCalls = []
})

describe('updates of the installed app', () => {
  it('answers null when this is the latest version', async () => {
    expect(await createTauriAppUpdates('windows').check()).toBeNull()
  })

  it('gives up on a look that takes too long', async () => {
    await createTauriAppUpdates('windows').check()
    expect(plugin.checks).toEqual([{ timeout: expect.any(Number) as number }])
    const { timeout } = plugin.checks[0] as { timeout: number }
    expect(timeout).toBeGreaterThan(0)
    expect(timeout).toBeLessThanOrEqual(60_000)
  })

  it('finds the new version and installs it through the plugin', async () => {
    plugin.answer = { version: '0.25.0' }
    const update = await createTauriAppUpdates('windows').check()
    expect(update?.version).toBe('0.25.0')
    await update?.install()
    expect(plugin.made[0]?.installs).toHaveLength(1)
    // A download that stalls fails instead of hanging the notice.
    const [, options] = plugin.made[0]?.installs[0] ?? []
    expect(options).toEqual({ timeout: expect.any(Number) as number })
  })

  it('reports a failed look and a failed installation to the caller', async () => {
    plugin.answer = new Error('network')
    await expect(createTauriAppUpdates('windows').check()).rejects.toThrow('network')
    plugin.answer = { version: '0.25.0' }
    plugin.failInstall = new Error('signature')
    const update = await createTauriAppUpdates('windows').check()
    await expect(update?.install()).rejects.toThrow('signature')
  })

  it.each(['windows', 'macos'] as const)(
    'takes a release without a build for this computer (%s) for no new version',
    async (system) => {
      // A release whose build for one system failed is published for the other one alone.
      plugin.answer =
        'None of the fallback platforms `["darwin-aarch64-app", "darwin-aarch64"]` were found in the response `platforms` object'
      expect(await createTauriAppUpdates(system).check()).toBeNull()
      plugin.answer =
        'the platform `windows-x86_64` was not found in the response `platforms` object'
      expect(await createTauriAppUpdates(system).check()).toBeNull()
    },
  )

  it('opens the app again on a Mac only when asked, after the new version is in place', async () => {
    // The page saves what was typed during the download between the two.
    plugin.answer = { version: '0.26.0' }
    const update = await createTauriAppUpdates('macos').check()
    await update?.install()
    expect(plugin.shellCalls).toEqual([])
    await update?.restart()
    expect(plugin.shellCalls).toEqual(['app_restart'])
  })

  it('leaves opening the app again to the installer on Windows', async () => {
    plugin.answer = { version: '0.26.0' }
    const update = await createTauriAppUpdates('windows').check()
    await update?.install()
    await update?.restart()
    expect(plugin.shellCalls).toEqual([])
  })

  it('does not open the app again when the installation failed', async () => {
    plugin.answer = { version: '0.26.0' }
    plugin.failInstall = new Error('signature')
    const update = await createTauriAppUpdates('macos').check()
    await expect(update?.install()).rejects.toThrow('signature')
    expect(plugin.shellCalls).toEqual([])
  })

  it('lets go of the version found before when it looks again', async () => {
    const updates = createTauriAppUpdates('windows')
    plugin.answer = { version: '0.25.0' }
    await updates.check()
    plugin.answer = { version: '0.25.1' }
    await updates.check()
    expect(plugin.made.map((made) => made.closed)).toEqual([true, false])
    plugin.answer = null
    await updates.check()
    expect(plugin.made.map((made) => made.closed)).toEqual([true, true])
  })
})
