import { FlaskConical } from 'lucide-react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { SessionProvider, createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { defineModule, type ModuleCount } from '@/kernel'
import { startModules } from '@/app/modules'
import { useNavCounts } from './nav-counts'

// A module's count in the navigation (`nav.count`): read with the open vault's index and the day,
// kept by the module's area; read again a few seconds after a change in its folders (in any with
// `anywhere`), at once when the log changes (with `log`) and when the day turns.

let root: Root | undefined
let session: Session | undefined
let stop: (() => void) | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  stop?.()
  stop = undefined
  document.body.replaceChildren()
})

let order = 90

/** A module with only a count, in a place of its own in Prática, keeping the folder of its id. */
function counted(id: string, count: Partial<ModuleCount> & Pick<ModuleCount, 'read'>) {
  return defineModule({
    id,
    label: id,
    nav: {
      group: 'practice',
      order: order++,
      icon: FlaskConical,
      count: { spoken: (n) => `${String(n)} para hoje`, ...count },
    },
    folders: [id],
  })
}

function Counts({ today, logVersion }: { today: string; logVersion: number }) {
  const counts = useNavCounts(today, logVersion)
  return <output>{JSON.stringify(counts)}</output>
}

interface Mounted {
  session: Session
  show: (today: string, logVersion: number) => void
}

async function mount(modules: Parameters<typeof startModules>[0]): Promise<Mounted> {
  stop = startModules(modules)
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs)
  const current = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  session = current
  await current.open()
  const container = document.createElement('div')
  document.body.append(container)
  const made = createRoot(container)
  root = made
  const show = (today: string, logVersion: number) => {
    made.render(
      <SessionProvider session={current} storage={platform.storage}>
        <Counts today={today} logVersion={logVersion} />
      </SessionProvider>,
    )
  }
  show('2026-12-06', 0)
  return { session: current, show }
}

/** The counts the hook gives, by area. */
function shown(): Record<string, number | null> {
  return JSON.parse(document.querySelector('output')?.textContent ?? '{}') as Record<
    string,
    number | null
  >
}

const write = async (session: Session, path: string) => {
  const fs = session.vaultFs()
  if (fs === null) throw new Error('no vault')
  await fs.write(path, 'Uma nota.\n')
}

/** Past the 2 s the counts wait after a change before reading again. */
const pastTheWait = () => new Promise((resolve) => setTimeout(resolve, 3000))

describe('a module’s count in the navigation', () => {
  it('is read with the index and the day, kept by its area; a failed one is left out', async () => {
    const days: string[] = []
    await mount([
      counted('sonda', {
        read: (source, today) => {
          days.push(today)
          return source.index.tasks().then(() => 3)
        },
      }),
      counted('falha', { read: () => Promise.reject(new Error('unreadable')) }),
    ])
    await expect.poll(() => shown()['sonda']).toBe(3)
    expect(days).toEqual(['2026-12-06'])
    expect(shown()).not.toHaveProperty('falha')
  })

  it('reads again after a change in its folders, or in any with `anywhere`', async () => {
    let own = 0
    let anywhere = 0
    const { session } = await mount([
      counted('sonda', { read: () => Promise.resolve(++own) }),
      counted('outra', { read: () => Promise.resolve(++anywhere), anywhere: true }),
    ])
    await expect.poll(() => shown()['sonda']).toBe(1)
    await expect.poll(() => shown()['outra']).toBe(1)

    await write(session, 'notes/Fora.md')
    await pastTheWait()
    expect(shown()['sonda']).toBe(1)
    expect(shown()['outra']).toBe(2)

    await write(session, 'sonda/Dentro.md')
    await expect.poll(() => shown()['sonda'], { timeout: 10_000 }).toBe(2)
  })

  it('reads again at once when the log changes, with `log` only', async () => {
    let logged = 0
    let quiet = 0
    const { show } = await mount([
      counted('sonda', { read: () => Promise.resolve(++logged), log: true }),
      counted('outra', { read: () => Promise.resolve(++quiet) }),
    ])
    await expect.poll(() => shown()['sonda']).toBe(1)
    await expect.poll(() => shown()['outra']).toBe(1)

    show('2026-12-06', 1)
    await expect.poll(() => shown()['sonda'], { timeout: 1000 }).toBe(2)
    expect(shown()['outra']).toBe(1)
  })

  it('reads again when the day turns, with the new day', async () => {
    const days: string[] = []
    const { show } = await mount([
      counted('sonda', {
        read: (_source, today) => {
          days.push(today)
          return Promise.resolve(days.length)
        },
      }),
    ])
    await expect.poll(() => shown()['sonda']).toBe(1)

    show('2026-12-07', 0)
    await expect.poll(() => shown()['sonda'], { timeout: 1000 }).toBe(2)
    expect(days).toEqual(['2026-12-06', '2026-12-07'])
  })
})
