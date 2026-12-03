// The attention mode's screens load apart from the first page: right after it when the mode's
// button is shown (see bootstrap), or when Configurações › Acessibilidade opens.

export type AttentionModule = typeof import('@/features/attention')

let modulePromise: Promise<AttentionModule> | null = null

export function loadAttention(): Promise<AttentionModule> {
  modulePromise ??= import('@/features/attention').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}
