// The attention mode's preferences on this device: whether its button is in the top bar, whether
// the mode is on, and which of its parts are on. Plain data, read before the first render. Nothing
// of it goes to the vault.

export const ATTENTION_KEY = 'attention'

export const ATTENTION_MINUTES = { min: 1, max: 120 } as const

export interface AttentionPrefs {
  /** The "Atenção" button in the top bar. Off: no button, and the mode is off. */
  shown: boolean
  /** The mode itself. */
  on: boolean
  /** Tela enxuta: a single pane, no sidebar, no backlinks, no counts, news held until a break. */
  lean: boolean
  /** Tempo visível: a thin bar of the focus session, or of how long the step has been open. */
  time: boolean
  /** Próximo passo: the one thing being done now, in a row at the top of the work area. */
  step: boolean
  /** "Onde eu estava": what was open and the step, after an absence of `resumeMinutes`. */
  resume: boolean
  resumeMinutes: number
  /** Lembrete gentil: "Ainda em …?" after `nudgeMinutes` without input. Off unless chosen. */
  nudge: boolean
  nudgeMinutes: number
}

export const DEFAULT_ATTENTION: AttentionPrefs = {
  shown: false,
  on: false,
  lean: true,
  time: true,
  step: true,
  resume: true,
  resumeMinutes: 5,
  nudge: false,
  nudgeMinutes: 10,
}

/** Whole minutes within ATTENTION_MINUTES; anything else gives `fallback`. */
export function clampAttentionMinutes(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(ATTENTION_MINUTES.max, Math.max(ATTENTION_MINUTES.min, Math.round(value)))
}

/** What was stored, field by field; a field missing or of the wrong kind takes its default. */
export function parseAttentionPrefs(value: unknown): AttentionPrefs {
  if (typeof value !== 'object' || value === null) return DEFAULT_ATTENTION
  const stored = value as Record<string, unknown>
  const flag = (key: keyof AttentionPrefs): boolean => {
    const found = stored[key]
    return typeof found === 'boolean' ? found : (DEFAULT_ATTENTION[key] as boolean)
  }
  const shown = flag('shown')
  return {
    shown,
    // Without its button there is no way to see or end the mode: it is off.
    on: shown && flag('on'),
    lean: flag('lean'),
    time: flag('time'),
    step: flag('step'),
    resume: flag('resume'),
    resumeMinutes: clampAttentionMinutes(stored['resumeMinutes'], DEFAULT_ATTENTION.resumeMinutes),
    nudge: flag('nudge'),
    nudgeMinutes: clampAttentionMinutes(stored['nudgeMinutes'], DEFAULT_ATTENTION.nudgeMinutes),
  }
}

/** `prefs` with `patch`, kept consistent: hiding the button turns the mode off. */
export function patchAttentionPrefs(
  prefs: AttentionPrefs,
  patch: Partial<AttentionPrefs>,
): AttentionPrefs {
  return parseAttentionPrefs({ ...prefs, ...patch })
}
