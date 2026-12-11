import { FlaskConical } from 'lucide-react'
import {
  contribute,
  dayTasksSlot,
  defineModule,
  fencedBlockSlot,
  go,
  noteAccessorySlot,
  typedNotesSlot,
  type AnyModule,
  type ModuleRoute,
} from '@/kernel'
import type { DayTasks, ModuleCount, ModuleDefinition } from '@/kernel'
import { createProbeNotes, type ProbeNotes } from './probe-notes'
import { createProbeCounter } from './probe-provider'
import { ProbeAccessory, ProbeFencedBlock } from './probe-slots'

// The probe ("sonda"): a module for tests only, never in APP_MODULES. It declares every part of
// the module contract, so a test can install it and see the shell read each one. Its places: the
// list ('#/sonda') and an item ('#/sonda/item/<nome>'), each with a tab after '?' ('?aba=detalhe').
// An item is shown by one pane at a time, titles its pane, draws its pane's header and is about the
// note of its name in sonda/.

export const PROBE_ID = 'sonda'

export interface ProbeLocation {
  item: string | null
  tab: 'resumo' | 'detalhe'
}

const ITEM = 'item'
const TAB_PARAM = 'aba'
const MAX_ITEM_LENGTH = 60

function itemName(path: readonly string[]): string | null {
  if (path.length !== 2 || path[0] !== ITEM) return null
  const name = path[1] ?? ''
  return name !== '' && name === name.trim() && name.length <= MAX_ITEM_LENGTH ? name : null
}

type ProbeLoad = ModuleRoute<ProbeLocation>['load']
type ProbeMenuLoad = NonNullable<ModuleDefinition<ProbeLocation>['menu']>

const loadScreen: ProbeLoad = () =>
  import('./probe-screen').then((module) => ({ Screen: module.ProbeScreen }))

/** The control of the probe's rows in Configurações, loaded as a module's row control is. */
const loadSettingRow = () =>
  import('./probe-settings').then((module) => ({ Row: module.ProbeSettingRow }))

/** The content of the probe's block on Início, loaded as a module's block is. */
const loadHomeBlock = () =>
  import('./probe-home').then((module) => ({ Block: module.ProbeHomeBlock }))

/**
 * The probe; `load` replaces how its screen arrives (a test that makes the first try fail), and
 * `menu` how its menu in the menu bar arrives, `count` its number in the navigation and `dayTasks`
 * the day's tasks it gives the shell (neither without). Each probe has its own provider and count, and the
 * notes it types (`notes`, for a test to say which).
 */
export function createProbeModule(
  options: {
    load?: ProbeLoad
    menu?: ProbeMenuLoad
    notes?: ProbeNotes
    count?: ModuleCount
    dayTasks?: DayTasks
  } = {},
): AnyModule {
  const notes = options.notes ?? createProbeNotes()
  const counter = createProbeCounter(() => probe, notes)
  const probe = defineModule<ProbeLocation>({
    id: PROBE_ID,
    label: 'Sonda',
    provider: counter.provider,
    route: {
      location: {
        parse: (path, query) => ({
          item: itemName(path),
          tab: new URLSearchParams(query).get(TAB_PARAM) === 'detalhe' ? 'detalhe' : 'resumo',
        }),
        format: (location) => ({
          path: location.item === null ? [] : [ITEM, location.item],
          query: location.tab === 'detalhe' ? `${TAB_PARAM}=detalhe` : '',
        }),
        // A note right inside sonda/ is shown as the item of its name.
        ofPath: (path) => {
          const match = /^sonda\/([^/]+)\.md$/iu.exec(path)
          return match?.[1] === undefined ? null : { item: match[1], tab: 'resumo' }
        },
        recentKey: (location) => (location.item === null ? null : `sonda:${location.item}`),
        startsTour: (location) => location.item === null,
        // An item is about the note of its name, right inside sonda/ (the inverse of ofPath).
        pathOf: (location) => (location.item === null ? null : `sonda/${location.item}.md`),
        // A pane on an item is titled by it; on the list, by the module's label.
        title: (location) => (location.item === null ? null : `Sonda ${location.item}`),
        // An item is shown by one pane at a time.
        single: (location) => location.item !== null,
        // The tabs of an item are one screen: it stays mounted from one to the other.
        screen: (location) => ({ item: location.item, tab: 'resumo' }),
      },
      load: options.load ?? loadScreen,
      texts: { loading: 'Carregando a sonda…', loadFailed: 'A sonda não carregou.' },
      // An item's screen draws the pane's header itself.
      ownsHeader: (location) => location.item !== null,
    },
    nav: {
      group: 'practice',
      order: 90,
      icon: FlaskConical,
      opening: { order: 65, text: 'Teste cada parte do contrato.' },
      ...(options.count === undefined ? {} : { count: options.count }),
    },
    menu: options.menu ?? (() => import('./probe-menu')),
    commands: [
      {
        id: 'nav.sonda',
        title: 'Ir para a sonda',
        group: 'navigation',
        area: true,
        keywords: ['sonda', 'teste'],
        run: () => {
          go({ name: 'module', module: PROBE_ID })
        },
      },
      {
        id: 'sonda.new',
        title: 'Nova sonda',
        area: true,
        keywords: ['sonda', 'nova'],
        run: (context) => {
          const here = context.here()
          go({ name: 'module', module: PROBE_ID, path: [ITEM, here?.item ?? 'nova'] })
        },
      },
      {
        id: 'sonda.contar',
        title: 'Contar na sonda',
        keywords: ['sonda', 'contar'],
        when: () => counter.mounted(),
        run: () => {
          counter.add()
        },
      },
    ],
    create: [{ command: 'sonda.new', label: 'Sonda', section: 2, order: 90, thing: 'uma sonda' }],
    tour: {
      steps: [
        { title: 'A sonda', text: 'Uma tela feita para os testes.', target: 'probe-heading' },
      ],
    },
    settings: [
      {
        id: 'aviso',
        section: 'acessibilidade',
        order: 15,
        title: 'Aviso da sonda',
        text: 'Uma linha da sonda em Acessibilidade.',
        load: loadSettingRow,
      },
      {
        id: 'copia',
        section: 'dados',
        order: 10,
        title: 'Cópia da sonda',
        text: 'Uma linha da sonda em Dados.',
        load: loadSettingRow,
      },
    ],
    home: [{ id: 'sonda-resumo', label: 'Resumo da sonda', order: 35, load: loadHomeBlock }],
    slots: [
      contribute(noteAccessorySlot, PROBE_ID, ProbeAccessory),
      contribute(fencedBlockSlot, PROBE_ID, ProbeFencedBlock),
      contribute(typedNotesSlot, PROBE_ID, notes),
      ...(options.dayTasks === undefined
        ? []
        : [contribute(dayTasksSlot, 'today', options.dayTasks)]),
    ],
    folders: ['sonda'],
  })
  return probe
}

export const probeModule = createProbeModule()
