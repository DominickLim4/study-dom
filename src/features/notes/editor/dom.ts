/** A labelled chip standing in for an embed the editor does not draw (yet). */
export function embedChip(kind: string, label: string): HTMLElement {
  const element = document.createElement('span')
  element.className = 'note-embed-chip'
  const kindText = document.createElement('span')
  kindText.className = 'note-embed-kind'
  kindText.textContent = kind
  const labelText = document.createElement('span')
  labelText.className = 'note-embed-label'
  labelText.textContent = label
  element.append(kindText, labelText)
  return element
}
