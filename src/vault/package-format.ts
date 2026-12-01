import type { VaultPath } from '@/platform/types'

// Content packages, the text form: files one after another, each under a separator line, and an
// end line after the last one. This module reads and writes that form without the YAML library
// (page code may import it); checking and importing a package is in packages.ts.
//
//   === arquivo: courses/heap/course.md ===
//   ---
//   type: course
//   …
//   === arquivo: courses/heap/01-intro.md ===
//   …
//   === fim ===
//
// The grammar, decided for replies pasted from a chat:
// - a byte order mark at the start is dropped; CRLF and lone CR line breaks become LF;
// - a separator is a whole line, spaces around it ignored: three or more '=', the word 'arquivo'
//   (any case), ':', the path, three or more '='; the end line is the same with 'fim' and no path;
// - text before the first separator is ignored (a chat's preamble, an opening code fence) and
//   reported, unless a line of it looks like a broken separator, which is an error;
// - inside a Markdown file, a separator or end line within a fenced code block is content, so a
//   lesson may show the format itself; a code block left open swallows the rest of the text;
// - without an end line the text is taken as cut off and refused: a reply that stopped mid-file
//   must never be imported as if it were whole;
// - text after the end line is ignored (a closing code fence, a sign-off) and reported;
// - a file's blank lines at the start and the end are dropped; it ends in exactly one LF; a file
//   with nothing left is an error; two files with the same path (ignoring case) are an error.

export const BUNDLE_FILE_WORD = 'arquivo'
export const BUNDLE_END_WORD = 'fim'
export const BUNDLE_END = `=== ${BUNDLE_END_WORD} ===`

/** The separator line that starts the file at `path`. */
export function bundleSeparator(path: VaultPath): string {
  return `=== ${BUNDLE_FILE_WORD}: ${path} ===`
}

/** Bounds on a package, counted on what it really holds (bytes after decompression). */
export const PACKAGE_LIMITS = {
  /** The pasted text or the .zip file as given. */
  maxInputBytes: 16 * 1024 * 1024,
  maxFiles: 200,
  maxTotalBytes: 8 * 1024 * 1024,
  /** A Markdown, JSON or solution file. */
  maxTextBytes: 1024 * 1024,
  maxImageBytes: 2 * 1024 * 1024,
} as const

export type PackageLimits = { [K in keyof typeof PACKAGE_LIMITS]: number }

