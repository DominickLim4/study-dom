import type { ModuleMenu } from '@/kernel'
import type { ProbeLocation } from './probe-module'

// The probe's menu in the menu bar: once it has read how many files sonda/ holds, a heading that
// says so; then its list, a separator, and one item.

/** The files under sonda/, at any depth; none when the folder is not there. */
async function countFiles(list: () => Promise<readonly { kind: string }[]>): Promise<number> {
  try {
    return (await list()).filter((entry) => entry.kind === 'file').length
  } catch {
    return 0
  }
}

export const menu: ModuleMenu<ProbeLocation, number> = {
  read: ({ fs }) => countFiles(() => fs.list('sonda', { recursive: true })),
  entries: (context, files) => [
    ...(files === null
      ? []
      : [
          {
            kind: 'heading',
            id: 'sonda-arquivos',
            label: files === 1 ? '1 arquivo na sonda' : `${String(files)} arquivos na sonda`,
          } as const,
        ]),
    context.item('sonda-lista', 'Todas as sondas', { item: null, tab: 'resumo' }),
    { kind: 'separator', id: 'sonda-sep' },
    context.item('sonda-exemplo', 'Exemplo', { item: 'exemplo', tab: 'resumo' }),
  ],
}
