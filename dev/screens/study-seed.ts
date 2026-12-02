// Synthetic study history for the development screens: focus sessions, attempts and reviews over
// the last weeks (the retention line and Progresso), a running focus session, a track, and a note
// with code blocks to run. Written here; nothing is copied from anywhere.
import type { LocalStore, VaultFS } from '@/platform/types'
import {
  appendEvent,
  finishFocus,
  focusStoreKey,
  newReviewEvent,
  newStudiedEvent,
  pauseFocus,
  startFocus,
  type LogEvent,
} from '@/vault'

const DEVICE = 'web-devscreens0'
const DAY = 86_400_000

async function append(fs: VaultFS, event: LogEvent): Promise<void> {
  await appendEvent(fs, DEVICE, event)
}

/** Focus sessions on most of the last six weeks' days, and reviews that fall due in the coming ones. */
export async function seedStudyLog(fs: VaultFS, now: Date = new Date()): Promise<void> {
  // A fixed pattern of minutes, so the screens look the same every time.
  const minutes = [25, 0, 50, 35, 0, 0, 90, 25, 25, 0, 45, 60, 0, 30, 25, 0, 0, 50, 25, 75, 40]
  for (let ago = 40; ago >= 1; ago--) {
    const length = minutes[ago % minutes.length] ?? 0
    if (length === 0) continue
    const start = new Date(now.getTime() - ago * DAY - 3 * 3_600_000)
    const session = startFocus({ device: DEVICE, plannedMs: length * 60_000 }, start)
    const finish = finishFocus(session, new Date(start.getTime() + length * 60_000))
    if (finish.status === 'event') await append(fs, finish.event)
  }
  // Cards first reviewed on several past days: they fall due across the coming days.
  const cards = ['c-bfs', 'c-dijkstra', 'c-heap']
  for (const [index, ago] of [9, 6, 4, 3, 2].entries()) {
    const card = cards[index % cards.length] ?? 'c-bfs'
    await append(
      fs,
      newReviewEvent(
        { item: card, kind: 'card', rating: 3 },
        DEVICE,
        new Date(now.getTime() - ago * DAY),
      ),
    )
  }
}

/** A focus session started seven minutes ago, of 25 minutes; paused two minutes ago with `paused`. */
export async function seedFocusSession(
  local: LocalStore,
  vaultId: string,
  options: { paused: boolean; subject?: string },
  now: Date = new Date(),
): Promise<void> {
  await local.set('device-id', DEVICE)
  let session = startFocus(
    {
      device: DEVICE,
      plannedMs: 25 * 60_000,
      ...(options.subject === undefined
        ? {}
        : { subject: { kind: 'note' as const, path: options.subject } }),
    },
    new Date(now.getTime() - 7 * 60_000),
  )
  if (options.paused) session = pauseFocus(session, new Date(now.getTime() - 2 * 60_000))
  await local.set(focusStoreKey(vaultId), session)
}

export const TRACK = 'tracks/Grafos do zero.md'
export const CODE_NOTE = 'notes/Rodando código.md'

/** A track with notes (one studied, one without id), a missing link and a repeated item. */
export async function seedTrack(fs: VaultFS, now: Date = new Date()): Promise<void> {
  await fs.write(
    'notes/Representação de grafos.md',
    '---\nid: n-representacao\n---\nLista de adjacência ou matriz.\n',
  )
  await fs.write('notes/Busca em largura.md', '---\nid: n-bfs\n---\nPor camadas, com uma fila.\n')
  await fs.write('notes/Busca em profundidade.md', 'Com uma pilha, ou recursão.\n')
  await fs.write(
    TRACK,
    [
      '---',
      'type: track',
      'id: t-grafos',
      'title: "Grafos do zero"',
      '---',
      'Do básico ao primeiro algoritmo de caminho mínimo.',
      '',
      '- [[Representação de grafos]]',
      '- [[Busca em largura]]',
      '- [[Busca em profundidade]]',
      '- [[Dijkstra]]',
      '- [[Busca em largura]]',
      '',
    ].join('\n'),
  )
  await append(
    fs,
    newStudiedEvent({ note: 'n-representacao' }, DEVICE, new Date(now.getTime() - DAY)),
  )
}

/** A note with code blocks that run. */
export async function seedCodeNote(fs: VaultFS): Promise<void> {
  await fs.write(
    CODE_NOTE,
    [
      '# Rodando código',
      '',
      'Um bloco em JavaScript:',
      '',
      '```js',
      'const xs = [3, 1, 2]',
      'console.log(xs.toSorted((a, b) => a - b))',
      "console.warn('aviso: lista pequena')",
      '```',
      '',
      'E um em Python, cujo último valor aparece:',
      '',
      '```py',
      'sum(range(10))',
      '```',
      '',
    ].join('\n'),
  )
}
