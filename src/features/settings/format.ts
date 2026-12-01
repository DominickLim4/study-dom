const decimal = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
})
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const units = ['KB', 'MB', 'GB', 'TB'] as const

/** 1024-based sizes in pt-BR: '0 bytes', '512 bytes', '12,4 KB', '1,0 GB'. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${integer.format(bytes)} ${bytes === 1 ? 'byte' : 'bytes'}`
  let value = bytes
  let unit: (typeof units)[number] = 'KB'
  for (const candidate of units) {
    value /= 1024
    unit = candidate
    if (value < 1024) break
  }
  return `${decimal.format(value)} ${unit}`
}

export function formatCount(count: number, one: string, many: string): string {
  return `${integer.format(count)} ${count === 1 ? one : many}`
}

const longDate = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

/** '1 de dezembro de 2026, 21:40'. */
export function formatDateTime(date: Date): string {
  return `${longDate.format(date)}, ${time.format(date)}`
}

export function formatDate(date: Date): string {
  return longDate.format(date)
}
