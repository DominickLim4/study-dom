// What a tool says back when it cannot do what was asked. A ToolInputError is about the input:
// its message tells the model how to fix the call. A ToolStateError is about the vault (no folder,
// a newer vault, a file that changed meanwhile): the message says what happened and what to do.
// Anything else is a fault of the server; the model gets a short sentence, never a stack trace.

export class ToolInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ToolInputError'
  }
}

export class ToolStateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ToolStateError'
  }
}

export function describeFailure(error: unknown): string {
  if (error instanceof ToolInputError || error instanceof ToolStateError) return error.message
  const detail = error instanceof Error ? error.message : String(error)
  return `Erro inesperado no servidor study-dom (${detail.slice(0, 300)}). Confira no app o que já foi criado antes de tentar de novo; se repetir, avise a pessoa.`
}
