import { Extension } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { createLowlight } from 'lowlight'

/** Languages offered in a code block's picker, by the name written after the fence. */
export const CODE_LANGUAGES: readonly { id: string; label: string }[] = [
  { id: 'python', label: 'Python' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'java', label: 'Java' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'csharp', label: 'C#' },
  { id: 'go', label: 'Go' },
  { id: 'rust', label: 'Rust' },
  { id: 'kotlin', label: 'Kotlin' },
  { id: 'swift', label: 'Swift' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'php', label: 'PHP' },
  { id: 'sql', label: 'SQL' },
  { id: 'bash', label: 'Bash' },
  { id: 'json', label: 'JSON' },
  { id: 'yaml', label: 'YAML' },
  { id: 'xml', label: 'HTML / XML' },
  { id: 'css', label: 'CSS' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'diff', label: 'Diff' },
]

const lowlight = createLowlight({
  bash,
  c,
  cpp,
  csharp,
  css,
  diff,
  go,
  java,
  javascript,
  json,
  kotlin,
  markdown,
  php,
  python,
  ruby,
  rust,
  sql,
  swift,
  typescript,
  xml,
  yaml,
})

/** The picker entry for a fence's language name ('js' is JavaScript); null when not offered. */
export function languageEntry(language: string | null): { id: string; label: string } | null {
  if (language === null || language === '') return null
  const lower = language.toLowerCase()
  const direct = CODE_LANGUAGES.find((entry) => entry.id === lower)
  if (direct) return direct
  if (!lowlight.registered(lower)) return null
  const root = lowlight.highlight(lower, '')
  const canonical = typeof root.data?.language === 'string' ? root.data.language : null
  return CODE_LANGUAGES.find((entry) => entry.id === canonical) ?? null
}

interface HastNode {
  type: string
  value?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

/** Class ranges of highlighted text, as offsets into the code. */
function tokenRanges(
  code: string,
  language: string,
): { from: number; to: number; className: string }[] {
  const ranges: { from: number; to: number; className: string }[] = []
  let offset = 0
  const walk = (node: HastNode, classes: string[]) => {
    if (node.type === 'text') {
      const length = node.value?.length ?? 0
      if (classes.length > 0 && length > 0) {
        ranges.push({ from: offset, to: offset + length, className: classes.join(' ') })
      }
      offset += length
      return
    }
    const own = node.properties?.className
    const next = Array.isArray(own) ? [...classes, ...(own as string[])] : classes
    for (const child of node.children ?? []) walk(child, next)
  }
  walk(lowlight.highlight(language, code), [])
  return ranges
}

function decorationsOf(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return true
    const language = typeof node.attrs['language'] === 'string' ? node.attrs['language'] : null
    if (language === null || !lowlight.registered(language.toLowerCase())) return false
    try {
      for (const range of tokenRanges(node.textContent, language.toLowerCase())) {
        decorations.push(
          Decoration.inline(pos + 1 + range.from, pos + 1 + range.to, { class: range.className }),
        )
      }
    } catch {
      // A grammar that fails leaves the block plain.
    }
    return false
  })
  return DecorationSet.create(doc, decorations)
}

function codeBlocksChanged(before: ProseMirrorNode, after: ProseMirrorNode): boolean {
  const collect = (doc: ProseMirrorNode) => {
    const blocks: ProseMirrorNode[] = []
    doc.descendants((node) => {
      if (node.type.name === 'codeBlock') {
        blocks.push(node)
        return false
      }
      return true
    })
    return blocks
  }
  const a = collect(before)
  const b = collect(after)
  return a.length !== b.length || a.some((node, index) => node !== b[index])
}

const highlightKey = new PluginKey<DecorationSet>('noteCodeHighlight')

/**
 * Syntax colours in code blocks, as decorations only: the document and the saved text are never
 * touched by highlighting.
 */
export const CodeHighlight = Extension.create({
  name: 'noteCodeHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: highlightKey,
        state: {
          init: (_, state) => decorationsOf(state.doc),
          apply: (tr, previous, oldState, newState) => {
            if (!tr.docChanged) return previous
            if (codeBlocksChanged(oldState.doc, newState.doc)) return decorationsOf(newState.doc)
            return previous.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations: (state) => highlightKey.getState(state),
        },
      }),
    ]
  },
})