/** Image types a course may carry in its assets folder, with the bytes each must start with. */
export const IMAGE_SIGNATURES: Record<string, readonly (readonly (number | null)[])[]> = {
  '.png': [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  '.jpg': [[0xff, 0xd8, 0xff]],
  '.jpeg': [[0xff, 0xd8, 0xff]],
  '.gif': [
    [0x47, 0x49, 0x46, 0x38, 0x37, 0x61],
    [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
  ],
  // 'RIFF', any four bytes of size, 'WEBP'
  '.webp': [[0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50]],
}

/** True when `bytes` start as an image of the type of `ext` ('.png'…) does. */
export function hasImageSignature(ext: string, bytes: Uint8Array): boolean {
  const signatures = IMAGE_SIGNATURES[ext.toLowerCase()] ?? []
  return signatures.some(
    (signature) =>
      bytes.length >= signature.length &&
      signature.every((byte, index) => byte === null || bytes[index] === byte),
  )
}

/** What is wrong with the text of a bundle; `line` is 1-based in the text as given. */
export interface BundleProblem {
  /** The file's path in the bundle, or '' for the bundle as a whole. */
  path: string
  line: number
  code: 'format' | 'truncated' | 'empty' | 'duplicate'
  message: string
}

export interface BundleFile {
  path: string
  text: string
  /** 1-based line of its separator. */
  line: number
}

export interface BundleRead {
  files: BundleFile[]
  problems: BundleProblem[]
  /** Text that was ignored, as a description: before the first file, after the end line. */
  notices: { line: number; message: string }[]
}

const SEPARATOR = /^={3,}[ \t]*arquivo[ \t]*:(.*?)={3,}$/iu
const END = /^={3,}[ \t]*fim[ \t]*={3,}$/iu
const BROKEN = /^=+.*arquivo|arquivo[ \t]*:.*=+$/iu
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/u
const FENCE_LINE = /^ {0,3}(?:`{3,}|~{3,})[^`]*$/u

function isBlank(line: string): boolean {
  return line.trim() === ''
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0
  let end = lines.length
  while (start < end && isBlank(lines[start] ?? '')) start++
  while (end > start && isBlank(lines[end - 1] ?? '')) end--
  return lines.slice(start, end)
}

function isMarkdown(path: string): boolean {
  return path.trim().toLowerCase().endsWith('.md')
}

function pathKeyOf(path: string): string {
  return path.normalize('NFC').toLowerCase()
}

/** Reads the text form of a package by the grammar above. Never throws. */
export function parseBundle(input: string): BundleRead {
  const lines = (input.startsWith('﻿') ? input.slice(1) : input)
    .replace(/\r\n?/gu, '\n')
    .split('\n')
  const result: BundleRead = { files: [], problems: [], notices: [] }
  let current: { path: string; line: number; lines: string[] } | null = null
  let fence: { char: string; length: number; line: number } | null = null
  let ended = false
  const preamble: string[] = []
  const seen = new Map<string, number>()

  const finish = () => {
    if (current === null) return
    const content = trimBlankLines(current.lines)
    if (content.length === 0) {
      result.problems.push({
        path: current.path,
        line: current.line,
        code: 'empty',
        message: 'the file has no content',
      })
    } else {
      result.files.push({ path: current.path, line: current.line, text: `${content.join('\n')}\n` })
    }
  }

  let index = 0
  for (; index < lines.length; index++) {
    const line = lines[index] ?? ''
    const number = index + 1
    const trimmed = line.trim()
    if (current !== null && fence !== null) {
      // Inside a code block of a Markdown file: everything is content until the fence closes.
      const close = FENCE_OPEN.exec(line)
      const run = close?.[1] ?? ''
      if (run.startsWith(fence.char) && run.length >= fence.length && isBlank(close?.[2] ?? '')) {
        fence = null
      }
      current.lines.push(line)
      continue
    }
    if (END.test(trimmed)) {
      ended = true
      break
    }
    const separator = SEPARATOR.exec(trimmed)
    if (separator !== null) {
      finish()
      const path = (separator[1] ?? '').trim()
      current = { path, line: number, lines: [] }
      if (path === '') {
        result.problems.push({
          path,
          line: number,
          code: 'format',
          message: 'a separator without a path',
        })
      }
      const key = pathKeyOf(path)
      const first = seen.get(key)
      if (first !== undefined) {
        result.problems.push({
          path,
          line: number,
          code: 'duplicate',
          message: `the same path as the file at line ${String(first)}`,
        })
      } else {
        seen.set(key, number)
      }
      continue
    }
    if (current === null) {
      if (BROKEN.test(trimmed)) {
        result.problems.push({
          path: '',
          line: number,
          code: 'format',
          message: 'this line looks like a separator but is not one: "=== arquivo: <path> ==="',
        })
      }
      preamble.push(line)
      continue
    }
    if (isMarkdown(current.path)) {
      const open = FENCE_OPEN.exec(line)
      const run = open?.[1] ?? ''
      if (open !== null && !(run.startsWith('`') && (open[2] ?? '').includes('`'))) {
        fence = { char: run.charAt(0), length: run.length, line: number }
      }
    }
    current.lines.push(line)
  }

  if (current === null) {
    result.problems.push({
      path: '',
      line: 1,
      code: 'format',
      message: `the text has no "${bundleSeparator('<path>')}" line`,
    })
  } else if (!ended) {
    const open =
      fence === null ? '' : ` (a code block opened at line ${String(fence.line)} never closes)`
    result.problems.push({
      path: current.path,
      line: lines.length,
      code: 'truncated',
      message: `no "${BUNDLE_END}" line after "${current.path}": the text seems cut off${open}`,
    })
  } else {
    finish()
    const after = lines.slice(index + 1).filter((line) => !isBlank(line) && !FENCE_LINE.test(line))
    if (after.length > 0) {
      result.notices.push({
        line: index + 2,
        message: `${String(after.length)} line(s) after "${BUNDLE_END}" were ignored`,
      })
    }
  }
  const ignored = preamble.filter((line) => !isBlank(line) && !FENCE_LINE.test(line))
  if (ignored.length > 0) {
    result.notices.push({
      line: 1,
      message: `${String(ignored.length)} line(s) before the first file were ignored`,
    })
  }
  return result
}

/** The text form of `files`, which parseBundle reads back as the same files. */
export function formatBundle(files: readonly { path: VaultPath; text: string }[]): string {
  const parts = files.map(({ path, text }) => {
    const body = text.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '')
    return `${bundleSeparator(path)}\n${body}\n`
  })
  return `${parts.join('')}${BUNDLE_END}\n`
}
