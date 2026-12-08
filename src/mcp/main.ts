import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { USAGE, nodeVaultSource, parseArguments } from './cli'
import { createStudyDomServer } from './server'

// The server's entry point (built by `npm run build:mcp` into one file). Standard output carries
// the protocol only: anything for a person goes to standard error.

const command = parseArguments(process.argv.slice(2))
switch (command.kind) {
  case 'help':
    process.stderr.write(`${USAGE}\n`)
    break
  case 'version':
    process.stderr.write(`${__APP_VERSION__}\n`)
    break
  case 'invalid':
    process.stderr.write(`${command.message}\n\n${USAGE}\n`)
    process.exitCode = 2
    break
  case 'serve': {
    const source = nodeVaultSource({
      argument: command.vault,
      platform: process.platform,
      env: process.env,
      home: homedir(),
      readFile: (path) => readFile(path, 'utf8'),
    })
    serveStdio(() => createStudyDomServer(source, { version: __APP_VERSION__ }), {
      onerror: (error) => process.stderr.write(`study-dom-mcp: ${error.message}\n`),
    })
    break
  }
}
