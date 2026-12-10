// The web app's content policy, written into its page by the build (build/web-shell.ts) as a
// <meta> element: GitHub Pages sends no headers of the app's choosing. It follows the desktop
// window's policy (src/platform/tauri/content-policy.ts), without the shell's own channel.
//
// The code runner's frame is built in place (srcdoc), and such a document inherits the policy of
// the document it sits in. So the runner's frame is created inside a document of its own,
// runner-host.html, which carries the runner's policy (eval and scripts from blob: URLs, which the
// language runtimes need); the window's policy allows neither. WebAssembly stays allowed in the
// window: the drawing editor uses it to embed fonts when it exports.
//
// No file is imported here: the build loads this module in Node, outside the '@/' alias.

/** The music player's embeds: the only remote frames. */
export const PLAYER_FRAMES: readonly string[] = [
  'https://open.spotify.com',
  'https://www.youtube-nocookie.com',
]

/**
 * What the linked music accounts call (src/features/music/accounts): Spotify's token exchange and
 * the two APIs. Google's login leaves the page and comes back to it; it is no call.
 */
export const PLAYER_CONNECTIONS: readonly string[] = [
  'https://accounts.spotify.com',
  'https://api.spotify.com',
  'https://www.googleapis.com',
]

export interface WebPolicyOptions {
  /** Hashes ('sha256-…') of the inline scripts of the page. */
  scripts: readonly string[]
}

export function webContentPolicy({ scripts }: WebPolicyOptions): string {
  const hashes = scripts.map((hash) => `'${hash}'`)
  const directives: [string, ...string[]][] = [
    ['default-src', "'none'"],
    ['script-src', "'self'", ...hashes, "'wasm-unsafe-eval'"],
    ['worker-src', "'self'", 'blob:'],
    ['style-src', "'self'", "'unsafe-inline'"],
    ['img-src', "'self'", 'data:', 'blob:'],
    ['font-src', "'self'", 'data:'],
    ['media-src', "'self'", 'data:', 'blob:'],
    ['connect-src', "'self'", ...PLAYER_CONNECTIONS],
    ['frame-src', "'self'", ...PLAYER_FRAMES],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'none'"],
  ]
  return directives.map((directive) => directive.join(' ')).join('; ')
}
