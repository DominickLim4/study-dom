// Builds the demo vault: the hand-written files of ../demo-vault (with their dates moved to
// `today`), the shared settings, folder looks, drawings, daily notes and a synthetic per-device
// event log of about seven months of study, consistent with those files (ids, lessons, problems).
// Everything is synthetic. Placeholders in the files:
//   {{id:<key>}}      a stable ULID for that key
//   {{d:<n>}}         the local date n days from today (YYYY-MM-DD)
//   {{t:<n>@HH:MM}}   that local day and time as an ISO instant

import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DRAWINGS } from './drawings.ts'
import { fileId, rng, ulidAt } from './ids.ts'

export type VaultFiles = Map<string, string | Uint8Array>

const SOURCE = fileURLToPath(new URL('../demo-vault', import.meta.url))
export const DEVICE = 'web-m4r1n4c0d3x7'

const pad = (n: number) => String(n).padStart(2, '0')

/** Local midnight of `today` moved by `days`. */
function dayAt(today: Date, days: number, hours = 0, minutes = 0): Date {
  return new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + days,
    hours,
    minutes,
    0,
    0,
  )
}

export function localDate(date: Date): string {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function substitute(text: string, today: Date): string {
  return text
    .replace(/\{\{id:([^}]+)\}\}/gu, (_, key: string) => fileId(key))
    .replace(/\{\{d:(-?\d+)\}\}/gu, (_, n: string) => localDate(dayAt(today, Number(n))))
    .replace(/\{\{t:(-?\d+)@(\d\d):(\d\d)\}\}/gu, (_, n: string, h: string, m: string) =>
      dayAt(today, Number(n), Number(h), Number(m)).toISOString(),
    )
}

async function walk(dir: string, out: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await walk(path, out)
    else out.push(path)
  }
}

/** Card ids in the order they appear, by file. */
function cardIds(text: string): string[] {
  return [...text.matchAll(/^```card\nid: (\S+)\n/gmu)].map((match) => match[1] ?? '')
}

function activityIds(text: string, kind: string): string[] {
  return [...text.matchAll(new RegExp(`^\`\`\`${kind}\\nid: (\\S+)\\n`, 'gmu'))].map(
    (match) => match[1] ?? '',
  )
}

const FOLDER_LOOKS: [string, string, string][] = [
  ['notes/Backend', 'server', 'blue'],
  ['notes/Bancos de dados', 'database', 'teal'],
  ['notes/Algoritmos', 'binary', 'purple'],
  ['notes/Sistemas distribuídos', 'network', 'orange'],
  ['notes/Carreira', 'briefcase', 'yellow'],
]

const COURSE_EDS = 'estruturas-de-dados-essenciais'
const COURSE_CPLX = 'analise-de-complexidade-na-pratica'

interface LogEvent {
  at: string
  type: string
  [field: string]: unknown
}

