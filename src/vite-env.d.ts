/** The version in package.json, set at build time. */
declare const __APP_VERSION__: string

interface ImportMetaEnv {
  /** '1' only in the Mac app's probe build (scripts/macos-probe); absent from every other build. */
  readonly VITE_STUDY_DOM_PROBE?: string
}
