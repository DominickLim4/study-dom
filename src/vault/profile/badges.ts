// The badge catalog: fixed in code, each badge a rule over running measures of the history, with
// tiers when it makes sense. A badge (or a tier) is unlocked at the moment of the item that first
// took its measure to the threshold; locked ones show how far along they are.

export type BadgeTier = 'bronze' | 'prata' | 'ouro' | 'unico'

/** What the history has added up to so far; every badge rule reads these. */
export interface BadgeMeasures {
  /** Log events that count as study (see STUDY_EVENT_TYPES). */
  studyEvents: number
  studyDays: number
  /** The longest run of consecutive study days so far (the streak rule). */
  longestStreak: number
  /** Whole minutes of focus, over every session. */
  focusMinutes: number
  /** The longest single focus session, in whole minutes. */
  longestSession: number
  reviews: number
  /** Reviews of cards written in a flashcard pack. */
  packReviews: number
  packsCreated: number
  problemsSolved: number
  hardSolved: number
  lessonsDone: number
  coursesDone: number
  notesStudied: number
  postsPublished: number
  /** Activities (quizzes, exercises) ever answered right. */
  activitiesCorrect: number
  /** Days with study before 8 in the morning (from 5:00 to 7:59, local). */
  morningDays: number
  /** Days with study late at night (from 23:00 to 3:59, local; the day of the event). */
  nightDays: number
}

export function emptyMeasures(): BadgeMeasures {
  return {
    studyEvents: 0,
    studyDays: 0,
    longestStreak: 0,
    focusMinutes: 0,
    longestSession: 0,
    reviews: 0,
    packReviews: 0,
    packsCreated: 0,
    problemsSolved: 0,
    hardSolved: 0,
    lessonsDone: 0,
    coursesDone: 0,
    notesStudied: 0,
    postsPublished: 0,
    activitiesCorrect: 0,
    morningDays: 0,
    nightDays: 0,
  }
}

export interface BadgeDefinition {
  id: string
  name: string
  description: string
  /** What the measure counts, for "37 de 100 <unit>". */
  unit: string
  /** Ascending thresholds; one tier ('unico') for a badge without levels. */
  tiers: readonly { tier: BadgeTier; threshold: number }[]
  /** The rule: the badge's measure over the history so far. */
  measure: (measures: BadgeMeasures) => number
}

const tiered = (bronze: number, prata: number, ouro: number) =>
  [
    { tier: 'bronze', threshold: bronze },
    { tier: 'prata', threshold: prata },
    { tier: 'ouro', threshold: ouro },
  ] as const

/** Morning: 5:00 to 7:59 local. */
export const MORNING_HOURS = { from: 5, to: 8 } as const
/** Night: 23:00 to 3:59 local. */
export const NIGHT_HOURS = { from: 23, to: 4 } as const

