/** Hands bytes to the browser as a file download. */
export function downloadFile(bytes: Uint8Array, fileName: string, type = 'application/zip'): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  // Some browsers start reading the blob after click() returns.
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 60_000)
}
