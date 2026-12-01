import { info } from 'pyodide/pyodide-lock.json'
import type { PythonFiles } from './protocol'

// Loaded on the first Python run. Pyodide is served by the app itself: its module as text in this
// chunk, the wasm binary and the standard library as files of the build, fetched by the page.

export { default as pyWorkerSource } from './py-worker.ts?sandbox-script'
export { default as pyodideAsmSource } from 'pyodide/pyodide.asm.mjs?raw'
export { default as pyodideWasmUrl } from 'pyodide/pyodide.asm.wasm?url'
export { default as pythonStdlibUrl } from 'pyodide/python_stdlib.zip?url'

/** The runner installs no packages, so the lock file it hands over lists none. */
export const pyodideLock: PythonFiles['lock'] = { info, packages: {} }