export const BADGES: readonly BadgeDefinition[] = [
  {
    id: 'primeiros-passos',
    name: 'Primeiros passos',
    description: 'Registrou o primeiro estudo.',
    unit: 'estudo',
    tiers: [{ tier: 'unico', threshold: 1 }],
    measure: (m) => m.studyEvents,
  },
  {
    id: 'sequencia',
    name: 'Sequência',
    description: 'Estudou dias seguidos: 7, 30 e 100.',
    unit: 'dias seguidos',
    tiers: tiered(7, 30, 100),
    measure: (m) => m.longestStreak,
  },
  {
    id: 'dias-de-estudo',
    name: 'Dias de estudo',
    description: 'Estudou em 30, 100 e 365 dias diferentes.',
    unit: 'dias',
    tiers: tiered(30, 100, 365),
    measure: (m) => m.studyDays,
  },
  {
    id: 'horas-de-foco',
    name: 'Horas de foco',
    description: 'Somou 10, 50 e 200 horas em sessões de foco.',
    unit: 'horas',
    tiers: tiered(10, 50, 200),
    measure: (m) => Math.floor(m.focusMinutes / 60),
  },
  {
    id: 'maratona',
    name: 'Maratona',
    description: 'Fez uma sessão de foco de 1, 2 e 3 horas.',
    unit: 'minutos',
    tiers: tiered(60, 120, 180),
    measure: (m) => m.longestSession,
  },
  {
    id: 'revisoes',
    name: 'Revisões',
    description: 'Fez 100, 1.000 e 5.000 revisões.',
    unit: 'revisões',
    tiers: tiered(100, 1000, 5000),
    measure: (m) => m.reviews,
  },
  {
    id: 'flashcards',
    name: 'Flashcards',
    description: 'Revisou 50, 500 e 2.500 cartões de pacotes de flashcards.',
    unit: 'revisões',
    tiers: tiered(50, 500, 2500),
    measure: (m) => m.packReviews,
  },
  {
    id: 'pacotes',
    name: 'Montador de pacotes',
    description: 'Criou 1, 5 e 15 pacotes de flashcards.',
    unit: 'pacotes',
    tiers: tiered(1, 5, 15),
    measure: (m) => m.packsCreated,
  },
  {
    id: 'problemas',
    name: 'Resolvedor',
    description: 'Resolveu 10, 50 e 150 problemas.',
    unit: 'problemas',
    tiers: tiered(10, 50, 150),
    measure: (m) => m.problemsSolved,
  },
  {
    id: 'problemas-dificeis',
    name: 'Desafio difícil',
    description: 'Resolveu 1, 10 e 25 problemas difíceis.',
    unit: 'problemas difíceis',
    tiers: tiered(1, 10, 25),
    measure: (m) => m.hardSolved,
  },
  {
    id: 'aulas',
    name: 'Aulas',
    description: 'Concluiu 10, 50 e 200 aulas.',
    unit: 'aulas',
    tiers: tiered(10, 50, 200),
    measure: (m) => m.lessonsDone,
  },
  {
    id: 'cursos',
    name: 'Cursos concluídos',
    description: 'Concluiu 1, 3 e 10 cursos.',
    unit: 'cursos',
    tiers: tiered(1, 3, 10),
    measure: (m) => m.coursesDone,
  },
  {
    id: 'acertos',
    name: 'Acertos',
    description: 'Acertou 10, 100 e 500 atividades diferentes.',
    unit: 'atividades',
    tiers: tiered(10, 100, 500),
    measure: (m) => m.activitiesCorrect,
  },
  {
    id: 'notas-estudadas',
    name: 'Leitura em dia',
    description: 'Marcou 10, 50 e 200 notas como estudadas.',
    unit: 'notas',
    tiers: tiered(10, 50, 200),
    measure: (m) => m.notesStudied,
  },
  {
    id: 'blog',
    name: 'Escritor',
    description: 'Publicou 1, 10 e 50 posts no blog.',
    unit: 'posts',
    tiers: tiered(1, 10, 50),
    measure: (m) => m.postsPublished,
  },
  {
    id: 'madrugador',
    name: 'Madrugador',
    description: 'Estudou entre 5h e 8h da manhã em 5, 25 e 100 dias.',
    unit: 'dias',
    tiers: tiered(5, 25, 100),
    measure: (m) => m.morningDays,
  },
  {
    id: 'coruja',
    name: 'Coruja',
    description: 'Estudou entre 23h e 4h da madrugada em 5, 25 e 100 dias.',
    unit: 'dias',
    tiers: tiered(5, 25, 100),
    measure: (m) => m.nightDays,
  },
]

export interface BadgeTierState {
  tier: BadgeTier
  threshold: number
  /** When the item that reached the threshold happened; null while locked. */
  unlockedAt: string | null
}

export interface BadgeState {
  id: string
  name: string
  description: string
  unit: string
  tiers: BadgeTierState[]
  /** The highest tier unlocked; null while the badge is locked. */
  tier: BadgeTier | null
  /** When the first tier was unlocked; null while locked. */
  unlockedAt: string | null
  /** The measure now, and the next threshold (the last one once every tier is unlocked). */
  progress: { value: number; target: number }
}

/** Follows every badge along the history: `observe` after each item, `states` at the end. */
export class BadgeTracker {
  private readonly reached: number[]
  private readonly unlocks: (string | null)[][]

  constructor(private readonly catalog: readonly BadgeDefinition[] = BADGES) {
    this.reached = catalog.map(() => 0)
    this.unlocks = catalog.map((badge) => badge.tiers.map(() => null))
  }

  /** Records, at `at`, every tier whose threshold the measures now reach. */
  observe(measures: BadgeMeasures, at: string): void {
    for (let index = 0; index < this.catalog.length; index++) {
      const badge = this.catalog[index]
      let next = this.reached[index] ?? 0
      if (badge === undefined || next >= badge.tiers.length) continue
      const value = badge.measure(measures)
      const unlocks = this.unlocks[index] ?? []
      while (next < badge.tiers.length && value >= (badge.tiers[next]?.threshold ?? Infinity)) {
        unlocks[next] = at
        next++
      }
      this.reached[index] = next
    }
  }

  states(measures: BadgeMeasures): BadgeState[] {
    return this.catalog.map((badge, index) => {
      const unlocks = this.unlocks[index] ?? []
      const tiers = badge.tiers.map((tier, position) => ({
        ...tier,
        unlockedAt: unlocks[position] ?? null,
      }))
      const reached = this.reached[index] ?? 0
      const last = tiers[tiers.length - 1]
      const target = (tiers[reached] ?? last)?.threshold ?? 0
      return {
        id: badge.id,
        name: badge.name,
        description: badge.description,
        unit: badge.unit,
        tiers,
        tier: reached === 0 ? null : (tiers[reached - 1]?.tier ?? null),
        unlockedAt: tiers[0]?.unlockedAt ?? null,
        progress: { value: badge.measure(measures), target },
      }
    })
  }
}
