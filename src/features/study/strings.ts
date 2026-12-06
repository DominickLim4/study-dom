import type { StepStatus } from './session'
import type { StepKind, StudyStep } from './plan'

const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

/** Minutes, plainly: 'menos de 1 min', '6 min', '1 h 5 min'. */
export function minutesText(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'menos de 1 min'
  if (minutes < 60) return `${num.format(minutes)} min`
  return `${num.format(Math.floor(minutes / 60))} h ${num.format(minutes % 60)} min`
}

const kindName: Record<StepKind, string> = {
  review: 'Revisões',
  problem: 'Problema',
  lesson: 'Aula',
}

/** The step's kind, empty or not. */
export function kindOf(step: StudyStep): StepKind {
  return step.kind === 'empty' ? step.of : step.kind
}

/** What the step is, in a line: "4 vencidas e 2 novas, por até 10 minutos". */
export function stepDetail(step: StudyStep): string {
  switch (step.kind) {
    case 'review': {
      const parts = [
        step.due > 0 ? count(step.due, 'vencida', 'vencidas') : null,
        step.fresh > 0 ? count(step.fresh, 'nova', 'novas') : null,
      ].filter((part) => part !== null)
      const what = parts.length === 0 ? 'O que a fila tem agora' : parts.join(' e ')
      return `${what}, por até 10 minutos ou até a fila acabar.`
    }
    case 'problem':
      switch (step.reason) {
        case 'due':
          return `${step.title}: vence hoje para refazer.`
        case 'unsolved':
          return step.pattern === undefined
            ? `${step.title}: você tentou e ainda não resolveu.`
            : `${step.title}, de ${step.pattern}, o padrão mais fraco: você tentou e ainda não resolveu.`
        case 'untried':
          return step.pattern === undefined
            ? `${step.title}: ainda não tentado.`
            : `${step.title}, de ${step.pattern}, o padrão mais fraco: ainda não tentado.`
        case 'review':
          return step.pattern === undefined
            ? `${step.title}: resolvido há tempo, para não esquecer.`
            : `${step.title}, de ${step.pattern}, o padrão mais fraco: resolvido há tempo, para não esquecer.`
      }
      break
    case 'lesson':
      return step.roadmap === undefined
        ? `${step.title}, a próxima de ${step.course}.`
        : `${step.title}, de ${step.course}, no roadmap ${step.roadmap}.`
    case 'empty':
      switch (step.reason) {
        case 'nothing-due':
          return 'Nada vence agora na revisão.'
        case 'no-problem':
          return 'Nenhum problema vence hoje, e nenhum padrão tem um problema para praticar. Crie ou importe problemas com padrões para esta etapa aparecer.'
        case 'no-course':
          return 'Nenhum curso em andamento: conclua uma aula de um curso, ou marque um bloco de roadmap como Estudando, e a próxima aula aparece aqui.'
      }
  }
  return ''
}

/** The short name a step has in the strip: "Revisões", "Ilhas", "Funções". */
export function stepShortName(step: StudyStep): string {
  if (step.kind === 'problem' || step.kind === 'lesson') return step.title
  return kindName[kindOf(step)]
}

export const statusWord: Record<StepStatus, string> = {
  pending: 'Não começada',
  active: 'Agora',
  done: 'Feita',
  skipped: 'Pulada',
  empty: 'Sem nada para fazer',
  left: 'Deixada no meio',
}

export const studyStrings = {
  title: 'Estudar agora',
  kindName,
  loading: 'Vendo o que há para estudar…',
  loadError: 'Não foi possível ler o que há para estudar agora.',
  retry: 'Tentar de novo',
  /** The plan's sentence, from the steps that have something to do. */
  lede: (steps: readonly StudyStep[]) => {
    const parts = steps.flatMap((step) => {
      switch (step.kind) {
        case 'review':
          return [count(step.due + step.fresh, 'revisão', 'revisões')]
        case 'problem':
          return [`o problema ${step.title}`]
        case 'lesson':
          return [`a aula ${step.title}`]
        case 'empty':
          return []
      }
    })
    if (parts.length === 0) return 'Hoje não há nada para montar uma sessão.'
    const last = parts.pop() ?? ''
    const list = parts.length === 0 ? last : `${parts.join(', ')} e ${last}`
    return `${list.charAt(0).toUpperCase()}${list.slice(1)}, nesta ordem.`
  },
  howItWorks:
    'Cada etapa abre na tela de sempre. O foco começa junto e conta o tempo da sessão. Você pode pular uma etapa ou encerrar quando quiser.',
  focusRunning: 'Já há uma sessão de foco em andamento: ela continua como está.',
  nothing:
    'Escreva cartões, crie problemas ou comece um curso, e esta sessão passa a ter o que montar.',
  steps: 'Etapas',
  start: 'Começar',
  goToStep: 'Ir para a etapa atual',
  end: 'Encerrar sessão',
  running: (position: number, total: number) =>
    `Sessão em andamento: etapa ${String(position)} de ${String(total)}.`,

  summaryTitle: 'Sessão encerrada',
  summaryLede: (minutes: string, done: number, total: number) =>
    total === 0
      ? `${minutes} de estudo.`
      : `${minutes} de estudo, ${count(done, 'etapa feita', 'etapas feitas')} de ${String(total)}.`,
  reviewsDone: (n: number) =>
    n === 0 ? 'Nenhuma revisão feita.' : `${count(n, 'revisão feita', 'revisões feitas')}.`,
  backHome: 'Voltar ao Início',
  again: 'Nova sessão',

  strip: {
    label: 'Sessão de estudo',
    name: 'Estudar agora',
    position: (position: number, total: number) => `Etapa ${String(position)} de ${String(total)}`,
    /** Said when a step begins. */
    announce: (position: number, total: number, kind: string, name: string) =>
      `Etapa ${String(position)} de ${String(total)}: ${kind}${name === kind ? '' : `, ${name}`}.`,
    reviewTime: (spent: string) => `${spent} de 10 min`,
    reviewTimeUp: 'Os 10 minutos de revisão acabaram.',
    reviewQueueDone: 'A fila de revisão acabou.',
    problemDone: 'Tentativa concluída.',
    lessonDone: 'Aula concluída.',
    problemHint: 'Conclua uma tentativa para fechar a etapa.',
    lessonHint: 'Conclua a aula para fechar a etapa.',
    next: 'Próxima etapa',
    finish: 'Terminar',
    skip: 'Pular etapa',
    back: 'Voltar à etapa',
    // Not just "Encerrar": the screen under the strip (Revisão) has its own.
    end: 'Encerrar estudo',
    ended: 'Sessão de estudo encerrada.',
  },

  command: 'Estudar agora',
  focusStarted: 'Foco ligado para a sessão de estudo.',
}
