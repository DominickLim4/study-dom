import type { VaultFS } from '@/platform/types'
import { TRACKS_DIR, planTrack } from '@/vault'
import { readProfile, writeProfile } from '@/vault/profile/identity'
import { writeCourses, type WrittenCourse } from './courses'
import { writeDecks } from './decks'
import { writeHistory } from './history'
import { WELCOME_NOTE, writeBlog, writeNotes } from './notes'
import { writeProblems } from './problems'
import { Clock, SampleWriter, stableId, type SampleKind } from './writer'

// Example content for trying the whole app on a real vault: notes, drawings, problems, courses,
// tracks, flashcards, a blog and months of study history. DEVELOPMENT ONLY: reached through a
// dynamic import behind `import.meta.env.DEV`, so none of it is in the build.
//
// It never destroys anything: every file is created, never written over; an item whose first file
// exists is left as it is; nothing is deleted. A second load adds nothing (the content's own paths
// are there, the diary and the history are written only once).

export interface SampleReport {
  added: Partial<Record<SampleKind, number>>
  /** Events of the study history written now. */
  events: number
  /** Whether the profile's name or bio was filled in (only when empty). */
  profile: boolean
  /** Items left alone because something was already at their path. */
  kept: number
}

interface SampleTrack {
  key: string
  title: string
  description: string
  targets: string[]
}

function tracks(courses: WrittenCourse[]): SampleTrack[] {
  const lesson = (key: string, index: number) =>
    (courses.find((course) => course.key === key)?.lessons[index]?.file ?? '').replace(/\.md$/u, '')
  return [
    {
      key: 'python',
      title: 'Primeiros passos em Python',
      description: 'Notas, aulas e um problema para sair do zero em Python.',
      targets: [
        'Variáveis e tipos',
        lesson('python', 0),
        lesson('python', 1),
        'Listas e dicionários',
        lesson('python', 3),
        'Funções',
        'Soma de dois',
        'Python do zero',
      ],
    },
    {
      key: 'entrevistas',
      title: 'Preparação para entrevistas',
      description: 'O roteiro e os problemas que mais aparecem em entrevistas técnicas.',
      targets: [
        'Entrevistas técnicas',
        'Complexidade de algoritmos',
        'Busca binária',
        'Soma de dois',
        'Parênteses balanceados',
        'Maior soma de subarray',
        'Contar ilhas',
        'Distância de edição',
      ],
    },
    {
      key: 'algoritmos',
      title: 'Algoritmos essenciais',
      description: 'Das estruturas básicas aos grafos.',
      targets: [
        lesson('estruturas', 0),
        'Pilhas e filas',
        lesson('estruturas', 2),
        'Grafos',
        'Contar ilhas',
        'Agrupar anagramas',
        'Mediana de duas listas',
        'Estruturas de dados',
      ],
    },
  ]
}

async function writeTracks(writer: SampleWriter, courses: WrittenCourse[]): Promise<void> {
  for (const track of tracks(courses)) {
    const plan = planTrack(
      { title: track.title, description: track.description, targets: track.targets },
      writer.clock.ago(90, 20),
    )
    const id = stableId(`trilha-${track.key}`)
    await writer.item(
      'trilhas',
      [
        {
          path: `${TRACKS_DIR}/${plan.name.stem}${plan.name.ext}`,
          data: plan.text.replaceAll(plan.id, id),
        },
      ],
      id,
    )
  }
}

/** Fills in the profile's name and bio, each only when empty. */
async function writeIdentity(fs: VaultFS): Promise<boolean> {
  const current = await readProfile(fs)
  const patch: { name?: string; bio?: string } = {}
  if (current.name === '') patch.name = 'Lia Andrade'
  if (current.bio === '') {
    patch.bio =
      'Estudante de Ciência da Computação. Python, algoritmos e um pouco de inglês todo dia.'
  }
  if (Object.keys(patch).length === 0) return false
  await writeProfile(fs, patch)
  return true
}

/** Writes the example content into `fs`; see the notes at the top of this file. */
export async function seedSampleContent(
  fs: VaultFS,
  now: Date = new Date(),
): Promise<SampleReport> {
  const writer = new SampleWriter(fs, new Clock(now))
  const firstLoad = !(await writer.exists(WELCOME_NOTE))
  await writeNotes(writer, firstLoad)
  const problems = await writeProblems(writer)
  const courses = await writeCourses(writer)
  await writeTracks(writer, courses)
  const deckCards = await writeDecks(writer)
  await writeBlog(writer)
  const profile = await writeIdentity(fs)
  const lessonCards = ['c-py-aula-tipos', 'c-py-aula-listas', 'c-git-aula-status']
  const events = await writeHistory(writer, {
    problems,
    courses,
    cards: [...deckCards, ...lessonCards.filter((id) => writer.owned.has(id))],
  })
  return { added: Object.fromEntries(writer.added), events, profile, kept: writer.kept.length }
}

const LABELS: Record<SampleKind, [string, string]> = {
  notas: ['nota', 'notas'],
  diarias: ['nota diária', 'notas diárias'],
  desenhos: ['desenho', 'desenhos'],
  problemas: ['problema', 'problemas'],
  cursos: ['curso', 'cursos'],
  trilhas: ['trilha', 'trilhas'],
  pacotes: ['pacote de flashcards', 'pacotes de flashcards'],
  posts: ['post', 'posts'],
}

/** The status line after a load: what was added, or that nothing was. */
export function describeReport(report: SampleReport): string {
  const parts = (Object.keys(LABELS) as SampleKind[]).flatMap((kind) => {
    const count = report.added[kind] ?? 0
    const [one, many] = LABELS[kind]
    return count === 0 ? [] : [`${String(count)} ${count === 1 ? one : many}`]
  })
  if (report.events > 0) parts.push(`${String(report.events)} eventos de histórico`)
  if (parts.length === 0 && !report.profile) {
    return 'O conteúdo de exemplo já estava no vault; nada foi alterado.'
  }
  const list =
    parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1) ?? ''}`
  const profile = report.profile ? ' O perfil ganhou nome e bio de exemplo.' : ''
  return parts.length === 0
    ? `Conteúdo de exemplo carregado.${profile}`
    : `Conteúdo de exemplo carregado: ${list}.${profile}`
}
