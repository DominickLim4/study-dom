// A synthetic year of study for the profile screen: focus sessions, card and problem reviews,
// attempts and first solves of problems of each difficulty, notes marked as studied, lessons and
// a published post, on a weekly rhythm with quieter and busier months, including early mornings
// and late nights. Made up here from a fixed seed, so the screen looks the same every time.
import type { VaultFS } from '@/platform/types'
import {
  appendEvent,
  finishFocus,
  newAttemptEvent,
  newLessonDoneEvent,
  newReviewEvent,
  newStudiedEvent,
  startFocus,
  type LogEvent,
} from '@/vault'
import { setBanner } from '@/vault/profile/banner'
import { writeProfile } from '@/vault/profile/identity'

const DEVICE = 'web-devprofile00'
const DAY = 86_400_000
const HOUR = 3_600_000

const PROBLEMS = [
  { id: 'p-dois-ponteiros', title: 'Dois ponteiros', difficulty: 'easy' },
  { id: 'p-janela', title: 'Janela deslizante', difficulty: 'easy' },
  { id: 'p-intervalos', title: 'Juntar intervalos', difficulty: 'medium' },
  { id: 'p-ilhas', title: 'Contar ilhas', difficulty: 'medium' },
  { id: 'p-dijkstra', title: 'Menor caminho com pesos', difficulty: 'hard' },
  { id: 'p-mediana', title: 'Mediana de dois vetores', difficulty: 'hard' },
] as const

const NOTES = [
  { id: 'n-grafos', title: 'Grafos' },
  { id: 'n-heaps', title: 'Heaps' },
  { id: 'n-hash', title: 'Tabelas hash' },
  { id: 'n-dp', title: 'Programação dinâmica' },
] as const

const CARDS = ['c-grafo', 'c-heap', 'c-hash', 'c-dp'] as const

async function writeFiles(fs: VaultFS, now: Date): Promise<void> {
  for (const problem of PROBLEMS) {
    await fs.write(
      `problems/${problem.title}/problem.md`,
      `---\ntype: problem\nid: ${problem.id}\ntitle: ${problem.title}\ndifficulty: ${problem.difficulty}\n---\nEnunciado de exemplo.\n`,
    )
  }
  for (const [index, note] of NOTES.entries()) {
    const card = CARDS[index] ?? 'c-grafo'
    await fs.write(
      `notes/${note.title}.md`,
      `---\nid: ${note.id}\n---\n# ${note.title}\n\n\`\`\`card\nid: ${card}\nfront: O que é ${note.title.toLowerCase()}?\nback: Uma resposta curta.\n\`\`\`\n`,
    )
  }
  const posted = new Date(now.getTime() - 40 * DAY).toISOString().slice(0, 10)
  await fs.write(
    'blog/Um ano de algoritmos.md',
    `---\ntype: post\ntitle: Um ano de algoritmos\ndate: ${posted}\ndraft: false\n---\nO que aprendi.\n`,
  )
}

