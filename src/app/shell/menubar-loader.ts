// The menu bar's module (its menus, the data they read, the bar itself), loaded only on a device
// that uses it: the sidebar's people never download it.

type MenuBarModule = typeof import('./menubar/AppMenuBar')

let promise: Promise<MenuBarModule> | null = null

export function loadMenuBar(): Promise<MenuBarModule> {
  promise ??= import('./menubar/AppMenuBar').catch((error: unknown) => {
    promise = null
    throw error
  })
  return promise
}
