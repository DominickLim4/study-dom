// Test-only dedicated worker: reads files of a vault through its own OPFS adapter, over and over,
// as the vault index does from its worker, until told to stop. Driven by opfs.browser.test.ts.
import { createOpfsPlatform } from '@/platform/opfs/opfs'
import type { VaultPath } from '@/platform/types'
import { observe, type ReadObservation } from './read-observations'

interface Scope {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

type Message = { kind: 'start'; namespace: string; paths: VaultPath[] } | { kind: 'stop' }

const scope = globalThis as unknown as Scope
let stopped = false
let finished: Promise<void> = Promise.resolve()
const observations: ReadObservation[] = []
const errors: string[] = []

async function loop(namespace: string, paths: VaultPath[]): Promise<void> {
  const fs = await createOpfsPlatform({ namespace }).restoreVault()
  if (fs === null) throw new Error('no vault')
  scope.postMessage({ kind: 'started' })
  for (let index = 0; !stopped; index++) {
    const path = paths[index % paths.length] ?? ''
    try {
      const { bytes, stat } = await fs.readBytes(path)
      observations.push(observe(path, bytes, stat))
    } catch (error) {
      errors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

scope.addEventListener('message', (event) => {
  const message = event.data as Message
  if (message.kind === 'start') {
    finished = loop(message.namespace, message.paths).catch((error: unknown) => {
      errors.push(`worker: ${error instanceof Error ? error.message : String(error)}`)
      scope.postMessage({ kind: 'started' })
    })
    return
  }
  stopped = true
  void finished.then(() => {
    scope.postMessage({ kind: 'done', observations, errors })
  })
})
