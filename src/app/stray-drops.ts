// In the installed app the window loads what is dropped where no part of the page takes it (a
// link from the browser, a file from the Finder or the Explorer): the app's page would be gone,
// with any text not saved yet. A browser tab does the same, but there the person can go back; the
// app's window cannot. The guard listens on the window, after every drop zone of the page had its
// turn: a drag event one of them took (cancelled) is left alone, any other one is cancelled.

/** Where the browser itself takes dropped text: a text field or an editable area. */
function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])') !== null
  )
}

function guard(event: DragEvent): void {
  if (event.defaultPrevented) return
  // Text dropped into a text field is typed there; a file is not, and would be loaded.
  const files = event.dataTransfer?.types.includes('Files') ?? false
  if (!files && isTextField(event.target)) return
  event.preventDefault()
}

/** Keeps drops nothing in the page takes from loading in the window; returns the undo. */
export function keepStrayDropsInPage(target: Window): () => void {
  target.addEventListener('dragover', guard)
  target.addEventListener('drop', guard)
  return () => {
    target.removeEventListener('dragover', guard)
    target.removeEventListener('drop', guard)
  }
}
