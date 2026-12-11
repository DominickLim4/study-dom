import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  noteRanFromKeyboard,
  ranFromKeyboardWithin,
  getCommands,
  isAvailable,
  registerCommands,
  registerModuleCommands,
  runCommand,
  subscribeCommands,
  type Command,
} from './commands'
import { defineModule } from './module'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function command(id: string, extra: Partial<Command> = {}): Command {
  return { id, title: id, run: () => undefined, ...extra }
}

function register(commands: Command[]) {
  const unregister = registerCommands(commands)
  cleanups.push(unregister)
  return unregister
}

describe('command registry', () => {
  it('adds commands until they are unregistered', () => {
    const unregister = register([command('a'), command('b')])
    register([command('c')])

    expect(getCommands().map((entry) => entry.id)).toEqual(['a', 'b', 'c'])

    unregister()
    expect(getCommands().map((entry) => entry.id)).toEqual(['c'])
  })

  it('ignores a second unregister', () => {
    const unregister = register([command('a')])
    register([command('b')])

    unregister()
    unregister()

    expect(getCommands().map((entry) => entry.id)).toEqual(['b'])
  })

  it('refuses a duplicate id', () => {
    register([command('nav.home')])

    expect(() => registerCommands([command('nav.home')])).toThrow(/already registered/)
    expect(getCommands()).toHaveLength(1)
  })

  it('notifies subscribers on every change', () => {
    const listener = vi.fn()
    const stop = subscribeCommands(listener)

    const unregister = register([command('a')])
    unregister()
    stop()
    register([command('b')])

    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('keeps the same list between changes, so React can compare it', () => {
    register([command('a')])

    expect(getCommands()).toBe(getCommands())
  })

  it('offers a command only while its condition holds', () => {
    let ready = false
    const exportVault = command('vault.export', { when: () => ready })

    expect(isAvailable(command('always'))).toBe(true)
    expect(isAvailable(exportVault)).toBe(false)
    ready = true
    expect(isAvailable(exportVault)).toBe(true)
  })

  it('runs a command by id only when it is registered and available', () => {
    const ran: string[] = []
    let open = false
    register([
      command('menu.new', { run: () => void ran.push('new') }),
      command('menu.closed', { run: () => void ran.push('closed'), when: () => open }),
    ])
    expect(runCommand('menu.new')).toBe(true)
    expect(runCommand('menu.closed')).toBe(false)
    expect(runCommand('menu.missing')).toBe(false)
    open = true
    expect(runCommand('menu.closed')).toBe(true)
    expect(ran).toEqual(['new', 'closed'])
  })
})

describe('commands run from the keyboard', () => {
  it('remembers which command a key press ran, and when', () => {
    noteRanFromKeyboard('palette.toggle', 1_000)
    expect(ranFromKeyboardWithin('palette.toggle', 500, 1_300)).toBe(true)
    expect(ranFromKeyboardWithin('palette.toggle', 500, 1_600)).toBe(false)
    expect(ranFromKeyboardWithin('nav.settings', 500, 1_300)).toBe(false)
  })
})

describe('commands a module registers while something of it is mounted', () => {
  const probe = defineModule({ id: 'sonda', label: 'Sonda' })

  function registerFor(commands: Command[]) {
    const unregister = registerModuleCommands(probe, commands)
    cleanups.push(unregister)
    return unregister
  }

  it('refuses an id outside the module, registering none of the list', () => {
    for (const id of ['sondas.zerar', 'sonda', 'sonda.', 'nav.sonda', 'zerar']) {
      expect(() => registerFor([command('sonda.contar'), command(id)])).toThrow(
        `module "sonda": the command "${id}" must be "sonda.<name>"`,
      )
    }
    expect(getCommands()).toEqual([])
  })

  it('puts them under the module’s name unless a command names its group', () => {
    registerFor([command('sonda.zerar'), command('sonda.ir', { group: 'Navegação' })])

    expect(getCommands().map((entry) => [entry.id, entry.group])).toEqual([
      ['sonda.zerar', 'Sonda'],
      ['sonda.ir', 'Navegação'],
    ])
  })

  it('keeps what each command says and does', () => {
    const ran: string[] = []
    let open = false
    registerFor([
      command('sonda.zerar', {
        title: 'Zerar a sonda',
        run: () => void ran.push('zerar'),
        when: () => open,
      }),
    ])

    expect(getCommands()[0]?.title).toBe('Zerar a sonda')
    expect(runCommand('sonda.zerar')).toBe(false)
    open = true
    expect(runCommand('sonda.zerar')).toBe(true)
    expect(ran).toEqual(['zerar'])
  })

  it('takes them away with the function it returns', () => {
    register([command('palette.toggle')])
    const unregister = registerFor([command('sonda.zerar')])

    unregister()

    expect(getCommands().map((entry) => entry.id)).toEqual(['palette.toggle'])
  })
})
