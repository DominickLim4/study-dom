// A real edit through the built MCP server (`npm run build:mcp` → dist-mcp/study-dom-mcp.js), made
// on a copy of the demo vault in a temporary folder: the capture reads the vault out of the browser,
// the server edits the copy over stdio as a client would, and what changed comes back.

import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const SERVER = fileURLToPath(new URL('../../../../dist-mcp/study-dom-mcp.js', import.meta.url))

/** Text files of a vault, path → text (forward slashes). */
export type TextFiles = Record<string, string>

async function walk(root: string): Promise<TextFiles> {
  const files: TextFiles = {}
  const visit = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) await visit(path)
      else files[relative(root, path).split(sep).join('/')] = await readFile(path, 'utf8')
    }
  }
  await visit(root)
  return files
}

function textOf(result: unknown): string {
  const content = (result as { content?: { type: string; text?: string }[] }).content ?? []
  return content.map((part) => part.text ?? '').join('\n')
}

/**
 * Writes `files` to a temporary folder, runs `edit` against the built server started on it, and
 * returns the files that are new or changed afterwards. The folder is removed at the end.
 */
export async function editWithServer(
  files: TextFiles,
  edit: (call: (name: string, args: Record<string, unknown>) => Promise<string>) => Promise<void>,
): Promise<TextFiles> {
  if (!existsSync(SERVER)) throw new Error('dist-mcp/study-dom-mcp.js is missing: run `npm run build:mcp`')
  const work = await mkdtemp(join(tmpdir(), 'study-dom-shots-'))
  const vault = join(work, 'Cofre')
  try {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(vault, path)), { recursive: true })
      await writeFile(join(vault, path), text)
    }
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [SERVER, '--vault', vault],
      env: { PATH: process.env['PATH'] ?? '' },
      stderr: 'pipe',
    })
    const client = new Client({ name: 'study-dom-shots', version: '1.0.0' })
    await client.connect(transport)
    try {
      await edit(async (name, args) => {
        const result = await client.callTool({ name, arguments: args })
        const text = textOf(result)
        if (result.isError === true) throw new Error(`${name}: ${text}`)
        return text
      })
    } finally {
      await client.close()
    }
    const after = await walk(vault)
    return Object.fromEntries(Object.entries(after).filter(([path, text]) => files[path] !== text))
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** The revision a read tool printed ("Revisão: <hex>"). */
export function revisionIn(text: string): string {
  const revision = /Revisão: ([0-9a-f]{32})/u.exec(text)?.[1]
  if (revision === undefined) throw new Error(`no revision in: ${text.slice(0, 200)}`)
  return revision
}
