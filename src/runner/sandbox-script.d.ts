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

/**
 * The web build's document the code runner's frame is created in, relative to the page
 * (runner-host.html): the frame, built in place, inherits that document's policy instead of the
 * page's, which allows no eval. Null where the page has no policy of its own to escape (the
 * development server, the browser tests) and in the desktop build, which uses a frame file.
 */
declare module 'virtual:runner-host-file' {
  const url: string | null
  export default url
}

/** Pyodide's lock file; the runner only reads its `info` (Vite imports JSON by named export). */
declare module 'pyodide/pyodide-lock.json' {
  export const info: Record<string, unknown>
}
