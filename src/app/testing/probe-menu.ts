import type { ModuleMenu } from '@/kernel'
import type { ProbeLocation } from './probe-module'

// The probe's menu in the menu bar: once it has read how many files sonda/ holds (from the vault)
// and how many of its notes the index has, headings that say so and how many reads there were
// (it reads again when the event log changes); then its list, a separator, and one item.

/** What the probe's menu read. */
export interface ProbeMenuData {
  files: number
  notes: number
  /** How many reads this page made, this one included. */
  reads: number
}

let reads = 0

/** The files under sonda/, at any depth; none when the folder is not there. */
async function countFiles(list: () => Promise<readonly { kind: string }[]>): Promise<number> {
  try {
    return (await list()).filter((entry) => entry.kind === 'file').length
  } catch {
    return 0
  }
}

export const menu: ModuleMenu<ProbeLocation, ProbeMenuData> = {
  read: async ({ fs, index }) => {
    reads += 1
    const read = reads
    const [files, notes] = await Promise.all([
      countFiles(() => fs.list('sonda', { recursive: true })),
      index.noteList().then(
        (list) => list.filter((note) => note.path.startsWith('sonda/')).length,
        () => 0,
      ),
    ])
    return { files, notes, reads: read }
  },
  log: true,
  entries: (context, data) => [
    ...(data === null
      ? []
      : [
          {
            kind: 'heading',
            id: 'sonda-arquivos',
            label:
              data.files === 1 ? '1 arquivo na sonda' : `${String(data.files)} arquivos na sonda`,
          } as const,
          {
            kind: 'heading',
            id: 'sonda-indice',
            label: `${String(data.notes)} no índice`,
          } as const,
          {
            kind: 'heading',
            id: 'sonda-leituras',
            label: `Leitura ${String(data.reads)}`,
          } as const,
        ]),
    context.item('sonda-lista', 'Todas as sondas', { item: null, tab: 'resumo' }),
    { kind: 'separator', id: 'sonda-sep' },
    context.item('sonda-exemplo', 'Exemplo', { item: 'exemplo', tab: 'resumo' }),
  ],
}
