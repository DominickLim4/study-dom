import type { ModuleMenu } from '@/kernel'
import type { ProbeLocation } from './probe-module'

// The probe's menu in the menu bar: its list, a separator, and one item.

export const menu: ModuleMenu<ProbeLocation> = {
  entries: (context) => [
    context.item('sonda-lista', 'Todas as sondas', { item: null, tab: 'resumo' }),
    { kind: 'separator', id: 'sonda-sep' },
    context.item('sonda-exemplo', 'Exemplo', { item: 'exemplo', tab: 'resumo' }),
  ],
}
