import { afterEach, describe, expect, it } from 'vitest'
import frameSource from './frame.ts?sandbox-script'
import { framePolicy } from './client'
import { HOSTED_ATTRIBUTE, parseFrameMessage } from './protocol'

// The sandbox frame takes its port from the app's page only. In the web build the frame sits in
// the runner's host document (runner-host.html), so the page is the host's parent; the frame is
// told so by its document, and then refuses a port from the host itself (or anyone else).

const NONCE = '0123456789abcdef0123456789abcdef'
const opened: HTMLIFrameElement[] = []

afterEach(() => {
  for (const frame of opened.splice(0)) frame.remove()
})

function frameDocument(hosted: boolean): string {
  return (
    `<!doctype html><html${hosted ? ` ${HOSTED_ATTRIBUTE}` : ''}><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${framePolicy(NONCE)}">` +
    `<script nonce="${NONCE}">${frameSource}</script></head><body></body></html>`
  )
}

/** A sandbox frame inside a same-origin document of its own, as in the web build. */
async function nestedFrame(hosted: boolean): Promise<{ host: Window; frame: Window }> {
  const host = document.createElement('iframe')
  opened.push(host)
  document.body.append(host)
  const place = host.contentDocument
  const hostWindow = host.contentWindow
  if (place === null || hostWindow === null) throw new Error('no host document')
  const frame = place.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.srcdoc = frameDocument(hosted)
  await new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true })
    place.body.append(frame)
  })
  if (frame.contentWindow === null) throw new Error('no frame window')
  return { host: hostWindow, frame: frame.contentWindow }
}

/** Hands the frame a port as `send` does it; true when the frame answers that it is ready. */
function connects(send: (port: MessagePort) => void): Promise<boolean> {
  const channel = new MessageChannel()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(false)
    }, 1500)
    channel.port1.onmessage = (event: MessageEvent) => {
      if (parseFrameMessage(event.data)?.kind === 'ready') {
        clearTimeout(timer)
        resolve(true)
      }
    }
    send(channel.port2)
  })
}

describe('the sandbox frame hands its runs to the page only', () => {
  it('in the host document, takes the port from the page above the host', async () => {
    const { frame } = await nestedFrame(true)
    const ready = await connects((port) => {
      frame.postMessage({ kind: 'connect' }, '*', [port])
    })
    expect(ready).toBe(true)
  })

  it('in the host document, refuses a port from the host itself', async () => {
    const { host, frame } = await nestedFrame(true)
    // Posted by code of the host's own realm, so the message comes from the host's window.
    const ready = await connects((port) => {
      Reflect.set(host, '__port', port)
      const evaluate = Reflect.get(host, 'eval') as (code: string) => unknown
      evaluate("frames[0].postMessage({ kind: 'connect' }, '*', [__port])")
    })
    expect(ready).toBe(false)
    // The page still can.
    expect(
      await connects((port) => {
        frame.postMessage({ kind: 'connect' }, '*', [port])
      }),
    ).toBe(true)
  })

  it('not told it is hosted, takes the port only from its own parent', async () => {
    const { frame } = await nestedFrame(false)
    const ready = await connects((port) => {
      frame.postMessage({ kind: 'connect' }, '*', [port])
    })
    expect(ready).toBe(false)
  })
})
