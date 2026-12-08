// Run inside an old probe build of the Mac app (see update.sh): waits for the notice of a new
// version, accepts it, and reports what the notice says afterwards. A good update replaces the app
// and opens the new one; a refused one leaves this app open, saying it could not update.
;(async () => {
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args)
  const report = (line) => invoke('probe_report', { line: String(line) })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  async function until(test, ms) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const value = await test()
      if (value) return value
      await sleep(200)
    }
    return null
  }
  const notice = () => document.querySelector('.app-update')
  try {
    // The app looks 10 s after it opens.
    const found = await until(
      () => notice()?.textContent.includes('Versão nova') && notice(),
      60000,
    )
    if (found === null) {
      await report(`FAIL no notice of a new version: ${document.body.innerText.slice(0, 200)}`)
      await report('DONE')
      return
    }
    await report(`INFO notice: ${found.textContent}`)
    found.querySelector('button')?.click()
    await report('INFO accepted')
    const after = await until(
      () => (notice()?.textContent.includes('Não foi possível atualizar') ? notice() : null),
      90000,
    )
    await report(
      after === null ? 'INFO still here after 90 s' : `INFO refused: ${after.textContent}`,
    )
  } catch (error) {
    await report(`FAIL update probe: ${error?.stack ?? error}`)
  }
  await report('DONE')
})()
