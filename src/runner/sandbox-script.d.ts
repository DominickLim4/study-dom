/**
 * A module of src/runner bundled on its own into one classic script (see the sandbox-scripts plugin
 * in build/sandbox-scripts.ts), as text: the sandbox frame and its workers are started from these.
 */
declare module '*?sandbox-script' {
  const source: string
  export default source
}

/**
 * Where the build serves the code runner's frame as a file of its own, under its own policy (the
 * desktop build: /runner-frame.html); null where the page builds the frame in place (srcdoc).
 */
declare module 'virtual:runner-frame-file' {
  const url: string | null
  export default url
}

/** Pyodide's lock file; the runner only reads its `info` (Vite imports JSON by named export). */
declare module 'pyodide/pyodide-lock.json' {
  export const info: Record<string, unknown>
}
