// Run inside the probe build on its second start (see run.sh): closing the window quits the app
// only after what was typed is saved. First the note's folder refuses writes: the app must stay
// open and say so. Then the folder takes writes again and closing quits.
;(async () => {
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args)
  const report = (line) => invoke('probe_report', { line: String(line) })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  async function until(test, ms = 20000) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const value = await test()
      if (value) return value
      await sleep(100)
    }
    return null
  }
  try {
    const probe = await until(() => window.__studyDomProbe)
    const root = (await probe.platform.vaultFolders.current()).path
    const note =
      new URLSearchParams(location.search).get('note') ??
      (await until(async () => {
        const fs = await probe.platform.restoreVault()
        const files = await fs.list('notes', { recursive: true })
        return files.find((entry) => entry.kind === 'file' && entry.path.endsWith('.md'))?.path
      }))
    await until(() => document.querySelector('.app-shell'))
    location.hash = `#/notes/${note.split('/').map(encodeURIComponent).join('/')}`
    const title = note.split('/').at(-1).replace(/\.md$/u, '')
    const editor = await until(() =>
      [...document.querySelectorAll('.ProseMirror')].find((element) =>
        element.getAttribute('aria-label')?.endsWith(title),
      ),
    )
    // Through the editor's own commands: a typed key goes through the same transaction.
    const type = (text) => {
      editor.editor.commands.focus('end')
      editor.editor.commands.insertContent(text)
    }
    const folder = `${root}/${note.split('/').slice(0, -1).join('/')}`
    await invoke('probe_outside', { op: 'lock', path: folder })
    type(' CLOSE-MARK-BLOCKED')
    await invoke('probe_close_window')
    await sleep(3000)
    const said = document.querySelector('.app-announcement')?.textContent ?? ''
    await report(
      said.includes('continuou aberto')
        ? 'PASS closing with text that cannot be saved keeps the app open and says so'
        : `FAIL closing with text that cannot be saved: ${JSON.stringify(said)}`,
    )
    await invoke('probe_outside', { op: 'unlock', path: folder })
    type(' CLOSE-MARK-2')
    await report(`NOTE ${root}/${note}`)
    await report('CLOSE')
    await invoke('probe_close_window')
  } catch (error) {
    await report(`FAIL close probe: ${error?.stack ?? error}`)
    await report('DONE')
  }
})()
