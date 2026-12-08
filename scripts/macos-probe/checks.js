// Run inside the probe build of the Mac app (see run.sh) once its page loaded: checks what only the
// real window can tell (WKWebView, the tauri:// origin, FSEvents, the shell's commands) and reports
// each as a line, "PASS name", "FAIL name: why" or "INFO name: what". Ends by typing into a note
// and asking the system to quit at once: run.sh then checks that the text reached the disk.
;(async () => {
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args)
  const report = (line) => invoke('probe_report', { line: String(line) })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  async function until(test, ms = 15000) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const value = await test()
      if (value) return value
      await sleep(100)
    }
    return null
  }
  async function check(name, run) {
    try {
      const result = await run()
      await report(result === true ? `PASS ${name}` : `FAIL ${name}: ${JSON.stringify(result)}`)
    } catch (error) {
      await report(`FAIL ${name}: ${error?.stack ?? error}`)
    }
  }
  const info = (name, value) => report(`INFO ${name}: ${JSON.stringify(value)}`)
  const button = (text) =>
    [...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === text)

  try {
    const probe = await until(() => window.__studyDomProbe)
    if (probe === null) throw new Error('the probe hook is missing')
    const { platform } = probe
    await sleep(3000)
    await info('page errors so far', window.__probeErrors)
    await info('policy violations so far', window.__probeViolations)
    const desktop = platform.desktop

    await check('the platform is the Mac desktop', () =>
      platform.kind === 'desktop' &&
      desktop?.system === 'macos' &&
      platform.vaultFolders?.system === 'macos'
        ? true
        : { kind: platform.kind, system: desktop?.system },
    )
    await info('location', await desktop.location())
    await info('title bar', desktop.titleBar)

    // ---- first run: the folder "picked" is STUDY_DOM_PROBE_PICK, an empty folder ----------
    const choose = await until(() => button('Escolher pasta do cofre'))
    if (choose === null) throw new Error('no first-run button')
    choose.click()
    await until(() => button('Começar nesta pasta') ?? document.querySelector('.app-shell'))
    button('Começar nesta pasta')?.click()
    await check('the vault opens in the picked folder', async () =>
      (await until(() => document.querySelector('.app-shell'), 20000)) !== null
        ? true
        : document.body.innerText.slice(0, 600),
    )
    await check('the shell draws the title bar', () => {
      const shell = document.querySelector('.app-shell')
      return shell?.getAttribute('data-titlebar') === 'integrated' &&
        getComputedStyle(shell).getPropertyValue('--window-buttons').trim() !== ''
        ? true
        : shell?.outerHTML.slice(0, 200)
    })

    // ---- the vault folder on APFS through the shell's commands ----------------------------
    const root = (await platform.vaultFolders.current()).path
    await info('vault folder', root)
    const fs = await platform.restoreVault()
    const outside = (op, path, extra = {}) => invoke('probe_outside', { op, path, ...extra })
    const at = (path) => `${root}/${path}`

    await check('a new note and a second one differing only by case', async () => {
      await fs.write('probe/Nota.md', 'first')
      try {
        await fs.write('probe/nota.md', 'second', { ifUnchanged: null })
        return 'the twin was written'
      } catch (error) {
        if (error.code !== 'exists') return String(error)
      }
      return (await fs.readText('probe/Nota.md')).text === 'first' ? true : 'first changed'
    })
    await check('a rename that changes only the letter case', async () => {
      await fs.rename('probe/Nota.md', 'probe/NOTA.md')
      const names = await outside('list', at('probe'))
      return names.join() === 'NOTA.md:7' ? true : names
    })
    await check(
      'a name stored decomposed comes back composed, and is rewritten without a twin',
      async () => {
        await outside('write', at('probe/Árvore.md'.normalize('NFD')), { text: 'from another Mac' })
        const listed = (await fs.list('probe')).map((entry) => entry.path)
        if (!listed.includes('probe/Árvore.md')) return listed
        const { text, stat } = await fs.readText('probe/Árvore.md')
        if (text !== 'from another Mac') return text
        await fs.write('probe/Árvore.md', 'edited here', { ifUnchanged: stat })
        const names = await outside('list', at('probe'))
        return names.filter((name) => name.startsWith('A') || name.startsWith('Á')).length === 1
          ? true
          : names
      },
    )
    await check('a move never replaces what is at the destination', async () => {
      await fs.write('probe/a.md', 'a')
      await fs.write('probe/b.md', 'b')
      try {
        await fs.rename('probe/a.md', 'probe/b.md')
        return 'replaced'
      } catch (error) {
        return error.code === 'exists' && (await fs.readText('probe/b.md')).text === 'b'
          ? true
          : String(error)
      }
    })
    await check('the files macOS makes in folders are not part of the vault', async () => {
      await outside('write', at('probe/.DS_Store'), { text: 'finder' })
      await outside('write', at('probe/._a.md'), { text: 'attributes' })
      const listed = (await fs.list('probe')).map((entry) => entry.path)
      return listed.some((path) => path.includes('DS_Store') || path.includes('._')) ? listed : true
    })

    // ---- the watcher on FSEvents ------------------------------------------------------------
    const seen = []
    const stop = fs.watch((paths) => seen.push(...paths))
    await sleep(1000)
    const quietly = async (ms) => {
      seen.length = 0
      await sleep(ms)
      return [...seen]
    }
    await check('its own writes come back once, never as outside changes', async () => {
      seen.length = 0
      const started = performance.now()
      await fs.write('probe/own.md', 'mine')
      await fs.write('probe/own.md', 'mine again')
      await fs.rename('probe/own.md', 'probe/own2.md')
      await sleep(2500)
      await info('own write took ms', Math.round(performance.now() - started))
      const expected = ['probe/own.md', 'probe/own.md', 'probe/own.md', 'probe/own2.md']
      return JSON.stringify(seen) === JSON.stringify(expected) ? true : seen
    })
    await check('an outside write reaches the page', async () => {
      seen.length = 0
      const started = performance.now()
      await outside('write', at('probe/outside.md'), { text: 'synced' })
      const found = await until(() => seen.includes('probe/outside.md'), 5000)
      await info('outside write seen after ms', Math.round(performance.now() - started))
      return found ? true : seen
    })
    await check('an outside edit of a note the app wrote reaches the page', async () => {
      await fs.write('probe/edited.md', 'mine')
      await quietly(1000)
      await outside('write', at('probe/edited.md'), { text: 'edited elsewhere' })
      return (await until(() => seen.includes('probe/edited.md'), 5000)) ? true : seen
    })
    await check('a folder renamed outside is reported under both names', async () => {
      await outside('mkdir', at('pasta'))
      await outside('write', at('pasta/x.md'), { text: 'x' })
      await quietly(1000)
      await outside('rename', at('pasta'), { to: at('pasta-nova') })
      return (await until(() => seen.includes('pasta') && seen.includes('pasta-nova'), 5000))
        ? true
        : seen
    })
    stop()

    // ---- content: the editor, the drawing editor, a problem, images -----------------------
    const { seedSampleContent } = await probe.seed()
    await info('seeded', await seedSampleContent(fs))
    const files = (await fs.list('', { recursive: true })).filter((entry) => entry.kind === 'file')
    await info('files', files.length)
    const encode = (path) => path.split('/').map(encodeURIComponent).join('/')
    const note = files.find(
      (entry) => entry.path.startsWith('notes/') && entry.path.endsWith('.md'),
    )
    await check('the notes editor opens a note', async () => {
      location.hash = `#/notes/${encode(note.path)}`
      return (await until(() => document.querySelector('.ProseMirror'), 20000)) ? true : 'no editor'
    })
    const drawing = files.find((entry) => /\.excalidraw(\.json)?$/u.test(entry.path))
    await check('the drawing editor opens a drawing', async () => {
      if (drawing === undefined) return 'no drawing seeded'
      location.hash = `#/desenhos/${encode(drawing.path)}`
      if ((await until(() => document.querySelector('.excalidraw canvas'), 30000)) === null) {
        return 'no canvas'
      }
      // Its fonts come from the app itself.
      const face = await until(
        () =>
          [...document.fonts].find(
            (font) => font.family.includes('Excalifont') && font.status === 'loaded',
          ),
        15000,
      )
      return face
        ? true
        : [...document.fonts].map((font) => `${font.family}:${font.status}`).slice(0, 8)
    })
    const problem = files.find(
      (entry) => entry.path.startsWith('problems/') && entry.path.endsWith('.md'),
    )
    await check('a problem opens with its code editor', async () => {
      if (problem === undefined) return 'no problem seeded'
      const dir = problem.path.split('/').slice(1, -1).join('/')
      location.hash = `#/problems/${encodeURIComponent(dir)}`
      return (await until(() => document.querySelector('.cm-editor'), 30000)) ? true : 'no editor'
    })
    await check('an image from the vault shows (blob: under the window policy)', async () => {
      const png = Uint8Array.from(
        atob(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        ),
        (c) => c.charCodeAt(0),
      )
      await fs.write('probe/pixel.png', png)
      const { bytes } = await fs.readBytes('probe/pixel.png')
      const image = new Image()
      image.src = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
      await image.decode()
      return image.naturalWidth === 1 ? true : image.naturalWidth
    })
    await check('the interface fonts load', async () => {
      await document.fonts.ready
      const loaded = [...document.fonts].filter((face) => face.status === 'loaded')
      return loaded.length > 0
        ? true
        : [...document.fonts].map((face) => `${face.family}:${face.status}`)
    })

    // ---- the code runner: its frame, its workers, the languages ---------------------------
    const { runScript } = await probe.runner()
    const run = async (lang, code, timeoutMs = 60000) => runScript({ lang, code, timeoutMs })
    const text = (result) => result.output.map((chunk) => chunk.text).join('')
    await check('JavaScript runs in the sandbox', async () => {
      const result = await run('js', 'console.log(6 * 7)')
      return result.outcome === 'completed' && text(result).includes('42') ? true : result
    })
    await check('TypeScript runs in the sandbox', async () => {
      const result = await run('ts', 'const n: number = 6 * 7\nconsole.log(n)')
      return result.outcome === 'completed' && text(result).includes('42') ? true : result
    })
    await check('Python (Pyodide) runs in the sandbox', async () => {
      const started = performance.now()
      const result = await run('py', 'import sys\nprint(6 * 7)\nsys.version_info.major', 120000)
      await info('python first run ms', Math.round(performance.now() - started))
      return result.outcome === 'completed' && text(result).includes('42') ? true : result
    })
    await check('code in the sandbox cannot reach the shell', async () => {
      const result = await run(
        'js',
        `const seen = [typeof webkit, typeof __TAURI_INTERNALS__, typeof __TAURI__, typeof ipc]
let fetched = 'refused'
try { await fetch('ipc://localhost/probe_report', { method: 'POST', body: '{"line":"FORGED-FROM-WORKER"}' }); fetched = 'answered' } catch {}
let parent = 'unreachable'
try { parent = typeof self.parent?.__TAURI_INTERNALS__ } catch {}
console.log(JSON.stringify({ seen, fetched, parent }))`,
      )
      const out = text(result)
      return out.includes('"seen":["undefined","undefined","undefined","undefined"]') &&
        out.includes('"fetched":"refused"')
        ? true
        : out
    })
    await check('a frame of the app gets neither the shell nor its key', async () => {
      const frame = document.createElement('iframe')
      frame.src = '/runner-frame.html'
      frame.style.display = 'none'
      document.body.append(frame)
      await new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
      const child = frame.contentWindow
      const internals = typeof child.__TAURI_INTERNALS__
      const handler = typeof child.webkit?.messageHandlers?.ipc?.postMessage
      if (handler === 'function') {
        // The message channel is there, as in any frame of the page: a forged call without the
        // app's key must not reach a command.
        child.webkit.messageHandlers.ipc.postMessage(
          JSON.stringify({
            cmd: 'probe_report',
            callback: 1,
            error: 2,
            payload: { line: 'FORGED-FROM-FRAME' },
            options: {},
            invokeKey: 'guessed',
          }),
        )
      }
      await sleep(1000)
      frame.remove()
      await info('frame sees', { internals, handler })
      return internals === 'undefined' ? true : internals
    })

    // ---- the music players by link ---------------------------------------------------------
    async function player(src, origin, hello) {
      const messages = []
      const listen = (event) => {
        if (event.origin === origin)
          messages.push(
            typeof event.data === 'string'
              ? event.data.slice(0, 300)
              : JSON.stringify(event.data).slice(0, 300),
          )
      }
      window.addEventListener('message', listen)
      const frame = document.createElement('iframe')
      frame.src = src
      frame.referrerPolicy = 'strict-origin-when-cross-origin'
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:320px;height:180px'
      document.body.append(frame)
      const loaded = await Promise.race([
        new Promise((resolve) =>
          frame.addEventListener('load', () => resolve(true), { once: true }),
        ),
        sleep(15000).then(() => false),
      ])
      await info(`${origin} frame loaded`, loaded)
      for (let i = 0; i < 8; i++) {
        if (hello !== undefined) frame.contentWindow?.postMessage(hello, origin)
        await sleep(1000)
      }
      window.removeEventListener('message', listen)
      frame.remove()
      return messages
    }
    await check('the Spotify player loads by link', async () => {
      const messages = await player(
        'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC',
        'https://open.spotify.com',
      )
      await info('spotify says', messages.slice(0, 3))
      return messages.length > 0 ? true : 'no message'
    })
    await check('the YouTube player refuses this window, as the app expects (153)', async () => {
      const messages = await player(
        'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?enablejsapi=1&playsinline=1',
        'https://www.youtube-nocookie.com',
        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
      )
      await info(
        'youtube says',
        messages
          .filter((m) => /onReady|onError|initialDelivery|"errorCode"|153|150/u.test(m))
          .slice(0, 4),
      )
      // From tauri://localhost the player refuses to play (153): the music dock says so instead.
      return messages.some((m) => /"event":"onError","info":153/u.test(m))
        ? true
        : messages.length > 0
          ? `no refusal: ${messages.length} messages`
          : 'no message'
    })

    // The window asks the same question as a frame, and wry does not say which asks: the players'
    // sites are allowed at their embed addresses only, so the window never shows a page of theirs
    // (a link dropped on it). Nothing opens in the browser either: on a Mac no navigation does.
    await check('the window does not leave the app for a page of a player site', async () => {
      const marker = `probe-${Date.now()}`
      window.__probeStillHere = marker
      location.assign('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')
      await sleep(2000)
      return window.__probeStillHere === marker && location.protocol === 'tauri:'
        ? true
        : `the window is at ${location.href}`
    })

    // WebKit reports every source of a font face when the face is made, even one it never loads:
    // Excalidraw lists a CDN after the app's own copy of each font (see the drawing check).
    const fallback = (entry) => entry.startsWith('font-src https://esm.sh/@excalidraw/')
    await info(
      'Excalidraw CDN fallbacks reported, never fetched',
      window.__probeViolations.filter(fallback).length,
    )
    await check('no content policy violation in the window', () => {
      const others = window.__probeViolations.filter((entry) => !fallback(entry))
      return others.length === 0 ? true : others
    })

    // ---- quitting the way the system asks (⌘Q, the Dock, shutting down) --------------------
    await report(
      `INFO Function() called from: ${JSON.stringify(window.__probeFunctionStacks.slice(0, 2))}`,
    )
    location.hash = `#/notes/${encode(note.path)}`
    const title = note.path.split('/').at(-1).replace(/\.md$/u, '')
    const editor = await until(() =>
      [...document.querySelectorAll('.ProseMirror')].find((element) =>
        element.getAttribute('aria-label')?.endsWith(title),
      ),
    )
    // Through the editor's own commands: a typed key goes through the same transaction.
    editor.editor.commands.focus('end')
    editor.editor.commands.insertContent(' QUIT-MARK-1')
    await report(`NOTE ${root}/${note.path}`)
    await report('TERMINATE')
    // Well under the editor's own save delay (600 ms): only the quit's flush can save it.
    await invoke('probe_terminate')
  } catch (error) {
    await report(`FAIL probe: ${error?.stack ?? error}`)
    await report('DONE')
  }
})()
