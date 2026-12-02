export const BOM = '﻿'
export const DELIMITER = '---'

export interface FrontmatterBlock {
  /** Index just past the closing delimiter line, its line break included. */
  end: number
  yamlStart: number
  yamlEnd: number
}

/**
 * A frontmatter block starts the file (after an optional byte order mark) with a line that is
 * exactly '---' and ends at the next line that is exactly '---'. Lines end in LF or CRLF. An
 * opening line without a closing one is not frontmatter: the whole file is body.
 */
export function findFrontmatter(text: string): FrontmatterBlock | null {
  const start = text.startsWith(BOM) ? 1 : 0
  if (!text.startsWith(DELIMITER, start)) return null
  let position = start + DELIMITER.length
  if (text.startsWith('\r\n', position)) position += 2
  else if (text[position] === '\n') position += 1
  else return null
  const yamlStart = position
  for (;;) {
    const newline = text.indexOf('\n', position)
    const lineEnd = newline === -1 ? text.length : newline
    const line = text.slice(position, lineEnd)
    if (line === DELIMITER || line === `${DELIMITER}\r`) {
      return { end: newline === -1 ? text.length : newline + 1, yamlStart, yamlEnd: position }
    }
    if (newline === -1) return null
    position = newline + 1
  }
}
