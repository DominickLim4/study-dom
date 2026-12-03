// Text pasted into an import (and the "Novo curso" form) is kept on the device while it is being
// worked on, so closing the dialog by accident or reloading loses nothing. Never in the vault;
// cleared once the package is imported. The hook lives in the session (other guides use it too).

export { useDeviceDraft } from '@/session'

export function courseRequestKey(vaultId: string): string {
  return `course-request:${vaultId}`
}

export function lessonRequestKey(vaultId: string, dir: string, target: string): string {
  return `lesson-request:${vaultId}:${dir}/${target}`
}

export function packageTextKey(vaultId: string): string {
  return `package-text:${vaultId}`
}

export function readText(stored: unknown): string | null {
  return typeof stored === 'string' ? stored : null
}
