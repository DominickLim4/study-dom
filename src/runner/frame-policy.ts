// The policy of the code runner's frame, which allows no network. Its one script is allowed by
// `scriptSource`: a nonce when the page builds the frame in place (srcdoc), a hash when the frame
// is a file of its own (the desktop build). Workers it starts from blob: URLs may use eval and
// WebAssembly, which the language runtimes need.

export function frameContentPolicy(scriptSource: string): string {
  return [
    "default-src 'none'",
    `script-src ${scriptSource} blob: 'unsafe-eval' 'wasm-unsafe-eval'`,
    'worker-src blob:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}
