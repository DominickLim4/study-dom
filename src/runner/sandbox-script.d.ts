/**
 * A module of src/runner bundled on its own into one classic script (see the sandbox-scripts plugin
 * in vite.config.ts), as text: the sandbox frame and its workers are started from these.
 */
declare module '*?sandbox-script' {
  const source: string
  export default source
}

/** Pyodide's lock file; the runner only reads its `info` (Vite imports JSON by named export). */
declare module 'pyodide/pyodide-lock.json' {
  export const info: Record<string, unknown>
}
