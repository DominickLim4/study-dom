// The desktop window's content policy, written into its page at build time. The web build has no
// policy of its own; on the computer the page can reach the person's files, so it gets one.
//
// The code runner's frame is a file of its own here (runner-frame.html), sandboxed without the same
// origin, under its own policy: eval and scripts from blob: URLs, which the language runtimes
// need, are allowed there and not in the window. WebAssembly stays allowed in the window: the
// drawing editor uses it to embed fonts when it exports.

/** The music player's embeds: the only remote origins, and only as frames. */
const PLAYER_FRAMES = ['https://open.spotify.com', 'https://www.youtube-nocookie.com']

export interface DesktopPolicyOptions {
  /** Hashes ('sha256-…') of the inline scripts of the window's page. */
  scripts: readonly string[]
  /** host:port of the development server, whose socket pushes updates; absent in a build. */
  devServer?: string
}

export function desktopContentPolicy({ scripts, devServer }: DesktopPolicyOptions): string {
  const hashes = scripts.map((hash) => `'${hash}'`)
  const directives: [string, ...string[]][] = [
    ['default-src', "'none'"],
    ['script-src', "'self'", ...hashes, "'wasm-unsafe-eval'"],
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
    ['frame-src', "'self'", ...PLAYER_FRAMES],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'none'"],
  ]
  return directives.map((directive) => directive.join(' ')).join('; ')
}
