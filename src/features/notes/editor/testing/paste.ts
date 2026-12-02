import type { Editor } from '@tiptap/core'

// A paste event built by a test, carrying text and, maybe, HTML. For browser tests.

/**
 * Dispatches a paste of `text` (and `html`) on the editor, as the editor reads one: an event
 * named 'paste' whose `clipboardData` holds the data.
 *
 * Not a `new ClipboardEvent('paste', { clipboardData })`: Firefox copies the given DataTransfer
 * into a protected one for a scripted event, and the editor would read an empty clipboard (it
 * then inserts nothing). The data is put on a plain event instead, which every engine passes
 * through as it is. A paste performed by the browser itself is tested apart (paste.browser.test).
 */
export function dispatchPaste(editor: Editor, text: string, html?: string): void {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  if (html !== undefined) data.setData('text/html', html)
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: data })
  editor.view.focus()
  editor.view.dom.dispatchEvent(event)
}