/** Writes the files the history refers to and a year of events ending yesterday. */
export async function seedProfileYear(fs: VaultFS, now: Date = new Date()): Promise<void> {
  await writeFiles(fs, now)
  let seed = 20_261_203
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  const events: LogEvent[] = []
  const solved = new Set<string>()
  const studied = new Set<string>()
  const lessons = ['aula-complexidade', 'aula-busca-binaria', 'aula-heap']
  for (let ago = 364; ago >= 1; ago--) {
    const day = new Date(now.getTime() - ago * DAY)
    day.setHours(0, 0, 0, 0)
    const month = day.getMonth()
    // Busier in the first months of the year and in the second half; weekends quieter.
    const busy = [0.8, 0.85, 0.75, 0.5, 0.45, 0.4, 0.35, 0.6, 0.75, 0.8, 0.85, 0.7][month] ?? 0.6
    const weekend = day.getDay() === 0 || day.getDay() === 6
    if (random() > busy * (weekend ? 0.55 : 1)) continue
    // Mostly evenings; some early mornings and late nights.
    const pick = random()
    const hour = pick < 0.08 ? 6 : pick < 0.16 ? 23 : 18 + Math.floor(random() * 4)
    let clock = day.getTime() + hour * HOUR + Math.floor(random() * 40) * 60_000
    const sessions = 1 + Math.floor(random() * (busy > 0.7 ? 3 : 2))
    for (let session = 0; session < sessions; session++) {
      const minutes = [25, 25, 50, 45, 30, 90, 60][Math.floor(random() * 7)] ?? 25
      const started = startFocus({ device: DEVICE, plannedMs: minutes * 60_000 }, new Date(clock))
      const finish = finishFocus(started, new Date(clock + minutes * 60_000))
      if (finish.status === 'event') events.push(finish.event)
      clock += (minutes + 5) * 60_000
    }
    const reviews = Math.floor(random() * (busy > 0.7 ? 14 : 6))
    for (let review = 0; review < reviews; review++) {
      const card = CARDS[Math.floor(random() * CARDS.length)] ?? 'c-grafo'
      const rating = random() < 0.15 ? 1 : 3
      events.push(newReviewEvent({ item: card, kind: 'card', rating }, DEVICE, new Date(clock)))
      clock += 40_000
    }
    if (random() < 0.3) {
      const problem = PROBLEMS[Math.floor(random() * PROBLEMS.length)] ?? PROBLEMS[0]
      const total = 6
      const passed = solved.has(problem.id) || random() < 0.5 ? total : Math.floor(random() * total)
      if (passed === total) solved.add(problem.id)
      events.push(
        newAttemptEvent(
          {
            problem: problem.id,
            solution: 'solucao.py',
            lang: 'py',
            passed,
            total,
            durationMs: 1200,
          },
          DEVICE,
          new Date(clock),
        ),
      )
      clock += 60_000
      if (solved.has(problem.id) && random() < 0.4) {
        events.push(
          newReviewEvent({ item: problem.id, kind: 'problem', rating: 3 }, DEVICE, new Date(clock)),
        )
      }
    }
    if (random() < 0.05 && studied.size < NOTES.length) {
      const note = NOTES[studied.size] ?? NOTES[0]
      studied.add(note.id)
      events.push(newStudiedEvent({ note: note.id }, DEVICE, new Date(clock)))
    }
    if (ago < 120 && ago % 30 === 0) {
      const lesson = lessons.shift()
      if (lesson !== undefined) {
        events.push(
          newLessonDoneEvent({ lesson, course: 'curso-estruturas' }, DEVICE, new Date(clock)),
        )
      }
    }
  }
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  for (const event of events) await appendEvent(fs, DEVICE, event)
}

/** A name and a bio for the profile, in the vault's settings. */
export async function seedProfileIdentity(fs: VaultFS): Promise<void> {
  await writeProfile(fs, {
    name: 'Ana Ribeiro',
    bio: 'Estudando algoritmos e estruturas de dados, um problema por dia.',
  })
}

/**
 * A banner for the profile: a drawn landscape (hills under a low sun) as an SVG, with its focal
 * point on the sun; or, for `broken`, a file named as a PNG whose bytes are not one.
 */
export async function seedProfileBanner(fs: VaultFS, kind: 'image' | 'broken'): Promise<void> {
  if (kind === 'broken') {
    await fs.write('.studydom/banner.png', 'not an image')
    return
  }
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">',
    '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">',
    '<stop offset="0" stop-color="#f6d7b0"/><stop offset="0.6" stop-color="#e9a77f"/>',
    '<stop offset="1" stop-color="#b8605a"/></linearGradient></defs>',
    '<rect width="1600" height="900" fill="url(#sky)"/>',
    '<circle cx="1120" cy="420" r="90" fill="#fff3dc"/>',
    '<path d="M0 560 C260 470 470 520 700 560 S1180 470 1600 540 V900 H0Z" fill="#8a4a52"/>',
    '<path d="M0 650 C300 600 520 690 820 640 S1300 600 1600 660 V900 H0Z" fill="#5e3443"/>',
    '<path d="M0 760 C380 720 640 790 980 750 S1400 740 1600 770 V900 H0Z" fill="#3b2233"/>',
    '</svg>',
  ].join('')
  await setBanner(fs, new TextEncoder().encode(svg), 'entardecer.svg', { x: 0.7, y: 0.47 })
}
