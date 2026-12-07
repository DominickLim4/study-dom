// The desktop window's content policy, written into its page at build time. The web build has no
// policy of its own; on the computer the page can reach the person's files, so it gets one.
//
// The code runner's frame is a srcdoc document, and such a document keeps its parent's policy on
// top of its own: what the frame needs to run (its script, scripts from blob: URLs it makes, eval
// and WebAssembly for the language runtimes) has to be allowed here too. The frame stays sandboxed
// without the same origin, with its own stricter policy, and cannot reach the app's IPC.

/** The music player's embeds: the only remote origins, and only as frames. */
const PLAYER_FRAMES = ['https://open.spotify.com', 'https://www.youtube-nocookie.com']

export interface DesktopPolicyOptions {
  /** Hashes ('sha256-…') of the inline scripts the app ships, the runner frame's among them. */
  scripts: readonly string[]
  /** host:port of the development server, whose socket pushes updates; absent in a build. */
  devServer?: string
}

export function desktopContentPolicy({ scripts, devServer }: DesktopPolicyOptions): string {
  const hashes = scripts.map((hash) => `'${hash}'`)
  const directives: [string, ...string[]][] = [
    ['default-src', "'none'"],
    ['script-src', "'self'", ...hashes, 'blob:', "'unsafe-eval'", "'wasm-unsafe-eval'"],
    ['worker-src', "'self'", 'blob:'],
    ['style-src', "'self'", "'unsafe-inline'"],
    ['img-src', "'self'", 'data:', 'blob:'],
    ['font-src', "'self'", 'data:'],
    ['media-src', "'self'", 'data:', 'blob:'],
    [
      'connect-src',
      "'self'",
      'ipc:',
      'http://ipc.localhost',
      ...(devServer === undefined ? [] : [`ws://${devServer}`]),
    ],
    ['frame-src', ...PLAYER_FRAMES],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'none'"],
  ]
  return directives.map((directive) => directive.join(' ')).join('; ')
}
