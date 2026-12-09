// Runs the Astro command line (dev, build, preview) with Astro's anonymous usage reporting switched
// off, the same on macOS, Windows and Linux. The site promises no telemetry; so does its build.
process.env.ASTRO_TELEMETRY_DISABLED = '1'

const command = process.argv[2]
const commands = ['dev', 'build', 'preview']
if (!commands.includes(command)) {
  console.error(`Uso: node tools/astro.mjs <${commands.join('|')}>`)
  process.exit(2)
}

const astro = await import('astro')
if (command === 'build') {
  await astro.build({})
} else {
  // dev and preview keep running until the process is stopped.
  await astro[command]({})
}