/** The demo vault for `today` (a local date) seen at `now`; `image` is the note's PNG. */
export async function buildVault(
  now: Date,
  image: Uint8Array,
): Promise<{ vaultId: string; files: VaultFiles; events: number }> {
  const today = dayAt(now, 0)
  const files: VaultFiles = new Map()
  const paths: string[] = []
  await walk(SOURCE, paths)
  for (const path of paths.sort()) {
    const vaultPath = relative(SOURCE, path).split(sep).join('/')
    if (vaultPath.endsWith('.DS_Store')) continue
    files.set(vaultPath, substitute(await readFile(path, 'utf8'), today))
  }

  const vaultId = ulidAt(dayAt(today, -214, 21, 12).getTime(), 'demo-vault')
  files.set(
    '.studydom/vault.json',
    `${JSON.stringify({ schemaVersion: 1, vaultId, createdAt: dayAt(today, -214, 21, 12).toISOString() }, null, 2)}\n`,
  )
  for (const [folder, icon, color] of FOLDER_LOOKS) {
    files.set(`${folder}/.folder.json`, `${JSON.stringify({ icon, color })}\n`)
  }
  files.set('attachments/plano-de-consulta.png', image)
  for (const [path, text] of DRAWINGS) files.set(path, text)
  files.set(
    '.studydom/settings.json',
    `${JSON.stringify(
      {
        review: { newPerDay: 20, desiredRetention: 0.9 },
        profile: {
          name: 'Marina',
          bio: 'Desenvolvedora em transição para backend. Python, bancos de dados e um problema de algoritmos por dia.',
        },
        notesTree: {
          sections: [
            {
              id: fileId('section:estudo'),
              name: 'Estudo',
              folders: [
                'notes/Backend',
                'notes/Bancos de dados',
                'notes/Algoritmos',
                'notes/Sistemas distribuídos',
              ],
            },
            { id: fileId('section:pessoal'), name: 'Pessoal', folders: ['notes/Carreira'] },
          ],
          loose: [],
        },
        roadmaps: { categories: ['Backend', 'Algoritmos'] },
        // Synthetic ids: listed in the music dock, never loaded during a capture.
        music: {
          items: [
            { provider: 'spotify', kind: 'playlist', id: '3sTudYPl4yl1stLoF1Ab2c', name: 'Lo-fi para estudar' },
            { provider: 'youtube', kind: 'playlist', id: 'PLd3m0F0c0Pr0fund0xYz12', name: 'Foco profundo, sem letra' },
            { provider: 'spotify', kind: 'album', id: '7cHuvaEP1an0D3m0x9Qw4r', name: 'Chuva e piano' },
          ],
        },
      },
      null,
      2,
    )}\n`,
  )

  // Daily notes of the last days, the way "Fechar o dia" and "Explicar de memória" leave them.
  const daily = (days: number, body: string) => {
    const date = dayAt(today, days)
    files.set(
      `daily/${localDate(date)}.md`,
      `---\nid: ${fileId(`daily:${String(days)}`)}\ncreated: ${localDate(date)}\n---\n${body}`,
    )
  }
  daily(
    -2,
    `Aula de tabelas hash concluída. A parte de fator de carga finalmente fez sentido.\n\n## Fechamento\n\n52 minutos de foco, 18 revisões, 1 aula concluída.\n\nPara amanhã: Mesclar listas ordenadas, Árvores binárias e percursos.\n\nComo foi? Dia bom. Rendeu mais de manhã do que à noite.\n`,
  )
  daily(
    -1,
    `- [ ] Mandar o rascunho do post de filas para revisão @due(${localDate(dayAt(today, 1))})\n\n## Explicado de memória: [[Transações e isolamento]]\n\nUma transação junta operações que acontecem todas ou nenhuma. O isolamento decide o que uma transação vê das outras; no PostgreSQL o padrão é read committed, em que cada comando vê o que já foi confirmado antes dele.\n\n## Fechamento\n\n1 h 10 min de foco, 22 revisões, 1 problema resolvido.\n\nComo foi? Cansada, mas o problema saiu de primeira.\n`,
  )
  daily(0, `- [ ] Revisar a fila antes do almoço @due(${localDate(today)})\n`)

  // ---- The event log ----
  const all = [...files].filter(([, data]) => typeof data === 'string') as [string, string][]
  const cardsOf = (prefix: string) =>
    all.filter(([path]) => path.startsWith(prefix)).flatMap(([, text]) => cardIds(text))
  const noteCards = cardsOf('notes/')
  const edsCards = cardsOf(`courses/${COURSE_EDS}/`)
  const deck = (name: string) => cardsOf(`flashcards/${name}`)
  const lessonQuizzes = (course: string, lesson: string) =>
    activityIds(files.get(`courses/${course}/${lesson}.md`) as string, 'quiz')

  const events: LogEvent[] = []
  const random = rng(20_261_208)
  const nowMs = now.getTime()
  const add = (at: Date, type: string, fields: Record<string, unknown>) => {
    if (at.getTime() > nowMs - 20 * 60_000) return
    events.push({ at: at.toISOString(), type, ...fields })
  }

  const START = -212
  // When each card first enters study (days from today), and its own review rhythm.
  const cardStart = new Map<string, number>()
  const intro = (ids: string[], from: number, step: number) => {
    ids.forEach((id, i) => cardStart.set(id, from + Math.floor(i * step)))
  }
  intro(deck('Bancos de dados'), -150, 2)
  intro(deck('Programação/Python'), -120, 3)
  intro(deck('Programação/Redes'), -18, 2)
  intro(edsCards, -30, 6)
  intro(noteCards, -26, 2)
  // "Complexidades" and the newest cards stay new: they are what "novos" counts.
  for (const id of deck('Algoritmos').slice(0, 2)) cardStart.set(id, -12)

  const studied = (day: number): boolean => {
    if (day >= -24) return true // the current streak
    if (day === -25) return false
    const weekday = dayAt(today, day).getDay()
    const chance = weekday === 0 ? 0.45 : weekday === 6 ? 0.6 : 0.82
    return random() < chance
  }

  const reviewsByDay = new Map<number, [string, number][]>()
  for (const [id, start] of cardStart) {
    let day = start
    let interval = 1
    let n = 0
    while (day <= 0) {
      const roll = random()
      const rating = roll < 0.1 ? 1 : roll < 0.22 ? 2 : roll < 0.9 ? 3 : 4
      const list = reviewsByDay.get(day) ?? []
      list.push([id, rating])
      reviewsByDay.set(day, list)
      n++
      interval =
        rating === 1 ? 1 : Math.max(1, Math.round(interval * (rating === 2 ? 1.4 : rating === 3 ? 2.4 : 3.2)))
      day += interval + (n === 1 ? 1 : 0)
    }
  }

  let sequence = 0
  const key = () => `ev-${String(sequence++)}`
  for (let day = START; day <= 0; day++) {
    if (!studied(day)) continue
    const weekday = dayAt(today, day).getDay()
    // Focus sessions: evenings mostly; some early mornings and a few late nights (badges).
    const sessions = 1 + Math.floor(random() * (weekday === 6 || weekday === 0 ? 3 : 2.4))
    let hour = random() < 0.12 ? 6 : random() < 0.15 ? 13 : 19
    let minute = Math.floor(random() * 50)
    const subjects = [
      { kind: 'note', id: fileId('note:indices') },
      { kind: 'lesson', id: fileId(`lesson:${COURSE_EDS}/03-tabelas-hash`) },
      { kind: 'problem', id: fileId('problem:busca-binaria') },
      { kind: 'note', id: fileId('note:redis') },
    ]
    for (let s = 0; s < sessions; s++) {
      const length = random() < 0.08 ? 62 + Math.floor(random() * 20) : 20 + Math.floor(random() * 32)
      const start = dayAt(today, day, hour, minute)
      const end = new Date(start.getTime() + length * 60_000)
      const subject = random() < 0.6 ? subjects[Math.floor(random() * subjects.length)] : undefined
      add(end, 'focus', {
        startedAt: start.toISOString(),
        durationMs: length * 60_000,
        ...(subject === undefined ? {} : { subject }),
      })
      const next = start.getTime() + (length + 10 + Math.floor(random() * 25)) * 60_000
      hour = new Date(next).getHours()
      minute = new Date(next).getMinutes()
      if (hour < 6) break
    }
    if (random() < 0.05) add(dayAt(today, day, 23, 35), 'focus', {
      startedAt: dayAt(today, day, 23, 5).toISOString(),
      durationMs: 25 * 60_000,
    })
    // Reviews in the morning block, a few seconds apart.
    const reviews = reviewsByDay.get(day) ?? []
    let at = dayAt(today, day, 7, 40 + Math.floor(random() * 15)).getTime()
    if (day === 0) at = dayAt(today, 0, 8, 5).getTime()
    for (const [item, rating] of reviews) {
      at += (8 + Math.floor(random() * 30)) * 1000
      add(new Date(at), 'review', { item, kind: 'card', rating })
    }
  }

  // Problems: attempts, first solves, re-solves as reviews.
  const attempt = (
    problem: string,
    day: number,
    time: string,
    solution: string,
    lang: string,
    passed: number,
    total: number,
    minutes: number,
    rating?: string,
  ) => {
    const [h, m] = time.split(':').map(Number)
    add(dayAt(today, day, h ?? 20, m ?? 0), 'attempt', {
      problem: fileId(`problem:${problem}`),
      solution,
      lang,
      passed,
      total,
      durationMs: minutes * 60_000,
      ...(rating === undefined ? {} : { rating }),
    })
  }
  attempt('soma-de-dois', -116, '20:10', 'solucao.py', 'py', 6, 8, 22)
  attempt('soma-de-dois', -116, '20:41', 'solucao.py', 'py', 8, 8, 9, 'ok')
  attempt('soma-de-dois', -90, '19:30', 'solucao.js', 'js', 8, 8, 7, 'easy')
  attempt('parenteses-validos', -102, '21:05', 'solucao.py', 'py', 8, 8, 18, 'ok')
  attempt('busca-binaria', -95, '20:20', 'solucao.py', 'py', 5, 7, 25)
  attempt('busca-binaria', -95, '20:55', 'solucao.py', 'py', 7, 7, 11, 'hard')
  attempt('busca-binaria', -40, '19:15', 'solucao.py', 'py', 7, 7, 6, 'easy')
  attempt('palindromo-ignorando-pontuacao', -78, '19:50', 'solucao.py', 'py', 8, 8, 16, 'ok')
  attempt('anagramas', -70, '06:40', 'solucao.py', 'py', 7, 7, 12, 'easy')
  attempt('maior-soma-de-subvetor', -50, '21:00', 'kadane.js', 'js', 4, 7, 34)
  attempt('maior-soma-de-subvetor', -49, '20:30', 'kadane.js', 'js', 7, 7, 15, 'hard')
  attempt('mesclar-listas-ordenadas', -1, '20:05', 'solucao.py', 'py', 6, 6, 14, 'ok')
  attempt('contar-degraus', -13, '20:40', 'recursiva.py', 'py', 6, 7, 21)
  attempt('contar-degraus', -6, '21:10', 'recursiva.py', 'py', 6, 7, 12)

  // Lessons done, with their quizzes answered.
  const lesson = (course: string, file: string, day: number, time: string) => {
    const [h, m] = time.split(':').map(Number)
    const at = dayAt(today, day, h ?? 20, m ?? 0)
    lessonQuizzes(course, file).forEach((id, i) => {
      add(new Date(at.getTime() - (5 - i) * 60_000), 'activity', {
        activity: id,
        lesson: fileId(`lesson:${course}/${file}`),
        kind: 'quiz',
        correct: !(i === 1 && day === -9),
      })
    })
    add(at, 'lesson-done', {
      lesson: fileId(`lesson:${course}/${file}`),
      course: fileId(`course:${course}`),
    })
  }
  lesson(COURSE_EDS, '01-vetores-e-custo-das-operacoes', -58, '20:30')
  lesson(COURSE_EDS, '02-pilhas-e-filas', -9, '21:00')
  lesson(COURSE_EDS, '03-tabelas-hash', -2, '19:45')
  lesson(COURSE_CPLX, '01-contando-operacoes', -30, '19:20')
  // "Python para backend" was done months ago; "SQL na prática" is not started.
  lesson('python-para-backend', '01-ambientes-virtuais', -128, '20:10')
  lesson('python-para-backend', '02-tipos-e-dataclasses', -121, '19:50')
  lesson('python-para-backend', '03-async-e-await', -113, '20:30')

  // Practice sessions of the question bank (questions/): one answer per question, by its topic's
  // path; for each question the last answer decides. "TCP e UDP" is never answered.
  const practice = (topic: string, day: number, time: string, results: (boolean | null)[]) => {
    const path = `questions/${topic}.md`.normalize('NFC')
    const text = files.get(path)
    if (typeof text !== 'string') throw new Error(`no topic ${path}`)
    const ids = activityIds(text, 'quiz')
    const [h, m] = time.split(':').map(Number)
    const start = dayAt(today, day, h ?? 20, m ?? 0).getTime()
    results.forEach((correct, i) => {
      const id = ids[i]
      if (correct === null || id === undefined) return
      add(new Date(start + i * 50_000), 'activity', { activity: id, topic: path, kind: 'quiz', correct })
    })
  }
  practice('Redes/HTTP', -16, '20:10', [true, false, false, true, true])
  practice('Redes/HTTP', -4, '07:30', [null, true, false, null, null])
  practice('Bancos de dados/SQL e consultas', -10, '19:40', [true, true, false, false, true])
  practice('Bancos de dados/SQL e consultas', -3, '20:20', [null, null, true, true, null])
  practice('Bancos de dados/Índices e transações', -2, '21:15', [true, false, true, false, null])

  // Notes marked as studied.
  for (const [note, day] of [
    ['http', -60],
    ['ponteiros', -85],
    ['grafos', -44],
    ['transacoes', -1],
    ['indices', -20],
  ] as [string, number][]) {
    add(dayAt(today, day, 21, 30), 'studied', { note: fileId(`note:${note}`) })
  }

  // Roadmap marks.
  const mark = (track: string, node: string, status: string, day: number) =>
    add(dayAt(today, day, 21, 50), 'roadmap-node', { track: fileId(`track:${track}`), node, status })
  mark('backend', 'fundamentos-da-web', 'done', -55)
  mark('backend', 'metodos-e-codigos-de-status', 'done', -58)
  mark('backend', 'cabecalhos-e-cache-http', 'done', -50)
  mark('backend', 'bancos-de-dados', 'doing', -40)
  mark('backend', 'modelagem-relacional', 'done', -38)
  mark('backend', 'indices-e-planos-de-consulta', 'done', -20)
  mark('backend', 'transacoes', 'doing', -3)
  mark('backend', 'cache-e-filas', 'doing', -12)
  mark('backend', 'cache-aside', 'done', -11)
  mark('backend', 'validacao-de-entrada', 'skip', -30)
  mark('algoritmos', 'complexidade', 'done', -28)
  mark('algoritmos', 'notacao-o-grande', 'done', -29)
  mark('algoritmos', 'vetores-e-hash', 'done', -48)
  mark('algoritmos', 'tabelas-hash', 'done', -2)
  mark('algoritmos', 'dois-ponteiros', 'done', -76)
  mark('algoritmos', 'pilhas-e-filas', 'done', -9)
  mark('algoritmos', 'busca-binaria', 'done', -39)
  mark('algoritmos', 'programacao-dinamica', 'doing', -6)

  // ULIDs, device, version; one file per month, lines in time order.
  events.sort((a, b) => a.at.localeCompare(b.at))
  const byMonth = new Map<string, string[]>()
  for (const event of events) {
    const { at, type, ...fields } = event
    const line = JSON.stringify({
      v: 1,
      id: ulidAt(Date.parse(at), key()),
      at,
      device: DEVICE,
      type,
      ...fields,
    })
    const month = event.at.slice(0, 7)
    const list = byMonth.get(month) ?? []
    list.push(line)
    byMonth.set(month, list)
  }
  for (const [month, lines] of byMonth) {
    files.set(`.studydom/log/${DEVICE}/${month}.jsonl`, `${lines.join('\n')}\n`)
  }
  return { vaultId, files, events: events.length }
}
