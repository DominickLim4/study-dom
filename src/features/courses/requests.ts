import type { VaultPath } from '@/platform/types'

// What the rest of the app asks of Cursos (the palette, "Novo", the list of Problemas, a course's
// screen) and the provider, mounted while a vault is open, does: the "Novo curso" guide, the
// import of a course or a problem, and the question before a course goes to the trash. Each loads
// the screens' code first. Without the provider, nothing opens.

export interface CoursesRequests {
  newCourse: () => void
  importPackage: () => void
  /** `opener`: what asked, for the keyboard to go back to when the course stays. */
  askTrash: (dir: VaultPath, opener: Element | null) => void
}

let requests: CoursesRequests | null = null

/** Shows the "Novo curso" guide, through the provider mounted now. */
export function newCourse(): void {
  requests?.newCourse()
}

/** Shows "Importar curso ou problema", through the provider mounted now. */
export function importPackage(): void {
  requests?.importPackage()
}

/**
 * Asks whether the course in `dir` ('courses/<folder>') goes to the trash, through the provider
 * mounted now; `opener` is what asked (the element focused when absent).
 */
export function askTrashCourse(dir: VaultPath, opener: Element | null = null): void {
  requests?.askTrash(dir, opener)
}

/** The provider's ways to do what is asked, until the returned function is called. */
export function provideRequests(provided: CoursesRequests): () => void {
  requests = provided
  return () => {
    if (requests === provided) requests = null
  }
}
